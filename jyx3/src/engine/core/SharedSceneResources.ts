import { ImageBitmapLoader, LoaderUtils, Source, Texture, TextureLoader } from 'three';
import type { GLTFParser } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { withBasePath } from '../../platform/basePath';

const MiB = 1024 * 1024;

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
}

export class SharedSceneResources {
  private readonly buffers: SourceCache<ArrayBuffer>;
  private readonly images: SourceCache<Texture>;
  private readonly origins = new WeakMap<Source, ImageRequest>();

  constructor(mobile: boolean) {
    this.buffers = new SourceCache((mobile ? 6 : 24) * MiB, data => data.byteLength);
    this.images = new SourceCache((mobile ? 12 : 48) * MiB, texture => {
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
      return /^\.\.\/\.\.\/shared\/mesh\/[a-f0-9]{12,64}\.bin$/.test(uri)
        ? this.buffers.load(uri, () => read(index)) : read(index);
    };
    parser.loadImageSource = (index, loader) => {
      const image = parser.json.images[index];
      if (image?.extras || !/^\.\.\/\.\.\/shared\/tex\/[a-f0-9]{12,64}\.webp$/.test(image?.uri)) {
        return decode(index, loader);
      }
      // GLTFLoader assigns colour space, UVs, filters and wrapping *after*
      // decoding. Keep the pristine source and let it configure its own clone.
      return this.images.load(image.uri, () => decode(index, loader)).then(template => {
        if (loader instanceof ImageBitmapLoader || loader instanceof TextureLoader) {
          const url = LoaderUtils.resolveURL(image.uri, parser.options.path);
          this.origins.set(template.source, { uri: image.uri, url, loader });
        }
        return template.clone();
      });
    };
  }

  /** The request contains no reference to the old scene, pixels or parser. */
  requestFor(texture: Texture): ImageRequest | undefined {
    return this.origins.get(texture.source);
  }

  async restore(texture: Texture, request: ImageRequest): Promise<void> {
    const { uri, url, loader } = request;
    const template = await this.images.load(uri, async () => {
      const loaded = await loader.loadAsync(url);
      return loaded instanceof Texture ? loaded : new Texture(loaded);
    });
    this.origins.set(template.source, request);
    texture.source = template.source;
    texture.needsUpdate = true;
  }

  clear(): void {
    this.buffers.clear();
    this.images.clear();
  }
}
