import { useLayoutEffect, useRef, useState } from 'react';
import { LoadErrorAlert } from '@/components/LoadErrorAlert';
import { buttonClass, quietButtonClass, primaryButtonClass, focusRing } from '@/components/styles';
import { grooveFor } from '@/features/freePractice/backing';
import { useFreePractices } from '@/features/freePractice/useFreePractices';
import { waitsForNetwork } from '@/lib/network';
import { useFocusWhenReady } from '@/lib/useFocusWhenReady';
import {
  importMaterials,
  materialKey,
  prepareImport,
  type Binding,
  type Material,
} from './planImport';
import type { PortablePlan, PortableRoutine, PortableStep } from './portablePlan';
import type { RoutineWrite, SavedRoutine } from './savedRoutine';
import { SongStepPicker } from './SongStepPicker';

interface Props {
  plan: PortablePlan;
  saved: readonly SavedRoutine[];
  canSave: boolean;
  close: () => void;
  onSave: (writes: RoutineWrite[]) => void;
}

const kinds = {
  first: 'First listen',
  tab: 'Whole tab',
  loop: 'Saved loop',
  recording: 'Recording',
  click: 'Click',
  groove: 'Backing',
};

export function ImportPreview({ plan, saved, canSave, close, onSave }: Props) {
  const [selected, select] = useState(() => new Set(plan.routines.map((_, i) => i)));
  const [bindings, bind] = useState(new Map<string, Binding>());
  const [matching, match] = useState<string | null>(null);
  const materials = importMaterials(plan);
  const list = useRef<HTMLElement>(null);
  const names = new Set(saved.map((p) => p.name.toLowerCase()));
  const enabled = canSave && selected.size > 0 && matching === null;
  function choose(key: string, target?: Binding) {
    const next = new Map(bindings);
    if (target) next.set(key, target);
    else next.delete(key);
    bind(next);
    match(null);
  }
  return (
    <>
      <p>Save new copies. Match each item once or leave it open to replace or skip later.</p>
      {materials.length > 0 && (
        <button
          type="button"
          className={quietButtonClass}
          onClick={() => {
            list.current?.focus();
            list.current?.scrollIntoView({ block: 'start' });
          }}
        >
          Jump to materials ({materials.length})
        </button>
      )}
      <ol className="divide-y divide-line">
        {plan.routines.map((routine, i) => {
          const conflict = names.has(routine.name.toLowerCase());
          names.add(routine.name.toLowerCase());
          return (
            <li key={i} className="pb-2">
              <label className="flex min-h-touch cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  aria-label={routine.name}
                  checked={selected.has(i)}
                  onChange={(event) => {
                    const next = new Set(selected);
                    if (event.currentTarget.checked) next.add(i);
                    else next.delete(i);
                    select(next);
                  }}
                />
                <span className="font-semibold">
                  {i + 1}. {routine.name}
                </span>
              </label>
              {conflict && <p>Same name already in use. Saving makes a separate copy.</p>}
              <RoutineDetails routine={routine} index={i} bindings={bindings} />
            </li>
          );
        })}
      </ol>
      {materials.length > 0 && (
        <section
          ref={list}
          tabIndex={-1}
          aria-label="Materials"
          className={focusRing + ' space-y-1'}
        >
          <h3 className="font-semibold">Materials</h3>
          {materials.map((material) => (
            <MaterialChoice
              key={material.key}
              material={material}
              binding={bindings.get(material.key)}
              expanded={matching === material.key}
              open={() => match(material.key)}
              cancel={() => match(null)}
              choose={(target) => choose(material.key, target)}
            />
          ))}
        </section>
      )}
      <div className="flex flex-wrap gap-1">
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
        <button type="button" className={quietButtonClass} onClick={close}>
          Cancel
        </button>
      </div>
    </>
  );
}

function stepSound(step: PortableStep) {
  if (step.kind === 'click')
    return (
      step.beatsPerBar +
      '/' +
      step.beatUnit +
      ' click' +
      (step.suggestedBpm ? ' · Suggested ' + step.suggestedBpm + ' BPM' : '')
    );
  if (step.kind === 'groove') return grooveFor(step.grooveKey)?.name ?? 'Backing unavailable';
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
  bindings: Map<string, Binding>;
}) {
  const minutes = routine.steps.reduce((sum, step) => sum + (step.minutes ?? 0), 0);
  const untimed = routine.steps.filter((step) => !step.minutes).length;
  return (
    <>
      <p className="text-ink-soft">
        {minutes} min{untimed > 0 ? ' · ' + untimed + ' untimed' : ''}
      </p>
      <ol className="space-y-2 pl-3">
        {routine.steps.map((step, j) => {
          const key = materialKey(step, index, j);
          return (
            <li key={j}>
              <p>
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
    </>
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
    <div className="border-t border-line py-2">
      <p>
        {material.label} · {practice ? 'Named practice' : kinds[kind]}
        {source && ' · ' + source}
        {startBar && ' · Bars ' + startBar + ' to ' + endBar}
        {material.occurrences > 1 && ' · ' + material.occurrences + ' steps'}
      </p>
      {binding && <p className="text-ink-soft">{binding.label}</p>}
      <button
        ref={trigger}
        type="button"
        aria-expanded={expanded}
        className={buttonClass + ' max-w-full wrap-anywhere'}
        onClick={expanded ? hide : open}
      >
        Match {key}
      </button>
      {binding && (
        <button type="button" className={quietButtonClass} onClick={() => pick()}>
          Clear match
        </button>
      )}
      {expanded &&
        (kind === 'click' || kind === 'groove' ? (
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

function PracticeChoices({
  choose,
  cancel,
}: {
  choose: (target: Binding) => void;
  cancel: () => void;
}) {
  const query = useFreePractices();
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    panel.current?.focus();
  }, []);
  return (
    <section
      ref={panel}
      tabIndex={-1}
      aria-label="Match practice"
      className={focusRing + ' space-y-1'}
    >
      <button type="button" className={quietButtonClass} onClick={cancel}>
        Cancel
      </button>
      {query.isLoadingError ? (
        <LoadErrorAlert compact onRetry={() => void query.refetch()}>
          Couldn’t load practices.
        </LoadErrorAlert>
      ) : query.data?.length ? (
        <div className="flex flex-wrap gap-1">
          {query.data.map((p) => (
            <button
              key={p.id}
              type="button"
              className={buttonClass + ' max-w-full wrap-anywhere'}
              onClick={() => choose({ practiceId: p.id, label: p.name })}
            >
              {p.name}
            </button>
          ))}
        </div>
      ) : waitsForNetwork(query) ? (
        <p>Connect to load practices.</p>
      ) : query.isLoading ? (
        <p>Loading practices…</p>
      ) : (
        <p>No named practices available. You can leave this open.</p>
      )}
    </section>
  );
}
