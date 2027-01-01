import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '@/components/icons';
import { buttonClass, focusRing } from '@/components/styles';
import { RoutineLibrary, ResumeRoutine } from '@/features/routines/RoutineLibrary';
import { RIFF_TITLE } from '@/features/routines/riff';
import { RoutineRunner } from '@/features/routines/RoutineRunner';
import { useRoutineVisit } from '@/features/routines/visit';
import { useRoutine } from '@/features/routines/useRoutine';
import { ErrorAlert } from '@/components/ErrorAlert';
import { LoadErrorAlert } from '@/components/LoadErrorAlert';
import { canChangeOptions, canPlay } from '@/features/player/controlGates';
import type { PlayerOptions } from '@/features/player/playerOptions';
import { isRunning } from '@/features/player/PlayerService';
import { usePracticeTracker } from '@/features/practice/usePracticeTracker';
import { useAllSessions, useGroovesReady } from '@/features/practice/useSessions';
import { ShortcutOverlay } from '@/features/shortcuts/ShortcutOverlay';
import { useOnline } from '@/lib/network';
import { useToday } from '@/features/stats/useToday';
import { NOTHING_SAID, saying } from '@/lib/announcement';
import { practiceRows, recentPractices } from './freePractices';
import { useFreePractices, useQueuedPractices } from './useFreePractices';
import { PracticePicker } from './PracticePicker';
import { PracticeHistory } from './PracticeHistory';
import { BeatDisplay } from './BeatDisplay';
import { BpmStepper } from './BpmStepper';
import { stackGapClass } from './freeLayout';
import { FREE_PLAYER_ERROR_MESSAGES } from './freePlayer';
import { freeSecondsToday, lastFreeSetting, todayLine } from './freeSetting';
import {
  backingSetting,
  clickSetting,
  grooveFor,
  limitTempo,
  practiceIsSilent,
  resumeSetting,
  type PracticeSetting,
} from './backing';
import { BPM_STEP } from './freeTempo';
import {
  PracticeScore,
  MeterChoice,
  StatusRows,
  TapAndPlay,
  VolumeAndSounds,
} from './MetronomeParts';
import { tappedBpm, withTap } from './tapTempo';
import { useClickBeat } from './useClickBeat';
import { useClickPlayer } from './useClickPlayer';
import {
  BACKING_SHORTCUTS,
  FREE_PRACTICE_SHORTCUTS,
  FREE_PRACTICE_SHORTCUTS_NOTE,
  useFreePracticeShortcuts,
} from './useFreePracticeShortcuts';
import { useIdleStop } from './useIdleStop';

/**
 * A late session read may choose the initial setup only until a press claims it.
 * From then on the same setting drives the controls, player and tracker.
 */
export function MetronomePanel({
  initialOptions,
  reviewPractice,
  openRoutines,
}: {
  initialOptions: PlayerOptions;
  reviewPractice?: string;
  openRoutines?: boolean;
}) {
  const online = useOnline();
  const sessions = useAllSessions();
  const practices = useFreePractices();
  const queued = useQueuedPractices();
  // An unnamed step without a suggestion takes the current click on its first render.
  // Its last session may still be travelling to the outbox when the song ends.
  const carried = useRoutineVisit()?.visit?.pending;
  const rows = practiceRows(sessions.data, carried ? queued.concat(carried) : queued);
  const list = recentPractices(practices.data ?? [], rows);
  const [selection, setSelection] = useState<{ id: string | null; naming: boolean } | null>(null);
  const selectedId = selection ? selection.id : (reviewPractice ?? rows[0]?.practice_id);
  const active = list.find((p) => p.id === selectedId) ?? null;
  const history = active ? rows.filter((row) => row.practice_id === active.id) : [];
  const support = useGroovesReady();
  const ready = support === true;
  const remembered = active
    ? resumeSetting(history, ready)
    : lastFreeSetting(rows.filter((row) => !row.groove).slice(0, 1));
  const [chosen, setChosen] = useState<PracticeSetting | null>(null);
  const setting: PracticeSetting = chosen ?? remembered;
  const { bpm, meter, groove } = setting;
  const { beatsPerBar, beatUnit } = meter;

  const { scoreRef, scrollRef, player, snapshot } = useClickPlayer(initialOptions, setting);

  const [idlePaused, setIdlePaused] = useState(false);
  const onIdle = useCallback(() => {
    player?.stop();
    setIdlePaused(true);
  }, [player]);
  const { countsUntil } = useIdleStop(player, onIdle);

  const silent = practiceIsSilent(snapshot, !!groove);
  const tracker = usePracticeTracker(player, snapshot, null, null, {
    click: { bpm, beatsPerBar, beatUnit },
    groove: groove?.key ?? null,
    practiceId: active?.id ?? null,
    naming: selection?.naming,
    silent,
    countsUntil,
  });

  const routine = useRoutine({
    initialEditing: openRoutines,
    player,
    tracker,
    currentPracticeId: active?.id ?? null,
    setting,
    list,
    rows,
    ready,
    checkingBacking: support === undefined && sessions.isFetching,
    apply(id, next) {
      taps.current = [];
      setSelection({ id, naming: false });
      setChosen(next);
      setIdlePaused(false);
    },
  });
  const { run, editing } = routine;
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (editing) heading.current?.focus();
  }, [editing]);
  const controls = useRef<HTMLDivElement>(null);
  const blocked = !!run && !run.prepared;
  const running = isRunning(snapshot.status);
  const optionsOff = blocked || !canChangeOptions(player, snapshot);
  const beat = useClickBeat(player, !groove && snapshot.status === 'playing', beatsPerBar);

  /**
   * Every change of the BPM or the meter. It asks the gate of the player as it
   * is at the press, and works from the setting as it stands then, so two
   * presses before a render add up. The page's setting is its own from here.
   */
  const changeSetting = (change: (setting: PracticeSetting) => PracticeSetting) => {
    if (blocked || !player || !canChangeOptions(player, player.getSnapshot())) return;
    setSelection((current) => current ?? { id: active?.id ?? null, naming: false });
    setChosen((current) => change(current ?? remembered));
  };
  const changeBpm = (next: (bpm: number) => number) =>
    changeSetting((current) => ({
      ...current,
      bpm: limitTempo(next(current.bpm), current.groove),
    }));

  /**
   * Play/Pause, for the button and Space. Pausing stops the click and goes
   * back to the start of its bars, so the next Play begins on beat one. Called
   * straight from the press with nothing awaited: iOS starts audio only there.
   */
  const togglePlay = () => {
    if (!player || blocked) return;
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
    if (groove && now.countInBars && now.range) player.seekToBar(now.range.startBar);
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
    if (blocked || !player || !canChangeOptions(player, player.getSnapshot())) return;
    const next = limitTempo(shownBpm.current + direction * BPM_STEP, groove);
    if (next === shownBpm.current) return;
    shownBpm.current = next;
    changeBpm(() => next);
    setAnnouncement((last) => saying(last, `${next} BPM`));
  };
  function toggleMetronome() {
    if (blocked || !player || !groove || !canChangeOptions(player, player.getSnapshot())) return;
    const on = !player.getSnapshot().metronomeOn;
    player.setMetronomeOn(on);
    setAnnouncement((last) => saying(last, on ? 'Metronome on' : 'Metronome off'));
  }
  const shortcuts = useFreePracticeShortcuts({
    disabled: editing,
    togglePlay,
    stepTempo,
    toggleMetronome: groove ? toggleMetronome : undefined,
  });

  const taps = useRef<number[]>([]);
  const tap = () => {
    taps.current = withTap(taps.current, Date.now());
    const tapped = tappedBpm(taps.current);
    if (tapped !== null) changeBpm(() => tapped);
  };

  function choose(id: string | null, naming: boolean) {
    taps.current = [];
    setSelection({ id, naming });
    const previous = rows.filter((row) => row.practice_id === id);
    const switching = id !== (active?.id ?? null);
    if (switching && id && previous.length) setChosen(resumeSetting(previous, ready));
    // Naming an open unnamed session keeps its click. Only a different
    // practice needs to start without the click from before the detour.
    else if (switching && groove && !(naming && !active)) setChosen({ bpm, meter, groove });
    else setChosen((current) => current ?? setting);
  }
  function chooseBacking(key: string) {
    const next = grooveFor(key);
    if (key && (!next || !ready)) return;
    taps.current = [];
    changeSetting((current) => {
      const previousClick = current.groove
        ? current.previousClick
        : { bpm: current.bpm, meter: current.meter };
      if (next) return { ...backingSetting(next, history), previousClick };
      return (
        previousClick ?? clickSetting(active ? history : rows.filter((row) => !row.practice_id))
      );
    });
  }
  const today = todayLine(freeSecondsToday(sessions.data, useToday()));
  // Said where today's line is while it applies: the beat display runs, and nothing is counted.
  const uncounted = snapshot.status === 'playing' && silent;

  const trigger = !routine.editing && (
    <>
      <button
        className={`${buttonClass} px-1! text-sm tall:flex-1 tall:gap-2 tall:text-base`}
        type="button"
        ref={routine.trigger}
        onClick={() => routine.setEditing(true)}
      >
        <Icon name="calendar" className="hidden size-5 text-brand tall:block" />
        Routines
      </button>
      <button
        type="button"
        ref={routine.riffTrigger}
        aria-disabled={!routine.canStartRiff}
        onClick={routine.startRiff}
        className={`${buttonClass} mr-auto px-1! py-0! text-sm leading-tight max-sm:not-tall:max-w-22 tall:flex-[1.4] tall:text-base short:max-w-20 short:px-0!`}
      >
        <Icon name="music" className="hidden size-5 text-brand tall:block" />
        {RIFF_TITLE}
      </button>
    </>
  );
  return (
    <>
      {editing ? (
        running && (
          <button type="button" className={buttonClass} onClick={togglePlay}>
            Pause
          </button>
        )
      ) : (
        <h1
          className={`sr-only text-2xl font-bold tracking-tight md:text-3xl ${run || !online ? '' : 'tall:not-sr-only'}`}
        >
          Free practice
        </h1>
      )}
      <section
        data-routine-run={!!run || undefined}
        data-routine-workspace={editing || undefined}
        aria-label={editing ? 'Routine workspace' : 'Metronome'}
        className={`flex flex-1 flex-col ${stackGapClass} ${editing ? '' : 'short:grid'} short:flex-none short:grid-cols-2 ${editing ? '' : 'short:items-center'} short:gap-x-6 short:gap-y-0.5 ${run ? 'xl:tall:grid xl:tall:flex-none xl:tall:grid-cols-2 xl:tall:gap-x-8 xl:tall:gap-y-4' : ''}`}
      >
        <div className="short:col-start-1 short:row-start-1 xl:tall:row-span-4">
          {run ? (
            <RoutineRunner
              routine={routine}
              controls={controls}
              run={run}
              eligibleMs={tracker.eligibleMs}
              ready={ready}
              bpm={bpm}
              name={list.find((p) => p.id === run.step.practiceId)?.name ?? null}
              running={running}
            />
          ) : editing ? null : practices.data ? (
            <PracticePicker list={list} active={active} choose={choose} routines={trigger} />
          ) : (
            trigger
          )}
          {!run && !routine.editing && <ResumeRoutine routine={routine} />}
          {routine.editing && (
            <RoutineLibrary
              header={
                <div className="flex items-center gap-3 pb-3">
                  <h1
                    ref={heading}
                    tabIndex={-1}
                    className={`${focusRing} mr-auto text-2xl font-bold tracking-tight md:text-3xl`}
                  >
                    Routines
                  </h1>
                  <button
                    type="button"
                    className={buttonClass}
                    disabled={routine.library.busy}
                    onClick={routine.close}
                  >
                    <Icon name="close" />
                    Close
                  </button>
                </div>
              }
              routine={routine}
              current={{
                practiceId: active?.id ?? null,
                label: active?.name ?? 'Just practising',
                meter,
                grooveKey: groove?.key ?? null,
                suggestedBpm: groove ? null : bpm,
                minutes: null,
                cue: '',
              }}
            />
          )}
          {practices.isLoadingError && (
            <LoadErrorAlert compact onRetry={() => void practices.refetch()}>
              Couldn't load practices.
            </LoadErrorAlert>
          )}
        </div>
        {/* Retain the score refs across preparation without exposing a second set of controls. */}
        <div hidden={editing} className={editing ? undefined : 'contents'}>
          {/* At the top: the controls below stay in reach (freeLayout.ts). */}
          <StatusRows
            className={`short:col-span-2 short:row-start-5 ${run ? 'order-3 short:order-none tall:grid-rows-[auto_auto_auto]! xl:tall:col-start-2 xl:tall:row-start-4' : ''}`}
            today={today}
            uncounted={uncounted}
            withBand={!!groove}
            idlePaused={idlePaused && !running}
            tracker={tracker}
            announcement={announcement}
          />

          {/* What the window has to spare goes above the beat, so it and the controls under it sit
          at the window's foot: the app's banner, when it comes, takes its room from here. */}
          <div
            className={`flex min-w-0 flex-1 flex-col items-center justify-end gap-2 short:col-start-1 short:row-start-2 ${run ? 'order-2 short:order-none tall:justify-center xl:tall:col-start-2 xl:tall:row-start-1' : ''}`}
          >
            {snapshot.status === 'error' && snapshot.error && (
              <ErrorAlert>{FREE_PLAYER_ERROR_MESSAGES[snapshot.error]}</ErrorAlert>
            )}
            <PracticeScore
              scrollRef={scrollRef}
              scoreRef={scoreRef}
              snapshot={snapshot}
              visible={!!groove && !blocked}
            />
            {blocked ? null : groove ? (
              <p className="text-center text-sm text-ink-soft">
                {groove.name} · {groove.bars} bars · {beatUnit === 8 ? 'Eighth' : 'Quarter'} note
                click
              </p>
            ) : (
              <BeatDisplay beatsPerBar={beatsPerBar} beat={beat} />
            )}
          </div>

          {!run && (
            <MeterChoice
              className="short:col-span-2 short:row-start-3"
              meter={meter}
              disabled={optionsOff || !!groove}
              fixed={!!groove}
              onChange={(next) =>
                changeSetting((current) => (current.groove ? current : { ...current, meter: next }))
              }
            />
          )}

          <div
            ref={controls}
            className={`flex flex-col ${stackGapClass} short:col-start-2 short:row-span-2 short:row-start-1 xl:tall:col-start-2 xl:tall:row-start-2`}
          >
            {!blocked && (
              <BpmStepper groove={groove} bpm={bpm} disabled={optionsOff} onChange={changeBpm} />
            )}
            {!run && active && <PracticeHistory key={active.id} rows={history} />}
            {!(blocked && run?.step.unavailable) && (
              <TapAndPlay
                player={player}
                snapshot={snapshot}
                tapDisabled={optionsOff}
                fixed={!!run}
                blocked={blocked}
                groove={groove}
                ready={ready}
                onBacking={chooseBacking}
                onTap={tap}
                onTogglePlay={togglePlay}
                onOpenShortcuts={shortcuts.openHelp}
              />
            )}
          </div>

          {!blocked && (
            <VolumeAndSounds
              className="order-4 short:col-span-2 short:row-start-4 short:order-none xl:tall:col-start-2 xl:tall:row-start-3"
              player={player}
              snapshot={snapshot}
              disabled={optionsOff}
              groove={groove}
            />
          )}

          <ShortcutOverlay
            open={shortcuts.helpOpen}
            onClose={shortcuts.closeHelp}
            entries={groove && !blocked ? BACKING_SHORTCUTS : FREE_PRACTICE_SHORTCUTS}
            note={FREE_PRACTICE_SHORTCUTS_NOTE}
          />
        </div>
      </section>
    </>
  );
}
