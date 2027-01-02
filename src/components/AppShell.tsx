import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { Settings } from "lucide-react";
import { MotionConfig } from "framer-motion";

import { Button } from "@/components/ui/button";
import { UpdateBanner } from "@/components/UpdateBanner";
import { SongThemeContext, useSongTheme, type SongTheme } from "@/hooks/useSongTheme";
import { scrimCss } from "@/lib/contrast";
import { sceneOf } from "@/lib/sculpture/palette";
import { cn } from "@/lib/utils";
import {
  APP_BACKGROUND,
  CHROME,
  DEFAULT_MOTION_LEVEL,
  DEFAULT_SONG_THEME,
  DISC_SPIN_SECONDS,
  GEM,
  JELLY,
  NIGHT,
  PAPER,
  PLASTIC,
  PLAYER_MOTION,
  SCULPTURE,
  THEME_FADE_MS,
  TRIM,
} from "@/theme";
import { useT } from "@/lib/i18n";

/** Full-screen frame: song colors as CSS variables, light plastic page, header, content slot. */
export function AppShell({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<SongTheme>(DEFAULT_SONG_THEME);
  const value = useMemo(() => ({ theme, setTheme }), [theme]);
  return (
    <SongThemeContext.Provider value={value}>
      <MotionConfig reducedMotion="user">
        <Frame>{children}</Frame>
      </MotionConfig>
    </SongThemeContext.Provider>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const { theme } = useSongTheme();
  const { page } = sceneOf({ accentColor: theme.accent, secondaryColor: theme.secondary });
  // Status bar and overscroll area around the app in the page color.
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", page);
    document.body.style.backgroundColor = page;
  }, [page]);
  // The game screen covers everything: no header, no decorative background behind it.
  const path = useRouterState({ select: (s) => s.location.pathname });
  const immersive = path.startsWith("/play/");
  // These fill the whole page and carry their own buttons.
  const device = path === "/" || /^\/(setup|result|practice|replay)\//.test(path);
  const style = {
    "--page": page,
    "--song": theme.accent,
    "--song-2": theme.secondary,
    "--theme-fade": `${THEME_FADE_MS}ms`,
    "--ink": PLASTIC.ink,
    "--paper": PAPER,
    "--night": NIGHT,
    "--background": APP_BACKGROUND,
    "--page-top": PLASTIC.pageTop,
    "--page-bottom": PLASTIC.pageBottom,
    "--panel-bg": scrimCss(PLASTIC.label, PLASTIC.panel),
    "--amber": PLASTIC.amber,
    "--jelly-page": `${JELLY.page * 100}%`,
    "--jelly-body": `${JELLY.body * 100}%`,
    "--jelly-dust": JELLY.dust,
    "--jelly-dust-share": `${JELLY.dustShare * 100}%`,
    "--jelly-body-shade": `${JELLY.bodyShade * 100}%`,
    "--jelly-lcd": `${JELLY.lcd * 100}%`,
    "--jelly-candy": `${JELLY.candy * 100}%`,
    "--jelly-candy-light": `${JELLY.candyLight * 100}%`,
    "--jelly-ink": `${JELLY.ink * 100}%`,
    "--jelly-icon": `${JELLY.icon * 100}%`,
    "--jelly-ink-base": JELLY.inkBase,
    "--shade": JELLY.shade,
    "--deep": SCULPTURE.deep,
    "--deep-ink": SCULPTURE.ink,
    "--wall-tone": `${SCULPTURE.wall.tone * 100}%`,
    "--lcd-note": `${PLAYER_MOTION.note}s`,
    "--lcd-level": `${PLAYER_MOTION.level}s`,
    "--lcd-ticker": `${PLAYER_MOTION.ticker}s`,
    "--lcd-type": `${PLAYER_MOTION.type}s`,
    "--lcd-blink": `${PLAYER_MOTION.blink}s`,
    "--gem-twinkle": `${PLAYER_MOTION.twinkle}s`,
    "--trim-light": TRIM.light,
    "--trim-mid": TRIM.mid,
    "--trim-dark": TRIM.dark,
    "--trim-deep": TRIM.deep,
    "--gem-light": GEM.goldLight,
    "--gem-gold": GEM.gold,
    "--gem-dark": GEM.goldDark,
    "--disc-spin": `${DISC_SPIN_SECONDS[DEFAULT_MOTION_LEVEL]}s`,
    // Focus rings: ink on light plastic, white over the camera picture.
    "--focus": immersive ? "#ffffff" : PLASTIC.ink,
    "--chrome-light": CHROME.light,
    "--chrome-mid": CHROME.mid,
    "--chrome-dark": CHROME.dark,
    "--chrome-tint": `${CHROME.tint * 100}%`,
  } as CSSProperties;
  return (
    <div
      className={cn(
        "song-frame relative flex h-dvh flex-col overflow-hidden",
        immersive ? "bg-night text-foreground" : "bg-plastic text-foreground",
      )}
      style={style}
    >
      {!immersive && (
        <>
          {!device && <AppHeader />}
          <UpdateBanner />
        </>
      )}
      <div className="relative z-10 flex min-h-0 flex-1 flex-col">{children}</div>
    </div>
  );
}

function AppHeader() {
  const t = useT();
  return (
    <header className="safe-pad relative z-20 flex items-center justify-between gap-3 !pb-1">
      {/* Wordmark, slanted like a Y2K logo. */}
      <Link
        to="/"
        className="rounded-lg px-1 focus-visible:ring-4 focus-visible:ring-focus focus-visible:outline-none"
      >
        <span className="font-title inline-block text-2xl leading-tight">DanceBeat</span>
      </Link>
      <Button
        asChild
        variant="secondary"
        size="icon"
        className="size-11 rounded-full focus-visible:ring-4 focus-visible:ring-focus [&_svg]:size-6"
      >
        <Link to="/settings" aria-label={t("shell.header.settings")}>
          <Settings aria-hidden />
        </Link>
      </Button>
    </header>
  );
}
