// Pictures of the screens around the dance in the "Skulptur + Chrom" design, in three sizes.
// Run: bun scripts/coach/menu.ts out-dir [song title]
import { mkdirSync } from "node:fs";
import path from "node:path";

import { openApp, songIdOf, watchConsole } from "./browser.ts";

const [out = "eval-results/menu", title = "Gold in My Pocket"] = process.argv.slice(2);
const SIZES = { p: [390, 844], l: [844, 390], d: [1280, 800] } as const;
mkdirSync(out, { recursive: true });
const app = await openApp(5215);
try {
  const warm = await app.browser.newPage();
  const id = await songIdOf(warm, app.url, title);
  for (const at of ["", `practice/${id}`, `setup/${id}`, "settings"]) {
    await warm.goto(`${app.url}/${at}`);
    await warm.waitForTimeout(1500);
  }
  await warm.close();
  await Promise.all(
    Object.entries(SIZES).map(async ([key, [width, height]]) => {
      const context = await app.browser.newContext({ viewport: { width, height } });
      const page = await context.newPage();
      const problems = watchConsole(page);
      const shot = (name: string) =>
        page.screenshot({ path: path.join(out, `${key}-${name}.png`) });
      const own = await songIdOf(page, app.url, title);
      await page.goto(app.url);
      await page.locator('[data-coach="3d"]').waitFor({ timeout: 60_000 });
      await page.waitForTimeout(3500);
      await shot("home-1");
      await page.getByRole("button", { name: "Nächster Song" }).click();
      await page.waitForTimeout(600);
      await shot("home-2");
      await page.waitForTimeout(2500);
      await shot("home-3");
      await page.goto(`${app.url}/practice/${own}`);
      await page.locator('[data-coach="3d"]').waitFor({ timeout: 60_000 });
      await page.waitForTimeout(3500);
      await shot("practice");
      await page.goto(`${app.url}/setup/${own}`);
      await page.waitForTimeout(1500);
      await shot("setup");
      await page.goto(`${app.url}/settings`);
      await page.waitForTimeout(1500);
      await shot("settings");
      await page.goto(app.url);
      await page.getByRole("button", { name: "Song hinzufügen" }).click();
      await page.waitForTimeout(600);
      await shot("add");
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Song bearbeiten" }).click();
      await page.waitForTimeout(600);
      await shot("edit");
      await page.goto(`${app.url}/play/${own}?sim=1`);
      await page.getByTestId("phase").getByText("playing").waitFor({ state: "attached" });
      await page.waitForTimeout(2000);
      await page.getByRole("button", { name: "Pause" }).click();
      await page.waitForTimeout(600);
      await shot("pause");
      await page.getByLabel("3D", { exact: false }).first().click();
      await page.getByRole("button", { name: "Weiter" }).click();
      await page.waitForTimeout(5000);
      await shot("stage-off");
      // Devices without WebGL.
      await page.addInitScript(() => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, k: string) {
          return k.startsWith("webgl") ? null : (get.call(this, k) as never);
        } as typeof get;
      });
      await page.goto(app.url);
      await page.waitForTimeout(3000);
      await shot("no-webgl");
      console.log(key, "done", ...new Set(problems));
      await context.close();
    }),
  );
} finally {
  await app.close();
}
