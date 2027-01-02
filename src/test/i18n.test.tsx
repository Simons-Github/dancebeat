import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { de } from "@/lib/i18n/de";
import { en } from "@/lib/i18n/en";
import { getLanguage, localeOf, normalizeLanguage, t, tn, useT } from "@/lib/i18n";
import { getSettings, resetSettingsCacheForTests, saveSettings } from "@/lib/settings";

// Undo the German default of setup.ts: these tests check what a new visitor sees. setup.ts has
// already loaded the settings with it, so the modules are loaded afresh.
vi.unmock("@/lib/i18n/defaultLanguage");
vi.hoisted(() => vi.resetModules());

afterEach(() => {
  cleanup();
  localStorage.clear();
  resetSettingsCacheForTests();
});

function Probe() {
  const tr = useT();
  return <p>{tr("common.cancel")}</p>;
}

describe("i18n", () => {
  it("is English for new visitors and for unknown languages", () => {
    expect(getLanguage()).toBe("en");
    localStorage.setItem("dancebeat.settings", JSON.stringify({ uiLanguage: "xx" }));
    expect(getSettings().uiLanguage).toBe("en");
    expect(normalizeLanguage("xx")).toBe("en");
    expect(getLanguage()).toBe("en");
    expect(localeOf()).toBe("en-US");
  });

  it("remembers German across visits", () => {
    saveSettings({ uiLanguage: "de" });
    resetSettingsCacheForTests();
    expect(getLanguage()).toBe("de");
    expect(localeOf()).toBe("de-DE");
  });

  it("ignores the German default that older versions stored with every save", () => {
    localStorage.setItem("dancebeat.settings", JSON.stringify({ language: "de", volume: 0.3 }));
    expect(getSettings()).toMatchObject({ uiLanguage: "en", volume: 0.3 });
  });

  it("English has exactly the keys of German", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(de).sort());
    for (const k of Object.keys(en) as (keyof typeof en)[]) expect(en[k]).not.toBe("");
  });

  it("interpolates {name} and picks plural forms", () => {
    const key = Object.keys(de)
      .find((k) => k.endsWith("_one"))!
      .replace(/_one$/, "");
    expect(tn(key as Parameters<typeof tn>[0], 1)).toContain("1");
    expect(tn(key as Parameters<typeof tn>[0], 3)).toContain("3");
    const withVar = Object.entries(en).find(([, v]) => v.includes("{"));
    if (withVar) {
      const name = /\{(\w+)\}/.exec(withVar[1])![1]!;
      expect(t(withVar[0] as keyof typeof en, { [name]: "ZZ" })).toContain("ZZ");
    }
  });

  it("re-renders a component in German after switching", () => {
    render(<Probe />);
    expect(screen.getByText("Cancel")).toBeInTheDocument();
    act(() => saveSettings({ uiLanguage: "de" }));
    expect(screen.getByText("Abbrechen")).toBeInTheDocument();
  });
});
