// Credits for shipped content, shown in Settings under
// "About and credits". Links open only on tap; nothing is fetched while the list renders.
import type { Language } from "@/lib/i18n";

import { DEMO_TITLES } from "./demo";

/** Plain string = the same in every language (names, required wording, papers). */
export type CreditText = string | Readonly<Record<Language, string>>;

export const creditText = (text: CreditText, lang: Language): string =>
  typeof text === "string" ? text : text[lang];

export interface Credit {
  title: CreditText;
  lines: readonly CreditText[];
  links: readonly { label: string; href: string }[];
}

/**
 * Whether the shipped motion pack contains AIST++ clips (source `video:AIST++ …`). A test checks
 * this against src/data/motion-pack.json, so the AIST credits appear exactly when the data ships.
 * Since Etappe 13i the pack ships a subset of the AIST++ clips (`selectShippedClips`).
 */
export const SHIPS_AIST = true;

// The app's own license (LICENSE.md); the Required Notice line must reach every recipient.
const APP_CREDIT: Credit = {
  title: "DanceBeat",
  lines: [
    "Required Notice: Copyright 2026 Simon Berger",
    {
      de: "Lizenziert unter der PolyForm Noncommercial License 1.0.0: Nutzung, Änderung und Weitergabe nur für nicht-kommerzielle Zwecke. Fremde Bestandteile behalten ihre eigenen Lizenzen (unten und unter „Lizenztexte“).",
      en: "Licensed under the PolyForm Noncommercial License 1.0.0: use, modification and redistribution for noncommercial purposes only. Third-party parts keep their own licenses (below and under “License texts”).",
    },
  ],
  links: [
    {
      label: "PolyForm Noncommercial 1.0.0",
      href: "https://polyformproject.org/licenses/noncommercial/1.0.0/",
    },
  ],
};

const MUSIC_CREDIT: Credit = {
  title: { de: "Musik der Demo-Songs", en: "Music of the demo songs" },
  lines: [
    ...(DEMO_TITLES.length > 0
      ? [
          {
            de: DEMO_TITLES.map((t) => `„${t}“`).join(", "),
            en: DEMO_TITLES.map((t) => `“${t}”`).join(", "),
          },
        ]
      : []),
    {
      de: "KI-generiert mit Gemini (Google) für DanceBeat.",
      en: "AI-generated with Gemini (Google) for DanceBeat.",
    },
  ],
  links: [],
};

// CC BY 4.0 attribution (Google LLC) plus paper citations (ISMIR 2019 required per 14-0.1).
// Wording checked against the AIST pages on 2026-10-22: the AIST++ page
// says "licensed by Google LLC under CC BY 4.0"; the AIST Dance DB terms require the database name
// and give the English sentence below for uses outside papers.
export const AIST_CREDITS: readonly Credit[] = [
  {
    title: "AIST++ Dance Motion Dataset",
    lines: [
      {
        de: "Bewegungsdaten (Annotationen) von Google LLC, lizenziert unter CC BY 4.0. Für DanceBeat in Clips geschnitten, gefiltert und auf die Strichfigur übertragen.",
        en: "Motion data (annotations) by Google LLC, licensed under CC BY 4.0. Cut into clips, filtered and transferred to the stick figure for DanceBeat.",
      },
      "R. Li, S. Yang, D. A. Ross, A. Kanazawa: AI Choreographer: Music Conditioned 3D Dance Generation with AIST++. ICCV 2021.",
    ],
    links: [
      { label: "AIST++", href: "https://google.github.io/aistplusplus_dataset/" },
      { label: "CC BY 4.0", href: "https://creativecommons.org/licenses/by/4.0/" },
    ],
  },
  {
    title: "AIST Dance Video Database",
    lines: [
      {
        de: "Choreografien aus der AIST Dance Video Database; deren Musik wird nicht verwendet.",
        en: "Choreographies from the AIST Dance Video Database; its music is not used.",
      },
      "We have used the AIST Dance Video Database (https://aistdancedb.ongaaccel.jp).",
      {
        de: "Verwendung mit Erlaubnis des AIST, nur für nicht-kommerzielle Zwecke.",
        en: "Used with permission of AIST, for noncommercial purposes only.",
      },
      {
        de: "S. Tsuchida, S. Fukayama, M. Hamasaki, M. Goto: AIST Dance Video Database: Multi-genre, Multi-dancer, and Multi-camera Database for Dance Information Processing. ISMIR 2019, Delft, S. 501–510.",
        en: "S. Tsuchida, S. Fukayama, M. Hamasaki, M. Goto: AIST Dance Video Database: Multi-genre, Multi-dancer, and Multi-camera Database for Dance Information Processing. ISMIR 2019, Delft, pp. 501–510.",
      },
    ],
    links: [{ label: "AIST Dance DB", href: "https://aistdancedb.ongaaccel.jp/" }],
  },
];

// Shipped unchanged from our own origin: the JS and WASM runtime of @mediapipe/tasks-vision
// (package.json: Apache-2.0) and the pose models (model card: Apache License 2.0).
const MEDIAPIPE_CREDIT: Credit = {
  title: "MediaPipe Pose Landmarker",
  lines: [
    {
      de: "Pose-Erkennung mit MediaPipe Tasks Vision (Laufzeit und WASM) und den Pose-Landmarker-Modellen „lite“ und „full“ (BlazePose GHUM 3D) von Google LLC, lizenziert unter der Apache License 2.0. Unverändert mitgeliefert.",
      en: "Pose detection with MediaPipe Tasks Vision (runtime and WASM) and the pose landmarker models “lite” and “full” (BlazePose GHUM 3D) by Google LLC, licensed under the Apache License 2.0. Shipped unchanged.",
    },
  ],
  links: [
    { label: "MediaPipe", href: "https://github.com/google-ai-edge/mediapipe" },
    {
      label: "Model Card",
      href: "https://storage.googleapis.com/mediapipe-assets/Model%20Card%20BlazePose%20GHUM%203D.pdf",
    },
    { label: "Apache 2.0", href: "https://www.apache.org/licenses/LICENSE-2.0" },
  ],
};

// Copyright line as in node_modules/@fontsource-variable/bricolage-grotesque/LICENSE.
const FONT_CREDIT: Credit = {
  title: { de: "Schrift Bricolage Grotesque", en: "Bricolage Grotesque font" },
  lines: [
    {
      de: "Copyright 2022 The Bricolage Grotesque Project Authors (https://github.com/ateliertriay/bricolage). Lizenziert unter der SIL Open Font License 1.1, eingebunden über @fontsource-variable/bricolage-grotesque.",
      en: "Copyright 2022 The Bricolage Grotesque Project Authors (https://github.com/ateliertriay/bricolage). Licensed under the SIL Open Font License 1.1, included via @fontsource-variable/bricolage-grotesque.",
    },
  ],
  links: [
    { label: "Bricolage Grotesque", href: "https://github.com/ateliertriay/bricolage" },
    { label: "OFL 1.1", href: "https://openfontlicense.org/" },
  ],
};

// Copyright line as in node_modules/@fontsource-variable/pixelify-sans/LICENSE.
const PIXEL_FONT_CREDIT: Credit = {
  title: { de: "Schrift Pixelify Sans", en: "Pixelify Sans font" },
  lines: [
    {
      de: "Copyright 2021 The Pixelify Sans Project Authors (https://github.com/eifetx/Pixelify-Sans). Lizenziert unter der SIL Open Font License 1.1, eingebunden über @fontsource-variable/pixelify-sans.",
      en: "Copyright 2021 The Pixelify Sans Project Authors (https://github.com/eifetx/Pixelify-Sans). Licensed under the SIL Open Font License 1.1, included via @fontsource-variable/pixelify-sans.",
    },
  ],
  links: [{ label: "Pixelify Sans", href: "https://github.com/eifetx/Pixelify-Sans" }],
};

// The coach's model (rigged by scripts/coach/blender/meshy.py). Made on a paid Meshy plan, which
// leaves it to us; named anyway.
const MODEL_CREDIT: Credit = {
  title: { de: "3D-Figur des Coachs", en: "3D figure of the coach" },
  lines: [
    {
      de: "Eigenes Modell, mit Meshy aus einem Bildentwurf erzeugt und für DanceBeat mit einem Skelett versehen.",
      en: "Our own model, generated with Meshy from an image design and rigged for DanceBeat.",
    },
  ],
  links: [{ label: "Meshy", href: "https://www.meshy.ai" }],
};

const PACKAGES_CREDIT: Credit = {
  title: { de: "Open-Source-Pakete", en: "Open-source packages" },
  lines: [
    {
      de: "React, TanStack Router und Query, Radix UI, Framer Motion, zod, Tailwind CSS, Lucide und weitere npm-Pakete. Namen, Versionen und Lizenztexte aller mitgelieferten Pakete stehen unter „Lizenztexte“.",
      en: "React, TanStack Router and Query, Radix UI, Framer Motion, zod, Tailwind CSS, Lucide and other npm packages. Names, versions and license texts of all bundled packages are under “License texts”.",
    },
  ],
  links: [],
};

export const CREDITS: readonly Credit[] = [
  APP_CREDIT,
  MUSIC_CREDIT,
  ...(SHIPS_AIST ? AIST_CREDITS : []),
  MODEL_CREDIT,
  MEDIAPIPE_CREDIT,
  FONT_CREDIT,
  PIXEL_FONT_CREDIT,
  PACKAGES_CREDIT,
];
