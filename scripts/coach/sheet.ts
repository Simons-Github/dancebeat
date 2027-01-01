// Contact sheets of the 3D coach as PNG (run: `bun scripts/coach/sheet.ts out-dir "query" …`).
import { mkdirSync } from "node:fs";
import path from "node:path";

import { openApp, watchConsole } from "./browser.ts";

const [out = "eval-results/coach", ...queries] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const app = await openApp(5207);
try {
  await Promise.all(
    (queries.length ? queries : [""]).map(async (query, i) => {
      const page = await app.browser.newPage({ viewport: { width: 1700, height: 1000 } });
      const problems = watchConsole(page);
      await page.goto(`${app.url}/scripts/coach/harness/index.html?${query}`);
      await page.waitForFunction(() => document.title.startsWith("ready"), null, {
        timeout: 60_000,
      });
      await page.locator("#sheet").screenshot({ path: path.join(out, `sheet-${i}.png`) });
      console.log(i, await page.title(), ...problems.slice(0, 5));
    }),
  );
} finally {
  await app.close();
}
