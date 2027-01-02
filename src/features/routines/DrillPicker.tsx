import { useLayoutEffect, useRef, useState } from 'react';
import { focusRing } from '@/components/styles';
import { DRILLS, drillOf } from '@/features/drills/catalogue';
import type { Drill } from '@/features/drills/drill';
import { searchDrills } from '@/features/drills/drillList';
import { drillMemories, latelyDrillKeys } from '@/features/drills/drillMemory';
import { useAllSessions } from '@/features/practice/useSessions';
import { Choice, ChoiceList, Choices, ChoiceSearch } from './Choices';

/** Adds one of the app's drills to a routine being built: those played lately first. */
export function DrillPicker({
  onPick,
  onCancel,
}: {
  onPick: (drill: Drill) => void;
  onCancel: () => void;
}) {
  const [query, setQuery] = useState('');
  const sessions = useAllSessions();
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => panel.current?.focus(), []);
  const keys = query.trim()
    ? []
    : latelyDrillKeys(drillMemories(sessions.data), (key) => !!drillOf(key));
  const lately = keys.flatMap((key) => drillOf(key) ?? []);
  const rest = searchDrills(DRILLS, query).filter((drill) => !lately.includes(drill));
  return (
    <div
      ref={panel}
      role="group"
      aria-label="Choose a drill"
      tabIndex={-1}
      className={`${focusRing} min-w-0 space-y-2 rounded-control text-sm`}
    >
      <ChoiceSearch label="Find a drill" query={query} onChange={setQuery} onCancel={onCancel} />
      <ChoiceList>
        {[
          { title: 'Lately', drills: lately },
          { title: 'Drills', drills: rest },
        ].map(
          ({ title, drills }) =>
            drills.length > 0 && (
              <Choices key={title} title={title}>
                {drills.map((drill) => (
                  <Choice
                    key={drill.key}
                    name={drill.name}
                    about={drill.trains}
                    onPick={() => onPick(drill)}
                  />
                ))}
              </Choices>
            ),
        )}
        {!lately.length && !rest.length && <p>No matches.</p>}
      </ChoiceList>
    </div>
  );
}
