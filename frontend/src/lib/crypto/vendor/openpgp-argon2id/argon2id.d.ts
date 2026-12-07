export default function argon2id(input: {
  password: Uint8Array; salt: Uint8Array; ad?: Uint8Array; secret?: Uint8Array;
  parallelism: number; passes: number; memorySize: number; tagLength: number;
}, runtime: { instance: WebAssembly.Instance; memory: WebAssembly.Memory }): Uint8Array<ArrayBuffer>;
