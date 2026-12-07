import { describe, expect, it } from 'vitest';
import { DURATION_COPY } from './practiceDuration';
import {
  DAY_COPY,
  draftDay,
  emptyOutsideDraft,
  entryDayLabel,
  ENTRIES_FIRST_SHOWN,
  ENTRIES_PER_PAGE,
  moreEntriesCount,
  newestEntriesFirst,
  NOTE_COPY,
  outsideEntryName,
  outsideSessionOf,
  OUTSIDE_FIELDS,
  OUTSIDE_SELECT,
  parseOutsideForm,
  type OutsideDraft,
} from './outsideForm';

// Local time, so the day is the same in every zone the tests run in.
const now = new Date(2026, 10, 26, 21, 30);
const draft = (change: Partial<OutsideDraft> = {}): OutsideDraft => ({
  ...emptyOutsideDraft(now),
  chosenMinutes: 30,
  ...change,
});

it('selects the columns it names', () => {
  expect(OUTSIDE_SELECT.split(', ')).toEqual([...OUTSIDE_FIELDS]);
});

describe('emptyOutsideDraft', () => {
  it('opens on today, with nothing chosen and the date field on the day before yesterday', () => {
    expect(emptyOutsideDraft(now)).toEqual({
      day: 'today',
      pickedDay: '2026-11-24',
      chosenMinutes: null,
      typedTime: '',
      note: '',
    });
  });
});

describe('draftDay', () => {
  it.each([
    ['today', '', '2026-11-26'],
    ['yesterday', '', '2026-11-25'],
    ['picked', '2026-11-26', '2026-11-26'],
    ['picked', '2025-02-28', '2025-02-28'],
    ['picked', '', 'noDay'],
    ['picked', '2026-02-30', 'noDay'],
    ['picked', '26/11/2026', 'noDay'],
    ['picked', '2026-11-27', 'afterToday'],
  ] as const)('%s with %j is %s', (day, pickedDay, expected) => {
    expect(draftDay({ day, pickedDay }, now)).toBe(expected);
  });

  it('steps back across a month and a year end', () => {
    expect(draftDay({ day: 'yesterday', pickedDay: '' }, new Date(2027, 0, 1, 8))).toBe(
      '2026-12-31',
    );
  });
});

describe('parseOutsideForm', () => {
  it('gives the row: the day as a date, the minutes, and the note trimmed', () => {
    expect(parseOutsideForm(draft({ note: '  Drumeo: paradiddles ' }), now)).toEqual({
      ok: true,
      value: { practised_on: '2026-11-26', minutes: 30, note: 'Drumeo: paradiddles' },
    });
  });

  it('sends an empty note as none', () => {
    expect(parseOutsideForm(draft({ note: '   ' }), now)).toMatchObject({
      ok: true,
      value: { note: null },
    });
  });

  it('takes a typed time over a choice', () => {
    expect(parseOutsideForm(draft({ typedTime: '1h 30' }), now)).toMatchObject({
      ok: true,
      value: { minutes: 90 },
    });
  });

  it('refuses with every reason at once, in fixed copy, and sends nothing', () => {
    expect(
      parseOutsideForm(
        draft({ day: 'picked', pickedDay: '2026-11-27', typedTime: '0', note: 'x'.repeat(81) }),
        now,
      ),
    ).toEqual({
      ok: false,
      errors: { day: DAY_COPY.afterToday, time: DURATION_COPY.tooShort, note: NOTE_COPY },
    });
  });

  it.each([
    ['nothing chosen', { chosenMinutes: null }, DURATION_COPY.empty],
    ['over a day', { typedTime: '25h' }, DURATION_COPY.tooLong],
    ['not a time', { typedTime: 'a while' }, DURATION_COPY.notATime],
  ])('refuses %s', (_name, change, copy) => {
    expect(parseOutsideForm(draft(change), now)).toEqual({ ok: false, errors: { time: copy } });
  });
});

describe('the entry in the list of every session', () => {
  it('is marked and counts its minutes as seconds, its day kept as a date', () => {
    const row = { id: 'e1', practised_on: '2026-11-26', minutes: 45, note: null, created_at: 'x' };
    expect(outsideSessionOf(row)).toEqual({ ...row, kind: 'outside', duration_seconds: 2700 });
  });

  it('is named "Outside the app", with its note', () => {
    expect(outsideEntryName(null)).toBe('Outside the app');
    expect(outsideEntryName('Drumeo')).toBe('Outside the app · Drumeo');
  });
});

describe('entryDayLabel', () => {
  it.each([
    ['2026-11-26', 'Today'],
    ['2026-11-25', 'Yesterday'],
    ['2026-11-20', 'Nov 20'],
    ['2025-11-20', 'Nov 20, 2025'],
  ])('%s is %s', (day, label) => {
    expect(entryDayLabel(day, now)).toBe(label);
  });
});

describe('newestEntriesFirst', () => {
  it('orders by day, then by when added, then by id', () => {
    const entry = (id: string, practised_on: string, created_at: string) => ({
      id,
      practised_on,
      created_at,
    });
    const sorted = newestEntriesFirst([
      entry('a', '2026-11-20', '2026-11-26T10:00:00Z'),
      entry('b', '2026-11-26', '2026-11-26T09:00:00Z'),
      entry('c', '2026-11-26', '2026-11-26T11:00:00Z'),
      entry('d', '2026-11-26', '2026-11-26T11:00:00Z'),
    ]);
    expect(sorted.map((each) => each.id)).toEqual(['c', 'd', 'b', 'a']);
  });
});

describe('moreEntriesCount (QA fix round 1)', () => {
  it('shows three first, then twenty at a time', () => {
    expect(ENTRIES_FIRST_SHOWN).toBe(3);
    expect(ENTRIES_PER_PAGE).toBe(20);
  });

  it.each([
    [3, 3, 0],
    [3, 4, 1],
    [3, 23, 20],
    [3, 365, 20],
    [23, 365, 20],
    [363, 365, 2],
    [365, 365, 0],
    // An entry deleted past the end of what is shown.
    [30, 25, 0],
  ])('with %i of %i shown, offers %i more', (shown, total, more) => {
    expect(moreEntriesCount(shown, total)).toBe(more);
  });
});
