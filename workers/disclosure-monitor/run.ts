/** CLI entry: `npm run worker:monitor` (schedule with cron, systemd timers, or a container scheduler). */
import { FileStore, runDisclosureMonitor } from "./monitor";
import { seedWorkspace } from "@/lib/store/seed";

const store = new FileStore(undefined, seedWorkspace);
runDisclosureMonitor(store, { holder: `cli-${process.pid}` })
  .then((r) => {
    console.log(JSON.stringify({ status: r.sync.status, newFilings: r.newFilings, alertsCreated: r.sync.alertsCreated, details: r.sync.details.slice(0, 20) }, null, 2));
    process.exit(r.sync.status === "failed" ? 1 : 0);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
