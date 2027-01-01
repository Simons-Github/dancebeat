// Plays the prototype with real clicks and real music, and measures the cost of a frame.
// Run: bun prototypes/skulptur/e2e.ts <outDir> <flow|dense|cost>  (the dev server must be running)
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";

const [out = ".", part = "flow"] = process.argv.slice(2);
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--use-angle=metal", "--enable-gpu", "--mute-audio"],
});
const phone = { width: 390, height: 844 };
async function open(options: Parameters<typeof browser.newContext>[0], search = "") {
  const context = await browser.newContext({ viewport: phone, ...options });
  const page = await context.newPage();
  page.on("console", (m) => {
    if (["error", "warning"].includes(m.type())) console.log(part, m.type(), m.text());
  });
  page.on("pageerror", (e) => console.log(part, "pageerror", e.message));
  await page.goto(`http://localhost:5240/${search}`);
  await page.waitForFunction(() => "proto" in window);
  return page;
}

if (part === "flow") {
  const page = await open({ deviceScaleFactor: 2, acceptDownloads: true });
  // Screen recording as single pictures with their times; ffmpeg joins them (film.txt).
  mkdirSync(`${out}/film`, { recursive: true });
  const times: number[] = [];
  const cdp = await page.context().newCDPSession(page);
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    writeFileSync(`${out}/film/${times.length}.jpg`, Buffer.from(data, "base64"));
    times.push(metadata.timestamp ?? 0);
    void cdp.send("Page.screencastFrameAck", { sessionId });
  });
  await cdp.send("Page.startScreencast", {
    format: "jpeg",
    quality: 88,
    maxWidth: 780,
    maxHeight: 1688,
  });
  const mode = () => page.evaluate(() => document.body.dataset["mode"]);
  await page.waitForTimeout(3500);
  await page.click("#next");
  await page.waitForTimeout(3000);
  await page.click("#prev");
  await page.waitForTimeout(1500);
  await page.click("#practice");
  await page.waitForTimeout(3000);
  await page.click("#tempo");
  await page.waitForTimeout(2000);
  console.log("practice:", await mode(), await page.textContent("#tempo"));
  await page.click("#toDance");
  await page.waitForFunction(() => document.body.dataset["mode"] === "dance");
  const t0 = Date.now();
  const danceAt = t0 / 1000;
  await page.waitForFunction(() => document.body.dataset["mode"] === "result", null, {
    timeout: 40_000,
  });
  console.log("danced for", Date.now() - t0, "ms:", await page.textContent("#summary"));
  await page.waitForTimeout(4500);
  await page.mouse.move(120, 350);
  await page.mouse.down();
  await page.mouse.move(300, 380, { steps: 25 });
  await page.mouse.up();
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#poster")]);
  await download.saveAs(`${out}/poster.png`);
  await page.waitForTimeout(1000);
  await page.click("#home");
  await page.waitForTimeout(1500);
  console.log("end:", await mode());
  await cdp.send("Page.stopScreencast");
  writeFileSync(
    `${out}/film.txt`,
    times
      .map((t, i) => `file film/${i}.jpg\nduration ${((times[i + 1] ?? t + 0.03) - t).toFixed(4)}`)
      .join("\n"),
  );
  console.log("frames", times.length, "dance starts at", (danceAt - times[0]!).toFixed(2));
  await page.context().close();
}

if (part === "dense")
  await Promise.all(
    [0, 1, 2, 3].map(async (song) => {
      const page = await open({ viewport: { width: 234, height: 506 } });
      await page.evaluate(
        `(async()=>{const p=window.proto;p.hold();await p.choose(${song});p.mode('dance','good')})()`,
      );
      for (let shot = 0; shot < 48; shot++) {
        await page.evaluate(
          `{const p=window.proto;for(let i=0;i<30;i++){p.time((${shot}*30+i)*1000/60);p.step(1/60)}}`,
        );
        await page.screenshot({
          path: `${out}/d${song}-${String(shot).padStart(2, "0")}.png`,
        });
      }
    }),
  );

if (part === "cost")
  // One after the other: parallel pages would share the GPU.
  for (const search of ["", "?low"]) {
    const page = await open({ deviceScaleFactor: 3 }, search);
    await page.evaluate("window.proto.hold()");
    for (const m of ["home", "dance", "result"]) {
      const ms = await page.evaluate(
        `{const p=window.proto;p.mode('${m}');p.time(12000);p.cost(60);p.cost(150)}`,
      );
      console.log(search || "voll", m, Number(ms).toFixed(1), "ms je Bild inkl. GPU");
    }
    await page.context().close();
  }
await browser.close();
