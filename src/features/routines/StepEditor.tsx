import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  buttonClass,
  focusRing,
  inputClass,
  primaryButtonClass,
  quietButtonClass,
  smallHeadingClass,
} from '@/components/styles';
import type { FreeMeter } from '@/features/freePractice/clickScore';
import type { FreePractice } from '@/features/freePractice/freePractices';
import { randomUuid } from '@/lib/randomUuid';
import { SongStepPicker } from './SongStepPicker';
import { DurationField, InstructionField } from './StepFields';
import type { RoutineStep } from './routine';
import {
  swapChoices,
  swapToDrill,
  swapToPractice,
  swapToSong,
  type StepEdit,
  type Swap,
} from './stepEdit';

/** What a click or backing step can be swapped for. Left out for a song's step. */
export interface Exercises {
  practices: readonly FreePractice[];
  /** The meter an exercise's click was last played in. */
  lastMeter: (practiceId: string) => FreeMeter | null;
}

/**
 * Changes the step being played, in its own card. Nothing happens to the run until one
 * of the two buttons, so the click plays on under it. Its group takes focus, not a field,
 * which would bring a phone's keyboard up over the choices.
 */
export function StepEditor({
  step,
  exercises,
  swapping = false,
  draft,
  keepable,
  onApply,
  onCancel,
}: {
  step: RoutineStep;
  exercises?: Exercises;
  /** Opens on the choices: the step has nothing to play. */
  swapping?: boolean;
  /** The run is of an unsaved draft, which takes the change itself. */
  draft: boolean;
  /** False once the routine was changed on another device. */
  keepable: boolean;
  onApply: (edit: StepEdit, keep: boolean) => void;
  onCancel: () => void;
}) {
  const [words, setWords] = useState({ label: step.label, cue: step.cue, minutes: step.minutes });
  const [swap, setSwap] = useState<Swap | null>(null);
  const [choosing, setChoosing] = useState(swapping);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    panel.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView?.({ block: 'nearest' });
  }, [choosing]);

  function choose(next: Swap) {
    setSwap(next);
    setWords({ ...words, label: next.label, cue: next.cue });
    setChoosing(false);
  }
  // Straight back out, where the choices were all there was to open.
  const leaveChoices = swapping && !swap ? onCancel : () => setChoosing(false);
  const named = !!words.label.trim();
  function apply(keep: boolean) {
    if (named) onApply({ words, swap }, keep);
  }
  /** From the fields too: whatever was typed is let go, as by Cancel. */
  function closeOnEscape(event: KeyboardEvent) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    onCancel();
  }

  if (choosing && !exercises)
    return (
      <div
        ref={panel}
        tabIndex={-1}
        className={`${focusRing} rounded-control`}
        onKeyDown={closeOnEscape}
      >
        <SongStepPicker
          onCancel={leaveChoices}
          onPick={(song, label) => choose(swapToSong(step, song, label))}
        />
      </div>
    );
  return (
    <div
      ref={panel}
      role="group"
      aria-label={choosing ? 'Swap for' : 'Change this step'}
      tabIndex={-1}
      className={`${focusRing} min-w-0 space-y-2 rounded-control`}
      onKeyDown={closeOnEscape}
    >
      {choosing && exercises ? (
        <SwapList step={step} exercises={exercises} onPick={choose} onCancel={leaveChoices} />
      ) : (
        <>
          <div className="flex items-center gap-2">
            <input
              className={`${inputClass} min-w-0 flex-1 font-semibold`}
              aria-label="Name"
              maxLength={1024}
              value={words.label}
              onChange={(event) => setWords({ ...words, label: event.currentTarget.value })}
            />
            <button
              type="button"
              className={`${buttonClass} shrink-0 px-3!`}
              onClick={() => setChoosing(true)}
            >
              {exercises ? 'Swap for' : 'Replace'}
            </button>
          </div>
          <InstructionField cue={words.cue} onChange={(cue) => setWords({ ...words, cue })} />
          <DurationField
            minutes={words.minutes}
            onChange={(minutes) => setWords({ ...words, minutes })}
          />
          {!keepable && <p className="text-ink-soft">This routine changed on another device.</p>}
          {!named && <p className="text-ink-soft">Give the step a name.</p>}
          <div className="flex flex-wrap items-center gap-1">
            {keepable && (
              <button
                type="button"
                className={`${primaryButtonClass} grow px-3!`}
                aria-disabled={!named}
                onClick={() => apply(true)}
              >
                {draft ? 'Update draft' : 'Save to routine'}
              </button>
            )}
            <button
              type="button"
              className={`${keepable ? buttonClass : primaryButtonClass} grow px-3!`}
              aria-disabled={!named}
              onClick={() => apply(false)}
            >
              Just this time
            </button>
            <button type="button" className={`${quietButtonClass} px-2!`} onClick={onCancel}>
              Cancel
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function SwapList({
  step,
  exercises: { practices, lastMeter },
  onPick,
  onCancel,
}: {
  step: RoutineStep;
  exercises: Exercises;
  onPick: (swap: Swap) => void;
  onCancel: () => void;
}) {
  const [query, setQuery] = useState('');
  const found = swapChoices(step, practices, query);
  return (
    <>
      <div className="flex items-center gap-2">
        <input
          type="search"
          className={`${inputClass} min-w-0 flex-1`}
          aria-label="Find an exercise or drill"
          placeholder="Find an exercise or drill"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
        <button type="button" className={`${quietButtonClass} px-2!`} onClick={onCancel}>
          Cancel
        </button>
      </div>
      <div
        className="max-h-72 space-y-1 overflow-y-auto overscroll-contain p-0.5 short:max-h-48"
        onKeyDown={(event) => {
          // These scroll the list. The page's tempo keys would take them.
          if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'].includes(event.key))
            event.stopPropagation();
        }}
      >
        {found.practices.length > 0 && (
          <Choices title="Your exercises">
            {found.practices.map((practice) => (
              <Choice
                key={practice.id}
                name={practice.name}
                onPick={() => onPick(swapToPractice(step, practice, lastMeter(practice.id)))}
              />
            ))}
          </Choices>
        )}
        {[
          { title: 'Drills like this step', drills: found.close },
          { title: 'Drills', drills: found.drills },
        ].map(
          ({ title, drills }) =>
            drills.length > 0 && (
              <Choices key={title} title={title}>
                {drills.map((drill) => (
                  <Choice
                    key={drill.key}
                    name={drill.name}
                    about={drill.trains}
                    onPick={() => onPick(swapToDrill(step, drill, practices, randomUuid))}
                  />
                ))}
              </Choices>
            ),
        )}
        {!found.practices.length && !found.drills.length && <p>No matches.</p>}
      </div>
    </>
  );
}

function Choices({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title} className="space-y-1">
      <p className={`${smallHeadingClass} pt-1`}>{title}</p>
      {children}
    </div>
  );
}

function Choice({ name, about, onPick }: { name: string; about?: string; onPick: () => void }) {
  return (
    <button
      type="button"
      className={`${buttonClass} w-full min-w-0 flex-col items-start! gap-0! px-3! py-1.5! text-left`}
      onClick={onPick}
    >
      <span className="max-w-full wrap-anywhere">{name}</span>
      {about && <span className="text-sm font-normal text-ink-soft">{about}</span>}
    </button>
  );
}
