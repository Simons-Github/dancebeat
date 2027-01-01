# Sequence matching for imported moves: what was fixed before it was scored

Written after the comparison on the **development** dancers, and before this candidate was scored
on the fresh dancers, on the test dancers or on Pop and Street Jazz.

## Candidate

Dynamic time warping over [move − 750 ms, move + 250 ms] at 10 Hz, band 1 step
(`src/lib/sequence.ts`), together with the movement check. In the game only for moves imported
from a video; generated choreographies keep the pose rule, because their transitions were built
on the premise that only the held pose is scored.

Band and rating limits (24 / 37 / 50 / 60 degrees) come from the validation pairs of the earlier
benchmark (motion capture, 8 genres): the limits give the right choreography the same shares of
PERFECT to OK as the pose rule. This differs from the rejected candidate in
[preregistration.md](preregistration.md), which had limits from 12 clips and no movement check.

Baseline in every row: the pose rule **with** the movement check.

| development, front, lite            | pose  | sequence |
| ----------------------------------- | ----- | -------- |
| ratio, right choreography           | 0.603 | 0.653    |
| ratio, other choreography           | 0.508 | 0.522    |
| ratio, right, half a beat late      | 0.582 | 0.574    |
| ratio, own performance as reference | 0.967 | 0.990    |
| ratio, standing still               | 0.017 | 0.021    |

The gap "right − other" grows by 0.036, but its interval (−0.016 to +0.089) includes 0.

## Criteria (all must hold to switch it on)

**A. Motion capture, Pop and Street Jazz** (`scripts/ml/compare-sequence.ts`), whole clips through
the game's `Scorer`, bootstrap over the 20 choreography classes:

1. The gap "right − other choreography" grows, 95 % interval above 0.
2. The gap "right − half a beat late" grows, 95 % interval above 0.
3. The ratio of the right choreography falls by at most 0.03.

**B. Tracker, 10 fresh clips** (`scripts/tracker/compare-sequence.ts`):

4. Both gaps grow (value only: 10 clips are too few for an interval above 0).
5. The ratio of the right choreography falls by at most 0.03.
6. The ratio of the own performance stays at least 0.95.
7. The ratio for standing still rises by at most 0.03.

## Limits

- Neither set is untouched. On Pop and Street Jazz, sequence matching with wider bands (200 and
  400 ms) already beat the pose rule in AUC, so a gain in criterion 1 is expected. The fresh clips
  were used for the movement check, never for sequence matching.
- The 12 test clips are reported, but decide nothing: an earlier version was rejected on them.
- "Right choreography, other dancer" is not "danced well". Only recordings with human ratings can
  show whether the score feels fairer.
