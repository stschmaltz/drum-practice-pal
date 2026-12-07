/**
 * Practice outside the app (Unit 22): the outside_practice columns the app
 * reads and writes, the entry as it sits in the list of every session, and
 * the "Add practice" form's rules. No client import, so the API module, the
 * components and node tests share it.
 */
import { shortDate } from '@/features/stats/dateLabels';
import { addDays, dateOfDayKey, dayKeyOf, daysBetween, type DayKey } from '@/features/stats/days';
import type { Database } from '@/lib/database.types';
import { randomUuid } from '@/lib/randomUuid';
import { OUTSIDE_NOTE_MAX_LENGTH } from '@/lib/schema';
import { DURATION_COPY, parsePracticeDuration, type DurationRefusal } from './practiceDuration';

type OutsideRow = Database['public']['Tables']['outside_practice']['Row'];
type OutsideInsert = Database['public']['Tables']['outside_practice']['Insert'];

export const OUTSIDE_FIELDS = [
  'id',
  'practised_on',
  'minutes',
  'note',
  'created_at',
] as const satisfies readonly (keyof OutsideRow)[];

/** A literal, so supabase-js can type the selected row. Tested against OUTSIDE_FIELDS. */
export const OUTSIDE_SELECT = 'id, practised_on, minutes, note, created_at';

export type OutsidePracticeRow = Pick<OutsideRow, (typeof OUTSIDE_FIELDS)[number]>;

/** The columns a client may insert (the outside_practice insert grant). created_at is the server's. */
export const OUTSIDE_INSERT_FIELDS = [
  'id',
  'user_id',
  'practised_on',
  'minutes',
  'note',
] as const satisfies readonly (keyof OutsideInsert)[];

/** What the form sends; the user id is the API's to add. */
export type NewOutsidePractice = Required<
  Pick<OutsideInsert, Exclude<(typeof OUTSIDE_INSERT_FIELDS)[number], 'user_id'>>
>;

/**
 * An entry as it sits in the list of every session: the row, marked
 * `kind: 'outside'` as it is read, with its minutes as the seconds every
 * total adds up. Its day is `practised_on`, a date and never an instant
 * (`sessionDay`).
 */
export type OutsideSession = OutsidePracticeRow & { kind: 'outside'; duration_seconds: number };

export function outsideSessionOf(row: OutsidePracticeRow): OutsideSession {
  return { ...row, kind: 'outside', duration_seconds: row.minutes * 60 };
}

/** The length choices offered before typing one. */
export const MINUTE_CHOICES = [15, 30, 45, 60] as const;

/** The day choices: today, yesterday, or a day picked on the date field. */
export type DayChoice = 'today' | 'yesterday' | 'picked';

export const DAY_CHOICE_LABELS: Record<DayChoice, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  picked: 'Another day',
};

/** What the form holds as it is filled in. */
export interface OutsideDraft {
  day: DayChoice;
  /** The date field's value ("YYYY-MM-DD", or "" when cleared); read only for `picked`. */
  pickedDay: string;
  /** A length chosen from MINUTE_CHOICES, or null when a time is typed or nothing is chosen. */
  chosenMinutes: number | null;
  /** A typed time; when it holds anything it is what is saved. */
  typedTime: string;
  note: string;
}

/** The form as it opens: today, nothing chosen, the date field on the day before yesterday. */
export function emptyOutsideDraft(now: Date): OutsideDraft {
  return {
    day: 'today',
    pickedDay: dayKeyOf(addDays(now, -2)),
    chosenMinutes: null,
    typedTime: '',
    note: '',
  };
}

export type DayRefusal = 'noDay' | 'afterToday';

export const DAY_COPY: Record<DayRefusal, string> = {
  noDay: 'Pick the day you practised.',
  afterToday: 'Pick today or an earlier day.',
};

export const NOTE_COPY = `Keep the note to ${OUTSIDE_NOTE_MAX_LENGTH} characters.`;

export interface OutsideFormErrors {
  day?: string;
  time?: string;
  note?: string;
}

/**
 * What an open "Add practice" form holds: its entry's id (made once per form,
 * so a save sent again after a lost answer adds the entry once), what was
 * typed, and what was refused. Kept by the page, not the form (Copilot on
 * #59): the empty Stats page and the full one draw the form in different
 * places, so a switch between them while it is open (its last entry deleted,
 * the first one arriving by a read) draws a new form, which must be the same
 * form to the user and to the server.
 */
export interface AddPracticeState {
  entryId: string;
  draft: OutsideDraft;
  errors: OutsideFormErrors;
}

export function newAddPractice(now: Date): AddPracticeState {
  return { entryId: randomUuid(), draft: emptyOutsideDraft(now), errors: {} };
}

export type ParsedOutsideForm =
  { ok: true; value: Omit<NewOutsidePractice, 'id'> } | { ok: false; errors: OutsideFormErrors };

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The day the draft names, as a `DayKey`, or why it can't be saved. Never after the device's today. */
export function draftDay(
  draft: Pick<OutsideDraft, 'day' | 'pickedDay'>,
  now: Date,
): DayKey | DayRefusal {
  if (draft.day === 'today') return dayKeyOf(now);
  if (draft.day === 'yesterday') return dayKeyOf(addDays(now, -1));
  const match = DAY_KEY.exec(draft.pickedDay);
  if (!match) return 'noDay';
  const [, year = '', month = '', day = ''] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  // A date the calendar doesn't have ("2026-02-30") rolls into another month: refuse it.
  if (dayKeyOf(date) !== draft.pickedDay) return 'noDay';
  return draft.pickedDay > dayKeyOf(now) ? 'afterToday' : draft.pickedDay;
}

/** Whether `draftDay` refused the day rather than naming one. */
export function isDayRefusal(value: string): value is DayRefusal {
  return value === 'noDay' || value === 'afterToday';
}

/** The minutes the draft names: a typed time wins over a choice, since typing clears the choice. */
export function draftMinutes(
  draft: Pick<OutsideDraft, 'chosenMinutes' | 'typedTime'>,
): number | DurationRefusal {
  if (draft.typedTime.trim() !== '') {
    const typed = parsePracticeDuration(draft.typedTime);
    return typed.ok ? typed.minutes : typed.reason;
  }
  return draft.chosenMinutes ?? 'empty';
}

/** The row to save, or every reason it can't be. An empty note is sent as none. */
export function parseOutsideForm(draft: OutsideDraft, now: Date): ParsedOutsideForm {
  const errors: OutsideFormErrors = {};
  const day = draftDay(draft, now);
  if (isDayRefusal(day)) errors.day = DAY_COPY[day];
  const minutes = draftMinutes(draft);
  if (typeof minutes !== 'number') errors.time = DURATION_COPY[minutes];
  const note = draft.note.trim();
  if (note.length > OUTSIDE_NOTE_MAX_LENGTH) errors.note = NOTE_COPY;
  if (isDayRefusal(day) || typeof minutes !== 'number' || errors.note) return { ok: false, errors };
  return { ok: true, value: { practised_on: day, minutes, note: note === '' ? null : note } };
}

/**
 * Newest first, as "Added by you" lists them: by day, then by when they were
 * added, then by id so equal entries keep their place between renders.
 */
export function newestEntriesFirst<
  T extends Pick<OutsidePracticeRow, 'practised_on' | 'created_at' | 'id'>,
>(entries: readonly T[]): T[] {
  return [...entries].sort(
    (a, b) =>
      b.practised_on.localeCompare(a.practised_on) ||
      Date.parse(b.created_at) - Date.parse(a.created_at) ||
      a.id.localeCompare(b.id),
  );
}

/** Entries "Added by you" shows before its first "Show more". */
export const ENTRIES_FIRST_SHOWN = 3;

/** Entries each "Show more" adds: a few weeks of lessons, never a year at once (QA fix round 1). */
export const ENTRIES_PER_PAGE = 20;

/** How many more entries "Show n more" adds with `shown` of `total` on show: 0 offers nothing. */
export function moreEntriesCount(shown: number, total: number): number {
  return Math.max(0, Math.min(ENTRIES_PER_PAGE, total - shown));
}

/** What an entry is called where a loop's or a song's name would be: "Outside the app", with its note. */
export const OUTSIDE_NAME = 'Outside the app';

export function outsideEntryName(note: string | null): string {
  return note === null ? OUTSIDE_NAME : `${OUTSIDE_NAME} · ${note}`;
}

/**
 * An entry's day in "Added by you": "Today", "Yesterday", then the date
 * ("Nov 20", the year only when it isn't this one). From the date itself,
 * never an instant.
 */
export function entryDayLabel(day: DayKey, now: Date): string {
  const date = dateOfDayKey(day);
  const ago = daysBetween(date, now);
  if (ago === 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  return shortDate(date, now);
}
