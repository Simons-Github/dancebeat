// Contact sheets of the prototype in headless Chrome.
// Run: bun prototypes/skulptur/check.ts <outDir> [port]  (the dev server must be running)
import { chromium } from "playwright-core";

const [out = ".", port = "5240"] = process.argv.slice(2);
const sizes = { phone: [390, 844], land: [844, 390], desk: [1280, 800] } as const;
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--use-angle=metal", "--enable-gpu"],
});
type Proto = {
  hold(): void;
  step(dt: number): void;
  choose(i: number): Promise<void>;
  mode(m: string, player?: string): void;
  time(ms: number | null): void;
  cost(frames: number): number;
};
await Promise.all(
  Object.entries(sizes).map(async ([name, [width, height]]) => {
    const page = await browser.newPage({ viewport: { width, height } });
    page.on("console", (m) => {
      if (["error", "warning"].includes(m.type())) console.log(name, m.type(), m.text());
    });
    page.on("pageerror", (e) => console.log(name, "pageerror", e.message));
    await page.goto(`http://localhost:${port}/`);
    await page.waitForFunction(() => "proto" in window);
    await page.evaluate(() => (window as unknown as { proto: Proto }).proto.hold());
    const run = (code: string) => page.evaluate(`(async()=>{const p=window.proto;${code}})()`);
    const shots: Record<string, string> = {
      "home-0.3": "for(let i=0;i<18;i++)p.step(1/60)",
      "home-0.8": "for(let i=0;i<30;i++)p.step(1/60)",
      "home-3": "for(let i=0;i<132;i++)p.step(1/60)",
      "home-9": "for(let i=0;i<360;i++)p.step(1/60)",
      "song2-0.4": "await p.choose(1);for(let i=0;i<24;i++)p.step(1/60)",
      "song2-3": "for(let i=0;i<160;i++)p.step(1/60)",
      song3: "await p.choose(2);for(let i=0;i<200;i++)p.step(1/60)",
      song4: "await p.choose(3);for(let i=0;i<200;i++)p.step(1/60)",
      "practice-5":
        "await p.choose(0);p.mode('practice');for(let i=0;i<300;i++){p.time(i*1000/60);p.step(1/60)}",
      "dance-2": "p.mode('dance','shaky');for(let i=0;i<120;i++){p.time(i*1000/60);p.step(1/60)}",
      "dance-8": "for(let i=120;i<480;i++){p.time(i*1000/60);p.step(1/60)}",
      "dance-14": "for(let i=480;i<840;i++){p.time(i*1000/60);p.step(1/60)}",
      "dance-20": "for(let i=840;i<1200;i++){p.time(i*1000/60);p.step(1/60)}",
      "result-0.5":
        "for(let i=1200;i<1502;i++){p.time(i*1000/60);p.step(1/60)};for(let i=0;i<30;i++)p.step(1/60)",
      "result-1.2": "for(let i=0;i<42;i++)p.step(1/60)",
      "result-4": "for(let i=0;i<170;i++)p.step(1/60)",
    };
    for (const [shot, code] of Object.entries(shots)) {
      await run(code);
      // DOM fades run on real time.
      await page.waitForTimeout(450);
      await run("p.step(0)");
      await page.screenshot({ path: `${out}/${name}-${shot}.png` });
    }
    await page.close();
  }),
);
await browser.close();
