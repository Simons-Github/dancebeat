// The coach without WebGL, after a lost WebGL context, and with a blocked model or worker.
// Run: bun scripts/coach/fallback.ts
import { openApp, songIdOf, watchConsole } from "./browser.ts";

const app = await openApp(5213);
let failed = false;
const check = (name: string, ok: boolean, detail: unknown) => {
  failed ||= !ok;
  console.log(ok ? "ok  " : "FAIL", name, detail);
};
const open = async (setup?: () => void, blocked?: string) => {
  const page = await app.browser.newPage({
    viewport: { width: 390, height: 844 },
    serviceWorkers: "block",
  });
  if (blocked) await page.route(blocked, (route) => route.abort());
  const problems = watchConsole(page);
  if (setup) await page.addInitScript(setup);
  const id = await songIdOf(page, app.url, "Lemonade Skies");
  await page.goto(`${app.url}/practice/${id}`);
  return { page, problems };
};
try {
  {
    const { page, problems } = await open(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string) {
        return type.startsWith("webgl") ? null : get.call(this, type);
      } as typeof get;
    });
    await page.locator('[data-coach="2d"]').waitFor();
    check(
      "no WebGL: 2D coach",
      true,
      problems.filter((p) => p.startsWith("pageerror")),
    );
  }
  {
    const { page } = await open();
    const coach = page.locator('[data-coach="3d"]');
    await coach.waitFor();
    await coach.evaluate((c) =>
      c
        .querySelector("canvas")!
        .getContext("webgl2")!
        .getExtension("WEBGL_lose_context")!
        .loseContext(),
    );
    // The chrome scene gives way to the plain coach, which opens a context of its own.
    await page.locator('canvas[data-coach="3d"], canvas[data-coach="2d"]').waitFor();
    check("lost context: plain coach", true, "");
  }
  {
    const { page } = await open(undefined, "**/coach/coach.glb");
    const coach = page.locator('[data-coach="3d"][data-figure="code"]');
    await coach.waitFor();
    check("model blocked: figure generated in code", true, "");
  }
  {
    const { page } = await open();
    await page.locator('[data-coach="3d"][data-figure="model"]').waitFor();
    check("model loaded", true, "");
  }
  {
    const { page } = await open(() => {
      window.Worker = class {
        constructor() {
          throw new Error("blocked");
        }
      } as unknown as typeof Worker;
    }, "**/coach/coach.glb");
    await page.locator('[data-coach="3d"][data-figure="code"]').waitFor();
    check("no worker, no model: 3D coach built on the main thread", true, "");
  }
} catch (e) {
  check("run", false, String(e).slice(0, 400));
} finally {
  await app.close();
}
process.exitCode = failed ? 1 : 0;
