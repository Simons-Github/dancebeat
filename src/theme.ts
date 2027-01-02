// Zentrale Theme-Datei: Songfarben, Goldton, Fonts, Animationskonstanten.
export const SONG_PALETTES = [
  { accent: "#FF2E93", secondary: "#00E5FF" },
  { accent: "#FF8A00", secondary: "#7CFF4F" },
  { accent: "#2E7BFF", secondary: "#FFE600" },
  { accent: "#13D99A", secondary: "#FF4FD8" },
  { accent: "#B13CFF", secondary: "#FFB800" },
  { accent: "#FF3B3B", secondary: "#3BFFF2" },
] as const;

/**
 * The light page behind the player (`--background` in src/styles.css). Used for the web manifest
 * and the theme-color meta; keep public/manifest.webmanifest and index.html in sync.
 */
export const APP_BACKGROUND = "#E4E9F1";

/** Night: behind the camera picture in the game and on the label band of the song discs. */
export const NIGHT = "#14061F";

/**
 * Clear candy plastic (menu, panels, dialogs). Text sits on white labels, on the LCD or on candy
 * buttons, never directly on saturated song-colored plastic (contrast.test.ts).
 */
export const PLASTIC = {
  pageTop: "#F6F8FB",
  pageBottom: "#C9D1DE",
  /** Text and focus rings on light surfaces. */
  ink: "#26084F",
  /** Secondary text on light surfaces. */
  muted: "#3B2659",
  label: "#FFFFFF",
  /** Opacity of the white panel plastic over the page. */
  panel: 0.88,
  /** Warning icons and gold marks on light surfaces. */
  amber: "#8A5200",
} as const;

/**
 * The player's plastic in the song color. Shares of that color mixed into white (page, body,
 * display, enamel buttons) or into `inkBase` (text, engraved wheel icons). The body is dulled a
 * little with `dust`; `shade` colors every shadow and the side wall; `bodyShade` is the darkest
 * share of `shade` over the body face. Same maths in CSS (`color-mix in srgb`) and in
 * contrast.test.ts; the defaults in src/styles.css (used by dialogs) must stay in sync.
 */
export const JELLY = {
  page: 0.14,
  body: 0.52,
  dust: "#8C7684",
  dustShare: 0.14,
  bodyShade: 0.12,
  lcd: 0.13,
  candy: 0.5,
  candyLight: 0.26,
  ink: 0.28,
  icon: 0.38,
  inkBase: "#14000C",
  shade: "#2D081C",
} as const;

/** One turn of the selected song disc (s) per motion level; 0 = stands still. */
export const DISC_SPIN_SECONDS = { full: 3, calm: 16, off: 0 } as const;

export const GOLD = "#FFC93C";
export const GOLD_DEEP = "#E89B00";
/** Highlight of gold surfaces (megastar). */
export const GOLD_LIGHT = "#FFF6CF";

export const FONTS = {
  /** Headlines, score, big buttons, poster. */
  title: "'Bricolage Grotesque Variable', system-ui, sans-serif",
  display: "'Bricolage Grotesque Variable', system-ui, sans-serif",
  /** Pixel type for the player display and the game HUD only; long texts stay in `display`. */
  pixel: "'Pixelify Sans Variable', ui-monospace, monospace",
};

/** Slightly pink white for text on night and glass. */
export const PAPER = "#FFF2FA";

/**
 * Chrome: light, a dark "horizon" band in the middle, light again (like polished metal reflecting
 * a horizon). `tint` is mixed in from the song color; `dark` is the darkest stop, checked against
 * the night background in contrast.test.ts.
 */
export const CHROME = {
  light: "#FFFFFF",
  mid: "#E6DCEF",
  dark: "#857799",
  tint: 0.28,
} as const;

/** Song glow on the night background (opacity of the song colors in the two radial glows). */
export const GLOW = { song: 0.45, secondary: 0.22 } as const;

export const SPRING = { type: "spring", stiffness: 420, damping: 22 } as const;
export const SPRING_SOFT = { type: "spring", stiffness: 180, damping: 20 } as const;

export const RATING_COLORS: Record<string, string> = {
  PERFECT: "#FFE600",
  SUPER: "#7CFF4F",
  GOOD: "#00E5FF",
  OK: "#FFFFFF",
  X: "#FF3B3B",
};

/** Colors and tempo used before a song is selected (and on screens without a song). */
export const DEFAULT_SONG_THEME = {
  accent: SONG_PALETTES[0].accent,
  secondary: SONG_PALETTES[0].secondary,
  bpm: 110,
} as const;

/** The old disc leaves the window towards the upper right while the new one slides in. */
export const DISC_EJECT = { duration: 0.4, ease: [0.3, 0.7, 0.2, 1] } as const;

/** Duration (ms) of the smooth background color change when another song is selected. */
export const THEME_FADE_MS = 900;

/**
 * Menu motion. Default is "calm" (stage 5 adds the full / calm / off setting). The menu has no beat
 * pulse and no running color gradient; the only continuous animation is one slow drift of all
 * decorative shapes together (one cycle = `driftSeconds`, never changes opacity).
 */
export type MotionLevel = "full" | "calm" | "off";
export const DEFAULT_MOTION_LEVEL: MotionLevel = "calm";
export const MOTION_PRESETS: Record<MotionLevel, { drift: boolean; seconds: number; vh: number }> =
  {
    full: { drift: true, seconds: 60, vh: 6 },
    calm: { drift: true, seconds: 90, vh: 3 },
    off: { drift: false, seconds: 0, vh: 0 },
  };

/**
 * Decorative background. `mosaic`: a large five-pointed star built from small squares in the song
 * color (pixel mosaic). `sparkle`: four-pointed glints. `x` / `y` are viewport percentages, `size` in
 * vmax, `rotate` in degrees. Kept off the song title (bottom in portrait, right column in landscape).
 */
export const BG_SHAPES = [
  { kind: "mosaic", x: -14, y: -8, size: 62, rotate: -14, opacity: 0.55 },
  { kind: "sparkle", x: 78, y: 7, size: 4.5, rotate: 0, opacity: 0.95 },
  { kind: "sparkle", x: 88, y: 18, size: 2, rotate: 20, opacity: 0.8 },
  { kind: "sparkle", x: 6, y: 52, size: 2.6, rotate: 10, opacity: 0.85 },
  { kind: "sparkle", x: 52, y: 44, size: 1.6, rotate: 0, opacity: 0.7 },
  { kind: "sparkle", x: 38, y: 4, size: 1.4, rotate: 30, opacity: 0.7 },
] as const;

/**
 * Dark tint for readable white text. `ink` is the tint color; `glass` is the opacity of the night
 * glass behind panels and tiles (over the glowing background). Checked in src/test/contrast.test.ts.
 */
export const SCRIM = {
  ink: "#1E0B36",
  glass: 0.72,
} as const;

/** Opacity of secondary (artist, hint) text. */
export const TEXT_SECONDARY_ALPHA = 0.9;

/** WCAG minimum contrast: normal text, large text (>= 24px or >= 18.66px bold). */
export const MIN_CONTRAST = { text: 4.5, large: 3 } as const;

export const FLAME = "#FF8A00";

/** Brushed, slightly warm silver around display, disc window, wheel and knobs; light top left. */
export const TRIM = {
  light: "#EEEBE7",
  mid: "#C4BFBA",
  dark: "#86807C",
  deep: "#5F5956",
} as const;

/** Timing (s) of the moving lettering on the player display and of the twinkling rhinestones. */
export const PLAYER_MOTION = {
  note: 0.9,
  noteDelay: 0.45,
  level: 1,
  /** Start offsets of the level bars, so they never move in step. */
  levelDelays: [0, 0.35, 0.15, 0.55, 0.25],
  ticker: 14,
  type: 0.7,
  blink: 1.1,
  twinkle: 3.2,
  /** Offset between neighboring glints. */
  glintStep: 1.1,
} as const;

/** Holographic disc surface, once around the disc. */
export const DISC_HOLO = [
  "#FF9AE8",
  "#FFFFFF",
  "#9AF3FF",
  "#FFF59A",
  "#FFFFFF",
  "#C9A6FF",
  "#FFFFFF",
  "#FF9AE8",
] as const;

/** Gold setting of the rhinestones on the player. */
export const GEM = {
  setting: "#F3D38A",
  glint: "#E7C47A",
  /** Gold of the stones set into the case: highlight, body, shaded side. */
  goldLight: "#F8E6AC",
  gold: "#C6A04D",
  goldDark: "#7B5C20",
} as const;

export const FLAME_GRADIENT = {
  tip: "#FFE66B",
  body: FLAME,
  base: "#FF2E93",
  core: "#FFF8E6",
} as const;
/** Unlit stars and flames (always on light plastic or the LCD). */
export const ICON_OFF = "rgb(16 19 28 / 55%)";

/** Colors for the setup camera overlay (drawn on canvas, so no CSS variables). */
export const OVERLAY_COLORS = {
  bone: "#FFFFFF",
  joint: "#FFC93C",
  guide: "rgb(255 255 255 / 70%)",
  guideReady: "#7CFF4F",
} as const;

/**
 * Person picker in the video import (canvas still with numbered skeletons): the chosen person in
 * gold, the others dimmed; `ink` is the number on the badge.
 */
export const PERSON_PICK = {
  selected: GOLD,
  other: "rgb(255 255 255 / 55%)",
  ink: SCRIM.ink,
  font: FONTS.display,
} as const;

/** Gameplay screen (canvas colors are plain strings, no CSS variables). */
export const GAME = {
  /** Song-color filter over the camera picture (opacity). */
  tint: 0.2,
  /** Darkness of the vignette at the edges (opacity of SCRIM.ink). */
  vignette: 0.6,
  /** Ink behind HUD texts (opacity of SCRIM.ink); checked in contrast.test.ts. */
  hudScrim: 0.72,
  /** Pictogram bar fill. */
  piktoBar: "rgb(255 255 255 / 35%)",
  /** Dark outline around pictograms and coach so they read on any picture. */
  outline: SCRIM.ink,
  flash: "#FFFFFF",
  skeleton: "rgb(255 255 255 / 60%)",
  skeletonJoint: "rgb(255 201 60 / 80%)",
  /** Beat pulse at the screen edge: highest opacity. */
  pulse: 0.35,
} as const;

/**
 * Coach silhouette (in-game, drawn by drawCoach/drawFigure). All lengths are fractions of the
 * shorter canvas side, so the figure scales with the canvas.
 */
export const COACH = {
  /** Limb capsule widths (stroke width, round caps). Upper limbs are thicker than lower ones. */
  width: { upperArm: 0.07, forearm: 0.055, thigh: 0.088, shin: 0.066, neck: 0.04, foot: 0.045 },
  headRadius: 0.068,
  handRadius: 0.036,
  /** Extra width of the light rim around the body (added to every width, radius and the torso). */
  rim: 0.012,
  rimColor: "#FFFFFF",
  /** Glow blur radius, applied once per frame to the whole rim layer. */
  glowBlur: 0.05,
  /** Gradient top: how far the song color is mixed toward white (0..1). Bottom is the song color. */
  gradientLight: 0.45,
  /** CSS size of the coach canvas. Must leave the YouTube box (min 200 px) at the bottom right free. */
  size: { portrait: "min(44vw, 32dvh)", landscape: "min(30vw, 48dvh)" },
} as const;

/**
 * Pictogram figure and movement arrows (drawn by drawPiktos/drawMoveFigure with drawFigure, so the
 * silhouette matches COACH). Lengths are fractions of the figure height (unit-space height 1).
 */
export const PIKTO_FIGURE = {
  /** Body unit in figure heights: multiplies the COACH widths (a little thicker than the coach for small sizes). */
  unit: 1.1,
  /** Width of the dark rim around the silhouette (added to every width, radius and the torso). */
  rim: 0.014,
  /** Gold halo instead of shadowBlur: an extra, wider, translucent gold silhouette beneath. */
  halo: { grow: 0.07, alpha: 0.35 },
  /** Arrow stroke width, dark outline width on each side, and arrow head length / half width. */
  arrow: { width: 0.045, outline: 0.015, headLength: 0.13, headHalfWidth: 0.075 },
} as const;

/** Rating popups: rise distance (vh) and duration (s); `wallSeconds`: the word behind the dancer. */
export const POPUP = { riseVh: 6, seconds: 0.9, wallSeconds: 0.8 } as const;

/** Result screen: score count-up (s, ease), star pop-in delay and stagger (s). */
export const RESULT = {
  /** The numbers wait until the dancer has sunk below them (upright screens). */
  panelDelaySeconds: 0.55,
  countUpSeconds: 1.6,
  countUpEase: "easeOut",
  starDelaySeconds: 0.4,
  starStaggerSeconds: 0.22,
  /** Share of each rating in the bar, from strong to pale. */
  shades: {
    PERFECT: "#4D12B0",
    SUPER: "#8A4FE0",
    GOOD: "#C3A2F2",
    OK: "#E4D6FA",
    X: "#FFFFFF",
  },
} as const;

/**
 * One-shot confetti for 5 stars / megastar. Pieces fall from `startVh` to `endVh`, drift sideways
 * up to ±`driftVw`/2, spin 1..`maxTurns` turns. Fall time is `fallSeconds` × (1 ± `durationJitter`/2),
 * start delays spread over `delaySpreadSeconds`, height is `sizePx` × (`minAspect` + 0..1).
 */
export const CONFETTI = {
  count: 36,
  fallSeconds: 2.8,
  durationJitter: 0.5,
  delaySpreadSeconds: 0.9,
  sizePx: 10,
  minAspect: 0.5,
  startVh: -5,
  endVh: 105,
  driftVw: 20,
  maxTurns: 3,
  ease: "easeIn",
  colors: [GOLD, GOLD_DEEP, "#FF2E93", "#00E5FF", "#7CFF4F", "#FFFFFF"],
} as const;

/**
 * Beat light in the sync test's fine-tuning card: fade-out after each flash (ms) and the scale at
 * full brightness (not used with reduced motion). The flash rate limit is MAX_PULSE_HZ. Shorter
 * than the gameplay pulse (PULSE_DECAY_MS) so the flash onset is easier to compare with the beat.
 */
export const SYNC_PREVIEW = { decayMs: 180, scale: 1.12 } as const;

/** The 3D coach (src/lib/coach3d): look of the materials and the light. */
export const COACH3D = {
  white: "#FFFFFF",
  ink: "#120B22",
  skin: "#B9794F",
  lips: "#5A2A22",
  denim: "#1E1B3A",
  floor: "#1B1330",
  /** Share of the song color in the stage floor. */
  floorTint: 0.3,
  exposure: 1.05,
  /** Pixel density in the game, where the pose detection needs the GPU as well. */
  gamePixelRatio: 1.5,
  /** Camera height angle and its limits, and the turn per dragged pixel (radians). */
  pitch: 0.07,
  minPitch: 0,
  maxPitch: 0.9,
  turnPerPx: 0.009,
  /** Look of a joint that lights up. */
  glow: { radius: 0.13, opacity: 0.6 },
  ambient: 0.55,
  key: 2.4,
  rim: 34,
  shadow: 0.35,
  /** Two figures side by side: distance of each from the middle, and how much larger the stage is. */
  pair: { offset: 0.62, stage: 1.5 },
  lensOpacity: 0.42,
  material: {
    skin: { roughness: 0.62, metalness: 0, clearcoat: 0, sheen: 0.3 },
    hair: { roughness: 0.5, metalness: 0, clearcoat: 0.25, sheen: 0 },
    top: { roughness: 0.92, metalness: 0, clearcoat: 0, sheen: 0.6 },
    trim: { roughness: 0.95, metalness: 0, clearcoat: 0, sheen: 0.5 },
    pants: { roughness: 0.9, metalness: 0, clearcoat: 0, sheen: 0.35 },
    shoes: { roughness: 0.45, metalness: 0, clearcoat: 0.4, sheen: 0 },
    soles: { roughness: 0.4, metalness: 0, clearcoat: 0.5, sheen: 0 },
    print: { roughness: 0.4, metalness: 0, clearcoat: 0.6, sheen: 0 },
    lips: { roughness: 0.6, metalness: 0, clearcoat: 0, sheen: 0 },
    teeth: { roughness: 0.3, metalness: 0, clearcoat: 0.5, sheen: 0 },
    eye: { roughness: 0.15, metalness: 0, clearcoat: 1, sheen: 0 },
    lens: { roughness: 0.06, metalness: 0.3, clearcoat: 1, sheen: 0 },
    frame: { roughness: 0.2, metalness: 0.1, clearcoat: 1, sheen: 0 },
    phones: { roughness: 0.25, metalness: 0.2, clearcoat: 1, sheen: 0 },
  },
  /**
   * The model from Blender. `color` is a fixed color or the song's `accent` or `secondary`,
   * `mix` blends it toward a second color by the given share.
   */
  model: {
    // The painted model; violet areas of its picture take the song's accent (coach3d/tint.ts).
    figure: {
      // Below white: the stage light would bleach the painted skin.
      color: "#CFC8C6",
      maps: "all",
      roughness: 1,
      metalness: 1,
      env: 0.75,
      double: true,
    },
    // Frame of the glasses, its lenses and the eyeballs behind them.
    mouth: {
      color: "#CFC8C6",
      maps: "all",
      roughness: 1,
      metalness: 1,
      env: 0.75,
      double: true,
    },
    lid: { color: "#CFC8C6", maps: "color", roughness: 0.62, env: 0.75, double: true },
    rim: { color: "accent", mix: ["#140B26", 0.45], roughness: 0.36, metalness: 0.3 },
    lens: { color: "accent", mix: ["#FFFFFF", 0.15], roughness: 0.17, opacity: 0.22 },
    eye: { color: "#FFFFFF", maps: "color", roughness: 0.52, double: true },
    eyeBack: { color: "#BFA690", roughness: 0.6, double: true },
  },
  /** Soft parts of the model that swing after the head: spring, damping (per second) and limit. */
  swing: { stiffness: 140, damping: 12, maxRad: 0.35 },
} as const;

/**
 * "Skulptur + Chrom": the coach on a flat, loud page in front of the giant song title; the best
 * moves throw out liquid chrome, which becomes the sculpture of the dance. One scene per song
 * palette, by accent color: `page` behind everything, `accent`/`second` for the figure and what the chrome mirrors, `band` along the
 * dance. Other colors (imported choreographies) get a derived scene (lib/sculpture/palette.ts).
 */
export interface SculptureScene {
  page: string;
  accent: string;
  second: string;
  band: readonly [string, string, string, string];
}
export const SCULPTURE_SCENES: Readonly<Record<string, SculptureScene>> = {
  "#FF2E93": {
    page: "#B9F25A",
    accent: "#FF2E93",
    second: "#00E5FF",
    band: ["#FFFFFF", "#FF8AC2", "#8A6BFF", "#5FE6FF"],
  },
  "#FF8A00": {
    page: "#8FD8FF",
    accent: "#FF7A00",
    second: "#FFF04A",
    band: ["#FFFFFF", "#FFB04A", "#FF5C8D", "#C8FF5A"],
  },
  "#2E7BFF": {
    page: "#FF6FB5",
    accent: "#2E5BFF",
    second: "#FFB9D9",
    band: ["#FFFFFF", "#BCCBFF", "#7C93FF", "#FFD3E6"],
  },
  "#13D99A": {
    page: "#FF8F5C",
    accent: "#00B87E",
    second: "#FF7BE0",
    band: ["#FFFFFF", "#6CF0C2", "#39B8FF", "#FF8BE6"],
  },
  "#B13CFF": {
    page: "#FFC400",
    accent: "#B13CFF",
    second: "#FFB800",
    band: ["#FFFFFF", "#D58BFF", "#FF5FB0", "#FFD23D"],
  },
  "#FF3B3B": {
    page: "#7FE9DC",
    accent: "#FF3B3B",
    second: "#FFE066",
    band: ["#FFFFFF", "#FF8A7A", "#FF4F9A", "#FFE066"],
  },
};

export const SCULPTURE = {
  /** Text on the page and on white. */
  ink: "#26084F",
  /** Main button; its text is white. */
  deep: "#4D12B0",
  light: "#FFFFFF",
  exposure: 1.05,
  ambient: 0.8,
  key: 2.3,
  shadow: 0.26,
  fov: 28,
  /** Rows of the band, and on slow devices. */
  rows: 620,
  lowRows: 260,
  /**
   * The chrome in the game is a reward: it shoots out at PERFECT and gold moves, stays this long
   * (s), then dissolves into drops. `span`: seconds of the dance in it.
   */
  burst: { perfect: 1.5, gold: 2.3, rise: 0.18, fall: 0.4, span: 1.7 },
  /** The shadow on the floor: share of the page color. */
  shadowTone: 0.22,
  /**
   * The song title behind the dancer. `tone`: share of `deep` in the page color, strong enough to
   * read and weak enough that the dancer stays the strongest contrast.
   */
  wall: { tone: 0.38 },
  /** The band runs once through its four colors in this time. */
  colorSeconds: 25,
  /** Scene changes (s): old band draws in, new one grows, dancer sinks. */
  drawIn: 0.28,
  grow: 0.6,
  sink: 1.3,
  /** Turn of the finished sculpture: on its own (rad/s) and per dragged pixel. */
  spin: 0.28,
  turnPerPx: 0.008,
  drops: 26,
  /** Poster as PNG, in pixels. */
  poster: { width: 1080, height: 1440 },
} as const;
