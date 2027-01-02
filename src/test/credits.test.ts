import { describe, expect, it } from "vitest";

import { AIST_CREDITS, CREDITS, creditText, SHIPS_AIST, type Credit } from "@/data/credits";
import { DEMO_TITLES } from "@/data/demo";
import committed from "@/data/motion-pack.json";
import { AIST_VIDEO_PREFIX } from "@/lib/aist";
import { LANGUAGES, type Language } from "@/lib/i18n";
import { MotionPackSchema } from "@/lib/schema";

/** All lines and link targets in one language. */
const textOf = (credits: readonly Credit[], lang: Language) =>
  credits
    .flatMap((c) => [...c.lines.map((l) => creditText(l, lang)), ...c.links.map((l) => l.href)])
    .join("\n");

describe.each(LANGUAGES)("Credits (%s)", (lang) => {
  it("nennen AIST++ genau dann, wenn das ausgelieferte Motion-Paket AIST-Clips enthält", () => {
    const pack = MotionPackSchema.parse(committed);
    const hasAist = pack.clips.some((c) => c.source.startsWith(`video:${AIST_VIDEO_PREFIX}`));
    expect(SHIPS_AIST).toBe(hasAist);
    for (const c of AIST_CREDITS) expect(CREDITS.includes(c)).toBe(hasAist);
  });

  it("nennen jeden Demo-Song und Gemini als Musikquelle", () => {
    const text = textOf(CREDITS, lang);
    for (const t of DEMO_TITLES) expect(text).toContain(t);
    expect(text).toContain("Gemini");
  });

  it("verlinken nur per https und nennen CC BY 4.0 bei AIST++", () => {
    for (const c of [...CREDITS, ...AIST_CREDITS]) {
      for (const l of c.links) expect(new URL(l.href).protocol).toBe("https:");
    }
    const aist = textOf(AIST_CREDITS, lang);
    expect(aist).toContain("Google LLC");
    expect(aist).toContain("creativecommons.org/licenses/by/4.0");
    expect(aist).toContain("ISMIR 2019");
  });

  it("nennen die Lizenzen von DanceBeat, MediaPipe, Bricolage Grotesque und den npm-Paketen", () => {
    const text = textOf(CREDITS, lang);
    expect(text).toContain("Required Notice: Copyright 2026 Simon Berger");
    expect(text).toContain("polyformproject.org/licenses/noncommercial/1.0.0");
    expect(text).toContain("MediaPipe");
    expect(text).toContain("Apache License 2.0");
    expect(text).toContain("Copyright 2022 The Bricolage Grotesque Project Authors");
    expect(text).toContain("SIL Open Font License 1.1");
    expect(text).toContain("Copyright 2021 The Pixelify Sans Project Authors");
    expect(text).toContain(lang === "de" ? "„Lizenztexte“" : "“License texts”");
  });

  it("nennen die AIST Dance DB mit dem Satz aus deren Terms of Use", () => {
    const text = textOf(AIST_CREDITS, lang);
    expect(text).toContain(
      "We have used the AIST Dance Video Database (https://aistdancedb.ongaaccel.jp).",
    );
    expect(text).toContain(
      lang === "de" ? "nur für nicht-kommerzielle Zwecke" : "for noncommercial purposes only",
    );
    expect(text).not.toContain("©");
  });
});
