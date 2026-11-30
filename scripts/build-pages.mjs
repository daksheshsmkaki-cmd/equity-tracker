/**
 * Static build for GitHub Pages: `npm run build:pages` → ./out
 * Server routes (app/api) cannot run on a static host, so they are moved aside for the build and restored afterwards.
 * SEC snapshots are copied into public/data/sec so the research terminal works without the API.
 */
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const api = path.join(root, "app/api");
const parked = path.join(root, ".api-parked");
const secOut = path.join(root, "public/data/sec");
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "/equity-tracker";

fs.mkdirSync(secOut, { recursive: true });
for (const f of fs.readdirSync(path.join(root, "fixtures/historical")).filter((f) => f.startsWith("sec_snapshot_")))
  fs.copyFileSync(path.join(root, "fixtures/historical", f), path.join(secOut, f));

if (fs.existsSync(api)) fs.renameSync(api, parked);
try {
  execSync("npx next build", {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, STATIC_EXPORT: "1", NEXT_PUBLIC_STATIC_SITE: "1", NEXT_PUBLIC_BASE_PATH: basePath, NEXT_TELEMETRY_DISABLED: "1" },
  });
  fs.writeFileSync(path.join(root, "out/.nojekyll"), "");
  console.log(`Static site written to ./out (base path ${basePath})`);
} finally {
  if (fs.existsSync(parked)) fs.renameSync(parked, api);
}
