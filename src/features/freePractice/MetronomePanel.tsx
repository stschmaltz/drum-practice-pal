import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ErrorAlert } from '@/components/ErrorAlert';
import { SegmentedControl } from '@/components/SegmentedControl';
import { buttonClass } from '@/components/styles';
import { canChangeOptions, canPlay } from '@/features/player/controlGates';
import {
  MetronomeVoiceControls,
  PlayPauseButton,
  VolumeSlider,
} from '@/features/player/PlayerControls';
import type { PlayerOptions } from '@/features/player/playerOptions';
import { isRunning } from '@/features/player/PlayerService';
import { usePlayer } from '@/features/player/usePlayer';
import { usePracticeTracker } from '@/features/practice/usePracticeTracker';
import { useAllSessions } from '@/features/practice/useSessions';
import { ShortcutOverlay } from '@/features/shortcuts/ShortcutOverlay';
import { SessionNotice, ShortcutsButton } from '@/features/song/playerScreen';
import { useToday } from '@/features/stats/useToday';
import { announcementText, NOTHING_SAID, saying } from '@/lib/announcement';
import { isValidBarRange, METRONOME_VOLUME_MAX, METRONOME_VOLUME_MIN } from '@/lib/schema';
import { BeatDisplay } from './BeatDisplay';
import { BpmStepper } from './BpmStepper';
import { FREE_METERS, meterLabel } from './clickScore';
import { clickScoreBytes } from './clickScoreFile';
import {
  CLICK_SCORE_DRAWN_BARS,
  clickRangeOf,
  FREE_PLAYER_ERROR_MESSAGES,
  freePlayerOptions,
} from './freePlayer';
import { stackGapClass, statusRowsClass } from './freeLayout';
import {
  freeSecondsToday,
  lastFreeSetting,
  SILENT_UNCOUNTED_COPY,
  todayLine,
  type FreeSetting,
} from './freeSetting';
import { BPM_STEP, clampBpm, nudgeBpm, ratioOfBpm } from './freeTempo';
import { IDLE_PAUSED_COPY } from './idleStop';
import { tappedBpm, withTap } from './tapTempo';
import { useClickBeat } from './useClickBeat';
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
 * Under it is the song screens' player (`usePlayer`) over the click score,
 * looping the section of the meter chosen. The score is never shown: it is
 * rests, and says nothing. Every change is live: the BPM is the player's
 * speed and the meter its range, so neither stops the click.
 *
 * The page opens at the BPM and meter of the last free session
 * (`lastFreeSetting`, from the sessions already read for the streak), shown
 * straight from them until the user sets either or presses Play. From then on
 * the page keeps its own (`chosen`): a read that lands later, or this page's
 * own sessions as they are logged, never moves the click under a drummer.
 */
export function MetronomePanel({ initialOptions }: { initialOptions: PlayerOptions }) {
  const sessions = useAllSessions();
  const remembered = lastFreeSetting(sessions.data);
  const [chosen, setChosen] = useState<FreeSetting | null>(null);
  const { bpm, meter } = chosen ?? remembered;

  // Read once by usePlayer; the effects below keep the player on the page's setting after that.
  const [startOptions] = useState(() => freePlayerOptions(initialOptions, bpm));
  const { scoreRef, scrollRef, player, snapshot } = usePlayer({
    fileBytes: clickScoreBytes(),
    drumTrackIndex: null,
    initialOptions: startOptions,
    initialVisibleBars: CLICK_SCORE_DRAWN_BARS,
    // Nobody reads the score: nothing scrolls it to its cursor.
    readAlong: true,
  });

  useEffect(() => {
    player?.setLooping(true);
  }, [player]);
  useEffect(() => {
    player?.setSpeed(ratioOfBpm(bpm));
  }, [player, bpm]);
  const { beatsPerBar, beatUnit } = meter;
  const { barCount } = snapshot;
  useEffect(() => {
    if (!player) return;
    const range = clickRangeOf({ beatsPerBar, beatUnit });
    if (!range) return;
    // Kept by the player until the score's bars are in; once they are, only a range it has.
    if (barCount !== null && !isValidBarRange(range.startBar, range.endBar, barCount)) return;
    // Live: alphaTab carries on from the new range's first bar, so a change of meter never stops the click.
    player.setRange(range);
  }, [player, beatsPerBar, beatUnit, barCount]);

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
    setChosen((current) => change(current ?? remembered));
  };
  const changeBpm = (next: (bpm: number) => number) =>
    changeSetting((setting) => ({ ...setting, bpm: clampBpm(next(setting.bpm)) }));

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

  const today = todayLine(freeSecondsToday(sessions.data, useToday()));
  // Said where today's line is while it applies: the beat display runs, and nothing is counted.
  const uncounted = snapshot.status === 'playing' && silent;

  return (
    <section
      aria-label="Metronome"
      className={`flex flex-1 flex-col ${stackGapClass} short:grid short:flex-none short:grid-cols-2 short:items-center short:gap-x-6 short:gap-y-1.5`}
    >
      {/* The click's score: rests, never shown. alphaTab still needs an element with a width. */}
      <div ref={scrollRef} className="sr-only" aria-hidden="true" inert>
        <div ref={scoreRef} className="w-160" />
      </div>

      {/* Every line the page says has its row from the first render, so none moves anything
          when it arrives (freeLayout.ts). At the top: the controls below stay in reach. */}
      <div
        className={`${statusRowsClass} short:col-span-2 short:row-start-4`}
        data-testid="free-status"
      >
        <div className="min-h-0 short:whitespace-nowrap">
          {/* The region is there from the start and filled later, so a screen reader hears it, once. */}
          <p role="status" className="text-ink-soft" data-testid="free-uncounted">
            {uncounted ? SILENT_UNCOUNTED_COPY : ''}
          </p>
          <p className="text-ink-muted" hidden={uncounted} data-testid="free-today">
            {today}
          </p>
        </div>
        {/* As above: the pause nobody pressed is said in a region that was already there. */}
        <div role="status" className="min-h-0 text-ink-soft" data-testid="idle-paused">
          {idlePaused && !running && <p>{IDLE_PAUSED_COPY}</p>}
        </div>
        <div className="min-h-0 short:col-span-2">
          <SessionNotice tracker={tracker} loops={undefined} showLogged={false} />
        </div>
        <p role="status" className="sr-only" data-testid="tempo-announcement">
          {announcementText(announcement)}
        </p>
      </div>

      {/* What the window has to spare goes above the beat, so it and the controls under it sit
          at the window's foot: the app's banner, when it comes, takes its room from here. */}
      <div className="flex flex-1 flex-col items-center justify-end gap-2 short:col-start-1 short:row-start-1">
        {snapshot.status === 'error' && snapshot.error && (
          <ErrorAlert>{FREE_PLAYER_ERROR_MESSAGES[snapshot.error]}</ErrorAlert>
        )}
        <BeatDisplay beatsPerBar={beatsPerBar} beat={beat} />
      </div>

      <SegmentedControl
        label="Meter"
        className="short:col-span-2 short:row-start-2"
        options={FREE_METERS.map((offered) => ({
          value: meterLabel(offered),
          label: meterLabel(offered),
        }))}
        value={meterLabel(meter)}
        disabled={optionsOff}
        onChange={(value) => {
          const next = FREE_METERS.find((offered) => meterLabel(offered) === value);
          if (next) changeSetting((setting) => ({ ...setting, meter: next }));
        }}
      />

      <div className={`flex flex-col ${stackGapClass} short:col-start-2 short:row-start-1`}>
        <BpmStepper bpm={bpm} disabled={optionsOff} onChange={changeBpm} />
        {/* Tap is hit over and over in time with a stick hand: a large target at the row's
            near edge, a column's gap from Play, so a miss doesn't pause (23 QA issue 8). */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-x-8">
          <button
            type="button"
            className={`${buttonClass} h-14 w-full max-w-40 justify-self-start text-base`}
            disabled={optionsOff}
            aria-label="Tap tempo"
            onClick={tap}
          >
            Tap
          </button>
          <PlayPauseButton player={player} snapshot={snapshot} round onToggle={togglePlay} />
          <div className="justify-self-end">
            <ShortcutsButton onOpen={shortcuts.openHelp} compact />
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-1 short:col-span-2 short:row-start-3 short:flex-row short:items-start short:gap-4">
        {/* A row of its own: the slider's flex basis is a width, and in a column it was a height. */}
        <div className="flex min-w-0 short:min-w-min short:flex-[1_1_5rem]">
          <VolumeSlider
            label="Metronome volume"
            icon="volume"
            volume={snapshot.metronomeVolume}
            min={METRONOME_VOLUME_MIN}
            max={METRONOME_VOLUME_MAX}
            disabled={optionsOff}
            onChange={(volume) => player?.setMetronomeVolume(volume)}
          />
        </div>
        {/* The page's last row, and as tall closed as open: opened, its fields run on below
            the page's foot (the page scrolls to them), so nothing above moves, Play least
            of all. The padding is what lifts them clear of a phone's tab bar there. In a
            short window the page is laid out from the top, and the row simply grows. */}
        <div className="h-11 short:h-auto">
          <MetronomeVoiceControls
            player={player}
            snapshot={snapshot}
            className="open:pb-4 open:max-md:pb-[calc(4.5rem+env(safe-area-inset-bottom))] short:open:pb-0"
          />
        </div>
      </div>

      <ShortcutOverlay
        open={shortcuts.helpOpen}
        onClose={shortcuts.closeHelp}
        entries={FREE_PRACTICE_SHORTCUTS}
        note={FREE_PRACTICE_SHORTCUTS_NOTE}
      />
    </section>
  );
}
