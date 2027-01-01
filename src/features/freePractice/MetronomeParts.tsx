import type { Ref } from 'react';
import { Link } from 'react-router';
import { SegmentedControl } from '@/components/SegmentedControl';
import { Icon } from '@/components/icons';
import { buttonClass, focusRing, pressedButtonClass, quietButtonClass } from '@/components/styles';
import { CountInCounter } from '@/features/player/CountInCounter';
import {
  MetronomeVoiceControls,
  PlayerControls,
  PlayPauseButton,
  VolumeSlider,
} from '@/features/player/PlayerControls';
import type { PlayerService, PlayerSnapshot } from '@/features/player/PlayerService';
import type { PracticeTracker } from '@/features/practice/usePracticeTracker';
import { RIFF_TITLE } from '@/features/routines/riff';
import type { useRoutine } from '@/features/routines/useRoutine';
import { SessionNotice } from '@/features/song/playerScreen';
import { announcementText, type Announcement } from '@/lib/announcement';
import { DRILLS_PATH } from '@/lib/routes';
import { METRONOME_VOLUME_MAX, METRONOME_VOLUME_MIN } from '@/lib/schema';
import { FREE_METERS, meterLabel, type FreeMeter } from './clickScore';
import { statusRowsClass } from './freeLayout';
import { SILENT_UNCOUNTED_COPY } from './freeSetting';
import { GROOVES, type Groove } from './grooves/catalogue';
import { IDLE_PAUSED_COPY } from './idleStop';

/**
 * What `MetronomePanel` draws, a block each (Unit 23). The panel holds the
 * state and the presses and says where each block sits (`className`: its
 * place in the short window's grid); nothing here reads the sessions or
 * decides what a press does.
 */

interface PlayerViewProps {
  /** Null while alphaTab loads. */
  player: PlayerService | null;
  snapshot: PlayerSnapshot;
}

type Routine = ReturnType<typeof useRoutine>;

export function RoutineButtons({ routine }: { routine: Routine }) {
  return (
    <>
      <button
        className={`${buttonClass} px-1! text-sm tall:flex-1 tall:gap-2 tall:text-base`}
        type="button"
        ref={routine.trigger}
        disabled={!routine.canOpenLibrary}
        onClick={routine.openLibrary}
      >
        <Icon name="calendar" className="hidden size-5 text-brand tall:block" />
        Routines
      </button>
      <Link
        to={DRILLS_PATH}
        className={`${buttonClass} hidden! px-1! tall:inline-flex! tall:flex-1 tall:gap-2`}
      >
        <Icon name="loop" className="size-5 text-brand" />
        Drills
      </Link>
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
}

export function RoutineHeader({
  routine,
  headingRef,
}: {
  routine: Routine;
  headingRef: Ref<HTMLHeadingElement>;
}) {
  return (
    <div className="flex items-center gap-3 pb-3">
      <h1
        ref={headingRef}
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
  );
}

/**
 * The same elements host hidden rests and visible guides. alphaTab needs an element with
 * a width (it waits for one with no size), and plays one it can't see.
 * On wider screens the heading, picker, notices and controls through Play use
 * 615px with history. Reserve 40rem for them and let the guide scroll internally.
 */
export function PracticeScore({
  snapshot,
  visible,
  scrollRef,
  scoreRef,
}: {
  snapshot: PlayerSnapshot;
  visible: boolean;
  scrollRef: Ref<HTMLDivElement>;
  scoreRef: Ref<HTMLDivElement>;
}) {
  return (
    <div className={visible ? 'relative w-full min-w-0' : 'contents'}>
      {visible && <CountInCounter snapshot={snapshot} />}
      <div
        ref={scrollRef}
        data-testid="score-viewport"
        role={visible ? 'group' : undefined}
        aria-label={visible ? 'Drum guide' : undefined}
        tabIndex={visible ? 0 : undefined}
        onKeyDown={(event) => {
          // Keep native scrolling ahead of the window's tempo shortcuts.
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') event.stopPropagation();
        }}
        className={
          visible
            ? `${focusRing} jam-score relative min-h-44 max-h-[40dvh] overflow-auto rounded-card shadow-card md:max-h-[min(40dvh,100dvh_-_40rem)]`
            : 'sr-only'
        }
        aria-hidden={!visible}
        inert={!visible}
      >
        <div ref={scoreRef} className={visible ? undefined : 'w-160'} />
      </div>
    </div>
  );
}

/**
 * Every line the page says, each in a row that is there from the first render
 * (`statusRowsClass`), so none moves anything when it arrives: today's line or,
 * in its place, that silent time isn't counted; the pause nobody pressed; and
 * what became of a session that couldn't be sent. The regions are there, empty,
 * from the start and filled later, so a screen reader hears each line, once.
 */
export function StatusRows({
  workspace,
  className,
  today,
  uncounted,
  withBand,
  idlePaused,
  tracker,
  announcement,
}: {
  workspace: boolean;
  className: string;
  /** "Today: 12 min of free practice"; null before any is logged today. */
  today: string | null;
  /** Silence replaces today's total with an explanation while playback runs. */
  uncounted: boolean;
  withBand: boolean;
  /** The idle stop paused the click and nothing has started it since. */
  idlePaused: boolean;
  tracker: PracticeTracker;
  /** A key's change of tempo, for the page's live region. */
  announcement: Announcement;
}) {
  const silenceNotice = withBand
    ? "All sound is off. This time isn't counted."
    : SILENT_UNCOUNTED_COPY;
  return (
    <div
      className={workspace ? 'text-sm' : `${statusRowsClass} ${className}`}
      data-testid="free-status"
    >
      <div className={workspace ? undefined : 'min-h-0 short:whitespace-nowrap'}>
        <p role="status" className="text-ink-soft" data-testid="free-uncounted">
          {uncounted && silenceNotice}
        </p>
        <p className="text-ink-muted" hidden={workspace || uncounted} data-testid="free-today">
          {today}
        </p>
      </div>
      <div role="status" className="min-h-0 text-ink-soft" data-testid="idle-paused">
        {idlePaused && <p>{IDLE_PAUSED_COPY}</p>}
      </div>
      <div className="min-h-0 short:col-span-2">
        <SessionNotice tracker={tracker} loops={undefined} showLogged={false} />
      </div>
      <p role="status" className="sr-only" data-testid="tempo-announcement">
        {announcementText(announcement)}
      </p>
    </div>
  );
}

/**
 * The meters the click score has a section for, as one choice. Six options in
 * a phone's width: below 768 px each keeps only a sliver of padding as its
 * least width (they still share the track equally), and under 360 px the gaps
 * are halved, so every one is inside the track on a 320 px phone and with the
 * reader's text a quarter larger (23 QA round 2, issue 3: "7/8" ran 10 px past
 * the track at 320 px, and at 125% the last two ran past the window's edge).
 */
export function MeterChoice({
  className,
  meter,
  disabled,
  fixed,
  onChange,
}: {
  className: string;
  meter: FreeMeter;
  disabled: boolean;
  fixed?: boolean;
  onChange: (meter: FreeMeter) => void;
}) {
  return (
    <SegmentedControl
      label="Meter"
      className={`${className} max-[22.5rem]:gap-0.5`}
      optionClassName="max-md:px-1"
      options={(fixed ? [meter] : FREE_METERS).map((offered) => ({
        value: meterLabel(offered),
        label: meterLabel(offered),
      }))}
      value={meterLabel(meter)}
      disabled={disabled}
      onChange={(value) => {
        const next = FREE_METERS.find((offered) => meterLabel(offered) === value);
        if (next) onChange(next);
      }}
    />
  );
}

const groovesByStyle = Array.from(new Set(GROOVES.map((groove) => groove.style)), (style) => ({
  style,
  grooves: GROOVES.filter((groove) => groove.style === style),
}));

function BackingChoice({
  groove,
  ready,
  disabled,
  onChange,
}: {
  groove?: Groove;
  ready: boolean;
  disabled: boolean;
  onChange: (key: string) => void;
}) {
  // If schema support disappears during playback, None still lets the drummer leave the band.
  return (
    <label
      className={`${groove ? pressedButtonClass : buttonClass} relative h-14 w-full max-w-40 flex-col gap-0! px-1! has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus has-[:disabled]:opacity-50`}
    >
      <span className="text-sm">Backing</span>
      <span className="text-xs text-ink-soft">{groove?.style ?? 'None'} ▾</span>
      <select
        aria-label="Backing"
        className="absolute inset-0 h-full w-full cursor-pointer text-base opacity-0"
        disabled={disabled || (!ready && !groove)}
        value={groove?.key ?? ''}
        onChange={(e) => onChange(e.currentTarget.value)}
      >
        <option value="">None</option>
        {groovesByStyle.map(({ style, grooves }) => (
          <optgroup key={style} label={style}>
            {grooves.map((item) => (
              <option key={item.key} value={item.key} disabled={!ready}>
                {item.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

/**
 * Tap, Play and the shortcuts' button, in one row. Tap is hit over and over in
 * time with a stick hand: a large target at the row's near edge, a column's
 * gap from Play, so a miss doesn't pause (23 QA issue 8).
 */
export function TapAndPlay({
  player,
  snapshot,
  tapDisabled,
  fixed,
  blocked,
  onTap,
  onTogglePlay,
  onOpenShortcuts,
  groove,
  ready,
  onBacking,
}: PlayerViewProps & {
  groove?: Groove;
  ready: boolean;
  onBacking: (key: string) => void;
  tapDisabled: boolean;
  fixed?: boolean;
  blocked?: boolean;
  onTap: () => void;
  /** The page's own Play/Pause: Space calls the same function. */
  onTogglePlay: () => void;
  onOpenShortcuts: () => void;
}) {
  return (
    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-x-6 md:gap-x-8">
      <button
        type="button"
        className={`${buttonClass} h-14 w-full max-w-40 justify-self-start text-base`}
        disabled={tapDisabled}
        aria-label="Tap tempo"
        onClick={onTap}
      >
        Tap
      </button>
      <PlayPauseButton
        player={blocked ? null : player}
        snapshot={snapshot}
        round
        onToggle={onTogglePlay}
      />
      <div className="flex min-w-min items-center justify-end gap-1 max-md:-ml-4">
        {!fixed && (
          <BackingChoice
            groove={groove}
            ready={ready}
            disabled={tapDisabled}
            onChange={onBacking}
          />
        )}
        <button
          type="button"
          className={`${quietButtonClass} size-touch shrink-0 px-0!`}
          aria-label="Shortcuts"
          aria-haspopup="dialog"
          onClick={onOpenShortcuts}
        >
          <Icon name="keyboard" />
        </button>
      </div>
    </div>
  );
}

/**
 * The metronome's volume, then its sounds: the page's last rows. Both change
 * this player only, as on a song's screens; Settings owns the saved ones.
 */
export function VolumeAndSounds({
  className,
  player,
  snapshot,
  disabled,
  groove,
}: PlayerViewProps & { className: string; disabled: boolean; groove?: Groove }) {
  if (groove)
    return (
      <div className={className}>
        <PlayerControls
          player={player}
          snapshot={snapshot}
          showPlayButton={false}
          showSpeed={false}
        />
      </div>
    );
  return (
    <div
      className={`flex flex-col gap-1 ${className} short:flex-row short:items-start short:gap-4`}
    >
      <div className="flex min-w-0 short:min-w-min short:flex-[1_1_5rem]">
        <VolumeSlider
          label="Metronome volume"
          icon="volume"
          volume={snapshot.metronomeVolume}
          min={METRONOME_VOLUME_MIN}
          max={METRONOME_VOLUME_MAX}
          disabled={disabled}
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
  );
}
