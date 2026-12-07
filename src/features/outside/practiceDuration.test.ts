import { describe, expect, it } from 'vitest';
import { DURATION_COPY, parsePracticeDuration } from './practiceDuration';

describe('parsePracticeDuration', () => {
  it.each([
    ['90', 90],
    [' 45 ', 45],
    ['1', 1],
    ['1440', 1440],
    ['45m', 45],
    ['45 min', 45],
    ['45 minutes', 45],
    ['1h', 60],
    ['2h', 120],
    ['1h 30', 90],
    ['1h30', 90],
    ['1h30m', 90],
    ['1H30M', 90],
    ['1 h 30 min', 90],
    ['1 hour 5 minutes', 65],
    ['2 hours', 120],
    ['1hr 15', 75],
    ['24h', 1440],
    ['23h 59m', 1439],
    ['1:30', 90],
    ['0:45', 45],
    ['24:00', 1440],
    ['007', 7],
  ])('takes %j as %i minutes', (text, minutes) => {
    expect(parsePracticeDuration(text)).toEqual({ ok: true, minutes });
  });

  it.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['abc', 'notATime'],
    ['h', 'notATime'],
    ['m', 'notATime'],
    ['1.5', 'notATime'],
    ['1.5h', 'notATime'],
    ['-30', 'notATime'],
    ['1h 60', 'notATime'],
    ['1h 90m', 'notATime'],
    ['1:60', 'notATime'],
    ['1:5', 'notATime'],
    ['30s', 'notATime'],
    ['1h 30 extra', 'notATime'],
    ['90 90', 'notATime'],
    ['0', 'tooShort'],
    ['0m', 'tooShort'],
    ['0:00', 'tooShort'],
    ['0h', 'tooShort'],
    ['1441', 'tooLong'],
    ['24:01', 'tooLong'],
    ['25h', 'tooLong'],
    ['24h 1', 'tooLong'],
    ['99999999999999999999', 'tooLong'],
  ])('refuses %j (%s), never clamping it', (text, reason) => {
    expect(parsePracticeDuration(text)).toEqual({ ok: false, reason });
  });

  it('says each refusal in fixed copy', () => {
    for (const copy of Object.values(DURATION_COPY)) expect(copy).toMatch(/\.$/);
  });
});
