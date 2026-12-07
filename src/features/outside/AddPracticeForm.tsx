import { useEffect, useId, useRef, type FormEvent } from 'react';
import { ErrorAlert } from '@/components/ErrorAlert';
import { OfflineNote } from '@/components/OfflineNote';
import { SegmentedControl } from '@/components/SegmentedControl';
import {
  buttonClass,
  inputClass,
  labelClass,
  primaryButtonClass,
  sectionHeadingClass,
} from '@/components/styles';
import { dayKeyOf } from '@/features/stats/days';
import { minutesLabel } from '@/features/stats/statLabels';
import { addedSecondsOnDay, appSecondsOnDay, type StatsSession } from '@/features/stats/totals';
import { failureCopy } from '@/lib/errorCopy';
import { isOnline, useOnline } from '@/lib/network';
import { OUTSIDE_NOTE_MAX_LENGTH } from '@/lib/schema';
import {
  DAY_CHOICE_LABELS,
  draftDay,
  isDayRefusal,
  MINUTE_CHOICES,
  parseOutsideForm,
  type AddPracticeState,
  type DayChoice,
  type OutsideDraft,
} from './outsideForm';
import { useAddOutsidePractice, useOutsideAdds } from './useOutsidePractice';

const DAY_CHOICES: readonly DayChoice[] = ['today', 'yesterday', 'picked'];

/** No length chosen: a value none of the choices has, so no radio is checked. */
const NONE_CHOSEN = 0;

/**
 * "Add practice" (Unit 22): practice done away from the app, by hand. In the
 * page, in place of the button that opened it, focusing itself. Online only:
 * Save is off offline with its note, and the handler refuses too. While the
 * save is out every field is locked and a second press does nothing. Its
 * save's state is read from the mutation cache by the entry's id, and the form
 * closes on the save's own promise, so both hold for a form drawn anew.
 */
export function AddPracticeForm({
  sessions,
  now,
  state,
  onChange,
  onDone,
}: {
  /** Every session, for "In the app that day". */
  sessions: readonly StatsSession[];
  now: Date;
  state: AddPracticeState;
  onChange: (change: (current: AddPracticeState) => AddPracticeState) => void;
  /** Saved or cancelled: the opener comes back and takes focus. */
  onDone: () => void;
}) {
  const add = useAddOutsidePractice();
  const adds = useOutsideAdds();
  const { forgetFailure } = adds;
  const mine = adds.of(state.entryId);
  const online = useOnline();
  const { entryId, draft, errors } = state;
  const saving = mine.saving;
  // Set at the press, before React has drawn "Saving…": two presses in one moment send once.
  const sending = useRef(false);
  const headingId = useId();

  const formRef = useRef<HTMLFormElement>(null);
  // In place of its opener: focused itself, not its first field (a phone's keyboard would come up).
  // Drawn anew under focus elsewhere (the page switching layout), it leaves focus where it is.
  useEffect(() => {
    const focused = document.activeElement;
    if (focused === null || focused === document.body)
      formRef.current?.focus({ preventScroll: true });
  }, []);

  const edit = (change: Partial<OutsideDraft>) => {
    if (saving) return;
    onChange((current) => ({ ...current, draft: { ...current.draft, ...change } }));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (saving || sending.current || !isOnline()) return;
    const parsed = parseOutsideForm(draft, now);
    if (!parsed.ok) {
      onChange((current) => ({ ...current, errors: parsed.errors }));
      return;
    }
    onChange((current) => ({ ...current, errors: {} }));
    sending.current = true;
    // The promise, not `mutate`'s callbacks: those are dropped once this form is drawn anew.
    add
      .mutateAsync({ id: entryId, ...parsed.value })
      .then(onDone, () => undefined)
      .finally(() => {
        sending.current = false;
      });
  };

  return (
    <form
      ref={formRef}
      tabIndex={-1}
      aria-labelledby={headingId}
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4 focus:outline-none"
      data-testid="add-practice-form"
    >
      <h3 id={headingId} className={sectionHeadingClass}>
        Add practice
      </h3>
      <p className="-mt-2 text-sm text-ink-muted">
        Time you practised away from the app: a lesson, a pad, a rehearsal.
      </p>
      <DayField
        draft={draft}
        now={now}
        sessions={sessions}
        error={errors.day}
        locked={saving}
        edit={edit}
      />
      <TimeField draft={draft} error={errors.time} locked={saving} edit={edit} />
      <NoteField draft={draft} error={errors.note} locked={saving} edit={edit} />
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          className={primaryButtonClass}
          disabled={!online}
          aria-disabled={saving || undefined}
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button
          type="button"
          className={buttonClass}
          aria-disabled={saving || undefined}
          onClick={() => {
            if (saving) return;
            // A failure this form said goes with it, not on to the page (AddPracticeOutcome).
            forgetFailure();
            onDone();
          }}
        >
          Cancel
        </button>
      </div>
      {!online && (
        <OfflineNote>You're offline. Practice can be added once you're back online.</OfflineNote>
      )}
      {mine.error !== null && (
        <ErrorAlert>Couldn't add the practice. {failureCopy(mine.error)}</ErrorAlert>
      )}
    </form>
  );
}

interface FieldProps {
  draft: OutsideDraft;
  error: string | undefined;
  /** A save is on its way: the field takes nothing. */
  locked: boolean;
  edit: (change: Partial<OutsideDraft>) => void;
}

/**
 * When: today, yesterday or a day picked, with the app's own time that day
 * and what was already added by hand, so nothing is added twice.
 */
function DayField({
  draft,
  now,
  sessions,
  error,
  locked,
  edit,
}: FieldProps & { now: Date; sessions: readonly StatsSession[] }) {
  const legendId = useId();
  const dateId = useId();
  const errorId = useId();
  const day = draftDay(draft, now);
  const inApp = isDayRefusal(day) ? 0 : appSecondsOnDay(sessions, day);
  const added = isDayRefusal(day) ? 0 : addedSecondsOnDay(sessions, day);
  return (
    <fieldset className="flex flex-col gap-2" aria-describedby={error ? errorId : undefined}>
      <legend id={legendId} className={`${labelClass} mb-2`}>
        When
      </legend>
      <SegmentedControl
        labelledBy={legendId}
        options={DAY_CHOICES.map((value) => ({ value, label: DAY_CHOICE_LABELS[value] }))}
        value={draft.day}
        disabled={locked}
        onChange={(value) => edit({ day: value })}
        className="self-start"
      />
      {draft.day === 'picked' && (
        <label htmlFor={dateId} className="flex flex-col gap-1">
          <span className={labelClass}>Day</span>
          <input
            id={dateId}
            type="date"
            className={`${inputClass} self-start`}
            max={dayKeyOf(now)}
            value={draft.pickedDay}
            readOnly={locked}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => edit({ pickedDay: event.target.value })}
          />
        </label>
      )}
      {inApp > 0 && (
        <p className="text-sm text-ink-soft" data-testid="in-app-that-day">
          In the app that day: {minutesLabel(inApp)}
        </p>
      )}
      {added > 0 && (
        <p className="text-sm text-ink-soft" data-testid="added-that-day">
          Added that day: {minutesLabel(added)}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-sm text-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/** How long: a choice of 15 to 60 minutes, or a time typed, which takes the choice's place. */
function TimeField({ draft, error, locked, edit }: FieldProps) {
  const legendId = useId();
  const typedId = useId();
  const errorId = useId();
  return (
    <fieldset className="flex flex-col gap-2" aria-describedby={error ? errorId : undefined}>
      <legend id={legendId} className={`${labelClass} mb-2`}>
        How long
      </legend>
      <SegmentedControl
        labelledBy={legendId}
        options={MINUTE_CHOICES.map((value) => ({ value, label: `${value} min` }))}
        value={draft.chosenMinutes ?? NONE_CHOSEN}
        disabled={locked}
        // A choice clears a typed time, so the field never says one thing while another is saved.
        onChange={(value) => edit({ chosenMinutes: value, typedTime: '' })}
        className="self-start"
      />
      <label htmlFor={typedId} className="flex flex-col gap-1">
        <span className={labelClass}>Or type a time</span>
        <input
          id={typedId}
          type="text"
          // The whole keyboard: "1h 30" needs letters, "1:30" a colon (as "Type a time" does).
          inputMode="text"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          autoComplete="off"
          placeholder="90, 1h 30"
          className={`${inputClass} w-40`}
          value={draft.typedTime}
          readOnly={locked}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          // Typing takes the choice's place, so what is saved is what is on show.
          onChange={(event) => edit({ typedTime: event.target.value, chosenMinutes: null })}
        />
      </label>
      {error && (
        <p id={errorId} className="text-sm text-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/** What (optional): a few words, kept to the column's length. */
function NoteField({ draft, error, locked, edit }: FieldProps) {
  const noteId = useId();
  const errorId = useId();
  return (
    <label htmlFor={noteId} className="flex flex-col gap-1">
      <span className={labelClass}>What (optional)</span>
      <input
        id={noteId}
        type="text"
        autoComplete="off"
        placeholder="Drumeo: paradiddles"
        maxLength={OUTSIDE_NOTE_MAX_LENGTH}
        className={`${inputClass} max-w-md`}
        value={draft.note}
        readOnly={locked}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => edit({ note: event.target.value })}
      />
      {error && (
        <span id={errorId} className="text-sm text-danger">
          {error}
        </span>
      )}
    </label>
  );
}
