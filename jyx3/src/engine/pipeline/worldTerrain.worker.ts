import { unpackWorldTerrain } from './WorldHeightField';

self.onmessage = ({ data }: MessageEvent<Uint16Array>) => {
  const decoded = unpackWorldTerrain(data, data[1]);
  self.postMessage(decoded, {
    transfer: decoded ? [decoded.positions.buffer, decoded.uvs.buffer, decoded.indices.buffer] : [],
  });
};
