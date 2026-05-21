// CLI test harness - prints the required test set:
// per case the original (naive) string, the compressed string, and the ratio.
// Also asserts the round-trip on every case and fails loudly if it breaks.

import { analyze, deserialize, sameMultiset } from "./codec.js";
import { buildCases } from "./cases.js";

function clip(s: string, max = 48): string {
  return s.length <= max ? s : s.slice(0, max - 1) + "…";
}

function pad(s: string, w: number): string {
  return s.length >= w ? s : s + " ".repeat(w - s.length);
}

function main(): void {
  const cases = buildCases();
  let allOk = true;

  console.log("compact integer-set serialization - test set\n");
  console.log(
    pad("case", 20) +
      pad("n", 6) +
      pad("naive", 8) +
      pad("packed", 8) +
      pad("ratio", 9) +
      pad("scheme", 8) +
      "rt",
  );
  console.log("-".repeat(70));

  for (const c of cases) {
    const a = analyze(c.values, "auto");
    const ok = sameMultiset(deserialize(a.compact), c.values);
    if (!ok) allOk = false;
    const flag = a.ratio < 2 ? " *" : "";
    console.log(
      pad(c.name, 20) +
        pad(String(c.values.length), 6) +
        pad(String(a.naiveLen), 8) +
        pad(String(a.compactLen), 8) +
        pad(a.ratio.toFixed(2) + "x" + flag, 9) +
        pad(a.scheme, 8) +
        (ok ? "ok" : "FAIL"),
    );
  }

  console.log("\nsamples:");
  for (const c of cases.slice(0, 3)) {
    const a = analyze(c.values, "auto");
    console.log(`  ${c.name}`);
    console.log(`    naive   ${clip(a.naive)}`);
    console.log(`    packed  ${clip(a.compact)}`);
  }

  console.log("\n* = ratio below the 2x target (expected at the small-n end).");
  if (!allOk) {
    console.error("\nROUND-TRIP FAILED on at least one case");
    process.exit(1);
  }
  console.log("round-trip ok on every case.");
}

main();
