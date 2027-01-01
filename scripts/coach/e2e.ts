// The whole way in a real browser: import a dance video -> practise with "camera" -> dance the
// song -> result -> replay. The camera is the same video, flipped like a player who mirrors the
// dancer and kept in step with the music; a second video can play a wrong dancer.
// Run: DANCEBEAT_TRACKER_DIR=… bun scripts/coach/e2e.ts out-dir [dance-clip] [player-clip]
import { createReadStream, mkdirSync, statSync } from "node:fs";
import path from "node:path";
import type { Page } from "playwright-core";
import type { Plugin } from "vite";

import { bpmOf } from "../tracker/runs.ts";
import { openApp, watchConsole } from "./browser.ts";

const [out = "eval-results/coach", dance = "gLO_sBM_c01_d13_mLO0_ch01", player = dance] =
  process.argv.slice(2);
const dir = process.env["DANCEBEAT_TRACKER_DIR"];
if (!dir) throw new Error("DANCEBEAT_TRACKER_DIR is missing");
const file = (clip: string) => path.join(dir, "data/video", `${clip}.mp4`);
mkdirSync(out, { recursive: true });

const serve: Plugin = {
  name: "player-video",
  configureServer(server) {
    server.middlewares.use("/__player.mp4", (_req, res) => {
      res.setHeader("Content-Type", "video/mp4");
      res.setHeader("Content-Length", statSync(file(player)).size);
      createReadStream(file(player)).pipe(res);
    });
  },
};

/** Runs in the page before any script: the camera is a canvas showing the player's video. */
function fakeCamera() {
  let music: HTMLMediaElement | null = null;
  let cam: HTMLVideoElement | null = null;
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
    // The music element: has a blob source, and is neither the camera nor a camera preview.
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    if (this !== cam && !this.srcObject && this.src && !this.loop) music = this;
    (window as unknown as { music: unknown }).music = music;
    return play.call(this);
  };
  // One camera for the whole visit: the app opens it per screen (twice under StrictMode).
  let canvas: Promise<HTMLCanvasElement> | null = null;
  const start = async () => {
    const video = document.createElement("video");
    cam = video;
    video.muted = true;
    video.src = URL.createObjectURL(await (await fetch("/__player.mp4")).blob());
    await new Promise((r) => video.addEventListener("loadeddata", r, { once: true }));
    const c = document.createElement("canvas");
    c.width = 720;
    c.height = 540;
    const g = c.getContext("2d")!;
    const draw = () => {
      requestAnimationFrame(draw);
      const target = music ? music.currentTime : 0;
      if (Math.abs(video.currentTime - target) > 0.06 && !video.seeking && target < video.duration)
        video.currentTime = target;
      if (music) video.playbackRate = music.playbackRate;
      const on = music && !music.paused;
      if (on && video.paused) void play.call(video);
      if (!on && !video.paused) video.pause();
      g.setTransform(-1, 0, 0, 1, 720, 0);
      // Cropped, so the dancer is as large as a player should be.
      g.drawImage(video, 480, 290, 960, 720, 0, 0, 720, 540);
    };
    draw();
    return c;
  };
  // Frames are written one by one: `captureStream()` stays silent when a screen opens the camera
  // twice in a row.
  navigator.mediaDevices.getUserMedia = async () => {
    const c = await (canvas ??= start());
    const Generator = (
      window as unknown as {
        MediaStreamTrackGenerator: new (o: { kind: "video" }) => MediaStreamTrack & {
          writable: WritableStream<VideoFrame>;
        };
      }
    ).MediaStreamTrackGenerator;
    const track = new Generator({ kind: "video" });
    const writer = track.writable.getWriter();
    const timer = setInterval(() => {
      if (track.readyState === "ended") return clearInterval(timer);
      const frame = new VideoFrame(c, { timestamp: performance.now() * 1000 });
      writer.write(frame).catch(() => clearInterval(timer));
    }, 1000 / 30);
    return new MediaStream([track]);
  };
}

const app = await openApp(5209, [serve]);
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
  log("menu:", await p.locator(".lcd-ticker").first().getAttribute("data-text"));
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
