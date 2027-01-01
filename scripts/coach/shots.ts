// Screenshots of app screens in several sizes (run: `bun scripts/coach/shots.ts out-dir name=path …`).
// A path may carry clicks: `menu=/>button:Play`. No camera is ever opened (fake device flags).
// COACH_FALLBACK=1 blocks the model file: the pictures then show the figure generated in code.
import { mkdirSync } from "node:fs";
import path from "node:path";

import { openApp, songIdOf, watchConsole } from "./browser.ts";

const SIZES = { p: [390, 844], s: [402, 715], l: [844, 390], d: [1440, 900] } as const;
const [out = "eval-results/coach", ...targets] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const app = await openApp(5208);
try {
  // Warm up Vite's transforms once, so the parallel pages do not reload.
  const warm = await app.browser.newPage();
  const warmId = await songIdOf(warm, app.url, "Lemonade Skies");
  for (const route of ["practice", "play"]) {
    await warm.goto(`${app.url}/${route}/${warmId}`);
    await warm.waitForTimeout(2500);
  }
  await warm.close();
  await Promise.all(
    targets.flatMap((target) => {
      const at = target.indexOf("=");
      const name = target.slice(0, at);
      const [url = "/", wait = "3500"] = target.slice(at + 1).split("@");
      return Object.entries(SIZES).map(async ([key, [width, height]]) => {
        const context = await app.browser.newContext({
          viewport: { width, height },
          serviceWorkers: "block",
        });
        const page = await context.newPage();
        if (process.env["COACH_FALLBACK"])
          await page.route("**/coach/coach.glb", (route) => route.abort());
        const problems = watchConsole(page);
        // `{Lemonade Skies}` stands for that song's id.
        const title = /\{(.+?)\}/.exec(url)?.[1];
        const id = title ? await songIdOf(page, app.url, title) : "";
        await page.goto(app.url + url.replace(/\{.+?\}/, id));
        await page.waitForTimeout(Number(wait));
        await page.screenshot({ path: path.join(out, `${name}-${key}.png`) });
        const scroll = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        const coach = await page
          .locator("[data-coach]")
          .first()
          .getAttribute("data-coach", { timeout: 500 })
          .catch(() => "none");
        console.log(name, key, `coach=${coach} overflow=${scroll}`, ...new Set(problems));
        await context.close();
      });
    }),
  );
} finally {
  await app.close();
}
