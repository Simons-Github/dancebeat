// Runs MediaPipe over video files in headless Chrome, without a camera (run:
// `bun scripts/tracker/run.ts jobs.json --out=dir`). jobs.json is a list of `Job` (jobs.ts). Starts
// the app's Vite dev server, opens scripts/tracker/harness and writes one `<name>.track.json` per
// job to --out. Jobs whose output exists are skipped. $CHROME overrides the browser binary.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

import { createServer, type Plugin } from "vite";

import type { Job, JobResult } from "./jobs.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { out: { type: "string" }, port: { type: "string" } },
});
if (!positionals[0] || !values.out) {
  console.error("Usage: bun scripts/tracker/run.ts jobs.json --out=dir");
  process.exit(1);
}
const root = path.resolve(import.meta.dirname, "../..");
const out = path.resolve(values.out);
mkdirSync(out, { recursive: true });
const output = (name: string) => path.join(out, `${name}.track.json`);
const jobs = (JSON.parse(readFileSync(positionals[0], "utf8")) as Job[]).filter(
  (j) => !existsSync(output(j.name)),
);
if (!jobs.length) {
  console.log("Nothing to do.");
  process.exit(0);
}

let failed = 0;
let finish: () => void = () => {};
const finished = new Promise<void>((resolve) => (finish = resolve));
let lastMessage = Date.now();

const bench: Plugin = {
  name: "dancebeat:tracker-bench",
  configureServer(server) {
    server.middlewares.use("/bench", (req, res) => {
      lastMessage = Date.now();
      const url = req.url ?? "";
      const video = /^\/video\/(\d+)$/.exec(url);
      if (url === "/jobs") {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(jobs));
      } else if (video && jobs[Number(video[1])]) {
        res.setHeader("content-type", "video/mp4");
        res.end(readFileSync(jobs[Number(video[1])]!.video));
      } else if (req.method === "POST") {
        const chunks: Buffer[] = [];
        req.on("data", (c: Buffer) => chunks.push(c));
        req.on("end", () => {
          const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          if (url === "/result") {
            const result = body as JobResult;
            if (!jobs.some((j) => j.name === result.name)) failed++;
            else {
              writeFileSync(output(result.name), JSON.stringify(result));
              console.log(`${result.name}: ${result.track.samples.length} samples`);
            }
          } else if (url === "/error") {
            failed++;
            console.error(`${body.name}: ${body.message}`);
          } else if (url === "/done") finish();
          res.end("ok");
        });
      } else {
        res.statusCode = 404;
        res.end();
      }
    });
  },
};

const server = await createServer({
  root,
  configFile: path.join(root, "vite.config.ts"),
  plugins: [bench],
  server: { port: Number(values.port ?? 5199), strictPort: true, host: "localhost", hmr: false },
  logLevel: "warn",
});
await server.listen();

const profile = mkdtempSync(path.join(tmpdir(), "dancebeat-bench-"));
const chrome = spawn(
  process.env["CHROME"] ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  [
    "--headless=new",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--enable-gpu",
    "--use-angle=metal",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    `http://localhost:${server.config.server.port}/scripts/tracker/harness/index.html`,
  ],
  { stdio: "ignore" },
);
chrome.on("exit", () => finish());
// A page that stops talking is stuck; one video takes far less than this.
const watchdog = setInterval(() => {
  if (Date.now() - lastMessage > 10 * 60_000) finish();
}, 5000);

await finished;
clearInterval(watchdog);
chrome.removeAllListeners("exit");
const closed = new Promise((resolve) => chrome.once("exit", resolve));
if (chrome.exitCode === null) {
  chrome.kill();
  await closed;
}
await server.close();
rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
const missing = jobs.filter((j) => !existsSync(output(j.name))).length;
console.log(`${jobs.length - missing}/${jobs.length} done`);
process.exit(missing || failed ? 1 : 0);
