# Movement check: what was fixed before the fresh dancers were scored

The sequence-matching candidate (preregistration.md) failed two of its criteria on the test
dancers and was not adopted. Looking at that run showed a second weakness: somebody who stands
still collects points. On the development dancers, videos of a held first picture (with fresh
sensor noise, run through the tracker) reach an accuracy ratio of 0.26 under today's rule.

## Candidate (chosen on development dancers)

A move is X when the joints travel less than 5 % as far as the choreography's in the second
before the move; moves where the choreography itself travels less than 20 degrees are not checked
(`src/lib/movement.ts`).

| development, front, lite            | today | with the check |
| ----------------------------------- | ----- | -------------- |
| ratio, standing still               | 0.256 | 0.017          |
| ratio, right choreography           | 0.605 | 0.603          |
| ratio, own performance as reference | 0.967 | 0.967          |
| ratio, other choreography           | 0.516 | 0.508          |

## Criteria on fresh dancers (all must hold)

Because the test dancers have been looked at, this is decided on 10 clips of third dancers
(5 genres; Waack has no third dancer with a matching music piece) that no rule was scored on.

1. Standing still: ratio at most 0.05 with the check, and the reduction's 95 % bootstrap interval
   above 0.
2. Right choreography: ratio falls by at most 0.02.
3. Own performance: ratio falls by at most 0.01.
