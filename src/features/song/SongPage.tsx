import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { SongRoutine } from '@/features/routines/SongRoutine';
import { SongStripContext, useSongClock } from '@/features/routines/songClock';
import { usePlannedSong } from '@/features/routines/visit';
import { SongBackLink } from './SongBackLink';
import { PageHeader } from '@/components/PageHeader';
import { SegmentedControl } from '@/components/SegmentedControl';
import { buttonClass } from '@/components/styles';
import type { Song } from '@/features/library/songForm';
import type { Loop } from '@/features/loops/loopForm';
import { findLoopSpeed } from '@/features/loops/loopFocus';
import { LoopPanel, type LoopFormOutcome } from '@/features/loops/LoopPanel';
import { panelShowsLoopSpeed } from '@/features/loops/loopPanelContent';
import { useLoopPanelOpen } from '@/features/loops/useLoopPanelOpen';
import { useLoopPractice, type LoopPractice } from '@/features/loops/useLoopPractice';
import { useLoops } from '@/features/loops/useLoops';
import { useSaveLoopSpeed } from '@/features/loops/useSaveLoopSpeed';
import { canPickBars } from '@/features/player/controlGates';
import { PlayerControls, PlayPauseButton } from '@/features/player/PlayerControls';
import type { PlayerOptions } from '@/features/player/playerOptions';
import {
  isRunning,
  type PlayerService,
  type PlayerSnapshot,
  type PlayerStatus,
} from '@/features/player/PlayerService';
import { ratioToPercent } from '@/features/player/speed';
import { bpmAtSpeed } from '@/features/player/tempo';
import { usePlayer } from '@/features/player/usePlayer';
import { useAppBannerLayout } from '@/features/offline/useAppBannerLayout';
import { practiceTargetOf, type WholeSong } from '@/features/practice/trackerFeed';
import { usePracticeTracker, type PracticeTracker } from '@/features/practice/usePracticeTracker';
import {
  loopPractised,
  songPractised,
  useSittingRecorder,
  type Practised,
} from '@/features/practice/useVisitSittings';
import { useRecordingStatus } from '@/features/recordings/useRecordingPlayer';
import { ShortcutOverlay } from '@/features/shortcuts/ShortcutOverlay';
import { announcementText } from '@/lib/announcement';
import { FIRST_LISTEN_PARAM, songPath } from '@/lib/routes';
import { useFocusWhenReady } from '@/lib/useFocusWhenReady';
import {
  fullBleedBarClass,
  PlayerStatusLine,
  ScoreBox,
  SessionNotice,
  ShortcutsButton,
} from './playerScreen';
import { linkedLoopFormOf } from './linkedLoopForm';
import { useHeightOf } from './useHeightOf';
import { SongFileGate } from './SongFileGate';
import { SongGate } from './SongGate';
import { useControlsFold } from './useControlsFold';
import { listenGate } from './firstListen';
import { FirstListenControls } from './FirstListenControls';
import { useFirstListen } from './useFirstListen';
import { useJamMode } from './useJamMode';
import { RecordingBar } from './RecordingBar';
import { useRecordingSession, type RecordingSession } from './useRecordingSession';
import { useSongShortcuts } from './useSongShortcuts';
import { useSongSources } from './useSongSources';
import { useStaysOnScreen } from './useStaysOnScreen';
import { useTabSetAside } from './useTabSetAside';
import {
  canTapToSeek,
  useRecordingSpace,
  useTapSeeksVideo,
  useVideoFollow,
} from './useVideoFollow';

/**
 * /songs/:id/play, the whole song ("Tab" under the overview's Play along).
 * Lazy-loaded from App.tsx with the player. Jam mode (Unit 06): the whole song with a following cursor, tap a
 * bar to go there, and the speed and BPM at the current bar, with the
 * count-in (Unit 07) counted over the score. Loops (Unit 08) are a sheet over it: a
 * saved bar range plays on repeat at its saved speed, and while the loop form
 * is open a tap on the score picks a bar instead of seeking. Time spent
 * playing a loop is logged as practice sessions (Unit 09). Keys and pedals
 * (Unit 10) work the player and switch loops; `?` lists them.
 *
 * `?new=1` (the song overview's "New loop") opens the loop form for a new
 * loop, and its save goes on to that loop's practice screen; `?edit=<id>`
 * (a loop's Edit on the overview) opens it on that loop, and its save or
 * Cancel goes back to the song (Unit 16).
 *
 * A song with a YouTube link for its Original or Drumless recording (Unit 14)
 * has a source switch: Tab, Original, Drumless. `?source=original|drumless`
 * opens on one. On a recording the video sits in a box that stays on screen,
 * with the score under it, silent and scrolled by hand: the tab's player is
 * paused, and its Play, speed, metronome, count-in, mixer, loop panel and
 * keys are not offered, since none of them acts on the video. The score is
 * then in page layout at every width (`readAlong`), so a phone shows lines
 * down the page that scroll with the window under the video.
 *
 * Playing the whole song counts as practice (Unit 21): the tab with no loop
 * set, or a recording on show while its video plays (hidden page or not), is
 * logged as a whole-song session of that source, as a loop's time is logged
 * as the loop's (usePracticeTracker).
 *
 * Once a video has been lined up with the tab (Unit 19: "Bar 1 starts now",
 * under the video, saved with the link) the bar the video is on is marked on
 * the score and kept on show, from the video's own clock; a tap on a bar
 * moves the video there, and Space plays and pauses it. A link that isn't
 * lined up is as above.
 */
export function SongPage() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const firstListen = params.get(FIRST_LISTEN_PARAM) === '1';
  // A First listen visit needs its own player even when opening the same song.
  // Leaving either visit ends its session and releases the temporary mix.
  return (
    <SongRoutine>
      <SongGate songId={id}>
        {(song) => (
          <SongScreen
            key={song.id + (firstListen ? '-listen' : '')}
            song={song}
            firstListen={firstListen}
          />
        )}
      </SongGate>
    </SongRoutine>
  );
}

/**
 * What the tab's player tells the screen, for the practice tracker that sits
 * above the file gate. Reported as one value, so a loop and its speed that
 * change in one render ("Play loop" on another loop) reach the tracker together.
 */
interface TabPractice {
  available: boolean;
  inJamBar: boolean;
  player: PlayerService | null;
  status: PlayerStatus;
  speedRatio: number;
  loop: { id: string; name: string } | null;
}

/** No tab's player on the page: its file or settings still on their way, or failed. */
const NO_TAB: TabPractice = {
  available: false,
  inJamBar: false,
  player: null,
  status: 'loading',
  speedRatio: 1,
  loop: null,
};

function SongScreen({ song, firstListen }: { song: Song; firstListen: boolean }) {
  const sources = useSongSources(song.id, firstListen);
  const video = sources.choice.state === 'recording' ? sources.choice.video : null;
  const onRecording = sources.choice.state !== 'tab';
  const recording = useRecordingSession(onRecording, video?.link.barOneSeconds ?? null);
  // What the switch is on, a video still waited for included: its time is that source's.
  const playAlong = sources.shown === 'tab' ? null : sources.shown;
  const tab = useTabPractice();
  const videoStatus = useRecordingStatus(recording.session?.player ?? null);
  // With no loop set, the tab is the whole song; on a recording, the video is (Unit 21).
  const wholeSong: WholeSong = {
    songId: song.id,
    recording:
      playAlong === null || recording.session === null
        ? null
        : {
            source: playAlong,
            playing: videoStatus.playing,
            buffering: videoStatus.buffering,
            rate: videoStatus.rate,
          },
  };
  // Here, not with the tab's player: the video plays while the tab's file is still on its way,
  // or after it failed, and that is practice too (Copilot review on #53). One tracker for the
  // tab, its loops and the recordings, so a switch between them ends one session and opens
  // the next, and nothing is counted twice.
  const tracker = usePracticeTracker(
    tab.value.player,
    tab.value,
    tab.value.loop?.id ?? null,
    wholeSong,
  );
  // A loop practised from the panel, and the whole song, are summed up on the song's overview.
  useSittingRecorder(song.id, practisedOn(tab.value.loop, wholeSong), tracker.sitting);
  useSongClock({
    material: song,
    tracker,
    player: tab.value.player,
    video: recording.player,
    current: practiceTargetOf(tab.value.loop?.id ?? null, wholeSong),
    available: onRecording
      ? !!video && videoStatus.status === 'ready'
      : tab.value.available &&
        !!tab.value.player &&
        tab.value.status !== 'error' &&
        tab.value.status !== 'loading',
    inJamBar: !onRecording && tab.value.inJamBar,
    running: onRecording ? videoStatus.playing : isRunning(tab.value.status),
  });
  if (sources.missing) return <p>This recording is unavailable. Retry, replace it or move on.</p>;
  return (
    <div className="flex flex-col gap-4">
      <SongBackLink song={song} />
      {/* The link above names the song too. In a short window First listen needs the height
          for its transport, with a routine's cue and clock above it. */}
      <div className={firstListen ? 'short:sr-only' : undefined}>
        <PageHeader title={song.title}>{song.artist || null}</PageHeader>
      </div>
      {sources.options.length > 1 && (
        <SegmentedControl
          label="Play along with"
          className="self-start"
          options={sources.options}
          value={sources.shown}
          onChange={sources.choose}
        />
      )}
      {onRecording && (
        <RecordingBar songId={song.id} songTitle={song.title} video={video} recording={recording} />
      )}
      <SongFileGate song={song}>
        {({ fileBytes, initialOptions }) => (
          <SongPlayer
            // A new song means a new player: usePlayer reads its inputs once. That
            // also opens every song at 100%, whatever speed the last one was at.
            key={song.id}
            songId={song.id}
            firstListen={firstListen}
            fileBytes={fileBytes}
            drumTrackIndex={song.drum_track_index}
            initialOptions={initialOptions}
            recording={recording.session}
            tracker={tracker}
            onTabPractice={tab.report}
          />
        )}
      </SongFileGate>
      {/* With no tab's player on the page, a recording's session still says how its save went. */}
      {!tab.mounted && <SessionNotice tracker={tracker} loops={undefined} />}
    </div>
  );
}

/**
 * Opens the loop form a link asked for, once the score's bars are known (and,
 * for an edit, the song's loops), and says where its save and Cancel lead.
 * Read once, when the page opens: the parameters stay in the URL, but a form
 * the user closes isn't opened again.
 */
function useLinkedLoopForm(
  songId: string,
  snapshot: PlayerSnapshot,
  practice: LoopPractice,
  loops: readonly Loop[] | undefined,
  firstListen: boolean,
): LoopFormOutcome | undefined {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [linked] = useState(() => (firstListen ? null : linkedLoopFormOf(params)));
  const opened = useRef(false);
  const ready = canPickBars(snapshot);
  const { openEditor } = practice;

  const formOpen = practice.editor !== null;
  useEffect(() => {
    if (!linked || opened.current || !ready) return;
    // The user got there first (a drag across bars opens the form): theirs stays.
    if (formOpen) {
      opened.current = true;
      return;
    }
    if (linked.kind === 'new') {
      opened.current = openEditor(null);
      return;
    }
    if (!loops) return;
    opened.current = true;
    const loop = loops.find((listed) => listed.id === linked.loopId);
    // Not one of this song's loops (deleted since, say): jam mode as it is.
    if (loop) openEditor(loop);
  }, [linked, ready, loops, openEditor, formOpen]);

  if (!linked) return undefined;
  const backToSong = () => void navigate(songPath(songId), { replace: true });
  return {
    // "New loop" from the song: the form stays for the next loop, and "Done" (or the note's
    // link to the loop just saved) is the way on. Only an edit goes straight back.
    keepsAdding: linked.kind === 'new',
    onEdited: backToSong,
    onCancelled: backToSong,
  };
}

function SongPlayer({
  songId,
  firstListen,
  fileBytes,
  drumTrackIndex,
  initialOptions,
  recording,
  tracker,
  onTabPractice,
}: {
  songId: string;
  firstListen: boolean;
  fileBytes: Uint8Array;
  drumTrackIndex: number | null;
  initialOptions: PlayerOptions;
  /**
   * The page is on a recording (Unit 14): the score is only read, under the
   * video. The player is paused and stays so: no Play, no controls, no loop
   * panel, no drags on the score. With the video lined up (Unit 19) the bar
   * it is on is marked and kept on show, a tap on a bar moves the video
   * there, and Space plays and pauses it. Null on the tab.
   */
  recording: RecordingSession | null;
  /** The screen's practice tracker (it outlives this player: `SongScreen`). */
  tracker: PracticeTracker;
  /** Tells the screen's tracker where the tab stands. */
  onTabPractice: (tab: TabPractice | null) => void;
}) {
  const onRecording = recording !== null;
  const { scoreRef, scrollRef, player, snapshot } = usePlayer({
    fileBytes,
    drumTrackIndex,
    initialOptions,
    // Under a recording the score is read by hand: lines down the page at every width.
    readAlong: onRecording,
  });
  const listen = useFirstListen(firstListen, player);
  const showControls = !onRecording && !listen.hidden;
  const stickyBarRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const stickyBarHeight = useHeightOf(stickyBarRef, showControls);
  const visibleTabRunning = showControls && isRunning(snapshot.status);
  const fold = useControlsFold(visibleTabRunning);
  const focusWhenReady = useFocusWhenReady();
  const loopPanel = useLoopPanelOpen();
  const { setOpen: setLoopPanelOpen } = loopPanel;
  // The open sheet adds room at the page's end (below), which goes when it closes.
  const sheetRoom = loopPanel.open && showControls;
  const banner = useAppBannerLayout();
  const strip = useContext(SongStripContext);
  const inRoutine = !!usePlannedSong();
  // The controls fold and unfold above the score at Play and Pause: the score stays where it
  // is on screen, so a bar tapped just after a Pause is the bar that was under the finger.
  // What the window can't scroll back is held as room under the controls. Likewise when the
  // sheet's room goes from under the window (playback closes the sheet, 20.4a) and when the
  // app's banner comes above the song (20.7a): room at the page's end, the window where it was.
  useStaysOnScreen(scrollRef, roomRef, fold.folded, {
    endRef: pageRef,
    layout: `${sheetRoom ? 'sheet' : ''}|${banner}|${strip ? 'step' : ''}`,
  });
  const loops = useLoops(songId);
  const followed = useVideoFollow(player, snapshot, recording);
  const followedBar = followed.bar;
  const practice = useLoopPractice(player, snapshot, loops.data, {
    dragOpensForm: showControls,
    // The bar the video is on takes the place of a loop's bars on the score.
    mark: followedBar === null ? null : { startBar: followedBar, endBar: followedBar },
  });
  // Under a recording the loop form is put away, unless one is still saving (hidden): until
  // it has closed, taps are its own.
  useTapSeeksVideo(player, recording, followed.barTimes, practice.editor === null);
  useReportTabPractice(
    onTabPractice,
    player,
    snapshot,
    practice.activeLoop,
    !listen.hidden || listenGate(snapshot) !== 'unavailable',
    showControls,
  );
  // Every change of the playing loop's speed is saved as it is made (no "Save speed").
  useSaveLoopSpeed(songId, practice.activeLoop, snapshot.speedRatio);
  const linkedForm = useLinkedLoopForm(songId, snapshot, practice, loops.data, firstListen);
  const recordingSpace = useRecordingSpace(recording);
  const shortcuts = useSongShortcuts({
    player,
    practice,
    loops: loops.data,
    off: !showControls,
    recordingSpace,
  });
  const pickingBars = practice.editor !== null;
  // The loop form lives in the panel, however it was opened (a drag on the score opens it too).
  useEffect(() => {
    if (pickingBars) setLoopPanelOpen(true);
  }, [pickingBars, setLoopPanelOpen]);

  // On a recording the tab is stopped and an idle loop form put away.
  useTabSetAside(player, snapshot, practice, onRecording);

  useJamMode(
    player,
    { scrollRef, stickyBarRef, stickyControlsRef: controlsRef },
    {
      seekOnTap: !pickingBars && showControls,
      // The count-in counter sits over the score, so the score comes on screen for it too. Keyed on
      // the fold rather than on running, so Hide controls brings it back as well: the user had
      // scrolled up to that button, and in phone landscape kept still the score was off the window.
      // Picking bars waits for the panel to be open: the open sheet's room at the page's end is
      // what lets the window scroll the score up above it (16 QA issue 1: a form opened by
      // `?new=1` opens the sheet in the next render, and a scroll before that went nowhere).
      scoreOnScreen: !showControls
        ? null
        : pickingBars && loopPanel.open
          ? 'picking-bars'
          : fold.folded
            ? 'playing'
            : null,
      // A routine's step joins the sticky bar a render after Play too, as on a loop's screen.
      scoreCovered: sheetRoom || (inRoutine && !strip),
      // Not the fold: with the controls shown again mid-song ("Show controls") a turn of the
      // phone still has to bring the bar being played, or the count-in number, back.
      running: visibleTabRunning,
    },
  );
  // A soundfont failure still leaves readable notation; these leave an empty white box.
  const nothingToShow = snapshot.error === 'score' || snapshot.error === 'engine';
  // A loop's BPM is its speed times the tempo at its first bar, wherever playback is inside it.
  const readoutTempo = practice.activeLoop
    ? (player?.tempoAtBar(practice.activeLoop.start_bar) ?? snapshot.barTempo)
    : snapshot.barTempo;

  function replayWithDrums() {
    if (!listen.replay()) return;
    // Replay is off while it plays. Keep Enter available to pause the count-in.
    stickyBarRef.current?.querySelector('button')?.focus({ preventScroll: true });
  }

  // The controls bar's slider gives way to the playing loop's own speed control: this shows it.
  const showLoopSpeed = () => {
    // Open already, nothing re-renders to run a hand-over: focus it now.
    if (loopPanel.open) {
      findLoopSpeed()?.focus();
      return;
    }
    setLoopPanelOpen(true);
    focusWhenReady(findLoopSpeed);
  };

  return (
    // The bottom padding keeps the end of the page clear of the loop sheet's header and,
    // while the sheet is open, leaves room to scroll the score up above it: below 768 px the
    // score box is one line of music, so the page alone is too short to bring it clear.
    <div
      ref={pageRef}
      // useStaysOnScreen writes the room it holds at the page's end as this element's bottom
      // margin, so the style below must never set one.
      data-testid="song-player"
      className={`flex flex-col gap-3 ${
        sheetRoom ? 'pb-[calc(45dvh+4rem)] md:pb-[calc(min(40dvh,30rem)+4rem)]' : 'pb-12'
      }`}
      style={{ '--jam-bar-height': `${stickyBarHeight}px` } as CSSProperties}
    >
      {listen.hidden && (
        <FirstListenControls songId={songId} player={player} snapshot={snapshot} listen={listen}>
          <JamReadout speedRatio={snapshot.speedRatio} tempo={readoutTempo} />
        </FirstListenControls>
      )}
      {showControls && (
        <JamBar ref={stickyBarRef} player={player} snapshot={snapshot} tempo={readoutTempo} />
      )}
      {/* Folded while playing, the controls are a strip that sticks under the sticky bar. */}
      <div
        ref={controlsRef}
        data-testid="controls-strip"
        className={
          fold.folded ? `sticky top-(--jam-bar-height) -mt-3 ${fullBleedBarClass}` : undefined
        }
      >
        {showControls && (
          <PlayerControls
            player={player}
            snapshot={snapshot}
            showPlayButton={false}
            fold={fold}
            // Only while the panel has the loop's speed on it: the loop form takes its place.
            onShowLoopSpeed={panelShowsLoopSpeed(practice, snapshot) ? showLoopSpeed : null}
          />
        )}
      </div>
      {/* A margin on the sticky strip itself limits how far it can stick. On short
          scores it would slide over the cue. This spacer cancels its own flex gap. */}
      <div ref={roomRef} data-testid="controls-slot" aria-hidden="true" className="-mt-3" />
      {listen.hidden ? null : onRecording ? (
        // Where the tab's playback is says nothing about the video; a score that failed still does.
        snapshot.status === 'error' && <PlayerStatusLine snapshot={snapshot} />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <PlayerStatusLine snapshot={snapshot} />
          {listen.leadIn !== null && !practice.activeLoop && !pickingBars && (
            <div className="flex flex-col items-end gap-1">
              <button
                ref={listen.replayButton}
                type="button"
                className={buttonClass}
                aria-describedby="replay-lead-in"
                disabled={snapshot.status !== 'ready'}
                onClick={replayWithDrums}
              >
                Replay with drums
              </button>
              <p id="replay-lead-in" className="text-sm text-ink-muted">
                {listen.leadIn}
              </p>
            </div>
          )}
          <ShortcutsButton onOpen={shortcuts.openHelp} />
        </div>
      )}
      {/* The score has the page's whole width; the loop sheet lies over it when open. */}
      <ScoreBox
        scrollRef={scrollRef}
        scoreRef={scoreRef}
        snapshot={snapshot}
        hidden={nothingToShow}
        concealed={listen.hidden}
        // Under a video the tab's cursor would stand still and read as a playhead.
        readOnly={onRecording}
        // A lined-up video goes to the bar that is tapped.
        tappable={canTapToSeek(recording)}
      />
      {/* Under the score, not above it (13.30): "Practice logged" comes a moment after the
          Pause that logs the session, and above the score it pushed the bar under the finger
          down a line. The practice screen's finish prompt sits here for the same reason. */}
      <SessionNotice tracker={tracker} loops={loops.data} underScore />
      {/* Hidden on a recording, not unmounted: a loop save still on its way keeps its form. */}
      {!listen.hidden && (
        <div hidden={onRecording} className="contents">
          <LoopPanel
            songId={songId}
            player={player}
            snapshot={snapshot}
            practice={practice}
            loops={loops}
            open={loopPanel.open}
            onOpenChange={setLoopPanelOpen}
            bodyId={loopPanel.bodyId}
            outcome={linkedForm}
          />
        </div>
      )}
      <ShortcutOverlay open={shortcuts.helpOpen} onClose={shortcuts.closeHelp} />
      {/* On the page from the start: a live region added with its text is often not read. */}
      <p role="status" className="sr-only" data-testid="shortcut-announcement">
        {announcementText(shortcuts.announcement)}
      </p>
    </div>
  );
}

/**
 * The tab's state as `SongPlayer` last reported it (`report`), `NO_TAB` while
 * no player is on the page; `mounted` once one is.
 */
function useTabPractice() {
  const [reported, report] = useState<TabPractice | null>(null);
  return { value: reported ?? NO_TAB, mounted: reported !== null, report };
}

/**
 * Reports the tab's player, status, speed and loop to the screen's tracker in
 * a layout effect, so the screen renders with them before the browser paints
 * (and before any passive effect, the tracker's included), and takes the
 * report back as the player goes.
 */
function useReportTabPractice(
  report: (tab: TabPractice | null) => void,
  player: PlayerService | null,
  { status, speedRatio }: PlayerSnapshot,
  loop: { id: string; name: string } | null,
  available: boolean,
  inJamBar: boolean,
) {
  const loopId = loop?.id ?? null;
  const loopName = loop?.name ?? '';
  useLayoutEffect(() => {
    report({
      available,
      inJamBar,
      player,
      status,
      speedRatio,
      loop: loopId === null ? null : { id: loopId, name: loopName },
    });
  }, [report, player, status, speedRatio, loopId, loopName, available, inJamBar]);
  useLayoutEffect(() => () => report(null), [report]);
}

/** What the play screen is practising, named as the overview's summary names it. */
function practisedOn(
  loop: { id: string; name: string } | null,
  wholeSong: WholeSong,
): Practised | null {
  const target = practiceTargetOf(loop?.id ?? null, wholeSong);
  if (target === null) return null;
  if (target.kind === 'loop') return loopPractised(loop);
  // Free practice has a page of its own (Unit 23) and is never what a song's screen practises.
  return target.kind === 'song' ? songPractised(target.songId, target.source) : null;
}

/**
 * The readout and Play/Pause, sticky at the top of the window so both stay on
 * screen when Play scrolls the page to the score: on a phone the header,
 * controls and score don't all fit.
 */
function JamBar({
  ref,
  player,
  snapshot,
  tempo,
}: {
  ref: Ref<HTMLDivElement>;
  player: PlayerService | null;
  snapshot: PlayerSnapshot;
  /** The file's tempo the BPM is worked out from: the current bar's, or a loop's first bar's. */
  tempo: number | null;
}) {
  return (
    <div
      ref={ref}
      data-testid="jam-bar"
      className={`sticky top-0 ${fullBleedBarClass} flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]`}
    >
      <JamReadout speedRatio={snapshot.speedRatio} tempo={tempo} />
      <PlayPauseButton player={player} snapshot={snapshot} />
      {useContext(SongStripContext)}
    </div>
  );
}

/**
 * Speed and the BPM it gives, big enough to read from the throne. In jam mode
 * BPM follows the current bar, so it changes as playback crosses a tempo
 * change; in a loop it is the BPM at the loop's first bar.
 */
function JamReadout({ speedRatio, tempo }: { speedRatio: number; tempo: number | null }) {
  return (
    <dl aria-label="Tempo" className="flex items-baseline gap-4 tabular-nums md:gap-6">
      <ReadoutValue label="Speed" testId="jam-speed">
        {ratioToPercent(speedRatio)}%
      </ReadoutValue>
      <ReadoutValue label="BPM" testId="jam-bpm">
        {tempo === null ? '–' : bpmAtSpeed(tempo, speedRatio)}
      </ReadoutValue>
    </dl>
  );
}

function ReadoutValue({
  label,
  testId,
  children,
}: {
  label: string;
  testId: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-baseline gap-2">
      <dt className="text-xs font-semibold tracking-wider text-ink-muted uppercase">{label}</dt>
      <dd className="text-readout md:text-4xl md:font-bold" data-testid={testId}>
        {children}
      </dd>
    </div>
  );
}
