import cron from "node-cron";
import { CONFIG } from "../config";
import { runCycle } from "../orchestrator";
import { log } from "../util/log";

let cycleInFlight = false;

async function runCycleSafely(trigger: string): Promise<void> {
  if (cycleInFlight) {
    log(`[scheduler] skipping ${trigger} run: previous cycle still in flight`);
    return;
  }
  cycleInFlight = true;
  try {
    await runCycle();
  } catch (err) {
    log(`[scheduler] ${trigger} run threw unexpectedly: ${(err as Error).message}`);
  } finally {
    cycleInFlight = false;
  }
}

/** Starts the cron-driven schedule and kicks off one run immediately on boot. */
export function startScheduler(): void {
  log(`[scheduler] starting, cron="${CONFIG.scheduleCron}"`);
  void runCycleSafely("startup");
  cron.schedule(CONFIG.scheduleCron, () => {
    void runCycleSafely("scheduled");
  });
}
