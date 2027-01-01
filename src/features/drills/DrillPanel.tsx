import { useRef, useState, type CSSProperties } from 'react';
import { ErrorAlert } from '@/components/ErrorAlert';
import { buttonClass } from '@/components/styles';
import { BpmStepper } from '@/features/freePractice/BpmStepper';
import { SILENT_UNCOUNTED_COPY } from '@/features/freePractice/freeSetting';
import { clampBpm } from '@/features/freePractice/freeTempo';
import { IDLE_PAUSED_COPY } from '@/features/freePractice/idleStop';
import { VolumeAndSounds } from '@/features/freePractice/MetronomeParts';
import { useClickControls, useIdlePause } from '@/features/freePractice/useClickControls';
import {
  FREE_PRACTICE_SHORTCUTS,
  FREE_PRACTICE_SHORTCUTS_NOTE,
} from '@/features/freePractice/useFreePracticeShortcuts';
import { useAppBannerLayout } from '@/features/offline/useAppBannerLayout';
import { canChangeOptions, canUseDrumToggles } from '@/features/player/controlGates';
import { PlayPauseButton, ToggleButton } from '@/features/player/PlayerControls';
import type { PlayerOptions } from '@/features/player/playerOptions';
import { isRunning } from '@/features/player/PlayerService';
import { usePracticeTracker } from '@/features/practice/usePracticeTracker';
import { useAllSessions } from '@/features/practice/useSessions';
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
import { drillGroupName, graceHandLine } from './drillList';
import { drillLines, drillMemoryBefore, reopensAtBpm } from './drillMemory';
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
 * It opens where its last session ended (`reopensAtBpm`), else at its own
 * starting BPM, shown straight from the sessions until the user sets one or
 * presses Play; from then on the screen keeps its own (`chosen`).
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
  const memory = drillMemoryBefore(sessions.data, drill.key, openedAt);
  const remembered = reopensAtBpm(memory, drill.startBpm);
  const [chosen, setChosen] = useState<number | null>(null);
  const bpm = chosen ?? remembered;

  const { scoreRef, scrollRef, player, snapshot } = useDrillPlayer(fileBytes, initialOptions, bpm);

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
  useJamMode(
    player,
    { scrollRef, stickyBarRef },
    { seekOnTap: true, scoreOnScreen: running ? 'playing' : null },
  );
  // What comes and goes above the score must not move it, as on a loop's practice screen.
  const banner = useAppBannerLayout();
  const online = useOnline();
  const notice = sessionNoticeKind(tracker, { online, showLogged: false, loops: undefined });
  useStaysOnScreen(scrollRef, null, false, {
    endRef: pageRef,
    layout: `${banner}|${notice ?? ''}|${snapshot.status === 'error' ? 'error' : ''}`,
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
      </div>
      {snapshot.status === 'error' && snapshot.error && (
        <ErrorAlert>{DRILL_PLAYER_ERROR_MESSAGES[snapshot.error]}</ErrorAlert>
      )}
      <DrillLines
        {...drillLines(sessions.data, drill.key, { openedAt, now })}
        uncounted={uncounted}
        idlePaused={idlePaused && !running}
      />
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
 * What was logged on the drill (`drillLines`), and in its place the two things said while
 * they are true: that silent time isn't counted, and that the click paused
 * itself. Two rows that are there from the first render, side by side where
 * there is width, so a line that arrives moves nothing; the regions are there,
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
  uncounted: boolean;
  idlePaused: boolean;
}) {
  return (
    <div className="grid grid-cols-1 text-sm text-ink-muted tabular-nums md:grid-cols-2 md:gap-x-6">
      <div className="min-h-5">
        <p role="status" className="text-ink-soft" data-testid="free-uncounted">
          {uncounted ? SILENT_UNCOUNTED_COPY : ''}
        </p>
        <p hidden={uncounted} data-testid="drill-last-time">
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
