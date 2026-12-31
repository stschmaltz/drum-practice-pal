import { useId, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { PageHeader } from '@/components/PageHeader';
import { LoadingLine } from '@/components/StatusMessages';
import { focusRing, inputClass, labelClass, sectionHeadingClass } from '@/components/styles';
import { useAllSessions } from '@/features/practice/useSessions';
import { BackLink } from '@/features/song/SongGate';
import { useGaveUpWaiting } from '@/features/song/useGaveUpWaiting';
import { useToday } from '@/features/stats/useToday';
import { waitsForNetwork } from '@/lib/network';
import { DRILL_GROUP_PARAM, drillPath, FREE_PRACTICE_PATH } from '@/lib/routes';
import { DRILLS, drillOf, drillsInGroup } from './catalogue';
import { DRILL_GROUPS, type Drill, type DrillGroupKey } from './drill';
import { drillGroupFrom } from './drillList';
import { drillMemories, lastLine, latelyDrillKeys, type DrillMemory } from './drillMemory';

/**
 * /practice/drills: every drill the app has (Unit 26), under its group, with
 * the ones practised last on top as "Lately". No player here, and nothing to
 * load but what was practised: the drills are code, so the list is there
 * offline.
 */
export function DrillsPage() {
  const [params, setParams] = useSearchParams();
  const group = drillGroupFrom(params.get(DRILL_GROUP_PARAM));
  const setGroup = (next: string) =>
    setParams(
      (current) => {
        const changed = new URLSearchParams(current);
        if (next) changed.set(DRILL_GROUP_PARAM, next);
        else changed.delete(DRILL_GROUP_PARAM);
        return changed;
      },
      { replace: true },
    );
  const history = useDrillHistory();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <BackLink to={FREE_PRACTICE_PATH}>Free practice</BackLink>
        <PageHeader title="Drills">
          Exercises and rudiments to play to the click. Each one opens at the tempo you last set
          it to.
        </PageHeader>
      </div>
      <GroupFilter group={group} onChange={setGroup} />
      {history.waiting ? (
        <LoadingLine>Loading what you've practised…</LoadingLine>
      ) : (
        <>
          {history.memories === null && (
            <p className="text-sm text-ink-muted">
              What you've practised couldn't be read, so this list doesn't say when you last played
              each drill.
            </p>
          )}
          <DrillSections group={group} memories={history.memories ?? NO_MEMORIES} />
        </>
      )}
    </div>
  );
}

const NO_MEMORIES: ReadonlyMap<string, DrillMemory> = new Map();

/**
 * What was practised, for "Lately" and each row's "Last" line. Both change
 * where the rows are, so the list waits for the first read of the sessions
 * rather than move under a finger when it lands; but not for long, and not
 * offline, since the drills themselves need nothing. Drawn without it, the
 * list stays without it for this visit (`memories` null, which the page says).
 */
function useDrillHistory(): {
  waiting: boolean;
  memories: ReadonlyMap<string, DrillMemory> | null;
} {
  const sessions = useAllSessions();
  const [drawnWithout, setDrawnWithout] = useState(false);
  const pending = sessions.isPending && !waitsForNetwork(sessions) && !drawnWithout;
  const gaveUp = useGaveUpWaiting(pending ? 'sessions' : null);
  const waiting = pending && !gaveUp;
  if (!waiting && sessions.data === undefined && !drawnWithout) setDrawnWithout(true);
  return { waiting, memories: drawnWithout ? null : drillMemories(sessions.data) };
}

/** Ten groups are too many for a row of segments on a phone, and a select is one tap and a pick. */
function GroupFilter({
  group,
  onChange,
}: {
  group: DrillGroupKey | null;
  onChange: (group: string) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center gap-3">
      <label htmlFor={id} className={labelClass}>
        Show
      </label>
      <select
        id={id}
        className={`${inputClass} min-w-0 flex-1 sm:flex-none`}
        value={group ?? ''}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">All drills ({DRILLS.length})</option>
        {DRILL_GROUPS.map(({ key, name }) => (
          <option key={key} value={key}>
            {name} ({drillsInGroup(key).length})
          </option>
        ))}
      </select>
    </div>
  );
}

function DrillSections({
  group,
  memories,
}: {
  group: DrillGroupKey | null;
  memories: ReadonlyMap<string, DrillMemory>;
}) {
  const now = useToday();
  const list = (drills: readonly Drill[]) => (
    <ul className="divide-y divide-line border-y border-line">
      {drills.map((drill) => {
        const memory = memories.get(drill.key);
        return (
          <DrillRow
            key={drill.key}
            drill={drill}
            group={group}
            last={memory ? lastLine(memory, now) : null}
          />
        );
      })}
    </ul>
  );
  if (group !== null) return list(drillsInGroup(group));

  const lately = latelyDrillKeys(memories, (key) => drillOf(key) !== null).flatMap(
    (key) => drillOf(key) ?? [],
  );
  return (
    <>
      {lately.length > 0 && <DrillSection title="Lately">{list(lately)}</DrillSection>}
      {DRILL_GROUPS.map(({ key, name }) => (
        <DrillSection key={key} title={name}>
          {list(drillsInGroup(key))}
        </DrillSection>
      ))}
    </>
  );
}

function DrillSection({ title, children }: { title: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className={sectionHeadingClass}>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** The whole row is the way to the drill, so a tap with a stick in the hand lands. */
function DrillRow({
  drill,
  group,
  last,
}: {
  drill: Drill;
  group: DrillGroupKey | null;
  /** "Last: 92 BPM · 3 days ago"; null for one never practised. */
  last: string | null;
}) {
  return (
    <li>
      <Link
        to={drillPath(drill.key, group)}
        className={`group flex flex-col gap-0.5 rounded-sm py-3 md:flex-row md:items-baseline md:justify-between md:gap-6 ${focusRing}`}
      >
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="font-semibold text-ink group-hover:text-brand">{drill.name}</span>{' '}
          <span className="text-sm text-ink-muted">{drill.trains}</span>
        </span>{' '}
        {last !== null && (
          <span className="shrink-0 text-sm text-ink-soft tabular-nums">{last}</span>
        )}
      </Link>
    </li>
  );
}
