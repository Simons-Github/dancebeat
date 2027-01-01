// Pictures of dance and result in the "Skulptur + Chrom" scene, in three sizes. A simulated player
// dances (?sim=1, no camera); the music is moved close to the end for the result.
// Run: bun scripts/coach/sculpture.ts out-dir [song title] [noise in degrees]
import { mkdirSync } from "node:fs";
import path from "node:path";

import { openApp, songIdOf, watchConsole } from "./browser.ts";

const [out = "eval-results/sculpture", title = "Gold in My Pocket", noise = "12"] =
  process.argv.slice(2);
const SIZES = { p: [390, 844], l: [844, 390], d: [1280, 800] } as const;
mkdirSync(out, { recursive: true });
const app = await openApp(5214);
try {
  const warm = await app.browser.newPage();
  await warm.goto(`${app.url}/play/${await songIdOf(warm, app.url, title)}?sim=1`);
  await warm.waitForTimeout(4000);
  await warm.close();
  await Promise.all(
    Object.entries(SIZES).map(async ([key, [width, height]]) => {
      const context = await app.browser.newContext({ viewport: { width, height } });
      const page = await context.newPage();
      const problems = watchConsole(page);
      const shot = (name: string) =>
        page.screenshot({ path: path.join(out, `${key}-${name}.png`) });
      await page.addInitScript(() => {
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
          if (this.src && !this.loop) Object.assign(window, { music: this });
          return play.call(this);
        };
      });
      const id = await songIdOf(page, app.url, title);
      await page.goto(`${app.url}/play/${id}?sim=1&noise=${noise}&miss=0.1`);
      await page.locator('[data-coach="3d"]').waitFor({ timeout: 60_000 });
      await shot("countdown");
      await page.getByTestId("phase").getByText("playing").waitFor({ state: "attached" });
      await page.waitForTimeout(14_000);
      await shot("dance-1");
      await page.waitForTimeout(6000);
      await shot("dance-2");
      await page.evaluate(() => {
        const { music } = window as unknown as { music: HTMLMediaElement };
        music.currentTime = Math.max(music.currentTime, music.duration - 12);
      });
      await page.waitForURL("**/result/**", { timeout: 60_000 });
      await page.waitForTimeout(700);
      await shot("result-1");
      await page.waitForTimeout(5000);
      await shot("result-2");
      console.log(key, "done", ...new Set(problems));
      await context.close();
    }),
  );
} finally {
  await app.close();
}
