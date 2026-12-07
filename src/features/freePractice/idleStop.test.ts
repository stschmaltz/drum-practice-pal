import { describe, expect, it } from 'vitest';
import {
  FREE_PRACTICE_IDLE_MINUTES,
  FREE_PRACTICE_IDLE_MS,
  freePracticeIdleMs,
  idleDeadline,
  IDLE_PAUSED_COPY,
  isIdleAt,
} from './idleStop';

describe('the idle stop', () => {
  const HOUR = 60 * 60 * 1000;

  it('is an hour, and says so', () => {
    expect(FREE_PRACTICE_IDLE_MINUTES).toBe(60);
    expect(FREE_PRACTICE_IDLE_MS).toBe(HOUR);
    expect(IDLE_PAUSED_COPY).toBe('Paused after an hour. Press Play to carry on.');
  });

  it('has no deadline before the click has ever sounded', () => {
    expect(idleDeadline({ soundingSince: null, lastInputAt: null }, HOUR)).toBeNull();
    expect(idleDeadline({ soundingSince: null, lastInputAt: 5000 }, HOUR)).toBeNull();
    expect(isIdleAt(Number.MAX_SAFE_INTEGER, null)).toBe(false);
  });

  it('comes an hour after the click started, when nothing is pressed', () => {
    const deadline = idleDeadline({ soundingSince: 1000, lastInputAt: null }, HOUR);
    expect(deadline).toBe(1000 + HOUR);
    expect(isIdleAt(1000 + HOUR - 1, deadline)).toBe(false);
    expect(isIdleAt(1000 + HOUR, deadline)).toBe(true);
    expect(isIdleAt(1000 + 9 * HOUR, deadline)).toBe(true);
  });

  it('starts again from any press while it plays', () => {
    expect(idleDeadline({ soundingSince: 1000, lastInputAt: 1000 + 40 * 60_000 }, HOUR)).toBe(
      1000 + 40 * 60_000 + HOUR,
    );
  });

  it('counts from the start, not from a press made long before it', () => {
    // The page sat open for hours, then Play was started by something that is no press.
    expect(idleDeadline({ soundingSince: 9 * HOUR, lastInputAt: 1000 }, HOUR)).toBe(10 * HOUR);
  });

  it('a clock set back only makes the wait longer', () => {
    const deadline = idleDeadline({ soundingSince: 5 * HOUR, lastInputAt: null }, HOUR);
    expect(isIdleAt(HOUR, deadline)).toBe(false);
  });

  describe('its length', () => {
    afterEach(() => {
      delete window.__drumPalFreeIdleMs;
    });

    it('is the hour unless a test or QA run has set a shorter one', () => {
      expect(freePracticeIdleMs()).toBe(HOUR);
      window.__drumPalFreeIdleMs = 4000;
      expect(freePracticeIdleMs()).toBe(4000);
    });

    it.each([0, -1, Number.NaN])('ignores an override of %s', (override) => {
      window.__drumPalFreeIdleMs = override;
      expect(freePracticeIdleMs()).toBe(HOUR);
    });
  });
});
