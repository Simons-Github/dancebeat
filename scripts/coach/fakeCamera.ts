// A dance clip as the camera, for scripts: no real camera is ever opened.
import { createReadStream, statSync } from "node:fs";
import type { Plugin } from "vite";

export const serveClip = (clip: string): Plugin => ({
  name: "player-video",
  configureServer(server) {
    server.middlewares.use("/__player.mp4", (_req, res) => {
      res.setHeader("Content-Type", "video/mp4");
      res.setHeader("Content-Length", statSync(clip).size);
      createReadStream(clip).pipe(res);
    });
  },
});

/** Runs in the page before any script: the camera is a canvas showing the player's video. */
export function fakeCamera() {
  let music: HTMLMediaElement | null = null;
  let cam: HTMLVideoElement | null = null;
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
    // The music element: has a blob source, and is neither the camera nor a camera preview.
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    if (this !== cam && !this.srcObject && this.src && !this.loop) music = this;
    (window as unknown as { music: unknown }).music = music;
    return play.call(this);
  };
  // One camera for the whole visit: the app opens it per screen (twice under StrictMode).
  let canvas: Promise<HTMLCanvasElement> | null = null;
  const start = async () => {
    const video = document.createElement("video");
    cam = video;
    video.muted = true;
    video.src = URL.createObjectURL(await (await fetch("/__player.mp4")).blob());
    await new Promise((r) => video.addEventListener("loadeddata", r, { once: true }));
    const c = document.createElement("canvas");
    c.width = 720;
    c.height = 540;
    const g = c.getContext("2d")!;
    const draw = () => {
      requestAnimationFrame(draw);
      // A clip shorter than the song starts again.
      const target = music ? music.currentTime % video.duration : 0;
      if (Math.abs(video.currentTime - target) > 0.06 && !video.seeking && target < video.duration)
        video.currentTime = target;
      if (music) video.playbackRate = music.playbackRate;
      const on = music && !music.paused;
      if (on && video.paused) void play.call(video);
      if (!on && !video.paused) video.pause();
      g.setTransform(-1, 0, 0, 1, 720, 0);
      // Cropped, so the dancer is as large as a player should be.
      g.drawImage(video, 480, 290, 960, 720, 0, 0, 720, 540);
    };
    draw();
    return c;
  };
  // Frames are written one by one: `captureStream()` stays silent when a screen opens the camera
  // twice in a row.
  navigator.mediaDevices.getUserMedia = async () => {
    const c = await (canvas ??= start());
    const Generator = (
      window as unknown as {
        MediaStreamTrackGenerator: new (o: { kind: "video" }) => MediaStreamTrack & {
          writable: WritableStream<VideoFrame>;
        };
      }
    ).MediaStreamTrackGenerator;
    const track = new Generator({ kind: "video" });
    const writer = track.writable.getWriter();
    const timer = setInterval(() => {
      if (track.readyState === "ended") return clearInterval(timer);
      const frame = new VideoFrame(c, { timestamp: performance.now() * 1000 });
      writer.write(frame).catch(() => clearInterval(timer));
    }, 1000 / 30);
    return new MediaStream([track]);
  };
}
