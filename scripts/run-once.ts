import { runCycle } from "../src/orchestrator";

async function main() {
  const results = await runCycle();

  console.log("\n=== Run summary ===");
  for (const r of results) {
    const via = r.triggeredBy ? ` (via ${r.triggeredBy})` : "";
    console.log(
      `${r.source.padEnd(12)} status=${r.status.padEnd(14)} ingested=${String(r.ingested).padEnd(4)} flagged=${r.flagged}${via}`
    );
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("run-once failed:", err);
    process.exit(1);
  });
