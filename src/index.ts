import { startStatusServer } from "./status/server";
import { startScheduler } from "./control/scheduler";
import { log } from "./util/log";

startStatusServer();
startScheduler();

log("[index] job-listing-pipeline started");
