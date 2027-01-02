import { useRef, useState, type ReactNode } from 'react';
import { Icon } from '@/components/icons';
import { SegmentedControl } from '@/components/SegmentedControl';
import {
  buttonClass,
  cardClass,
  focusRing,
  inputClass,
  primaryButtonClass,
  quietButtonClass,
} from '@/components/styles';
import { grooveLabel } from '@/features/freePractice/backing';
import { DEFAULT_FREE_METER, meterLabel } from '@/features/freePractice/clickScore';
import { randomUuid } from '@/lib/randomUuid';
import { useFocusWhenReady } from '@/lib/useFocusWhenReady';
import { SongStepPicker } from './SongStepPicker';
import { MAX_CUE, MAX_MINUTES } from './savedRoutine';
import type { RoutineStep } from './routine';

type Setup = Omit<RoutineStep, 'id'>;

interface Props {
  steps: readonly RoutineStep[];
  current: Setup;
  onChange: (steps: RoutineStep[]) => void;
  onStart: () => void;
  startDisabled?: boolean;
  saveControls?: ReactNode;
}

const quickDurations = [
  ...[5, 10, 15, 20].map((value) => ({ value, label: value + ' min' })),
  { value: 0, label: 'Untimed' },
];

const otherMinutes = Array.from({ length: MAX_MINUTES }, (_, i) => i + 1).filter(
  (minutes) => !quickDurations.some(({ value }) => value === minutes),
);
// Reuse the minute options across steps and while the drummer types an instruction.
const otherOptions = otherMinutes.map((minutes) => (
  <option key={minutes} value={minutes}>
    {minutes} min
  </option>
));

function setupLabel(step: Setup) {
  if (step.unavailable) return step.label + ' · Unavailable';
  if (step.song) return step.label;
  const sound = step.grooveKey ? grooveLabel(step.grooveKey) : 'Click';
  return step.label + ' · ' + sound + ' · ' + meterLabel(step.meter);
}

export function RoutineDraft({
  steps,
  current,
  onChange,
  onStart,
  startDisabled,
  saveControls,
}: Props) {
  const draft = useRef<HTMLElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const [choosing, setChoosing] = useState(false);
  const songs = useRef<HTMLButtonElement>(null);
  const focusWhenReady = useFocusWhenReady();
  const canStart = steps.length > 0 && !startDisabled;

  // Announce the new position without opening the phone keyboard or landing on Remove.
  function showStep(index: number) {
    focusWhenReady(() => draft.current?.querySelectorAll('h3')[index] ?? add.current);
  }

  function insert(setup: Setup, index: number) {
    const next = [...steps];
    next.splice(index, 0, { ...setup, id: randomUuid() });
    onChange(next);
    showStep(index);
  }

  function move(index: number, to: number) {
    const step = steps[index];
    if (!step || !steps[to]) return;
    const next = [...steps];
    next.splice(index, 1);
    next.splice(to, 0, step);
    onChange(next);
    showStep(to);
  }

  function remove(index: number) {
    onChange(steps.filter((_, position) => position !== index));
    showStep(Math.min(index, steps.length - 2));
  }

  return (
    <section
      ref={draft}
      aria-label="Routine draft"
      tabIndex={-1}
      className={`${cardClass} ${focusRing} min-w-0 space-y-3 p-3 sm:p-5`}
    >
      <h2 className="text-lg font-bold">Build a routine</h2>
      <p className="text-sm text-ink-soft">
        Close to change the click or backing. Unsaved changes last for this visit only.
      </p>
      <p className="text-sm wrap-anywhere">
        Current · {setupLabel(current)}
        {current.suggestedBpm !== null && ` · ${current.suggestedBpm} BPM`}
      </p>
      <div className="flex flex-wrap items-center gap-2 text-sm [&>button]:grow [&>button]:px-2">
        <button
          type="button"
          ref={add}
          className={buttonClass}
          onClick={() => insert(current, steps.length)}
        >
          Add current
        </button>
        <button
          type="button"
          ref={songs}
          className={buttonClass}
          aria-expanded={choosing}
          onClick={() => setChoosing(!choosing)}
        >
          Add song
        </button>
        <button
          type="button"
          className={primaryButtonClass}
          disabled={!canStart}
          onClick={() => {
            if (canStart) onStart();
          }}
        >
          Start
        </button>
      </div>
      {saveControls}
      {choosing && (
        <SongStepPicker
          onCancel={() => {
            setChoosing(false);
            focusWhenReady(() => songs.current);
          }}
          onPick={(song, label) => {
            setChoosing(false);
            insert(
              {
                song,
                label,
                practiceId: null,
                grooveKey: null,
                meter: DEFAULT_FREE_METER,
                suggestedBpm: null,
                minutes: null,
                cue: '',
              },
              steps.length,
            );
          }}
        />
      )}
      <ol className="space-y-1">
        {steps.map((step, index) => (
          <li key={step.id} className="space-y-2 border-t border-line py-3 last:pb-0">
            <div className="flex items-center gap-1">
              <h3 tabIndex={-1} className={`${focusRing} mr-auto font-semibold wrap-anywhere`}>
                {index + 1}. {setupLabel(step)}
              </h3>
              <button
                type="button"
                className={`${quietButtonClass} min-w-touch`}
                aria-label="Move up"
                disabled={index === 0}
                onClick={() => move(index, index - 1)}
              >
                <Icon name="chevronUp" />
              </button>
              <button
                type="button"
                className={`${quietButtonClass} min-w-touch`}
                aria-label="Move down"
                disabled={index === steps.length - 1}
                onClick={() => move(index, index + 1)}
              >
                <Icon name="chevronDown" />
              </button>
            </div>
            <StepFields
              step={step}
              currentBpm={current.suggestedBpm}
              update={(patch) =>
                onChange(steps.map((item) => (item.id === step.id ? { ...item, ...patch } : item)))
              }
            />
            <div className="flex justify-end">
              <button
                type="button"
                className={quietButtonClass}
                onClick={() => insert(step, index + 1)}
              >
                Duplicate
              </button>
              <button type="button" className={quietButtonClass} onClick={() => remove(index)}>
                Remove
              </button>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function StepFields({
  step,
  currentBpm,
  update,
}: {
  step: RoutineStep;
  currentBpm: number | null;
  update: (
    patch: Partial<Pick<RoutineStep, 'minutes' | 'cue' | 'suggestedBpm' | 'capturedBpm'>>,
  ) => void;
}) {
  const bpm = step.suggestedBpm ?? currentBpm ?? step.capturedBpm ?? null;
  return (
    <>
      <Duration minutes={step.minutes} onChange={(minutes) => update({ minutes })} />
      {!step.song && !step.unavailable && !step.grooveKey && bpm !== null && (
        <label className="flex min-h-touch cursor-pointer items-center gap-2 text-ink-soft">
          <input
            type="checkbox"
            checked={step.suggestedBpm !== null}
            className={`${focusRing} size-5 accent-brand`}
            onKeyDown={(event) => {
              if (event.key === ' ') event.stopPropagation();
            }}
            onChange={(event) => {
              update({ capturedBpm: bpm, suggestedBpm: event.currentTarget.checked ? bpm : null });
            }}
          />
          Suggest {bpm} BPM if new
        </label>
      )}
      <textarea
        rows={2}
        className={`${inputClass} block w-full`}
        aria-label="Instruction (optional)"
        maxLength={MAX_CUE}
        placeholder="Instruction (optional)"
        value={step.cue}
        onChange={(event) => update({ cue: event.currentTarget.value })}
      />
    </>
  );
}

function Duration({
  minutes,
  onChange,
}: {
  minutes: number | null;
  onChange: (minutes: number | null) => void;
}) {
  const custom = minutes !== null && otherMinutes.includes(minutes);
  return (
    <div className="@container">
      <div className="grid grid-cols-[1fr_1fr_minmax(5rem,1fr)] items-center gap-1 rounded-control border border-line bg-canvas p-1 @[27rem]:grid-cols-[repeat(5,minmax(0,1fr))_6rem]">
        <SegmentedControl
          label="Duration"
          options={quickDurations}
          value={minutes ?? 0}
          className="contents!"
          optionClassName="min-w-touch px-0!"
          onChange={(value) => onChange(value || null)}
        />
        <select
          aria-label="Other duration in minutes"
          className={`${inputClass} min-w-0 px-1! text-sm! @max-[17rem]:text-xs! ${custom ? 'bg-selected! ring-2 ring-selected-line ring-inset' : ''}`}
          value={custom ? minutes : ''}
          onChange={(event) => {
            const selected = Number(event.currentTarget.value);
            if (otherMinutes.includes(selected)) onChange(selected);
          }}
        >
          <option value="" disabled>
            Other
          </option>
          {otherOptions}
        </select>
      </div>
    </div>
  );
}
