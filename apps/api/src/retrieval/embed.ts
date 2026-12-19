/** Embedding provider (16.3): Workers AI bge-m3 in dev/prod, a deterministic fake in tests. */
export interface Embedder {
  readonly model: string;
  embed(texts: string[]): Promise<number[][]>;
}

export const BGE_M3 = "@cf/baai/bge-m3";
const BATCH = 20;

export class WorkersAiEmbedder implements Embedder {
  readonly model = BGE_M3;
  constructor(private ai: Ai) {}

  async embed(texts: string[]): Promise<number[][]> {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += BATCH) {
      const result = (await this.ai.run(BGE_M3, { text: texts.slice(i, i + BATCH) })) as { data?: number[][] };
      if (!result.data || result.data.length !== Math.min(BATCH, texts.length - i)) {
        throw new Error("bge-m3: risposta inattesa");
      }
      out.push(...result.data);
    }
    return out;
  }
}

/**
 * Deterministic bag-of-words embedder for tests: texts sharing words get similar vectors.
 * Never used outside tests (EMBEDDINGS=fake).
 */
export class FakeEmbedder implements Embedder {
  readonly model = "fake-bow-64";
  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((t) => {
      const v = new Array<number>(64).fill(0);
      for (const w of t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
        let h = 2166136261;
        for (let i = 0; i < w.length; i++) h = Math.imul(h ^ w.charCodeAt(i), 16777619);
        v[(h >>> 0) % 64]! += 1;
      }
      const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
      return v.map((x) => x / n);
    });
  }
}
