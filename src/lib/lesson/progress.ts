import { z } from "zod";

import { LEARNED_RATIO } from "./practice";
import type { LessonSection } from "./sections";

/**
 * Best result per practised section, kept on this device (localStorage, like the settings).
 * Sections are found again by their start time; after a new choreography for the song old
 * entries simply match nothing.
 */
const ProgressSchema = z.record(z.string(), z.record(z.string(), z.number().min(0).max(1)));
type Progress = z.output<typeof ProgressSchema>;

const KEY = "dancebeat.practice";

function read(): Progress {
  try {
    const parsed = ProgressSchema.safeParse(JSON.parse(localStorage.getItem(KEY) ?? "{}"));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

const sectionKey = (s: Pick<LessonSection, "startMs">) => String(Math.round(s.startMs));

/** Best ratio per section index; null where nothing was practised yet. */
export function practiceBest(songId: string, sections: readonly LessonSection[]) {
  const song = read()[songId] ?? {};
  return sections.map((s) => song[sectionKey(s)] ?? null);
}

/** Stores a pass if it is the best one. Repeats of the same movement learn together. */
export function savePractice(
  songId: string,
  sections: readonly LessonSection[],
  index: number,
  ratio: number,
) {
  const all = read();
  const song = { ...all[songId] };
  const group = sections[index]?.group;
  for (const s of sections)
    if (s.group === group) song[sectionKey(s)] = Math.max(song[sectionKey(s)] ?? 0, ratio);
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...all, [songId]: song }));
  } catch {
    // Storage full or blocked: progress is then lost on reload, practising still works.
  }
}

/** Forgets a song (when it is deleted). */
export function clearPractice(songId: string) {
  const all = read();
  if (!(songId in all)) return;
  delete all[songId];
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Blocked storage: nothing to clean up.
  }
}

/** Share of learned sections, 0..1. */
export function learnedShare(best: readonly (number | null)[]) {
  return best.length ? best.filter((b) => (b ?? 0) >= LEARNED_RATIO).length / best.length : 0;
}
