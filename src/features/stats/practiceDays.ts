import type { FreePractice } from '@/features/freePractice/freePractices';
import type { DayKey } from './days';
import { isFreePractice, sessionDay } from './sessionDay';
import type { FreeStatsSession, StatsSession } from './totals';

export type PracticeName = Pick<FreePractice, 'id' | 'name'>;
export interface PracticeTempoDay {
  day: DayKey;
  seconds: number;
  bpm: number;
}

/** One practice, oldest day first. Like loop history, ties go to the slower tempo. */
export function practiceDays(
  sessions: readonly Pick<FreeStatsSession, 'started_at' | 'duration_seconds' | 'bpm'>[],
): PracticeTempoDay[] {
  const days = new Map<DayKey, Map<number, number>>();
  for (const session of sessions) {
    if (session.duration_seconds <= 0) continue;
    const key = sessionDay(session);
    const byBpm = days.get(key) ?? new Map<number, number>();
    byBpm.set(session.bpm, (byBpm.get(session.bpm) ?? 0) + session.duration_seconds);
    days.set(key, byBpm);
  }
  return [...days]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, byBpm]) => {
      let seconds = 0;
      let bpm = 0;
      let longest = 0;
      for (const [setting, time] of byBpm) {
        seconds += time;
        if (time > longest || (time === longest && setting < bpm)) {
          bpm = setting;
          longest = time;
        }
      }
      return { day, seconds, bpm };
    });
}

/** Only sessions attributed to a current practice can say anything about its tempo. */
export function practiceTempos(
  sessions: readonly StatsSession[],
  practices: readonly PracticeName[],
) {
  const grouped = new Map<string, FreeStatsSession[]>();
  for (const session of sessions) {
    if (!isFreePractice(session) || !session.practice_id || session.duration_seconds <= 0) continue;
    const rows = grouped.get(session.practice_id) ?? [];
    rows.push(session);
    grouped.set(session.practice_id, rows);
  }
  return practices
    .flatMap(({ id, name }) => {
      const rows = grouped.get(id);
      if (!rows) return [];
      const days = practiceDays(rows);
      const first = days[0];
      const last = days.at(-1);
      if (!first || !last) return [];
      return [
        {
          id,
          name,
          days,
          first,
          last,
          seconds: days.reduce((total, day) => total + day.seconds, 0),
          latest: rows.reduce(
            (latest, row) => Math.max(latest, Date.parse(row.started_at)),
            -Infinity,
          ),
        },
      ];
    })
    .sort((a, b) => b.latest - a.latest || a.id.localeCompare(b.id));
}
