// Headless Chrome against the app's own Vite server, for the coach scripts. Never opens a real
// camera: Chrome runs with its fake device, and `getUserMedia` is replaced before any page script.
import { chromium, type Browser, type Page } from "playwright-core";
import path from "node:path";
import { createServer, type Plugin, type ViteDevServer } from "vite";

export const root = path.resolve(import.meta.dirname, "../..");

/** The coach scripts click German labels, so their server makes German the default language. */
const germanByDefault: Plugin = {
  name: "german-by-default",
  enforce: "pre",
  load: (id) =>
    id.split("?")[0]!.endsWith("/src/lib/i18n/defaultLanguage.ts")
      ? 'export const DEFAULT_LANGUAGE = "de";'
      : null,
};

export async function openApp(port: number, plugins: Plugin[] = []) {
  const server: ViteDevServer = await createServer({
    root,
    configFile: path.join(root, "vite.config.ts"),
    plugins: [germanByDefault, ...plugins],
    server: { port, strictPort: true, host: "localhost", hmr: false },
    logLevel: "warn",
  });
  await server.listen();
  const browser: Browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--use-angle=metal",
      "--enable-gpu",
      "--autoplay-policy=no-user-gesture-required",
      // Silent, and the music runs without a sound device (closed lid) as well.
      "--mute-audio",
    ],
  });
  return {
    url: `http://localhost:${port}`,
    browser,
    async close() {
      await browser.close();
      await server.close();
    },
  };
}

/** Errors and warnings of the page, without the expected block of MediaPipe's telemetry. */
export function watchConsole(page: Page): string[] {
  const out: string[] = [];
  page.on("pageerror", (e) => out.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (["error", "warning"].includes(m.type()) && !m.text().includes("odml.pa.googleapis.com"))
      out.push(`${m.type()}: ${m.text()}`);
  });
  return out;
}

/** Id of a song of the library by its title, read from the menu. */
export async function songIdOf(page: Page, url: string, title: string): Promise<string> {
  await page.goto(url);
  await page.getByRole("button", { name: title }).first().click();
  const href = await page.locator('a[href^="/setup/"]').first().getAttribute("href");
  const id = href?.split("/").at(-1);
  if (!id) throw new Error(`no song "${title}"`);
  return id;
}
