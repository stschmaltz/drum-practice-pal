import { useRef, useState, type ReactNode } from 'react';
import { Icon } from '@/components/icons';
import {
  buttonClass,
  cardClass,
  focusRing,
  primaryButtonClass,
  quietButtonClass,
} from '@/components/styles';
import { grooveLabel } from '@/features/freePractice/backing';
import { DEFAULT_FREE_METER, meterLabel } from '@/features/freePractice/clickScore';
import { randomUuid } from '@/lib/randomUuid';
import { useFocusWhenReady } from '@/lib/useFocusWhenReady';
import { DrillPicker } from './DrillPicker';
import { SongStepPicker } from './SongStepPicker';
import { DurationField, InstructionField } from './StepFields';
import { hasOwnScreen, type RoutineStep } from './routine';
import { isGoneDrill } from './savedRoutine';
import { drillFields } from './stepEdit';

type Setup = Omit<RoutineStep, 'id'>;

interface Props {
  steps: readonly RoutineStep[];
  current: Setup;
  onChange: (steps: RoutineStep[]) => void;
  onStart: () => void;
  startDisabled?: boolean;
  saveControls?: ReactNode;
}

function setupLabel(step: Setup) {
  if (step.unavailable || isGoneDrill(step)) return step.label + ' · Unavailable';
  if (step.song) return step.label;
  if (step.drillKey) {
    const suggested = step.suggestedBpm === null ? '' : ` · ${step.suggestedBpm} BPM if new`;
    return step.label + ' · Drill' + suggested;
  }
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
  const [choosing, setChoosing] = useState<'song' | 'drill' | null>(null);
  const songs = useRef<HTMLButtonElement>(null);
  const drills = useRef<HTMLButtonElement>(null);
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
          aria-expanded={choosing === 'song'}
          onClick={() => setChoosing(choosing === 'song' ? null : 'song')}
        >
          Add song
        </button>
        <button
          type="button"
          ref={drills}
          className={buttonClass}
          aria-expanded={choosing === 'drill'}
          onClick={() => setChoosing(choosing === 'drill' ? null : 'drill')}
        >
          Add drill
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
      {choosing === 'drill' && (
        <DrillPicker
          onCancel={() => {
            setChoosing(null);
            focusWhenReady(() => drills.current);
          }}
          onPick={(drill) => {
            setChoosing(null);
            insert(
              { ...drillFields(drill), label: drill.name, minutes: null, cue: '' },
              steps.length,
            );
          }}
        />
      )}
      {choosing === 'song' && (
        <SongStepPicker
          onCancel={() => {
            setChoosing(null);
            focusWhenReady(() => songs.current);
          }}
          onPick={(song, label) => {
            setChoosing(null);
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
      <DurationField minutes={step.minutes} onChange={(minutes) => update({ minutes })} />
      {!hasOwnScreen(step) && !step.unavailable && !step.grooveKey && bpm !== null && (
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
      <InstructionField cue={step.cue} onChange={(cue) => update({ cue })} />
    </>
  );
}
