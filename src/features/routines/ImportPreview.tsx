import { useId, useRef, useState, type RefObject } from 'react';
import { buttonClass, quietButtonClass, primaryButtonClass, focusRing } from '@/components/styles';
import { Icon } from '@/components/icons';
import { importDuration, importSelection } from './importSelection';
import { drillName } from '@/features/drills/drillNames';
import { grooveFor } from '@/features/freePractice/backing';
import { useFocusWhenReady } from '@/lib/useFocusWhenReady';
import { materialKey, prepareImport, type Binding, type Material } from './planImport';
import type { PortablePlan, PortableRoutine, PortableStep } from './portablePlan';
import type { RoutineWrite, SavedRoutine } from './savedRoutine';
import { PracticeChoices } from './PracticeChoices';
import { SongStepPicker } from './SongStepPicker';

interface Props {
  plan: PortablePlan;
  saved: readonly SavedRoutine[];
  canSave: boolean;
  close: () => void;
  onSave: (writes: RoutineWrite[]) => void;
}

// A month of practice fits on one page. A file may hold thousands.
const MATERIALS_PAGE = 50;

const kinds = {
  first: 'First listen',
  tab: 'Whole tab',
  loop: 'Saved loop',
  recording: 'Recording',
  click: 'Click',
  groove: 'Backing',
  drill: 'Drill',
};

export function ImportPreview({ plan, saved, canSave, close, onSave }: Props) {
  const allIndexes = () => new Set(plan.routines.map((_, i) => i));
  const [selected, select] = useState(allIndexes);
  const [choices, bind] = useState(new Map<string, Binding>());
  const [matchingKey, setMatchingKey] = useState<string | null>(null);
  const {
    materials,
    bindings,
    open: openCounts,
    totalOpen,
    duration,
  } = importSelection(plan, selected, choices);
  const [shown, show] = useState(MATERIALS_PAGE);
  const more = Math.min(MATERIALS_PAGE, materials.length - shown);
  const focusWhenReady = useFocusWhenReady();
  const list = useRef<HTMLElement>(null);
  const summary = useRef<HTMLDivElement>(null);
  const names = new Set(saved.map((p) => p.name.toLowerCase()));
  const repeated = new Set<string>();
  const fileNames = new Set<string>();
  for (const { name } of plan.routines) {
    if (fileNames.has(name)) repeated.add(name);
    fileNames.add(name);
  }
  const conflicts = plan.routines.map(({ name }, i) => {
    const duplicate = names.has(name.toLowerCase());
    if (selected.has(i)) names.add(name.toLowerCase());
    return selected.has(i) && duplicate;
  });
  const enabled = canSave && selected.size > 0 && matchingKey === null;
  const allSelected = selected.size === plan.routines.length;
  function choose(key: string, target?: Binding) {
    const next = new Map(choices);
    if (target) next.set(key, target);
    else next.delete(key);
    bind(next);
    setMatchingKey(null);
  }
  function changeSelection(next: Set<number>) {
    // A change can remove the open picker or change the source it accepts.
    setMatchingKey(null);
    select(next);
  }
  return (
    <>
      <div
        ref={summary}
        tabIndex={-1}
        className={focusRing + ' space-y-3 rounded-control bg-canvas p-4'}
      >
        <div className="flex flex-wrap items-start justify-between gap-x-2">
          <div>
            <p className="text-lg font-bold tracking-tight tabular-nums">
              {selected.size} of {plan.routines.length} selected
            </p>
            <p className="text-ink-soft tabular-nums">
              {selected.size ? duration : 'Choose a routine below.'}
            </p>
          </div>
          <button type="button" className={quietButtonClass + ' -mr-3'} onClick={close}>
            Cancel
          </button>
        </div>
        <p className="text-ink-soft">
          One routine can be played for a week, so choose a few to repeat rather than one a day.
        </p>
        <div role="status" className="space-y-1">
          <span className="sr-only">
            {selected.size} of {plan.routines.length} selected. {duration}
          </span>
          {materials.length > 0 && (
            <p className="font-semibold tabular-nums">
              {bindings.size} of {materials.length} {materials.length === 1 ? 'item' : 'items'}{' '}
              matched
            </p>
          )}
          {totalOpen > 0 && (
            <p className="text-ink-soft">
              {totalOpen} {totalOpen === 1 ? 'step needs' : 'steps need'} material. You can replace
              or skip {totalOpen === 1 ? 'it' : 'them'} during practice.
            </p>
          )}
          {conflicts.includes(true) && (
            <p className="text-warning">
              A name is already in use. Saving creates separate copies.
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            className={primaryButtonClass}
            disabled={!enabled}
            onClick={() => {
              if (enabled) onSave(prepareImport(plan.routines, bindings, selected));
            }}
          >
            Save selected
          </button>
          {materials.length > 0 && (
            <Jump to={list} label={'Jump to materials (' + materials.length + ')'} />
          )}
        </div>
      </div>
      <div className="@container">
        <div className={materials.length ? 'grid grid-cols-1 gap-6 @3xl:grid-cols-2' : ''}>
          <div>
            <div className="flex flex-wrap items-center justify-between">
              <h2 className="text-base font-semibold">Routines</h2>
              {plan.routines.length > 1 && (
                <button
                  type="button"
                  className={quietButtonClass}
                  onClick={() => changeSelection(allSelected ? new Set() : allIndexes())}
                >
                  {allSelected ? 'Clear selection' : 'Select all'}
                </button>
              )}
            </div>
            <ol className="divide-y divide-line border-t border-line">
              {plan.routines.map((routine, i) => (
                <RoutineChoice
                  key={i}
                  routine={routine}
                  index={i}
                  repeated={repeated.has(routine.name)}
                  conflict={!!conflicts[i]}
                  selected={selected.has(i)}
                  openCount={openCounts[i] ?? 0}
                  expandedInitially={plan.routines.length === 1}
                  bindings={bindings}
                  toggle={() => {
                    const next = new Set(selected);
                    if (!next.delete(i)) next.add(i);
                    changeSelection(next);
                  }}
                />
              ))}
            </ol>
            {plan.routines.length > 3 && <Jump to={summary} label="Review selection" />}
          </div>
          {materials.length > 0 && (
            <section ref={list} tabIndex={-1} aria-label="Materials" className={focusRing}>
              <h2 className="flex min-h-touch items-center text-base font-semibold">Materials</h2>
              <p className="mb-3 text-ink-soft">
                One match covers every use in the selected routines.
              </p>
              {materials.slice(0, shown).map((material) => (
                <MaterialChoice
                  key={material.key}
                  material={material}
                  binding={bindings.get(material.key)}
                  expanded={matchingKey === material.key}
                  open={() => setMatchingKey(material.key)}
                  cancel={() => setMatchingKey(null)}
                  choose={(target) => choose(material.key, target)}
                />
              ))}
              {more > 0 && (
                <button
                  type="button"
                  className={quietButtonClass}
                  onClick={() => {
                    show(shown + more);
                    focusWhenReady(
                      () =>
                        list.current?.querySelectorAll<HTMLElement>('[data-match]')[shown] ?? null,
                    );
                  }}
                >
                  Show {more} more materials
                </button>
              )}
              <Jump to={summary} label="Back to selection" />
            </section>
          )}
        </div>
      </div>
    </>
  );
}

function Jump({ to, label }: { to: RefObject<HTMLElement | null>; label: string }) {
  return (
    <button
      type="button"
      className={quietButtonClass}
      onClick={() => {
        to.current?.focus();
        to.current?.scrollIntoView({ block: 'start' });
      }}
    >
      {label}
    </button>
  );
}

function RoutineChoice({
  routine,
  index,
  selected,
  conflict,
  repeated,
  openCount,
  bindings,
  toggle,
  expandedInitially,
}: {
  routine: PortableRoutine;
  index: number;
  selected: boolean;
  conflict: boolean;
  repeated: boolean;
  openCount: number;
  bindings: ReadonlyMap<string, Binding>;
  toggle: () => void;
  expandedInitially: boolean;
}) {
  const [expanded, expand] = useState(expandedInitially);
  const description = useId();
  const name = index + 1 + '. ' + routine.name;
  return (
    <li className="py-2">
      <div className="flex items-center gap-1">
        <label className="flex min-h-touch min-w-0 grow cursor-pointer items-center gap-3 rounded-control has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus">
          <input
            type="checkbox"
            aria-label={name}
            aria-describedby={description}
            className="size-5 shrink-0 accent-selected-line"
            checked={selected}
            onChange={toggle}
          />
          <span>
            <span className="block font-semibold">{repeated ? name : routine.name}</span>
            <span id={description} className="block text-ink-muted tabular-nums">
              {importDuration(routine.steps)}
              {openCount > 0 && ' · ' + openCount + ' open'}
            </span>
          </span>
        </label>
        <button
          type="button"
          className={quietButtonClass + ' min-w-touch shrink-0'}
          aria-label={'Steps for ' + name}
          aria-expanded={expanded}
          onClick={() => expand(!expanded)}
        >
          <Icon name={expanded ? 'chevronUp' : 'chevronDown'} />
        </button>
      </div>
      {conflict && <p className="text-warning">Same name in use</p>}
      {expanded && <RoutineDetails routine={routine} index={index} bindings={bindings} />}
    </li>
  );
}

function stepSound(step: PortableStep) {
  if (step.kind === 'click') {
    const meter = `${step.beatsPerBar}/${step.beatUnit} click`;
    return step.suggestedBpm ? `${meter} · Suggested ${step.suggestedBpm} BPM` : meter;
  }
  if (step.kind === 'groove') return grooveFor(step.grooveKey)?.name ?? 'Backing unavailable';
  if (step.kind === 'drill') {
    const drill = 'Drill · ' + drillName(step.drillKey ?? '');
    return step.suggestedBpm ? `${drill} · Suggested ${step.suggestedBpm} BPM if new` : drill;
  }
  if (step.source) return step.source === 'original' ? 'Original' : 'Drumless';
  return kinds[step.kind];
}

function RoutineDetails({
  routine,
  index,
  bindings,
}: {
  routine: PortableRoutine;
  index: number;
  bindings: ReadonlyMap<string, Binding>;
}) {
  return (
    <ol className="mt-2 space-y-4 rounded-control bg-canvas p-3">
      {routine.steps.map((step, j) => {
        const key = materialKey(step, index, j);
        return (
          <li key={j} className="space-y-1">
            <p className="font-medium">
              {j + 1}. {step.label} · {step.minutes ? step.minutes + ' min' : 'Untimed'}
            </p>
            <p className="text-ink-soft">
              {stepSound(step)}
              {key && ' · ' + key + ' · ' + (bindings.get(key)?.label ?? 'Unmatched')}
            </p>
            {step.cue && <p className="whitespace-pre-wrap">{step.cue}</p>}
          </li>
        );
      })}
    </ol>
  );
}

function MaterialChoice({
  material,
  binding,
  expanded,
  open,
  cancel,
  choose,
}: {
  material: Material;
  binding?: Binding;
  expanded: boolean;
  open: () => void;
  cancel: () => void;
  choose: (target?: Binding) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const focus = useFocusWhenReady();
  const { kind, source, key, startBar, endBar } = material;
  function pick(target?: Binding) {
    choose(target);
    focus(() => trigger.current);
  }
  function hide() {
    cancel();
    focus(() => trigger.current);
  }
  const practice = kind === 'click' || kind === 'groove';
  return (
    <div className="space-y-2 border-t border-line py-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-[1_1_10rem]">
          <p className="font-semibold">{material.label}</p>
          <p className="text-ink-muted">
            {practice ? 'Named practice' : kinds[kind]}
            {source && ' · ' + source}
            {startBar && ' · Bars ' + startBar + ' to ' + endBar}
            {material.occurrences > 1 && ' · ' + material.occurrences + ' steps'}
          </p>
        </div>
        <button
          ref={trigger}
          data-match
          type="button"
          aria-expanded={expanded}
          className={buttonClass + ' max-w-full wrap-anywhere'}
          onClick={expanded ? hide : open}
        >
          Match {key}
        </button>
      </div>
      {binding && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="flex min-w-0 flex-1 items-center gap-1 text-ink-soft">
            <Icon name="check" className="shrink-0" />
            {binding.label}
          </span>
          <button
            type="button"
            className={quietButtonClass}
            aria-label={'Clear match ' + key}
            onClick={() => pick()}
          >
            Clear match
          </button>
        </div>
      )}
      {expanded &&
        (practice ? (
          <PracticeChoices choose={pick} cancel={hide} />
        ) : (
          <SongStepPicker
            required={{ kind, source }}
            onPick={(song, label) => pick({ song, label })}
            onCancel={hide}
          />
        ))}
    </div>
  );
}
