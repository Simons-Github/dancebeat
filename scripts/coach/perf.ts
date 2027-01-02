// Frame rate of the game with the pose detection running, with and without the 3D stage, and how
// long the coach takes to appear. CPU throttling stands in for a phone (the GPU is not slowed).
// Run: PLAYER_CLIP=dance.mp4 bun scripts/coach/perf.ts [throttle …]
// Without a clip the fake camera shows no person, and the cost of following one is missing.
import { openApp, songIdOf } from "./browser.ts";
import { fakeCamera, serveClip } from "./fakeCamera.ts";

const clip = process.env["PLAYER_CLIP"];

const rates = process.argv.slice(2).map(Number);
const app = await openApp(5212, clip ? [serveClip(clip)] : []);
try {
  const warm = await app.browser.newPage();
  const warmId = await songIdOf(warm, app.url, "Lemonade Skies");
  await warm.goto(`${app.url}/play/${warmId}`);
  await warm.waitForTimeout(3000);
  await warm.close();
  // One after the other: parallel pages would share the GPU and falsify the numbers.
  for (const rate of rates.length ? rates : [1, 4])
    for (const stage of [true, false]) {
      const context = await app.browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        permissions: ["camera"],
      });
      const page = await context.newPage();
      if (clip) await page.addInitScript(fakeCamera);
      const id = await songIdOf(page, app.url, "Lemonade Skies");
      await page.evaluate(
        (s) => localStorage.setItem("dancebeat.settings", JSON.stringify({ stage: s })),
        stage,
      );
      const cdp = await context.newCDPSession(page);
      await cdp.send("Performance.enable");
      await cdp.send("Emulation.setCPUThrottlingRate", { rate });
      const t0 = Date.now();
      await page.goto(`${app.url}/play/${id}`);
      await page
        .locator(stage ? '[data-coach="3d"]' : "canvas")
        .first()
        .waitFor({ timeout: 60_000 });
      const shown = Date.now() - t0;
      await page.getByTestId("score").waitFor();
      // Only a running game with a running detection counts.
      await page
        .getByText("Kamera und Musik werden")
        .waitFor({ state: "detached", timeout: 60_000 });
      await page.waitForTimeout(11_000); // the first moves are over, the chrome band is long
      await page.evaluate(() => {
        const v = document.querySelector("video")!;
        const w = window as unknown as { detected: number };
        w.detected = 0;
        const tick = () => {
          w.detected++;
          v.requestVideoFrameCallback(tick);
        };
        v.requestVideoFrameCallback(tick);
      });
      const before = await cdp.send("Performance.getMetrics");
      const gaps = await page.evaluate(
        () =>
          new Promise<number[]>((done) => {
            const out: number[] = [];
            let last = performance.now();
            const end = last + 5000;
            const step = (now: number) => {
              out.push(now - last);
              last = now;
              if (now < end) requestAnimationFrame(step);
              else done(out.slice(1));
            };
            requestAnimationFrame(step);
          }),
      );
      const after = await cdp.send("Performance.getMetrics");
      const metric = (m: typeof after, name: string) =>
        m.metrics.find((x) => x.name === name)?.value ?? 0;
      const busy =
        (metric(after, "TaskDuration") - metric(before, "TaskDuration")) /
        (metric(after, "Timestamp") - metric(before, "Timestamp"));
      const camera = await page.evaluate(
        () => (window as unknown as { detected: number }).detected / 5,
      );
      const state = (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 60);
      gaps.sort((a, b) => a - b);
      const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      const at = (q: number) => (gaps[Math.floor(gaps.length * q)] ?? 0).toFixed(0);
      console.log(
        `cpu/${rate} stage=${stage}: ${(1000 / mean).toFixed(0)} fps, gap p50 ${at(0.5)} p95 ${at(0.95)} max ${at(0.999)} ms, shown after ${shown} ms, camera ${camera.toFixed(0)} fps, main thread ${(busy * 100).toFixed(0)} % busy | ${state}`,
      );
      await context.close();
    }
} finally {
  await app.close();
}
