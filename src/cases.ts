// Required test cases from the brief, plus a seeded RNG so the "random"
// numbers are the same every run (reproducible ratios in the table).

// mulberry32 - tiny deterministic PRNG, good enough for test fixtures
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomSet(n: number, lo: number, hi: number, seed: number): number[] {
  const next = rng(seed);
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(lo + Math.floor(next() * (hi - lo + 1)));
  return out;
}

export interface Case {
  name: string;
  values: number[];
  note?: string;
}

export function buildCases(): Case[] {
  return [
    { name: "trivial short", values: [1, 2, 3, 4, 5], note: "sub-2x lives here" },
    { name: "random 50", values: randomSet(50, 1, 300, 11) },
    { name: "random 100", values: randomSet(100, 1, 300, 22) },
    { name: "random 500", values: randomSet(500, 1, 300, 33) },
    { name: "random 1000", values: randomSet(1000, 1, 300, 44) },
    { name: "all 1-digit", values: randomSet(300, 1, 9, 55) },
    { name: "all 2-digit", values: randomSet(300, 10, 99, 66) },
    { name: "all 3-digit", values: randomSet(300, 100, 300, 77) },
    {
      name: "each value x3 (900)",
      values: Array.from({ length: 300 }, (_, i) => i + 1).flatMap((v) => [v, v, v]),
    },
  ];
}

export { randomSet };
