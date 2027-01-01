// The whole way in a real browser: import a dance video -> practise with "camera" -> dance the
// song -> result -> replay. The camera is the same video, flipped like a player who mirrors the
// dancer and kept in step with the music; a second video can play a wrong dancer.
// Run: DANCEBEAT_TRACKER_DIR=… bun scripts/coach/e2e.ts out-dir [dance-clip] [player-clip]
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { Page } from "playwright-core";

import { bpmOf } from "../tracker/runs.ts";
import { openApp, watchConsole } from "./browser.ts";
import { fakeCamera, serveClip } from "./fakeCamera.ts";

const [out = "eval-results/coach", dance = "gLO_sBM_c01_d13_mLO0_ch01", player = dance] =
  process.argv.slice(2);
const dir = process.env["DANCEBEAT_TRACKER_DIR"];
if (!dir) throw new Error("DANCEBEAT_TRACKER_DIR is missing");
const file = (clip: string) => path.join(dir, "data/video", `${clip}.mp4`);
mkdirSync(out, { recursive: true });

const app = await openApp(5209, [serveClip(file(player))]);
const t0 = performance.now();
const log = (...a: unknown[]) =>
  console.log(`${((performance.now() - t0) / 1000).toFixed(1)}s`, ...a);
let page: Page | undefined;
let problems: string[] = [];
try {
  const context = await app.browser.newContext({ viewport: { width: 390, height: 844 } });
  page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const p = page;
  problems = watchConsole(p);
  const shot = (name: string) => p.screenshot({ path: path.join(out, `${name}.png`) });
  // The screens with the coach in every size the design is checked in.
  const shotSizes = async (name: string) => {
    for (const [suffix, width, height] of [
      ["", 390, 844],
      ["-tall", 402, 715],
      ["-landscape", 844, 390],
      ["-desktop", 1440, 900],
    ] as const) {
      await p.setViewportSize({ width, height });
      await p.waitForTimeout(700);
      await shot(`${name}${suffix}`);
    }
    await p.setViewportSize({ width: 390, height: 844 });
  };
  await p.addInitScript(fakeCamera);
  await p.goto(app.url);

  await p.getByRole("button", { name: "Song hinzufügen" }).click();
  await p.getByRole("radio", { name: "Aus Video" }).click();
  await p.getByLabel("Tanzvideo", { exact: true }).setInputFiles(file(dance));
  await p.getByLabel("Titel").fill("Mein Video");
  await p.getByLabel("BPM", { exact: true }).fill(String(bpmOf(dance)));
  await p.getByRole("button", { name: "Video analysieren" }).click();
  await p.getByText(/Moves, davon/).waitFor({ timeout: 90_000 });
  log("analysed:", await p.getByText(/Moves, davon/).innerText());
  await p.getByRole("button", { name: "Hinzufügen", exact: true }).click();
  await p.getByRole("button", { name: "Mein Video" }).first().click();

  await p.getByRole("link", { name: "Üben" }).click();
  await p.locator('[data-coach="3d"]').waitFor();
  await p.getByRole("button", { name: /^Teil/ }).first().waitFor();
  log("sections:", await p.getByRole("button", { name: /^Teil/ }).count());
  await p.getByRole("button", { name: /Kamera/ }).click();
  await p.getByTestId("pass-result").waitFor({ timeout: 40_000 });
  log("practice pass:", await p.getByTestId("pass-result").innerText());
  await shot("practice");
  await p.getByRole("button", { name: /^0,5/ }).click();
  log(
    "rate:",
    await p.evaluate(async () => {
      const el = (window as unknown as { music: HTMLMediaElement }).music;
      // The speed key starts the section again: measure once the music runs from there.
      await new Promise((r) => setTimeout(r, 700));
      const [a, t] = [el.currentTime, performance.now()];
      await new Promise((r) => setTimeout(r, 2000));
      return `${el.playbackRate}, measured ${(((el.currentTime - a) * 1000) / (performance.now() - t)).toFixed(2)}`;
    }),
  );
  await p.getByRole("button", { name: "Von hinten" }).click();
  await p.waitForTimeout(2500);
  await shot("practice-behind");

  await p.getByRole("link", { name: "Jetzt ganz tanzen" }).click();
  await p.waitForTimeout(800);
  log("setup buttons:", await p.getByRole("button").allInnerTexts());
  await p.getByRole("button", { name: /Kamera (starten|einschalten|aktivieren)/ }).click();
  await p.waitForURL(/\/play\//, { timeout: 15_000 }).catch(async () => {
    log("setup waits:", await p.getByRole("button").allInnerTexts());
    // A dancer who stands too far away for the setup check: straight to the game.
    await p.goto(p.url().replace("/setup/", "/play/"));
  });
  log("playing");
  await p.waitForTimeout(6500);
  await shotSizes("game");
  await p.waitForURL(/\/result\//, { timeout: 25_000 });
  await p.waitForTimeout(2500);
  await shot("result");
  log("result:", (await p.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 200));
  await p.getByRole("link", { name: "Replay ansehen" }).click();
  await p.locator('[data-coach="3d"]').waitFor();
  await p.waitForTimeout(4500);
  await shotSizes("replay");
  log("replay:", (await p.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 260));
  await p.goto(app.url);
  await p.getByRole("button", { name: "Mein Video" }).first().click();
  await p.waitForTimeout(1500);
  log("menu:", await p.getByRole("region", { name: "Ausgewählter Song" }).innerText());
  log(
    "console:",
    [...new Set(problems)].filter((m) => !m.startsWith("warning: W0")),
  );
} catch (e) {
  await page?.screenshot({ path: path.join(out, "failed.png") });
  log("FAILED at", page?.url(), String(e).slice(0, 600));
  log("console:", [...new Set(problems)].slice(0, 12));
  log(
    "videos:",
    await page?.evaluate(() =>
      [...document.querySelectorAll("video")].map((v) => ({
        ready: v.readyState,
        paused: v.paused,
        size: [v.videoWidth, v.clientWidth],
        tracks: (v.srcObject as MediaStream | null)?.getTracks().map((t) => t.readyState),
      })),
    ),
  );
  process.exitCode = 1;
} finally {
  await app.close();
}
