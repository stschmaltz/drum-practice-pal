import type { FreeSession } from '@/features/practice/freeSessions';
import type { PlayerSnapshot } from '@/features/player/PlayerService';
import { effectiveMetronomeVolume } from '@/features/player/playerOptions';
import { FREE_BPM_MAX, FREE_BPM_MIN, SPEED_RATIO_MAX, SPEED_RATIO_MIN } from '@/lib/schema';
import { clickScoreBarCount } from './clickScore';
import { endingClick, recallSetting } from './freePractices';
import { DEFAULT_FREE_SETTING, lastFreeSetting, type FreeSetting } from './freeSetting';
import { clampBpm } from './freeTempo';
import { GROOVES, type Groove } from './grooves/catalogue';

export interface PracticeSetting extends FreeSetting {
  groove?: Groove;
  /** In-memory only. A detour through a backing need not discard today's click. */
  previousClick?: FreeSetting;
}

// One instrument and one MIDI stay alive across every change of practice and backing.
export function grooveRange(groove: Groove) {
  let startBar = clickScoreBarCount() + 1;
  for (const item of GROOVES) {
    if (item.key === groove.key) return { startBar, endBar: startBar + item.bars - 1 };
    startBar += item.bars;
  }
  throw new Error('Unknown backing section');
}

export function grooveFor(key: string | null | undefined) {
  return GROOVES.find((item) => item.key === key);
}

export function grooveLabel(key: string) {
  return grooveFor(key)?.name ?? 'A groove no longer in the app';
}

export function limitTempo(value: number, groove?: Groove) {
  if (!groove) return clampBpm(value);
  const low = Math.max(FREE_BPM_MIN, Math.ceil(groove.bpm * SPEED_RATIO_MIN));
  const high = Math.min(FREE_BPM_MAX, Math.floor(groove.bpm * SPEED_RATIO_MAX));
  return Number.isFinite(value) ? Math.max(low, Math.min(high, Math.round(value))) : groove.bpm;
}

/** Only the named practice's own sessions, newest first. An empty history for Just practising. */
export function backingSetting(groove: Groove, history: readonly FreeSession[]): PracticeSetting {
  const saved = history.find((row) => row.groove === groove.key);
  return { groove, meter: groove.meter, bpm: limitTempo(saved?.bpm ?? groove.bpm, groove) };
}

export function hasClick(s: FreeSession) {
  return !s.groove || endingClick(s) !== null;
}

export function clickSetting(history: readonly FreeSession[]): FreeSetting {
  const row = history.find(hasClick);
  return row ? recallSetting(row) : DEFAULT_FREE_SETTING;
}

/** The meter a practice was last played to a click in, or null before it ever was. */
export function lastClickMeter(history: readonly FreeSession[]) {
  const row = history.find(hasClick);
  return row ? recallSetting(row).meter : null;
}

// Review groups sessions and resolves a return visit by the same identity.
// Navigation carries no tempo. Only this account's history supplies it.
export function practiceSetupKey(
  row: Pick<FreeSession, 'practice_id' | 'beats_per_bar' | 'beat_unit' | 'groove'>,
) {
  return JSON.stringify([row.practice_id, row.beats_per_bar, row.beat_unit, row.groove]);
}

function reviewedSetting(history: readonly FreeSession[], ready: boolean, setup: string) {
  for (const row of history) {
    // The last audible click can be a different meter from the session's
    // working setting, even in a session played mostly with a backing.
    const ending = endingClick(row);
    if (ending && practiceSetupKey(ending) === setup) return recallSetting(row);
    if (practiceSetupKey(row) !== setup) continue;
    if (!row.groove) return lastFreeSetting([row]);
    const groove = ready && grooveFor(row.groove);
    return groove ? backingSetting(groove, [row]) : clickSetting(history);
  }
}

export function resumeSetting(
  history: readonly FreeSession[],
  ready: boolean,
  setup?: string,
): PracticeSetting {
  const reviewed = setup && reviewedSetting(history, ready, setup);
  if (reviewed) return reviewed;
  const groove = ready && grooveFor(history[0]?.groove);
  return groove ? backingSetting(groove, history) : clickSetting(history);
}

export function practiceIsSilent(snapshot: PlayerSnapshot, withBand: boolean) {
  if (effectiveMetronomeVolume(snapshot) > 0) return false;
  if (!withBand || snapshot.allMuted || snapshot.songVolume <= 0) return true;
  if (snapshot.drumsOnly) return snapshot.drumsMuted;
  return !snapshot.tracks.some((track) => !track.muted);
}
