/**
 * Language every new visitor sees, whatever the browser prefers. Its own module so that the unit
 * tests (src/test/setup.ts) and the coach scripts (scripts/coach/browser.ts), which look up German
 * labels, can swap it.
 */
export const DEFAULT_LANGUAGE: "de" | "en" = "en";
