// Does the coach stay 3D through every switch, and are WebGL contexts given back?
// Run: bun scripts/coach/switch.ts
import { openApp, songIdOf, watchConsole } from "./browser.ts";

const ROUNDS = 20;
const app = await openApp(5214);
let failed = false;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  failed ||= !ok;
  console.log(ok ? "ok  " : "FAIL", name, detail);
};
try {
  const page = await app.browser.newPage({ viewport: { width: 390, height: 844 } });
  const problems = watchConsole(page);
  page.setDefaultTimeout(15_000);
  /** 3D, still there after a moment, and with something drawn on it. */
  const stays3d = async (name: string) => {
    try {
      await page.locator('[data-coach="3d"]').first().waitFor({ timeout: 10_000 });
      await page.waitForTimeout(300);
      const state = await page
        .locator("[data-coach]")
        .evaluateAll((all) =>
          all.map((c) => [
            c.getAttribute("data-coach"),
            (c.matches("canvas") ? (c as HTMLCanvasElement) : c.querySelector("canvas"))
              ?.getContext("webgl2")
              ?.isContextLost(),
          ]),
        );
      check(name, state.length > 0 && state.every(([s, lost]) => s === "3d" && lost === false));
    } catch {
      const state = await page
        .locator("[data-coach]")
        .evaluateAll((all) => all.map((c) => c.getAttribute("data-coach")));
      check(name, false, state);
    }
  };
  const id = await songIdOf(page, app.url, "Lemonade Skies");
  for (const title of ["Gold in My Pocket", "Gold on the Glass", "Rise Until the Morning"]) {
    await page
      .getByRole("button", { name: new RegExp(title, "i") })
      .first()
      .click();
    await stays3d(`menu: ${title}`);
  }
  await page.getByRole("button", { name: "Lemonade Skies" }).first().click();

  await page.getByRole("link", { name: "\u00dcben" }).click();
  await stays3d("practice");
  for (const name of [/^Von hinten/, /^Spiegel/, /^Teil 3/, /^0,5/, /^1\u00d7/]) {
    await page.getByRole("button", { name }).first().click();
    await stays3d(`practice: ${name.source}`);
  }

  for (let i = 0; i < ROUNDS; i++) {
    await page.goBack();
    await page.locator('[data-coach="3d"]').first().waitFor({ timeout: 10_000 });
    await page.getByRole("link", { name: "\u00dcben" }).click();
    await page.getByRole("button", { name: /^Teil 1,/ }).waitFor();
    await page.locator('[data-coach="3d"]').first().waitFor({ timeout: 10_000 });
  }
  await stays3d(`menu and practice, ${ROUNDS} times`);

  await page.goto(`${app.url}/play/${id}?sim=1`);
  await stays3d("game");
  for (const on of [false, true]) {
    await page.waitForTimeout(on ? 500 : 5000);
    await page.keyboard.press("Escape");
    await page.getByRole("switch", { name: "3D-B\u00fchne" }).click();
    await page.getByRole("button", { name: "Weiter" }).click();
    if (on) await stays3d("game: stage off and on");
    else check("game: stage off", (await page.locator("[data-coach]").count()) === 0);
  }
  check("console", problems.length === 0, problems.slice(0, 5));
} catch (e) {
  check("run", false, String(e).slice(0, 500));
} finally {
  await app.close();
}
process.exitCode = failed ? 1 : 0;
