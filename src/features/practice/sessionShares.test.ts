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

const names = (shares: SessionShares) => ownersOf(shares, 30).map(({ owner }) => owner);

/** One session, as `[whose the time is from here, seconds played under it]` in order. */
function share(...parts: [owner: string | null, seconds: number][]): SessionShares {
  let shares = NO_SHARES;
  let playedMs = 0;
  for (const [owner, seconds] of parts) {
    shares = ownedBy(giveOut(shares, open('s', playedMs), 0), open('s', playedMs), owner, 0);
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
      expect(names(share(...parts)).sort(), JSON.stringify(parts)).toEqual(owners.sort());
  });

  it('carries nothing from one session into the next', () => {
    const first = share(['a', 25]);
    const second = ownedBy(first, open('next', 0), 'a', 0);
    expect(names(giveOut(second, open('next', 10_000), 0))).toEqual([]);
    expect(ownedBy(first, null, 'a', 0)).toBe(NO_SHARES);
  });

  it('says when a share began: as its first sound did, not the session or a later go', () => {
    /** Paused with so much played, or playing since then with that much banked. */
    const at = (playedMs: number, playingSince: number | null = null) => ({
      ...open('s', playedMs),
      playingSince,
    });
    let shares = ownedBy(NO_SHARES, at(0, 0), null, 0);
    shares = ownedBy(giveOut(shares, at(0, 0), 20_000), at(20_000), 'a', 20_000);
    // Nothing is played for an hour, then two goes.
    for (const start of [3_600_000, 7_200_000]) {
      const banked = start === 3_600_000 ? 20_000 : 40_000;
      shares = ownedBy(giveOut(shares, at(banked), start), at(banked, start), 'a', start);
      shares = giveOut(shares, at(banked, start), start + 20_000);
    }
    expect(ownersOf(shares, 30)).toEqual([{ owner: 'a', since: 3_600_000 }]);

    // Started, slept through unheard, and heard from later on: nothing was played before that.
    const asleep = ownedBy(NO_SHARES, at(0, 0), 'a', 0);
    const heard = giveOut(asleep, at(0, 9_000_000), 9_040_000);
    expect(ownersOf(heard, 30)).toEqual([{ owner: 'a', since: 9_000_000 }]);
  });
});
