import { describe, expect, it } from 'vitest';
import { giveOut, NO_SHARES, ownedBy, ownersOf, type SessionShares } from './sessionShares';
import { freeTarget, type OpenSession } from './sessionTracker';

const open = (id: string, playedMs: number): OpenSession => ({
  id,
  target: freeTarget(),
  startedAt: 0,
  playedMs,
  speedTimes: [],
  playingSince: null,
  repeats: 0,
  speedRatio: 1,
});

/** One session, as `[whose the time is from here, seconds played under it]` in order. */
function share(...parts: [owner: string | null, seconds: number][]): SessionShares {
  let shares = NO_SHARES;
  let playedMs = 0;
  for (const [owner, seconds] of parts) {
    shares = ownedBy(giveOut(shares, open('s', playedMs), 0), open('s', playedMs), owner);
    playedMs += seconds * 1000;
  }
  return giveOut(shares, open('s', playedMs), 0);
}

describe('whose practice a session is', () => {
  it('gives a routine only what was played in it, before or after it', () => {
    const cases: [parts: [string | null, number][], owners: string[]][] = [
      [[['a', 30]], ['a']],
      [[['a', 29]], []],
      [[[null, 45]], []],
      // A click going before the routine was started, or after it was ended.
      [
        [
          [null, 20],
          ['a', 40],
        ],
        ['a'],
      ],
      [
        [
          ['a', 20],
          [null, 40],
        ],
        [],
      ],
      // Two goes at it, and a go at another in the same short session.
      [
        [
          ['a', 15],
          ['a', 15],
        ],
        ['a'],
      ],
      [
        [
          ['a', 20],
          ['b', 30],
          ['a', 10],
        ],
        ['b', 'a'],
      ],
    ];
    for (const [parts, owners] of cases)
      expect(ownersOf(share(...parts), 30).sort(), JSON.stringify(parts)).toEqual(owners.sort());
  });

  it('carries nothing from one session into the next', () => {
    const first = share(['a', 25]);
    const second = ownedBy(first, open('next', 0), 'a');
    expect(ownersOf(giveOut(second, open('next', 10_000), 0), 30)).toEqual([]);
    expect(ownedBy(first, null, 'a')).toBe(NO_SHARES);
  });
});
