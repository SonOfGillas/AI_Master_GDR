// int8 quantization with one scale per vector, and cosine top-k scan.

export const DIMS = 1024;

export function quantize(vec: ArrayLike<number>): { q: Int8Array; scale: number } {
  let max = 0;
  for (let i = 0; i < vec.length; i++) max = Math.max(max, Math.abs(vec[i]));
  const scale = max === 0 ? 1 : max / 127;
  const q = new Int8Array(vec.length);
  for (let i = 0; i < vec.length; i++) q[i] = Math.round(vec[i] / scale);
  return { q, scale };
}

export function randomUnitVector(rnd: () => number, dims = DIMS): Float32Array {
  const v = new Float32Array(dims);
  let norm = 0;
  for (let i = 0; i < dims; i++) {
    // Box-Muller: gaussian components give uniformly distributed directions.
    const g = Math.sqrt(-2 * Math.log(rnd() || 1e-12)) * Math.cos(2 * Math.PI * rnd());
    v[i] = g;
    norm += g * g;
  }
  norm = Math.sqrt(norm);
  for (let i = 0; i < dims; i++) v[i] /= norm;
  return v;
}

/** Cosine similarity between two int8 vectors. The scales cancel out. */
export function cosineInt8(a: Int8Array, b: Int8Array): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb);
}

/** Keeps the k best (id, score) pairs without sorting the whole set. */
export class TopK {
  items: { id: number; score: number }[] = [];
  constructor(private k: number) {}
  push(id: number, score: number): void {
    if (this.items.length < this.k) {
      this.items.push({ id, score });
      this.items.sort((x, y) => y.score - x.score);
    } else if (score > this.items[this.k - 1].score) {
      this.items[this.k - 1] = { id, score };
      this.items.sort((x, y) => y.score - x.score);
    }
  }
}
