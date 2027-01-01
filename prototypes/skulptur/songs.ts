import type { Choreography } from "@/lib/types";

export interface PrototypeSong {
  id: string;
  title: string;
  /** Two lines of the chrome lettering. */
  lines: [string, string];
  file: string;
  page: string;
  accent: string;
  second: string;
  /** Colors along the ribbon, in the order of the dance. */
  band: [string, string, string, string];
  /** Lively stretch of the song (ms), picked by mean wrist speed; no jumps above 9 m/s inside. */
  startMs: number;
}

export const LENGTH_MS = 25_000;

export const SONGS: PrototypeSong[] = [
  {
    id: "gold-in-my-pocket",
    title: "Gold in My Pocket",
    lines: ["Gold in", "my Pocket"],
    file: "Gold_in_My_Pocket.mp3",
    page: "#FFC400",
    accent: "#B13CFF",
    second: "#FFB800",
    band: ["#FFFFFF", "#D58BFF", "#FF5FB0", "#FFD23D"],
    startMs: 79_200,
  },
  {
    id: "gold-on-the-glass",
    title: "Gold on the Glass",
    lines: ["Gold on", "the Glass"],
    file: "Gold_on_the_Glass.mp3",
    page: "#FF6FB5",
    accent: "#2E7BFF",
    second: "#FFE600",
    band: ["#FFFFFF", "#7FC2FF", "#5E7BFF", "#FFEE5A"],
    startMs: 102_960,
  },
  {
    id: "lemonade-skies",
    title: "Lemonade Skies",
    lines: ["Lemonade", "Skies"],
    file: "Lemonade_Skies.mp3",
    page: "#8FD8FF",
    accent: "#FF7A00",
    second: "#FFF04A",
    band: ["#FFFFFF", "#FFB04A", "#FF5C8D", "#C8FF5A"],
    startMs: 83_160,
  },
  {
    id: "rise-until-the-morning",
    title: "Rise Until The Morning",
    lines: ["Rise until", "the Morning"],
    file: "Rise_Until_The_Morning.mp3",
    page: "#FF8F5C",
    accent: "#00B87E",
    second: "#FF7BE0",
    band: ["#FFFFFF", "#6CF0C2", "#39B8FF", "#FF8BE6"],
    startMs: 57_420,
  },
];

const files = import.meta.glob<Choreography | { choreo: Choreography }>(
  "../../src/data/demos/*.choreo.json",
  { import: "default" },
);

export async function loadChoreo(id: string): Promise<Choreography> {
  const data = await files[`../../src/data/demos/${id}.choreo.json`]!();
  return "choreo" in data ? data.choreo : data;
}
