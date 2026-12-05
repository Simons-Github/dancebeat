# Scoring change: what was fixed before the test dancers were scored with it

Written after the baseline run and the comparison of variants on the **development** dancers, and
before any variant was run on the **test** dancers. The test numbers of today's rule were already
known (preview of the report).

## Weakness found

The tracker is not the weak point on frontal studio video; the scoring rule is. On the development
dancers a different choreography of the same genre and music earns an accuracy ratio of 0.52, the
right one (danced as reference by another dancer) 0.61. The same gap appears with mocap as the
player, so a better tracker would not close it.

## Candidate (chosen on development dancers)

Sequence matching instead of the best single pose: dynamic time warping over [move − 750 ms,
move + 250 ms] at 10 Hz, band 1 step (`src/lib/sequence.ts`), with rating limits 25 / 34 / 44 / 55
degrees instead of 15 / 30 / 45 / 60. The limits were set so that the right choreography keeps
today's accuracy ratio on the development dancers.

| development, front, lite            | today | candidate |
| ----------------------------------- | ----- | --------- |
| AUC right vs. other choreography    | 0.605 | 0.704     |
| AUC on time vs. half a beat late    | 0.529 | 0.630     |
| ratio, own performance as reference | 0.967 | 0.993     |
| ratio, right choreography           | 0.605 | 0.619     |
| ratio, other choreography           | 0.516 | 0.474     |

## Criteria on the test dancers (all must hold to adopt it)

1. AUC right vs. other choreography rises; 95 % bootstrap interval of the difference above 0.
2. AUC on time vs. half a beat late rises; interval of the difference above 0.
3. The gap "ratio right − ratio other" grows; interval of the difference above 0.
4. Ratio of the right choreography falls by at most 0.03.
5. Ratio of the own performance stays at least 0.95.

Reported either way, without being a criterion: a player who just stands still.

## Limits

12 test clips from 6 genres, one other dancer per reference, studio video.
