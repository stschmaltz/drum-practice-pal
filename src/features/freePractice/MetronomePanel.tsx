import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { ErrorAlert } from '@/components/ErrorAlert';
import { LoadErrorAlert } from '@/components/LoadErrorAlert';
import { canChangeOptions, canPlay } from '@/features/player/controlGates';
import type { PlayerOptions } from '@/features/player/playerOptions';
import { isRunning } from '@/features/player/PlayerService';
import { usePracticeTracker } from '@/features/practice/usePracticeTracker';
import { useAllSessions } from '@/features/practice/useSessions';
import { ShortcutOverlay } from '@/features/shortcuts/ShortcutOverlay';
import { useToday } from '@/features/stats/useToday';
import { NOTHING_SAID, saying } from '@/lib/announcement';
import { practiceRows, recentPractices, recallSetting } from './freePractices';
import { useFreePractices, useQueuedPractices } from './useFreePractices';
import { PracticePicker } from './PracticePicker';
import { PracticeHistory } from './PracticeHistory';
import { BeatDisplay } from './BeatDisplay';
import { BpmStepper } from './BpmStepper';
import { stackGapClass } from './freeLayout';
import { FREE_PLAYER_ERROR_MESSAGES } from './freePlayer';
import { freeSecondsToday, lastFreeSetting, todayLine, type FreeSetting } from './freeSetting';
import { BPM_STEP, clampBpm, nudgeBpm } from './freeTempo';
import {
  HiddenScore,
  MeterChoice,
  StatusRows,
  TapAndPlay,
  VolumeAndSounds,
} from './MetronomeParts';
import { tappedBpm, withTap } from './tapTempo';
import { useClickBeat } from './useClickBeat';
import { useClickPlayer } from './useClickPlayer';
import {
  FREE_PRACTICE_SHORTCUTS,
  FREE_PRACTICE_SHORTCUTS_NOTE,
  useFreePracticeShortcuts,
} from './useFreePracticeShortcuts';
import { useIdleStop } from './useIdleStop';

/**
 * Free practice's one tool so far (Unit 23): a metronome whose time counts.
 * The beat, the BPM and Play; the meter, the volume and the sounds around
 * them. A later kind of practice with no song is another panel beside this
 * one, not another page.
 *
 * Under it is the song screens' player over the click score (`useClickPlayer`),
 * looping the section of the meter chosen. The score is never shown: it is
 * rests, and says nothing. Every change is live: the BPM is the player's
 * speed and the meter its range, so neither stops the click.
 *
 * This component holds the state and the presses; what is drawn is a block
 * each in MetronomeParts.tsx, placed here (the `short:` classes are the short
 * window's grid, whose every cell is named in this one return).
 *
 * The page opens at the BPM and meter of the last free session
 * (`lastFreeSetting`, from the sessions already read for the streak), shown
 * straight from them until the user sets either or presses Play. From then on
 * the page keeps its own (`chosen`): a read that lands later, or this page's
 * own sessions as they are logged, never moves the click under a drummer.
 */
export function MetronomePanel({ initialOptions }: { initialOptions: PlayerOptions }) {
  const sessions = useAllSessions();
  const practices = useFreePractices();
  const queued = useQueuedPractices();
  const rows = practiceRows(sessions.data, queued);
  const list = recentPractices(practices.data ?? [], rows);
  const [selection, setSelection] = useState<{ id: string | null; naming: boolean } | null>(null);
  const selectedId = selection ? selection.id : rows[0]?.practice_id;
  const active = list.find((p) => p.id === selectedId) ?? null;
  const history = active ? rows.filter((row) => row.practice_id === active.id) : [];
  // practiceRows already broke timestamp ties by ID for the selection above.
  const remembered = history[0] ? recallSetting(history[0]) : lastFreeSetting(rows.slice(0, 1));
  const [chosen, setChosen] = useState<FreeSetting | null>(null);
  const setting = chosen ?? remembered;
  const { bpm, meter } = setting;
  const { beatsPerBar, beatUnit } = meter;

  const { scoreRef, scrollRef, player, snapshot } = useClickPlayer(initialOptions, setting);

  const [idlePaused, setIdlePaused] = useState(false);
  const onIdle = useCallback(() => {
    player?.stop();
    setIdlePaused(true);
  }, [player]);
  const { countsUntil } = useIdleStop(player, onIdle);

  // Nothing else sounds here: at volume 0 the click runs unheard, and that time isn't practice.
  const silent = snapshot.metronomeVolume <= 0;
  const tracker = usePracticeTracker(player, snapshot, null, null, {
    click: { bpm, beatsPerBar, beatUnit },
    practiceId: active?.id ?? null,
    naming: selection?.naming,
    silent,
    countsUntil,
  });

  const running = isRunning(snapshot.status);
  const optionsOff = !canChangeOptions(player, snapshot);
  const beat = useClickBeat(player, snapshot.status === 'playing', beatsPerBar);

  /**
   * Every change of the BPM or the meter. It asks the gate of the player as it
   * is at the press, and works from the setting as it stands then, so two
   * presses before a render add up. The page's setting is its own from here.
   */
  const changeSetting = (change: (setting: FreeSetting) => FreeSetting) => {
    if (!player || !canChangeOptions(player, player.getSnapshot())) return;
    setSelection((current) => current ?? { id: active?.id ?? null, naming: false });
    setChosen((current) => change(current ?? remembered));
  };
  const changeBpm = (next: (bpm: number) => number) =>
    changeSetting((current) => ({ ...current, bpm: clampBpm(next(current.bpm)) }));

  /**
   * Play/Pause, for the button and Space. Pausing stops the click and goes
   * back to the start of its bars, so the next Play begins on beat one. Called
   * straight from the press with nothing awaited: iOS starts audio only there.
   */
  const togglePlay = () => {
    if (!player) return;
    const now = player.getSnapshot();
    if (!canPlay(player, now)) return;
    if (isRunning(now.status)) {
      player.stop();
      return;
    }
    // What is on show is what plays, and what the session is logged at.
    setSelection((current) => current ?? { id: active?.id ?? null, naming: false });
    setChosen((current) => current ?? remembered);
    setIdlePaused(false);
    player.play();
  };

  // The BPM on show, kept ahead of the render for the keys: a held arrow steps from the last step.
  const shownBpm = useRef(bpm);
  useLayoutEffect(() => {
    shownBpm.current = bpm;
  });
  // A key's change is said: focus is rarely on the stepper when an arrow is pressed.
  const [announcement, setAnnouncement] = useState(NOTHING_SAID);
  const stepTempo = (direction: 1 | -1) => {
    if (!player || !canChangeOptions(player, player.getSnapshot())) return;
    const next = nudgeBpm(shownBpm.current, direction * BPM_STEP);
    if (next === shownBpm.current) return;
    shownBpm.current = next;
    changeBpm(() => next);
    setAnnouncement((last) => saying(last, `${next} BPM`));
  };
  const shortcuts = useFreePracticeShortcuts({ togglePlay, stepTempo });

  const taps = useRef<number[]>([]);
  const tap = () => {
    taps.current = withTap(taps.current, Date.now());
    const tapped = tappedBpm(taps.current);
    if (tapped !== null) changeBpm(() => tapped);
  };

  function choose(id: string | null, naming: boolean) {
    taps.current = [];
    setSelection({ id, naming });
    const last = rows.find((row) => row.practice_id === id);
    if (id && id !== active?.id && last) setChosen(recallSetting(last));
    else setChosen((current) => current ?? setting);
  }
  const today = todayLine(freeSecondsToday(sessions.data, useToday()));
  // Said where today's line is while it applies: the beat display runs, and nothing is counted.
  const uncounted = snapshot.status === 'playing' && silent;

  return (
    <section
      aria-label="Metronome"
      className={`flex flex-1 flex-col ${stackGapClass} short:grid short:flex-none short:grid-cols-2 short:items-center short:gap-x-6 short:gap-y-0.5`}
    >
      <HiddenScore scrollRef={scrollRef} scoreRef={scoreRef} />

      <div className="short:col-start-1 short:row-start-1">
        {practices.data && <PracticePicker list={list} active={active} choose={choose} />}
        {practices.isLoadingError && (
          <LoadErrorAlert compact onRetry={() => void practices.refetch()}>
            Couldn't load practices.
          </LoadErrorAlert>
        )}
      </div>
      {/* At the top: the controls below stay in reach (freeLayout.ts). */}
      <StatusRows
        className="short:col-span-2 short:row-start-5"
        today={today}
        uncounted={uncounted}
        idlePaused={idlePaused && !running}
        tracker={tracker}
        announcement={announcement}
      />

      {/* What the window has to spare goes above the beat, so it and the controls under it sit
          at the window's foot: the app's banner, when it comes, takes its room from here. */}
      <div className="flex flex-1 flex-col items-center justify-end gap-2 short:col-start-1 short:row-start-2">
        {snapshot.status === 'error' && snapshot.error && (
          <ErrorAlert>{FREE_PLAYER_ERROR_MESSAGES[snapshot.error]}</ErrorAlert>
        )}
        <BeatDisplay beatsPerBar={beatsPerBar} beat={beat} />
      </div>

      <MeterChoice
        className="short:col-span-2 short:row-start-3"
        meter={meter}
        disabled={optionsOff}
        onChange={(next) => changeSetting((current) => ({ ...current, meter: next }))}
      />

      <div
        className={`flex flex-col ${stackGapClass} short:col-start-2 short:row-span-2 short:row-start-1`}
      >
        <BpmStepper bpm={bpm} disabled={optionsOff} onChange={changeBpm} />
        {active && <PracticeHistory key={active.id} rows={history} />}
        <TapAndPlay
          player={player}
          snapshot={snapshot}
          tapDisabled={optionsOff}
          onTap={tap}
          onTogglePlay={togglePlay}
          onOpenShortcuts={shortcuts.openHelp}
        />
      </div>

      <VolumeAndSounds
        className="short:col-span-2 short:row-start-4"
        player={player}
        snapshot={snapshot}
        disabled={optionsOff}
      />

      <ShortcutOverlay
        open={shortcuts.helpOpen}
        onClose={shortcuts.closeHelp}
        entries={FREE_PRACTICE_SHORTCUTS}
        note={FREE_PRACTICE_SHORTCUTS_NOTE}
      />
    </section>
  );
}
