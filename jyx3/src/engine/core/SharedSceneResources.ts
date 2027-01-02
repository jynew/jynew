import { ImageBitmapLoader, LoaderUtils, Source, Texture, TextureLoader } from 'three';
import type { GLTFParser } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { withBasePath } from '../../platform/basePath';

const MiB = 1024 * 1024;
const stockMesh = /^\.\.\/\.\.\/shared\/mesh\/[a-f0-9]{12,64}\.bin$/;
const stockImage = /^\.\.\/\.\.\/shared\/tex\/[a-f0-9]{12,64}\.webp$/;

interface ImageRequest {
  uri: string;
  url: string;
  loader: ImageBitmapLoader | TextureLoader;
}

// The standard exporter names *immutable* mesh buffers and images by content.
// Keep a bounded set of their CPU sources. Never hand live GL materials,
// transforms, sampler settings or texture ownership to another scene.
class SourceCache<T> {
  private readonly entries = new Map<string, { data: Promise<T>; bytes: number }>();
  private bytes = 0;

  constructor(private readonly limit: number, private readonly weight: (value: T) => number) {}

  load(key: string, read: () => Promise<T>): Promise<T> {
    const hit = this.entries.get(key);
    if (hit) {
      this.entries.delete(key);
      this.entries.set(key, hit);
      return hit.data;
    }

    const entry = { data: read(), bytes: 0 };
    this.entries.set(key, entry);
    void entry.data.then(value => {
      if (this.entries.get(key) !== entry) return;
      const bytes = this.weight(value);
      if (!(bytes > 0 && bytes <= this.limit / 4)) {
        this.entries.delete(key);
        return;
      }
      entry.bytes = bytes;
      this.bytes += bytes;
      while (this.bytes > this.limit || this.entries.size > 1024) {
        const oldest = this.entries.keys().next().value!;
        this.bytes -= this.entries.get(oldest)!.bytes;
        this.entries.delete(oldest);
      }
    }, () => {
      if (this.entries.get(key) === entry) this.entries.delete(key);
    });
    return entry.data;
  }

  clear(): void {
    this.entries.clear();
    this.bytes = 0;
  }

  discard(key: string, data: Promise<T>): void {
    const entry = this.entries.get(key);
    if (entry?.data !== data) return;
    this.bytes -= entry.bytes;
    this.entries.delete(key);
  }
}

export class SharedSceneResources {
  private readonly buffers: SourceCache<ArrayBuffer>;
  private readonly images: SourceCache<Texture>;
  private readonly compressed: SourceCache<Blob>;
  private readonly origins = new WeakMap<Source, ImageRequest>();

  constructor(mobile: boolean) {
    this.buffers = new SourceCache((mobile ? 6 : 24) * MiB, data => data.byteLength);
    // Split the existing image budget. A complete town's WebPs often fit
    // in the space of a single 1024² decoded image.
    this.compressed = new SourceCache((mobile ? 8 : 16) * MiB, blob => blob.size);
    this.images = new SourceCache((mobile ? 4 : 32) * MiB, texture => {
      const image = texture.image as { width: number; height: number } | null;
      return image ? image.width * image.height * 4 : 0;
    });
  }

  bind(parser: GLTFParser): void {
    if (!parser.options.path.startsWith(withBasePath('/assets/jyx2-3d/scenes/'))) return;
    const read = parser.loadBuffer.bind(parser);
    const decode = parser.loadImageSource.bind(parser);
    parser.loadBuffer = index => {
      const uri = parser.json.buffers[index]?.uri;
      return stockMesh.test(uri)
        ? this.buffers.load(uri, () => read(index)) : read(index);
    };
    parser.loadImageSource = (index, loader) => {
      const image = parser.json.images[index];
      if (image?.extras || !stockImage.test(image?.uri)) {
        return decode(index, loader);
      }
      // GLTFLoader assigns colour space, UVs, filters and wrapping *after*
      // decoding. Keep the pristine source and let it configure its own clone.
      const url = LoaderUtils.resolveURL(image.uri, parser.options.path);
      return this.images.load(image.uri, () => loader instanceof ImageBitmapLoader
        ? this.decodeWebp(url, loader) : decode(index, loader)).then(template => {
        if (loader instanceof ImageBitmapLoader || loader instanceof TextureLoader) {
          this.origins.set(template.source, { uri: image.uri, url, loader });
        }
        return template.clone();
      });
    };
  }

  /** Small devices fetch just immutable bytes, without a second graph,
   * decoded pixels or GPU allocations. Stop issuing reads on a scene change. */
  async prime(path: string, uris: string[], cancelled: () => boolean): Promise<void> {
    if (!path.startsWith(withBasePath('/assets/jyx2-3d/scenes/'))) return;
    let cursor = 0;
    const read = async () => {
      while (cursor < uris.length && !cancelled()) {
        const uri = uris[cursor++];
        const url = LoaderUtils.resolveURL(uri, path);
        try {
          if (stockMesh.test(uri)) {
            await this.buffers.load(uri, async () => {
              const response = await fetch(url);
              if (!response.ok) throw new Error(String(response.status));
              return response.arrayBuffer();
            });
          } else if (stockImage.test(uri) && typeof createImageBitmap !== 'undefined') {
            await this.webpBytes(url);
          }
        } catch {
          // A later foreground read has its normal error and retry handling.
          return;
        }
      }
    };
    await Promise.all(Array.from({ length: 4 }, read));
  }

  private webpBytes(url: string, loader?: ImageBitmapLoader): Promise<Blob> {
    return this.compressed.load(url, async () => {
      const response = await fetch(url, {
        credentials: !loader || loader.crossOrigin === 'anonymous' ? 'same-origin' : 'include',
        headers: loader?.requestHeader,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
      return response.blob();
    });
  }

  // Match ImageBitmapLoader's credentials, colours and alpha. Only immutable
  // external WebPs use this path. The outer GLTF retry plugin still handles
  // unsupported bitmap decoders and failed requests.
  private async decodeWebp(url: string, loader: ImageBitmapLoader): Promise<Texture> {
    const resolved = loader.manager.resolveURL(loader.path + url);
    loader.manager.itemStart(resolved);
    const data = this.webpBytes(resolved, loader);
    try {
      const bitmap = await createImageBitmap(await data, { ...loader.options, colorSpaceConversion: 'none' });
      const texture = new Texture(bitmap);
      texture.userData.mimeType = 'image/webp';
      texture.needsUpdate = true;
      return texture;
    } catch (error) {
      this.compressed.discard(resolved, data);
      loader.manager.itemError(resolved);
      throw error;
    } finally {
      loader.manager.itemEnd(resolved);
    }
  }

  /** The request contains no reference to the old scene, pixels or parser. */
  requestFor(texture: Texture): ImageRequest | undefined {
    return this.origins.get(texture.source);
  }

  async restore(texture: Texture, request: ImageRequest): Promise<void> {
    const { uri, url, loader } = request;
    const template = await this.images.load(uri, async () => {
      if (loader instanceof ImageBitmapLoader) return this.decodeWebp(url, loader);
      return loader.loadAsync(url);
    });
    this.origins.set(template.source, request);
    texture.source = template.source;
    texture.needsUpdate = true;
  }

  clear(): void {
    this.buffers.clear();
    this.images.clear();
    this.compressed.clear();
  }
}
