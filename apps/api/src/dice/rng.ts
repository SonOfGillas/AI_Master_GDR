// Random numbers for dice (plan 10.4): uniform by rejection sampling, injectable with a seed in tests.

export interface Rng {
  /** Uniform integer in [1, sides]. */
  die(sides: number): number;
}

/** Production RNG: crypto.getRandomValues with rejection sampling, so every face has the same chance. */
export const cryptoRng: Rng = {
  die(sides: number): number {
    if (!Number.isInteger(sides) || sides < 1 || sides > 2 ** 31) throw new Error(`invalid die d${sides}`);
    // Largest multiple of `sides` that fits in 32 bits: values above it would bias the low faces.
    const limit = Math.floor(0x1_0000_0000 / sides) * sides;
    const buf = new Uint32Array(1);
    for (;;) {
      crypto.getRandomValues(buf);
      if (buf[0]! < limit) return (buf[0]! % sides) + 1;
    }
  },
};

/** Deterministic RNG for tests (mulberry32). Same seed, same rolls. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 0x1_0000_0000;
  };
  return { die: (sides) => Math.floor(next() * sides) + 1 };
}

/** Replays fixed faces, for tests that need an exact roll. */
export function scriptedRng(faces: number[]): Rng {
  let i = 0;
  return {
    die(sides) {
      const f = faces[i++];
      if (f === undefined) throw new Error("scriptedRng: no more faces");
      if (f < 1 || f > sides) throw new Error(`scriptedRng: face ${f} not on a d${sides}`);
      return f;
    },
  };
}
