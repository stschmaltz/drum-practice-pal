import { useContext, useRef, useState, type CSSProperties } from 'react';
import { ErrorAlert } from '@/components/ErrorAlert';
import { ToggleMark } from '@/components/ToggleMark';
import { buttonClass, toolButtonClass } from '@/components/styles';
import { BackingChoice } from '@/features/freePractice/BackingChoice';
import { BpmStepper } from '@/features/freePractice/BpmStepper';
import { BAND_UNCOUNTED_COPY, SILENT_UNCOUNTED_COPY } from '@/features/freePractice/freeSetting';
import { clampBpm } from '@/features/freePractice/freeTempo';
import type { Groove } from '@/features/freePractice/grooves/catalogue';
import { IDLE_PAUSED_COPY } from '@/features/freePractice/idleStop';
import { VolumeAndSounds } from '@/features/freePractice/MetronomeParts';
import { useClickControls, useIdlePause } from '@/features/freePractice/useClickControls';
import {
  FREE_PRACTICE_SHORTCUTS,
  FREE_PRACTICE_SHORTCUTS_NOTE,
} from '@/features/freePractice/useFreePracticeShortcuts';
import { useAppBannerLayout } from '@/features/offline/useAppBannerLayout';
import { useQueuedPractices } from '@/features/freePractice/useFreePractices';
import { canChangeOptions, canPlay, canUseDrumToggles } from '@/features/player/controlGates';
import { PlayPauseButton, ToggleButton, VolumeSlider } from '@/features/player/PlayerControls';
import {
  SONG_VOLUME_MAX,
  SONG_VOLUME_MIN,
  type PlayerOptions,
} from '@/features/player/playerOptions';
import { isRunning } from '@/features/player/PlayerService';
import { usePracticeTracker } from '@/features/practice/usePracticeTracker';
import { useAllSessions } from '@/features/practice/useSessions';
import { SongStripContext, useDrillClock } from '@/features/routines/songClock';
import { usePlannedStep } from '@/features/routines/visit';
import { ShortcutOverlay } from '@/features/shortcuts/ShortcutOverlay';
import {
  fullBleedBarClass,
  PlayerStatusText,
  ScoreBox,
  SessionNotice,
  ShortcutsButton,
} from '@/features/song/playerScreen';
import { sessionNoticeKind } from '@/features/song/sessionNotice';
import { useHeightOf } from '@/features/song/useHeightOf';
import { useJamMode } from '@/features/song/useJamMode';
import { useStaysOnScreen } from '@/features/song/useStaysOnScreen';
import { useToday } from '@/features/stats/useToday';
import { announcementText } from '@/lib/announcement';
import { useOnline } from '@/lib/network';
import type { Drill } from './drill';
import { backingsFor, openingBacking, rememberBacking, type BandChoice } from './drillBacking';
import { drillGroupName, graceHandLine } from './drillList';
import { drillLines, drillMemoryBefore, reopensAtBpm, withUnsent } from './drillMemory';
import { DRILL_PLAYER_ERROR_MESSAGES, isDrillSilent } from './drillPlayer';
import { useDrillPlayer } from './useDrillPlayer';

/**
 * One drill, played to the click (Unit 33): its name, the tempo and Play in a
 * band that sticks to the top of the window, what is remembered of it, how to
 * play it and its notation, and under that what is set once.
 *
 * It is the loop practice screen's layout over free practice's rules. The
 * presses are the metronome's (`useClickControls`: Pause goes back to the
 * first bar, and a click left running stops itself), and what is recorded is
 * a free session with the drill's key on it, at the BPM the click was set to.
 *
 * It opens where its last session ended (`reopensAtBpm`), one still on its way to the
 * server included, else at the BPM its routine's step suggests, else at its own
 * starting BPM, shown straight from the sessions until the user sets one or
 * presses Play; from then on the screen keeps its own (`chosen`).
 *
 * A band can play with it (Unit 38), where one fits. It is never part of what
 * is recorded, and the click plays on over it.
 */
export function DrillPanel({
  drill,
  fileBytes,
  initialOptions,
}: {
  drill: Drill;
  fileBytes: Uint8Array;
  initialOptions: PlayerOptions;
}) {
  const [openedAt] = useState(() => new Date());
  const sessions = useAllSessions();
  const step = usePlannedStep();
  const unsent = useQueuedPractices();
  const memory = drillMemoryBefore(withUnsent(sessions.data, unsent), drill.key, openedAt);
  const remembered = reopensAtBpm(memory, step?.suggestedBpm ?? drill.startBpm);
  const [chosen, setChosen] = useState<number | null>(null);
  const bpm = chosen ?? remembered;

  const [backings] = useState(() => backingsFor(drill));
  const [band, setBand] = useState(() => openingBacking(backings));
  const groove = backings.find((item) => item.key === band.key);

  const { scoreRef, scrollRef, player, snapshot } = useDrillPlayer(fileBytes, initialOptions, bpm, {
    groove,
    drums: band.drums,
    volume: band.volume,
  });

  /** The band's own controls: each choice is the next drill's too. */
  const changeBand = (change: Partial<BandChoice>) => {
    if (!player || !canChangeOptions(player, player.getSnapshot())) return;
    const next = { ...band, ...change };
    setBand(next);
    rememberBacking(next);
  };

  /** Every change of the BPM: it asks the gate at the press, and two before a render add up. */
  const changeBpm = (next: (bpm: number) => number) => {
    if (!player || !canChangeOptions(player, player.getSnapshot())) return;
    setChosen((current) => clampBpm(next(current ?? remembered)));
  };
  const { idlePaused, clearIdlePause, countsUntil } = useIdlePause(player);
  const { togglePlay, tap, shortcuts, announcement } = useClickControls({
    player,
    bpm,
    changeBpm,
    onStart() {
      setChosen((current) => current ?? remembered);
      clearIdlePause();
    },
  });

  const silent = isDrillSilent(snapshot);
  const tracker = usePracticeTracker(player, snapshot, null, null, {
    // Every drill is in a meter over 4, so a click is a quarter note.
    click: { bpm, beatsPerBar: drill.beatsPerBar, beatUnit: 4 },
    drill: drill.key,
    silent,
    countsUntil,
  });

  const running = isRunning(snapshot.status);
  const optionsOff = !canChangeOptions(player, snapshot);
  const stickyBarRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const stickyBarHeight = useHeightOf(stickyBarRef);
  // A routine's step joins the sticky band while the click runs, as on a loop's screen.
  const strip = useContext(SongStripContext);
  useJamMode(
    player,
    { scrollRef, stickyBarRef },
    {
      seekOnTap: true,
      scoreOnScreen: running ? 'playing' : null,
      scoreCovered: step !== null && !strip,
    },
  );
  useDrillClock({
    name: drill.name,
    tracker,
    player,
    available: canPlay(player, snapshot),
    running,
  });
  // What comes and goes above the score must not move it, as on a loop's practice screen.
  const banner = useAppBannerLayout();
  const online = useOnline();
  const notice = sessionNoticeKind(tracker, { online, showLogged: false, loops: undefined });
  useStaysOnScreen(scrollRef, null, false, {
    endRef: pageRef,
    layout: `${!!strip}|${banner}|${notice ?? ''}|${snapshot.status === 'error' ? 'error' : ''}`,
  });

  const now = useToday();
  const graces = graceHandLine(drill);
  const uncounted = snapshot.status === 'playing' && silent;
  const nothingToShow = snapshot.error === 'score' || snapshot.error === 'engine';

  return (
    <div
      ref={pageRef}
      // useStaysOnScreen writes the room it holds at the page's end as this element's bottom
      // margin, so the style below must never set one.
      className="flex flex-col gap-3 pb-12"
      style={{ '--jam-bar-height': `${stickyBarHeight}px` } as CSSProperties}
    >
      <SessionNotice tracker={tracker} loops={undefined} showLogged={false} />
      {/* The practice screen's band. From 1024 px one row, the tempo and Play on its centre;
          in a short window one row too, with them at its end, where the name needs the width.
          Otherwise Play is at the end of the name's row and the tempo has the next one to
          itself: beside Play, a BPM of three figures ran past a phone's edge. */}
      <div
        ref={stickyBarRef}
        data-testid="drill-bar"
        className={`sticky top-0 ${fullBleedBarClass} grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-4 gap-y-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] short:grid-cols-[minmax(0,1fr)_auto]`}
      >
        <div className="flex min-w-0 flex-col gap-0.5">
          <h1 className="truncate text-xl font-bold tracking-tight lg:text-2xl" title={drill.name}>
            {drill.name}
          </h1>
          <p className="truncate text-sm text-ink-muted tabular-nums">
            <PlayerStatusText
              after={drillGroupName(drill.group)}
              snapshot={snapshot}
              oneBar={drill.bars.length === 1}
            />
          </p>
        </div>
        {/* No box of its own where its two parts are placed one by one. */}
        <div className="contents items-center gap-4 lg:flex short:flex">
          <div className="col-span-3 row-start-2 w-full max-w-md justify-self-center lg:w-auto short:w-auto">
            <BpmStepper bpm={bpm} disabled={optionsOff} onChange={changeBpm} />
          </div>
          <div className="col-start-3 row-start-1">
            <PlayPauseButton player={player} snapshot={snapshot} round onToggle={togglePlay} />
          </div>
        </div>
        <div className="col-start-2 row-start-1 justify-self-end lg:col-start-3 short:hidden">
          <ShortcutsButton onOpen={shortcuts.openHelp} compact />
        </div>
        {strip && <div className="col-span-full min-w-0">{strip}</div>}
      </div>
      {snapshot.status === 'error' && snapshot.error && (
        <ErrorAlert>{DRILL_PLAYER_ERROR_MESSAGES[snapshot.error]}</ErrorAlert>
      )}
      {/* The band is chosen above the score, with the tempo; where the window is short, or wide,
          beside the lines, where a short one gives up no height for it. */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center short:flex-row short:items-center">
        {backings.length > 0 && (
          <BackingRow
            backings={backings}
            groove={groove}
            drums={band.drums}
            disabled={optionsOff}
            onBacking={(key) => changeBand({ key: key || null })}
            onDrums={(drums) => changeBand({ drums })}
          />
        )}
        <DrillLines
          {...drillLines(sessions.data, drill.key, { openedAt, now })}
          uncounted={uncounted ? (groove ? BAND_UNCOUNTED_COPY : SILENT_UNCOUNTED_COPY) : null}
          idlePaused={idlePaused && !running}
        />
      </div>
      <div className="flex flex-col gap-1 text-sm text-ink-soft">
        <p>{drill.how}</p>
        {graces && <p className="text-ink-muted">{graces}</p>}
      </div>
      <ScoreBox
        scrollRef={scrollRef}
        scoreRef={scoreRef}
        snapshot={snapshot}
        hidden={nothingToShow}
        fitsScore
        scrollsInside
      />
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 md:max-w-xl">
        <ToggleButton
          icon="headphones"
          pressed={!snapshot.drumsMuted}
          disabled={!canUseDrumToggles(player, snapshot)}
          onChange={(heard) => player?.setDrumsMuted(!heard)}
        >
          Hear it
        </ToggleButton>
        <button
          type="button"
          className={`${buttonClass} min-h-14 text-base`}
          disabled={optionsOff}
          aria-label="Tap tempo"
          onClick={tap}
        >
          Tap
        </button>
        {groove && (
          <div className="col-span-2 flex">
            <VolumeSlider
              label="Backing volume"
              icon="music"
              volume={band.volume}
              min={SONG_VOLUME_MIN}
              max={SONG_VOLUME_MAX}
              disabled={optionsOff}
              onChange={(volume) => changeBand({ volume })}
            />
          </div>
        )}
        <VolumeAndSounds
          className="col-span-2"
          player={player}
          snapshot={snapshot}
          disabled={optionsOff}
        />
      </div>
      <p role="status" className="sr-only" data-testid="tempo-announcement">
        {announcementText(announcement)}
      </p>
      <ShortcutOverlay
        open={shortcuts.helpOpen}
        onClose={shortcuts.closeHelp}
        entries={FREE_PRACTICE_SHORTCUTS}
        note={FREE_PRACTICE_SHORTCUTS_NOTE}
      />
    </div>
  );
}

/**
 * The band to play with and, once there is one, its drum part: off until it is
 * asked for, since the drummer is the drums.
 */
function BackingRow({
  backings,
  groove,
  drums,
  disabled,
  onBacking,
  onDrums,
}: {
  backings: readonly Groove[];
  groove: Groove | undefined;
  drums: boolean;
  disabled: boolean;
  onBacking: (key: string) => void;
  onDrums: (drums: boolean) => void;
}) {
  return (
    // Left to right on a phone, and from the row's end where the lines are beside it: either
    // way the picker stays where it is when "Drums" comes.
    <div
      className="flex gap-2 lg:order-last lg:shrink-0 short:-my-0.5 short:shrink-0 lg:flex-row-reverse short:order-last short:flex-row-reverse"
      data-testid="drill-backing"
    >
      <BackingChoice
        groove={groove}
        grooves={backings}
        disabled={disabled}
        compact
        onChange={onBacking}
      />
      {groove && (
        <button
          type="button"
          aria-label="Band drums"
          aria-pressed={drums}
          disabled={disabled}
          className={`${toolButtonClass(drums, { inline: true })} shrink-0`}
          onClick={() => onDrums(!drums)}
        >
          <ToggleMark on={drums} inline />
          Drums
        </button>
      )}
    </div>
  );
}

/**
 * What was logged on the drill (`drillLines`), and in its place the two things said while
 * they are true: that silent time isn't counted, and that the click paused
 * itself. Two rows that are there from the first render, so a line that arrives moves nothing; the regions are there,
 * empty, from the start, so a screen reader hears each line, once.
 */
function DrillLines({
  last,
  today,
  uncounted,
  idlePaused,
}: {
  last: string | null;
  today: string | null;
  /** Why this time isn't counted, while it isn't. */
  uncounted: string | null;
  idlePaused: boolean;
}) {
  return (
    <div className="min-w-0 flex-1 text-sm text-ink-muted tabular-nums [&_p]:short:truncate">
      <div className="min-h-5">
        <p role="status" className="text-ink-soft" data-testid="free-uncounted">
          {uncounted}
        </p>
        <p hidden={uncounted !== null} title={last ?? undefined} data-testid="drill-last-time">
          {last}
        </p>
      </div>
      <div className="min-h-5">
        <p role="status" className="text-ink-soft" data-testid="idle-paused">
          {idlePaused ? IDLE_PAUSED_COPY : ''}
        </p>
        <p hidden={idlePaused} data-testid="drill-today">
          {today}
        </p>
      </div>
    </div>
  );
}
