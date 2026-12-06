# Earlier benchmark: can a learned model score better?

Before the [tracker benchmark](README.md), a benchmark on motion capture alone asked whether a
small model tells matching from non-matching dancing better than rules written by hand. It runs on
AIST++ keypoints projected to 2D; no tracker is involved.

**Task.** For a move, score a player window against a reference window. Main metric: AUC of the
right choreography against another choreography, both on the beat.

**Protocol.** Splits hold out dancers and choreographies together; 95 % intervals come from a
bootstrap over choreography classes. B0 is the game's rule (best single pose), B1 dynamic time
warping over the second before the move, B1* the same with its band chosen on validation data.

## Round 1: 815 clips, 90,995 test pairs

| method | AUC   | 95 % interval |
| ------ | ----- | ------------- |
| B0     | 0.644 | 0.615-0.676   |
| B1     | 0.707 | 0.668-0.750   |

B1 − B0: +0.063 (+0.044 to +0.086).

## Round 2: a new test on two unused genres (Pop, Street Jazz)

| method                | AUC   |
| --------------------- | ----- |
| B0                    | 0.737 |
| B1                    | 0.791 |
| B1*                   | 0.797 |
| model of round 1      | 0.781 |
| model of round 2 (v2) | 0.821 |

v2 − B0 is +0.084 (+0.044 to +0.123). Against the strong baseline, v2 − B1* is only +0.024
(−0.020 to +0.068): below the +0.05 it had to reach, with an interval that includes zero. **The
learned model did not clearly beat a good baseline**, and it is not used in the game.

## Reproducing

Rerunning round 1 gave byte-identical `metrics.json` and `alignment.json`. The round 2 report was
recomputed from the stored model scores; the models were not retrained.

```sh
bun run ml-bench      # round 1 baselines
bun run ml-export     # features for scripts/ml/train.py (venv: scripts/ml/requirements.txt)
bun run ml-export-v2  # round 2
bun run ml-select
bun run ml-report-v2
```

Script comments and console output of `scripts/ml` are in German.
