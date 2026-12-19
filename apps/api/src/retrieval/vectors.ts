// int8 quantization with one scale per vector (plan 8.3) and cosine scoring.

export function quantize(vec: ArrayLike<number>): { q: Int8Array; scale: number } {
  let max = 0;
  for (let i = 0; i < vec.length; i++) max = Math.max(max, Math.abs(vec[i]!));
  const scale = max === 0 ? 1 : max / 127;
  const q = new Int8Array(vec.length);
  for (let i = 0; i < vec.length; i++) q[i] = Math.round(vec[i]! / scale);
  return { q, scale };
}

/** Cosine between two int8 vectors; the per-vector scales cancel out. */
export function cosineInt8(a: Int8Array, b: Int8Array): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i]!;
    const y = b[i]!;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb);
}

/** Copies the int8 bytes into a standalone ArrayBuffer for a SQLite BLOB. */
export const toBlob = (q: Int8Array): ArrayBuffer => q.buffer.slice(q.byteOffset, q.byteOffset + q.byteLength) as ArrayBuffer;
