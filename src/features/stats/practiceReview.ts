import { grooveLabel } from '@/features/freePractice/backing';
import { songSourceName } from '@/features/practice/songSessions';
import { isPortableText } from '@/lib/portableText';
import { FREE_PRACTICE_PATH, loopPracticePath, songPath } from '@/lib/routes';
import { dayKeyOf } from './days';
import { loopProgress, speedChange } from './loopProgress';
import { practiceDays, type PracticeName } from './practiceDays';
import { daysLabel, minutesLabel } from './statLabels';
import type { StatsData } from './statsData';
import {
  practiceInRange,
  rangeStart,
  statsTotals,
  type ComparedRange,
  type FreeStatsSession,
  type StatsSession,
} from './totals';

interface ReviewRow {
  alias: string;
  name: string;
  details: string;
  to?: string;
  practiceId?: string;
}

function sourceOf(row: StatsSession) {
  switch (row.kind) {
    case 'outside':
      return 'Outside the app';
    case 'free':
      return row.groove ? 'Free practice with backing' : 'Free practice with click';
    case 'song':
      return row.source === 'tab' ? 'Song tab' : songSourceName(row.source);
    default:
      return 'Saved loops';
  }
}

function aliases(prefix: string) {
  const labels = new Map<string, string>();
  return (id: string) => {
    const label = labels.get(id) ?? prefix + ' ' + (labels.size + 1);
    labels.set(id, label);
    return label;
  };
}

function exercises(sessions: readonly StatsSession[], names: readonly PracticeName[]) {
  const current = new Map(names.map((p) => [p.id, p.name]));
  const exercise = aliases('Exercise');
  const backing = aliases('Backing');
  const groups = new Map<string, FreeStatsSession[]>();
  for (const row of sessions) {
    if (row.kind !== 'free' || !row.practice_id || !current.has(row.practice_id)) continue;
    const key = JSON.stringify([row.practice_id, row.beats_per_bar, row.beat_unit, row.groove]);
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  const results: ReviewRow[] = [];
  for (const group of groups.values()) {
    const row = group[0];
    const days = practiceDays(group);
    const first = days[0],
      last = days.at(-1);
    if (!row?.practice_id || !first || !last) continue;
    const meter = row.beats_per_bar + '/' + row.beat_unit;
    const tempo = days.length === 1 ? String(last.bpm) : first.bpm + ' → ' + last.bpm;
    const time = minutesLabel(days.reduce((sum, d) => sum + d.seconds, 0));
    results.push({
      alias: exercise(row.practice_id) + ' · ' + (row.groove ? backing(row.groove) : 'Click'),
      name: [current.get(row.practice_id), row.groove && grooveLabel(row.groove)]
        .filter(Boolean)
        .join(' · '),
      details: [meter, time, tempo + ' BPM'].join(' · '),
      to: FREE_PRACTICE_PATH,
      practiceId: row.practice_id,
    });
  }
  return results;
}

export function practiceReview(
  data: StatsData,
  names: readonly PracticeName[],
  range: ComparedRange,
  now: Date,
) {
  const start = rangeStart(range, now) ?? now;
  const totals = statsTotals(data.sessions, data.loops, range, now);
  const sessions = data.sessions.filter((row) => practiceInRange(row, start));
  const bySource = new Map<string, number>();
  const named = new Set(names.map((p) => p.id));
  const saved = new Set(data.loops.map((loop) => loop.id));
  const missingTarget = sessions.some((row) => {
    switch (row.kind) {
      case 'song':
        return !row.song;
      case 'free':
        return !!row.practice_id && !named.has(row.practice_id);
      case 'outside':
        return false;
      default:
        return !saved.has(row.loop_id);
    }
  });
  const songLabel = aliases('Song');
  const songs = new Map<string, ReviewRow & { seconds: number }>();
  for (const row of sessions) {
    const source = sourceOf(row);
    bySource.set(source, (bySource.get(source) ?? 0) + row.duration_seconds);
    if (row.kind !== 'song') continue;
    const key = row.song_id + ':' + row.source;
    const seconds = (songs.get(key)?.seconds ?? 0) + row.duration_seconds;
    songs.set(key, {
      seconds,
      alias: songLabel(row.song_id),
      name: row.song?.title ?? '',
      to: row.song ? songPath(row.song_id) : undefined,
      details: source + ' · ' + minutesLabel(seconds),
    });
  }
  const loops: ReviewRow[] = loopProgress(sessions, data.loops).map((progress, i) => {
    const { loop, seconds } = progress;
    return {
      alias: 'Loop ' + (i + 1) + ' · ' + songLabel(loop.song_id),
      name: [loop.song.title, loop.name].join(' · '),
      details: minutesLabel(seconds) + ' · ' + speedChange(progress).span,
      to: loopPracticePath(loop.song_id, loop.id),
    };
  });
  const practices = exercises(sessions, names);
  return {
    missingTarget,
    dates: dayKeyOf(start) + ' to ' + dayKeyOf(now),
    empty: sessions.length === 0,
    total: daysLabel(totals.days) + ' practised · ' + minutesLabel(totals.seconds),
    sources: Array.from(bySource, ([label, seconds]) => label + ' · ' + minutesLabel(seconds)),
    hasSpeeds: practices.length + loops.length > 0,
    rows: [...practices, ...loops, ...songs.values()],
  };
}

export type Review = ReturnType<typeof practiceReview>;

// Only the three display fields may cross the clipboard boundary. Names are untrusted
// even after consent, and must never introduce additional lines or credentials.
export function canShareName(name: string) {
  return isPortableText(name) && !/\b[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/i.test(name);
}

export function summaryText(review: Review, includeNames: boolean, notice?: string) {
  const lines = review.rows.map(({ alias, name, details }) => {
    const label = includeNames && canShareName(name) ? name.replace(/\s+/g, ' ').trim() : '';
    return [alias, label, details].filter(Boolean).join(' · ');
  });
  return ['Practice · ' + review.dates, notice, review.total, ...review.sources, ...lines]
    .filter(Boolean)
    .join('\n');
}
