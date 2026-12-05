// Downloads the third-party data of the tracker bench (run: `bun scripts/tracker/fetch.ts`):
// the AIST Dance DB videos of clips.json and the AIST++ camera parameters. Accept the terms of
// use first: https://aistdancedb.ongaaccel.jp/terms_of_use/ . Existing files are kept.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync } from "node:fs";
import path from "node:path";

import { CLIPS, dataDir, videoName, videoPath } from "./data.ts";

const VIDEOS = "https://aistdancedb.ongaaccel.jp/v1.0.0/video/10M";
const CAMERAS = "https://github.com/google/aistplusplus_dataset/releases/download/v1.0/cameras.zip";

function download(url: string, file: string) {
  if (existsSync(file)) return;
  execFileSync("curl", ["-sSL", "--fail", "--retry", "3", "-o", `${file}.part`, url]);
  renameSync(`${file}.part`, file);
  console.log(path.basename(file));
}

mkdirSync(path.join(dataDir, "video"), { recursive: true });
for (const { clip, views } of CLIPS)
  for (const view of views)
    download(`${VIDEOS}/${videoName(clip, view)}.mp4`, videoPath(clip, view));
if (!existsSync(path.join(dataDir, "cameras"))) {
  const zip = path.join(dataDir, "cameras.zip");
  download(CAMERAS, zip);
  execFileSync("unzip", ["-q", zip, "cameras/*", "-d", dataDir]);
}
