# Tracker benchmark: what happens when a professional dances it right?

DanceBeat scores a player's pose from a single camera. This benchmark measures how much of the
score is decided by the pose tracker and how much by the scoring rule, without anybody dancing in
front of a camera: professional dancers from the AIST Dance Video Database play the player, and the
AIST++ 3D keypoints of the same performances are the reference.

## Short answer

- **The tracker is good on frontal studio video.** Median joint angle error 3.4°,
  90th percentile 13.9°;
  92 % of the moves are rated PERFECT against the dancer's own mocap.
- **The scoring rule is the weak point.** The right choreography (reference danced by another
  dancer) earns an accuracy
  ratio of 0.62, a different choreography of the same genre and music 0.52. The gap is the same when mocap replaces the tracker, so a better tracker would not close it.
- **A player who stands still collects 26-43 % of the accuracy points.**
- **None of three fixes met all its criteria.** The second one (a movement check) and the third one
  (sequence matching, imported videos only) were switched on in the game afterwards anyway; the
  measurements below of the rule "today" are without them.

## Setup

|              |                                                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Tracker      | the app's own video analysis and MediaPipe Pose Landmarker (live model "lite"), in headless Chrome, 30 samples per second |
| Videos       | AIST Dance DB, basic dances, front camera c01; 6 genres; side cameras c02 and c09 for 6 clips                             |
| Ground truth | AIST++ 3D keypoints, projected through the calibrated camera of each video                                                |
| Scoring      | the game's `Scorer`, one move per beat, a pose every 100 ms as in live play, difficulty "normal"                          |
| Splits       | development 12 clips, test 12 clips (other dancers), fresh 10 clips (third dancers, 5 genres)                             |

**Accuracy ratio** is the share of the possible accuracy points, the number the stars are made of
(stars from 0.2 / 0.35 / 0.5 / 0.65 / 0.8).

Sanity check of the ground truth over all 34 front videos: projected and tracked joints lie a
median of 0.054 torso lengths apart. The angle error is 3.21° at the nominal frame alignment and
lowest, 3.06°, one video frame (17 ms) off; the nominal alignment is used.

## Tracker accuracy (test dancers, front camera, lite)

| joint      | median error | 90th percentile | not visible to the tracker |
| ---------- | ------------ | --------------- | -------------------------- |
| shoulders  | 3.6-3.7°     | 12.1-12.8°      | 5 %                        |
| elbows     | 6.4°         | 26.4-26.7°      | 6 %                        |
| hips       | 2.7-3.0°     | 8.6-8.9°        | 0-2 %                      |
| knees      | 4.1-4.2°     | 13.8-15.6°      | 0-2 %                      |
| torso lean | 1.0°         | 2.8°            | 0 %                        |

The "full" model is barely better here (median 3.3°, 90th percentile 12.7°).

## Camera angle and image quality (lite)

| condition             | clips | median / p90 error | angles missing | PERFECT, own mocap |
| --------------------- | ----- | ------------------ | -------------- | ------------------ |
| front, clean          | 12    | 3.4° / 13.9°       | 3 %            | 92 %               |
| dark and noisy        | 12    | 3.6° / 16.5°       | 4 %            | 87 %               |
| 426 × 240             | 12    | 3.9° / 18.1°       | 3 %            | 88 %               |
| portrait crop         | 12    | 3.5° / 14.2°       | 3 %            | 93 %               |
| front (6-clip subset) | 6     | 3.8° / 17.8°       | 1 %            | 87 %               |
| side camera c02       | 6     | 4.9° / 24.1°       | 9 %            | 83 %               |
| side camera c09       | 6     | 3.7° / 17.5°       | 1 %            | 84 %               |

## Telling choreographies apart

For every move the tracked player is scored against another dancer's mocap of each of four
choreographies of the genre. AUC is the chance that a move scores better against the right one.

| player    | AUC (test, 95 % bootstrap interval) |
| --------- | ----------------------------------- |
| MediaPipe | 0.61 (0.45-0.71)                    |
| mocap     | 0.60 (0.46-0.70)                    |

**Both intervals include 0.5.** With 12 clips this benchmark cannot show that today's rule tells
these choreographies apart better than chance. The
[earlier benchmark on 815 motion-capture clips](scoring-model.md) is far larger, and a learned
scoring model did not clearly beat a good hand-written baseline there.

## Fix 1: sequence matching (rejected)

Dynamic time warping over the second before each move instead of the best single pose. Chosen on
the development dancers, criteria fixed beforehand ([preregistration.md](preregistration.md),
numbers in [scoring-change.json](scoring-change.json)).

| test dancers: change against today | value  | 95 % interval    | criterion |
| ---------------------------------- | ------ | ---------------- | --------- |
| AUC right vs. other choreography   | +0.030 | −0.009 to +0.111 | failed    |
| AUC on time vs. half a beat late   | +0.020 | −0.061 to +0.118 | failed    |
| gap of the ratios, right − other   | +0.051 | +0.006 to +0.094 | met       |
| ratio of the right choreography    | +0.001 | −0.046 to +0.045 | met       |

On the development dancers the same candidate had gained about 0.10 in both AUCs. It also rewarded
a motionless standing pose more than today's rule (ratio 0.68 instead of 0.51 on the test clips).

## Fix 2: movement check

A move is X when the player's joints travel less than 5 % as far as the choreography's
(`src/lib/movement.ts`). "Standing still" is a video that holds the first picture, with fresh
sensor noise, run through the tracker. Criteria fixed before the fresh dancers were scored
([preregistration-movement.md](preregistration-movement.md), numbers in
[movement-check.json](movement-check.json)).

| accuracy ratio                    | development   | test          | fresh         |
| --------------------------------- | ------------- | ------------- | ------------- |
| standing still, today             | 0.26          | 0.32          | 0.43          |
| standing still, with the check    | 0.02          | 0.06          | 0.11          |
| right choreography, today → check | 0.605 → 0.603 | 0.616 → 0.616 | 0.726 → 0.726 |
| own mocap, today → check          | 0.967 → 0.967 | 0.959 → 0.959 | 0.988 → 0.988 |

On the fresh dancers the check cuts the points for standing still by about three quarters and costs
the dancers nothing measurable. It did not meet every criterion fixed beforehand, and it was switched
on in the game afterwards anyway, because it is clearly better than no check. What still gets through
comes from moves the check skips because the choreography hardly moves (20 % of the fresh moves) and
from tracker jitter that passes as movement.

## Fix 3: sequence matching for imported moves

A second attempt at fix 1, together with the movement check, with rating limits from the validation
pairs of the earlier benchmark and only for moves imported from a video
(`src/lib/sequence.ts`, criteria in [preregistration-sequence.md](preregistration-sequence.md),
numbers in [sequence-mocap.json](sequence-mocap.json) and [sequence.json](sequence.json)).

| change against the pose rule    | mocap, Pop and Street Jazz (478 pairs) | tracker, fresh (10 clips) |
| ------------------------------- | -------------------------------------- | ------------------------- |
| gap right − other choreography  | +0.012 (+0.000 to +0.025)              | +0.059 (+0.001 to +0.117) |
| gap right − half a beat late    | +0.007 (−0.001 to +0.016)              | +0.061 (+0.027 to +0.095) |
| ratio of the right choreography | +0.070 (+0.057 to +0.083)              | +0.085 (+0.032 to +0.137) |

The tracker criteria were met. On motion capture both gaps had to grow with an interval above 0,
and both intervals reach 0, so by the rule set beforehand it
should have stayed off. It was **switched on in the game afterwards anyway**, for imported videos. Both the right
and the other choreography earn more points than before: with these limits the rule is more lenient,
and most of the gain in AUC does not arrive in the points. On the fresh clips standing still rises
from 0.11 to 0.13.

## Speed (Apple M4, headless Chrome, 1920 × 1080 video)

| model, delegate | median per frame | 95th percentile |
| --------------- | ---------------- | --------------- |
| lite, GPU       | 10.4 ms          | 13.8 ms         |
| full, GPU       | 11.6 ms          | 18.9 ms         |
| lite, CPU       | 14.5 ms          | 16.4 ms         |
| full, CPU       | 21.0 ms          | 21.4 ms         |

These are not phone numbers.

## Limits

- Studio video of professionals: even light, plain background, whole body in the picture. The
  degraded videos only imitate a living room.
- AIST++ keypoints are reconstructed from several cameras, not measured with markers.
- Short basic dances; few clips per genre; only one other dancer as the cross reference.
- The scoring is evaluated with perfect time alignment between video and reference; camera and
  audio latency are not part of it.
- No phone was measured.

## Reproduce

```sh
# 1. Accept the AIST Dance DB terms of use, then:
bun run fetch-models
bun scripts/tracker/fetch.ts            # videos and cameras
# AIST++ keypoints converted with scripts/aist/convert.py, folder in DANCEBEAT_AIST_JSON_DIR
bun scripts/tracker/make-jobs.ts        # needs ffmpeg
for jobs in main degraded still; do
  bun scripts/tracker/run.ts eval-results/tracker/jobs-$jobs.json --out=eval-results/tracker/runs
done
bun scripts/tracker/check-alignment.ts
bun scripts/tracker/report.ts           # results.json
bun scripts/tracker/compare.ts          # scoring-change.json
bun scripts/tracker/compare-movement.ts # movement-check.json
bun scripts/tracker/compare-sequence.ts # sequence.json
bun scripts/ml/compare-sequence.ts      # sequence-mocap.json (DANCEBEAT_AIST_EXTRA_DIR)
```

The runner needs Google Chrome (`$CHROME` overrides the path). No camera is opened.

`scoring-change.json` was produced when the sequence candidate was evaluated; its code is in
`scripts/tracker/variants.ts`.

## Data and credits

No video, landmark or mocap data is committed, only summary numbers.

- [AIST Dance Video Database](https://aistdancedb.ongaaccel.jp/): S. Tsuchida, S. Fukayama,
  M. Hamasaki, M. Goto, "AIST Dance Video Database", ISMIR 2019.
- [AIST++](https://google.github.io/aistplusplus_dataset/): R. Li, S. Yang, D. A. Ross,
  A. Kanazawa, "AI Choreographer", ICCV 2021.
