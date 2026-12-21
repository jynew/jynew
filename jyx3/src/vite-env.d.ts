/// <reference types="vite/client" />

declare const __JYX3_BUILD_CONFIG__: {
  bundledMods: Array<import('./core/store/builtinModsMeta').BuiltinModKey>;
  worldTerrains?: Record<string, string>;
  defaultSourceUrl: string;
  sourceName: string;
  mode: 'serve' | 'build';
  gitCommit?: string;
  builtAt?: string;
};

declare module 'three/examples/jsm/libs/meshopt_decoder.module.js' {
  export const MeshoptDecoder: {
    supported: boolean;
    ready: Promise<void>;
    useWorkers?: (count: number) => void;
    decodeVertexBuffer: (
      target: Uint8Array,
      count: number,
      size: number,
      source: Uint8Array,
      filter?: string
    ) => void;
    decodeIndexBuffer: (
      target: Uint8Array,
      count: number,
      size: number,
      source: Uint8Array
    ) => void;
    decodeIndexSequence: (
      target: Uint8Array,
      count: number,
      size: number,
      source: Uint8Array
    ) => void;
    decodeGltfBuffer: (
      target: Uint8Array,
      count: number,
      size: number,
      source: Uint8Array,
      mode: string,
      filter?: string
    ) => void;
    decodeGltfBufferAsync?: (
      count: number,
      size: number,
      source: Uint8Array,
      mode: string,
      filter?: string
    ) => Promise<Uint8Array>;
  };
}

/** React's own task scheduler (react-dom's dependency); the story runtime queues behind its work. */
declare module 'scheduler' {
  export const unstable_NormalPriority: number;
  export function unstable_scheduleCallback(priority: number, callback: () => void): unknown;
}
