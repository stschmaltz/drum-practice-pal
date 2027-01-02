import { act, cleanup, render, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { AuthContext } from '@/lib/auth';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import type { BarTicks } from '@/features/player/barTicks';
import type { Meter } from '@/features/player/countIn';
import type { EngineMount } from '@/features/player/playerEngine';
import { RoutineRunProvider } from '@/features/routines/RoutineRunProvider';
import { visiting } from '@/test/visiting';
import type { RoutineVisit } from '@/features/routines/trail';
import { VisitContext } from '@/features/routines/visit';
import { PracticeReview } from '@/features/stats/ReviewPanel';
import { sessionKeys } from '@/features/practice/sessionKeys';
import type { Settings } from '@/features/settings/settingsForm';
import {
  opArgs,
  queryResult,
  resetFakeSupabase,
  type FakeResult,
  type QueryCall,
} from '@/test/fakeSupabase';
import { FakePlayerEngine } from '@/test/fakePlayerEngine';
import {
  historyBack,
  historyForward,
  renderRoutes,
  settle,
  testQueryClient,
  signedInAs,
  wrapperFor,
} from '@/test/render';
import { BackToRoutine } from '@/features/routines/BackToRoutine';
import { RoutineRoutes } from '@/features/routines/RoutineRoutes';
import { clearPosition, positionFor } from '@/features/routines/routinePosition';
import type { RoutineStep } from '@/features/routines/routine';
import { stepToRow } from '@/features/routines/savedRoutine';
import { clickSectionOf, clickSections, type FreeMeter } from './clickScore';
import { GROOVES } from './grooves/catalogue';
import { grooveRange } from './backing';
import { clickScoreBytes } from './clickScoreFile';
import { practiceKeys } from './freePractices';
import { FRESH_READ_WAIT_MS } from '@/features/song/useGaveUpWaiting';
import { FreePracticePage } from './FreePracticePage';
import { SILENT_UNCOUNTED_COPY, todayLine } from './freeSetting';
import { IDLE_PAUSED_COPY } from './idleStop';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);

const engines: FakePlayerEngine[] = [];
vi.mock('@/features/player/alphaTabEngine', () => ({
  createAlphaTabEngine: (mount: EngineMount) => {
    const engine = new FakePlayerEngine();
    engine.mount = mount;
    engines.push(engine);
    return engine;
  },
}));

const USER = 'user-1';
const T0 = new Date(2026, 11, 6, 18).getTime();
const QUARTER_TICKS = 960;

const ok = (data: unknown): FakeResult => ({ data, error: null });
const settingsRow: Settings = {
  week_starts_on: 1,
  metronome_on: true,
  metronome_volume: 0.8,
  count_in_bars: 0,
  count_in_mode: 'start',
  metronome_sound: 'click',
  metronome_accent: true,
  metronome_accent_sound: 'click',
  metronome_subdivision: 1,
  drums_muted_default: false,
};

interface FreeRow {
  groove?: string | null;
  practice_id?: string | null;
  last_click_bpm?: number;
  last_click_beats_per_bar?: number;
  last_click_beat_unit?: number;
  id: string;
  started_at: string;
  duration_seconds: number;
  bpm: number;
  beats_per_bar: number;
  beat_unit: number;
}
const freeRow = (overrides: Partial<FreeRow> = {}): FreeRow => ({
  id: 'free-earlier',
  started_at: new Date(2026, 11, 5, 18).toISOString(),
  duration_seconds: 600,
  bpm: 104,
  beats_per_bar: 6,
  beat_unit: 8,
  ...overrides,
});

/** What the server holds: the user's settings and their free sessions. A logged session joins them. */
const served: { settings: FakeResult; free: FreeRow[] } = { settings: ok(settingsRow), free: [] };

function serve({
  settings = settingsRow,
  free = [] as FreeRow[],
  practices = [] as { id: string; name: string }[],
} = {}) {
  served.settings = ok(settings);
  served.free = free;
  queryResult.mockImplementation(async (call: QueryCall) => {
    if (call.table === 'user_settings') return served.settings;
    if (call.table === 'free_practices') {
      const inserted = opArgs(call, 'insert')?.[0] as { id: string; name: string } | undefined;
      if (inserted) {
        practices.push(inserted);
        return ok(inserted);
      }
      return ok([...practices]);
    }
    if (call.table === 'free_sessions') {
      const sent = opArgs(call, 'upsert')?.[0] as FreeRow | undefined;
      if (!sent) return ok(served.free);
      served.free = [...served.free, sent];
      return ok(null);
    }
    return ok([]);
  });
}

/** Every free_sessions row the page has sent. */
const logged = () =>
  queryResult.mock.calls
    .map(([call]) => call)
    .filter((call) => call.table === 'free_sessions' && opArgs(call, 'upsert'))
    .map((call) => opArgs(call, 'upsert')?.[0] as Record<string, unknown>);

/** The click score as alphaTab reports it once loaded: every section's bars, meters and tempos. */
function clickScoreLoaded() {
  const bars: BarTicks[] = [];
  const barTempos: number[] = [];
  const barMeters: Meter[] = [];
  let tick = 0;
  const sections = [
    ...clickSections(),
    ...GROOVES.map((groove) => ({
      ...grooveRange(groove),
      meter: groove.meter,
      quarterTempo: (groove.bpm * 4) / groove.meter.beatUnit,
    })),
  ];
  for (const { meter, startBar, endBar, quarterTempo } of sections) {
    const length = meter.beatsPerBar * ((QUARTER_TICKS * 4) / meter.beatUnit);
    for (let barNumber = startBar; barNumber <= endBar; barNumber++) {
      bars.push({ barIndex: barNumber - 1, start: tick, end: tick + length });
      barTempos.push(quarterTempo);
      barMeters.push({ beats: meter.beatsPerBar, beatValue: meter.beatUnit });
      tick += length;
    }
  }
  return {
    barCount: bars.length,
    trackCount: 3,
    trackNames: ['Drums', 'Bass', 'Keys'],
    bars,
    barTempos,
    barMeters,
  };
}
const loadedScore = clickScoreLoaded();

/** The ticks the player loops for a meter: its section of the click score. */
function sectionTicks(meter: FreeMeter) {
  const section = clickSectionOf(meter)!;
  return {
    startTick: loadedScore.bars[section.startBar - 1]!.start,
    endTick: loadedScore.bars[section.endBar - 1]!.end,
  };
}
const FOUR_FOUR = { beatsPerBar: 4, beatUnit: 4 };
const SIX_EIGHT = { beatsPerBar: 6, beatUnit: 8 };

const playButton = () => screen.getByRole('button', { name: /^(Play|Pause)$/ });
const bpm = () => screen.getByTestId('free-bpm');
const step = (name: string) => screen.getByRole('button', { name });
const meterRadio = (meter: string) =>
  within(screen.getByRole('radiogroup', { name: 'Meter' })).getByRole('radio', { name: meter });
const today = () => screen.getByTestId('free-today');
/** The region that says silent time isn't counted, in today's row. */
const uncounted = () => screen.getByTestId('free-uncounted');
/** The region that says the click paused itself. */
const idleLine = () => screen.getByTestId('idle-paused');
const beatDisplay = () => screen.getByTestId('beat-display');

/** Opens the page; `loaded` false leaves the player still loading its sounds. */
async function openPage({
  loaded = true,
  queryClient = testQueryClient(),
  layout,
}: { loaded?: boolean; queryClient?: QueryClient; layout?: ReactNode } = {}) {
  const view = renderRoutes(
    <Route element={layout}>
      <Route path="/practice" element={<FreePracticePage />} />
      <Route path="/stats" element={null} />
    </Route>,
    { path: '/practice', queryClient },
  );
  await waitFor(() => expect(engines[0]?.loadScore).toHaveBeenCalled());
  const engine = engines[0]!;
  if (loaded) {
    act(() => engine.finishLoading(loadedScore));
    await waitFor(() => expect(playButton()).toBeEnabled());
  }
  const user = userEvent.setup();
  /** alphaTab's answer to the play or stop the page asked for. */
  const answer = (playing: boolean) => act(() => engine.fire('stateChanged', { playing }));
  return {
    engine,
    user,
    queryClient,
    answer,
    /** Presses Play and lets the engine say it plays. */
    play: async () => {
      await user.click(playButton());
      answer(true);
    },
    pause: async () => {
      await user.click(playButton());
      answer(false);
    },
    /**
     * Lets that long pass, the clock moving and nothing else on a timer. While the click
     * sounds the synth goes on reporting its position, as a real one does: no time counts
     * without it. A machine asleep is `asleep`: the clock moved by hand, with nothing reported.
     */
    seconds: (count: number) => act(() => engine.runFor(count * 1000)),
    /**
     * Another route is opened: the page goes, the signed-in app stays. The
     * client is mounted again by hand, since the test's provider went with the
     * page and a write sent as the screen leaves still needs it.
     */
    leave: () => {
      view.unmount();
      queryClient.mount();
    },
  };
}

/** Types a tempo into the BPM's own field and commits it with Enter. */
async function typeBpm(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.click(screen.getByRole('button', { name: /^Type a tempo/ }));
  const field = screen.getByRole('textbox', { name: 'BPM' });
  await user.clear(field);
  await user.type(field, `${text}{Enter}`);
}

const volumeSlider = () => screen.getByRole('slider', { name: 'Metronome volume' });
/** Moves the metronome's volume slider to a percent, as a drag or an arrow key ends up doing. */
const setVolume = (percent: number) =>
  fireEvent.change(volumeSlider(), { target: { value: String(percent) } });

/**
 * The clock alone moves on that many seconds and the synth reports nothing: a machine
 * asleep, or the sound taken away while the player says it plays. `seconds` is the click
 * really sounding.
 */
const asleep = (count: number) => vi.setSystemTime(Date.now() + count * 1000);

/**
 * For a test that leaves the click running: the idle stop's timers are faked too (and run
 * in real time, so Testing Library's waits still work), with the hour it really has.
 */
function fakeIdleTimers() {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
  vi.setSystemTime(T0);
  window.__drumPalFreeIdleMs = 60 * 60 * 1000;
}

/** That long under `fakeIdleTimers`: the timers running and, while the click sounds, the synth reporting. */
const minutes = (count: number) =>
  act(() => engines[0]!.runFor(count * 60_000, (stepMs) => vi.advanceTimersByTime(stepMs)));

/** The page as a hidden tab or a locked phone has it, or back on show. */
function setVisibility(state: 'hidden' | 'visible') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

/** Every session row sent with `keepalive` (a hidden or leaving page), read from the stubbed fetch. */
function stubKeepalive() {
  const fetchMock = vi.fn<typeof fetch>(async () => new Response(null, { status: 201 }));
  vi.stubGlobal('fetch', fetchMock);
  return () =>
    fetchMock.mock.calls.map(([url, init]) => {
      expect(String(url)).toContain('/rest/v1/free_sessions');
      expect(init).toMatchObject({ keepalive: true });
      return JSON.parse(init?.body as string) as Record<string, unknown>;
    });
}

beforeEach(() => {
  resetFakeSupabase();
  engines.length = 0;
  serve();
  // Only the clock: TanStack Query and Testing Library keep their real timers.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete window.__drumPalFreeIdleMs;
  Reflect.deleteProperty(document, 'visibilityState');
});

describe('FreePracticePage', () => {
  it('opens a metronome at 120 in 4/4, with a mark per beat and nothing sounding', async () => {
    const { engine } = await openPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Free practice' })).toBeInTheDocument();
    expect(bpm()).toHaveTextContent('120');
    expect(meterRadio('4/4')).toBeChecked();
    expect(screen.getAllByTestId('beat-mark')).toHaveLength(4);
    expect(beatDisplay()).toHaveAttribute('data-beat', '');
    expect(engine.play).not.toHaveBeenCalled();
    expect(today()).toHaveTextContent('');
  });

  it('has the way to the drills (Unit 33)', async () => {
    await openPage();
    expect(screen.getByRole('link', { name: 'Drills' })).toHaveAttribute(
      'href',
      '/practice/drills',
    );
  });

  it('plays the click score through the song screens’ player: its section looped, never drawn whole', async () => {
    const { engine } = await openPage();

    expect(engine.loadScore).toHaveBeenCalledWith(clickScoreBytes(), [0]);
    expect(engine.setVisibleBars).toHaveBeenCalledWith({ startBarIndex: 0, endBarIndex: 0 });
    expect(engine.setPlaybackRange).toHaveBeenLastCalledWith(sectionTicks(FOUR_FOUR));
    expect(engine.setLooping).toHaveBeenLastCalledWith(true);
    expect(engine.setSpeed).toHaveBeenLastCalledWith(1);
    // Nobody reads the score, so nothing scrolls it to its cursor.
    expect(engine.setCursorScroll).toHaveBeenLastCalledWith(false);
    // The score's element is on the page for alphaTab, out of sight and out of reach.
    const host = engine.mount!.scrollElement;
    expect(host).toHaveAttribute('aria-hidden', 'true');
    expect(host).toHaveAttribute('inert');
    expect(host).toContainElement(engine.mount!.element);
  });

  it('always has the metronome on and no count-in, whatever the account’s settings', async () => {
    serve({
      settings: {
        ...settingsRow,
        metronome_on: false,
        metronome_volume: 0.4,
        count_in_bars: 2,
        metronome_sound: 'cowbell',
      },
    });
    const { engine, play } = await openPage();

    // The account's volume and sound, on: not the silence its "off" would be.
    expect(engine.setMetronomeVolume).toHaveBeenLastCalledWith(0.4);
    expect(engine.setMetronomeVoice).toHaveBeenLastCalledWith(
      expect.objectContaining({ sound: 'cowbell' }),
    );
    expect(screen.getByRole('slider', { name: 'Metronome volume' })).toHaveValue('40');
    await play();
    // Straight to the engine: no count-in first.
    expect(engine.play).toHaveBeenCalledTimes(1);
    expect(playButton()).toHaveAccessibleName('Pause');
    // No switch and no count-in control here.
    expect(screen.queryByRole('button', { name: 'Metronome' })).not.toBeInTheDocument();
    expect(screen.queryByText('Count-in')).not.toBeInTheDocument();
  });

  it('keeps its controls off until the player is there, and Play until the sounds are in', async () => {
    const { engine } = await openPage({ loaded: false });

    expect(playButton()).toBeDisabled();
    // Options work before the sounds are in, as on a song.
    expect(step('Faster by 5 BPM')).toBeEnabled();
    await userEvent.setup().click(playButton());
    expect(engine.play).not.toHaveBeenCalled();

    act(() => engine.finishLoading(loadedScore));
    await waitFor(() => expect(playButton()).toBeEnabled());
  });

  it('says a failure in its own words, and turns every control off', async () => {
    const { engine } = await openPage({ loaded: false });
    act(() => engine.fire('error', { error: new Error('alphaTab says something') }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "The metronome couldn't start. Reload the page to try again.",
    );
    expect(playButton()).toBeDisabled();
    expect(step('Faster by 5 BPM')).toBeDisabled();
    expect(step('Tap tempo')).toBeDisabled();
    expect(meterRadio('3/4')).toBeDisabled();
  });
});

describe('the tempo', () => {
  it('steps by 5 and by 1, live, each as the exact ratio of its BPM', async () => {
    const { engine, user } = await openPage();

    await user.click(step('Slower by 5 BPM'));
    expect(bpm()).toHaveTextContent('115');
    await waitFor(() => expect(engine.setSpeed).toHaveBeenLastCalledWith(0.958333));
    await user.click(step('Slower by 1 BPM'));
    expect(bpm()).toHaveTextContent('114');
    await user.click(step('Faster by 1 BPM'));
    await user.click(step('Faster by 5 BPM'));
    await user.click(step('Faster by 5 BPM'));
    expect(bpm()).toHaveTextContent('125');
    await waitFor(() => expect(engine.setSpeed).toHaveBeenLastCalledWith(1.041667));
    // A property of the player: nothing stopped, started or loaded again.
    expect(engine.restartCalls()).toBe(1);
  });

  it('two presses before the page has drawn the first add up', async () => {
    await openPage();
    act(() => {
      fireEvent.click(step('Faster by 5 BPM'));
      fireEvent.click(step('Faster by 5 BPM'));
    });
    expect(bpm()).toHaveTextContent('130');
  });

  it('stops at 30 and at 240', async () => {
    serve({ free: [freeRow({ bpm: 238, beats_per_bar: 4, beat_unit: 4 })] });
    const { user } = await openPage();
    await waitFor(() => expect(bpm()).toHaveTextContent('238'));

    await user.click(step('Faster by 5 BPM'));
    expect(bpm()).toHaveTextContent('240');
    await user.click(step('Faster by 1 BPM'));
    expect(bpm()).toHaveTextContent('240');
  });

  it('is typed by tapping the BPM: Enter sets it, and text that is no tempo sets nothing', async () => {
    const { engine, user } = await openPage();

    await user.click(screen.getByRole('button', { name: 'Type a tempo, now 120 BPM' }));
    const field = screen.getByRole('textbox', { name: 'BPM' });
    await user.clear(field);
    await user.type(field, '96{Enter}');
    expect(bpm()).toHaveTextContent('96');
    await waitFor(() => expect(engine.setSpeed).toHaveBeenLastCalledWith(0.8));
    // Enter put focus back on the value, and pressed nothing.
    expect(screen.getByRole('button', { name: 'Type a tempo, now 96 BPM' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Type a tempo, now 96 BPM' }));
    await user.clear(screen.getByRole('textbox', { name: 'BPM' }));
    await user.type(screen.getByRole('textbox', { name: 'BPM' }), 'fast{Enter}');
    expect(bpm()).toHaveTextContent('96');

    await user.click(screen.getByRole('button', { name: 'Type a tempo, now 96 BPM' }));
    await user.clear(screen.getByRole('textbox', { name: 'BPM' }));
    await user.type(screen.getByRole('textbox', { name: 'BPM' }), '999{Enter}');
    expect(bpm()).toHaveTextContent('240');
  });

  it('follows taps: the mean gap of the run, from the second tap on', async () => {
    const { user, seconds } = await openPage();
    const tap = step('Tap tempo');

    await user.click(tap);
    expect(bpm()).toHaveTextContent('120');
    seconds(0.75);
    await user.click(tap);
    expect(bpm()).toHaveTextContent('80');
    seconds(0.75);
    await user.click(tap);
    seconds(0.75);
    await user.click(tap);
    expect(bpm()).toHaveTextContent('80');

    // Long after: a new run, never one very slow beat.
    seconds(30);
    await user.click(tap);
    expect(bpm()).toHaveTextContent('80');
    seconds(0.5);
    await user.click(tap);
    expect(bpm()).toHaveTextContent('120');
  });
});

describe('the meter', () => {
  it('changes the marks and the bars the click loops', async () => {
    const { engine, user } = await openPage();

    await user.click(meterRadio('6/8'));
    expect(meterRadio('6/8')).toBeChecked();
    expect(screen.getAllByTestId('beat-mark')).toHaveLength(6);
    await waitFor(() =>
      expect(engine.setPlaybackRange).toHaveBeenLastCalledWith(sectionTicks(SIX_EIGHT)),
    );
    // The BPM is clicks a minute in every meter: the speed stays as it was.
    expect(bpm()).toHaveTextContent('120');
    expect(engine.setSpeed).toHaveBeenLastCalledWith(1);
  });

  it('changed while playing, carries on in the new meter with no stop to undo', async () => {
    const { engine, user, play } = await openPage();
    await play();
    const restarts = engine.restartCalls();

    await user.click(meterRadio('3/4'));
    await waitFor(() =>
      expect(engine.setPlaybackRange).toHaveBeenLastCalledWith(
        sectionTicks({ beatsPerBar: 3, beatUnit: 4 }),
      ),
    );
    expect(engine.restartCalls()).toBe(restarts);
    expect(playButton()).toHaveAccessibleName('Pause');
  });

  it('shows the beat the click is on, from the player’s position, and none once it stops', async () => {
    const { engine, play, pause } = await openPage();
    const marksOn = () =>
      screen.getAllByTestId('beat-mark').map((mark) => mark.getAttribute('data-on'));
    await play();
    const { startTick } = sectionTicks(FOUR_FOUR);

    act(() => engine.fire('position', { tick: startTick }));
    expect(beatDisplay()).toHaveAttribute('data-beat', '1');
    expect(screen.getByTestId('beat-number')).toHaveTextContent('1');
    expect(marksOn()).toEqual(['true', 'false', 'false', 'false']);

    act(() => engine.fire('position', { tick: startTick + 2 * QUARTER_TICKS + 5 }));
    expect(beatDisplay()).toHaveAttribute('data-beat', '3');
    expect(marksOn()).toEqual(['false', 'false', 'true', 'false']);

    await pause();
    expect(beatDisplay()).toHaveAttribute('data-beat', '');
    expect(marksOn()).toEqual(['false', 'false', 'false', 'false']);
  });

  // 23 QA round 2, issue 7. With the sound refused (a phone that won't start the audio) the
  // player still says it plays and reports where it moved to at every change of tempo: the
  // display took that for beat one and stood on "1" with nothing sounding.
  it('shows no beat for a move the synth reports: only for a position it played', async () => {
    const { engine, user, play } = await openPage();
    await play();
    const { startTick } = sectionTicks(FOUR_FOUR);

    // Nothing has sounded yet. A step of the tempo is reported as a move to the bar's start.
    await user.click(screen.getByRole('button', { name: 'Faster by 5 BPM' }));
    act(() => engine.fire('position', { tick: startTick, seek: true }));
    expect(beatDisplay()).toHaveAttribute('data-beat', '');
    expect(screen.getByTestId('beat-number')).not.toHaveTextContent('1');

    // The click really sounding is shown, and a move reported mid-bar doesn't take it back.
    act(() => engine.fire('position', { tick: startTick + 2 * QUARTER_TICKS }));
    expect(beatDisplay()).toHaveAttribute('data-beat', '3');
    act(() => engine.fire('position', { tick: startTick, seek: true }));
    expect(beatDisplay()).toHaveAttribute('data-beat', '3');
  });
});

describe('Play and Pause', () => {
  it('Pause stops the click and goes back to the start of its bars, so Play begins on beat one', async () => {
    const { engine, play, pause } = await openPage();

    await play();
    expect(engine.play).toHaveBeenCalledTimes(1);
    await pause();
    expect(engine.stop).toHaveBeenCalledTimes(1);
    expect(engine.pause).not.toHaveBeenCalled();
    expect(playButton()).toHaveAccessibleName('Play');
  });

  it('Space plays and pauses wherever focus is, and the arrows step the tempo by 5 and say so', async () => {
    const { engine, user, answer } = await openPage();
    // Focus on a button, as after a click: Space is still play/pause, not a press of it.
    await user.click(step('Faster by 1 BPM'));
    expect(bpm()).toHaveTextContent('121');

    await user.keyboard(' ');
    expect(engine.play).toHaveBeenCalledTimes(1);
    expect(bpm()).toHaveTextContent('121');
    answer(true);
    await user.keyboard(' ');
    expect(engine.stop).toHaveBeenCalledTimes(1);
    answer(false);

    await user.keyboard('{ArrowUp}');
    expect(bpm()).toHaveTextContent('126');
    expect(screen.getByTestId('tempo-announcement')).toHaveTextContent('126 BPM');
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(bpm()).toHaveTextContent('116');
    expect(screen.getByTestId('tempo-announcement')).toHaveTextContent('116 BPM');
  });

  it('a held arrow steps from the last step, not from the last render', async () => {
    await openPage();
    act(() => {
      fireEvent.keyDown(document.body, { key: 'ArrowUp' });
      fireEvent.keyDown(document.body, { key: 'ArrowUp', repeat: true });
      fireEvent.keyDown(document.body, { key: 'ArrowUp', repeat: true });
    });
    expect(bpm()).toHaveTextContent('135');
  });

  it('leaves the song screens’ other keys to the browser: there is nothing here for them to act on', async () => {
    const { engine } = await openPage();
    const calls = () => [
      engine.setMetronomeVolume.mock.calls.length,
      engine.setTrackMuted.mock.calls.length,
      engine.seek.mock.calls.length,
      engine.restartCalls(),
    ];
    const before = calls();

    for (const key of ['m', 'c', 'd', 's', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown']) {
      // Not cancelled: fireEvent returns false when a listener prevented the default.
      expect(fireEvent.keyDown(document.body, { key })).toBe(true);
    }
    expect(calls()).toEqual(before);
    expect(bpm()).toHaveTextContent('120');
    // The keys that are the page's are cancelled, so nothing scrolls under them.
    expect(fireEvent.keyDown(document.body, { key: 'ArrowUp' })).toBe(false);
  });

  it('takes the keyup of a Space it took, so a focused button isn’t pressed by it, and only that one', async () => {
    const { engine, answer } = await openPage();
    // Focus on Tap, as after a tap of it: in some browsers Space's keyup presses the button.
    const tap = screen.getByRole('button', { name: 'Tap tempo' });
    tap.focus();

    act(() => {
      expect(fireEvent.keyDown(tap, { key: ' ' })).toBe(false);
    });
    expect(engine.play).toHaveBeenCalledTimes(1);
    answer(true);
    // Its keyup is the page's too; only that one.
    expect(fireEvent.keyUp(tap, { key: ' ' })).toBe(false);
    expect(fireEvent.keyUp(tap, { key: ' ' })).toBe(true);
  });

  it('the arrows are a focused control’s own: the meter’s radios and the volume slider keep them', async () => {
    const { user } = await openPage();
    await user.click(meterRadio('4/4'));
    await user.keyboard('{ArrowRight}');
    expect(meterRadio('5/4')).toBeChecked();
    await user.keyboard('{ArrowUp}');
    // Up moved the choice back, as a radio group does; the tempo didn't move.
    expect(bpm()).toHaveTextContent('120');

    screen.getByRole('slider', { name: 'Metronome volume' }).focus();
    await user.keyboard('{ArrowUp}');
    expect(bpm()).toHaveTextContent('120');
  });

  it('the shortcut list has only the keys that work here', async () => {
    const { user } = await openPage();
    await user.keyboard('?');

    const dialog = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(
      within(dialog)
        .getAllByRole('term')
        .map((term) => term.textContent),
    ).toEqual(['Play or pause', 'Tempo up or down 5 BPM', 'Show or hide these shortcuts']);
    expect(dialog).not.toHaveTextContent(/loop|Metronome on|Count-in|drums/i);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('where it was left', () => {
  it('opens at the BPM and meter of the last free session', async () => {
    serve({ free: [freeRow({ bpm: 104, beats_per_bar: 6, beat_unit: 8 })] });
    const queryClient = testQueryClient();
    // Read before the page opens, as on a device that has been here before.
    queryClient.setQueryData(sessionKeys.every(USER), [{ ...freeRow(), kind: 'free' }]);
    const { engine } = await openPage({ queryClient });

    expect(bpm()).toHaveTextContent('104');
    expect(meterRadio('6/8')).toBeChecked();
    expect(engine.setPlaybackRange).toHaveBeenLastCalledWith(sectionTicks(SIX_EIGHT));
    expect(engine.setSpeed).toHaveBeenLastCalledWith(0.866667);
  });

  it('takes it up when the sessions are read after the page opened, if nothing was touched', async () => {
    serve({ free: [freeRow({ bpm: 92, beats_per_bar: 3, beat_unit: 4 })] });
    const { engine } = await openPage();

    await waitFor(() => expect(bpm()).toHaveTextContent('92'));
    expect(meterRadio('3/4')).toBeChecked();
    await waitFor(() => expect(engine.setSpeed).toHaveBeenLastCalledWith(0.766667));
  });

  it('a read that lands after a change of the page’s own never moves the click', async () => {
    let answerSessions: (rows: FakeResult) => void = () => {};
    const held = new Promise<FakeResult>((resolve) => {
      answerSessions = resolve;
    });
    queryResult.mockImplementation(async (call: QueryCall) => {
      if (call.table === 'user_settings') return ok(settingsRow);
      if (call.table === 'free_sessions' && !opArgs(call, 'upsert')) return held;
      return ok([]);
    });
    const { user } = await openPage();

    await user.click(step('Faster by 5 BPM'));
    expect(bpm()).toHaveTextContent('125');
    await act(async () =>
      answerSessions(ok([freeRow({ bpm: 92, beats_per_bar: 3, beat_unit: 4 })])),
    );
    await settle();

    expect(bpm()).toHaveTextContent('125');
    expect(meterRadio('4/4')).toBeChecked();
  });

  it('nor one that lands after Play: what was on show is what plays', async () => {
    let answerSessions: (rows: FakeResult) => void = () => {};
    const held = new Promise<FakeResult>((resolve) => {
      answerSessions = resolve;
    });
    queryResult.mockImplementation(async (call: QueryCall) => {
      if (call.table === 'user_settings') return ok(settingsRow);
      if (call.table === 'free_sessions' && !opArgs(call, 'upsert')) return held;
      return ok([]);
    });
    const { engine, play } = await openPage();

    await play();
    await act(async () =>
      answerSessions(ok([freeRow({ bpm: 92, beats_per_bar: 3, beat_unit: 4 })])),
    );
    await settle();

    expect(bpm()).toHaveTextContent('120');
    expect(meterRadio('4/4')).toBeChecked();
    expect(engine.setSpeed).toHaveBeenLastCalledWith(1);
  });
});

describe('what is recorded', () => {
  it('a minute to the click is one free session at its BPM and meter, and today’s line counts it', async () => {
    const { user, play, pause, seconds } = await openPage();
    await user.click(step('Slower by 5 BPM'));
    await user.click(meterRadio('3/4'));

    await play();
    seconds(60);
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/) as string,
      user_id: USER,
      started_at: new Date(T0).toISOString(),
      duration_seconds: 60,
      bpm: 115,
      beats_per_bar: 3,
      beat_unit: 4,
    });
    await waitFor(() => expect(today()).toHaveTextContent('Today: 1 min of free practice'));
    // Nothing is said of a session as it is logged.
    expect(screen.queryByTestId('session-logged')).not.toBeInTheDocument();
    // Its own session doesn't move the page's setting.
    expect(bpm()).toHaveTextContent('115');
  });

  it('20 seconds logs nothing, and says nothing', async () => {
    const { play, pause, seconds } = await openPage();
    await play();
    seconds(20);
    await pause();
    await settle();

    expect(logged()).toEqual([]);
    expect(today()).toHaveTextContent('');
  });

  it('adds today’s earlier free practice to the line, and leaves other days’ out', async () => {
    serve({
      free: [
        freeRow({ id: 'yesterday', started_at: new Date(2026, 11, 5, 20).toISOString() }),
        freeRow({
          id: 'this-morning',
          started_at: new Date(2026, 11, 6, 8).toISOString(),
          duration_seconds: 720,
        }),
      ],
    });
    await openPage();
    await waitFor(() => expect(today()).toHaveTextContent('Today: 12 min of free practice'));
  });

  it('offline it plays, and says the practice is kept on this device', async () => {
    const queryClient = testQueryClient();
    queryClient.setQueryData(['settings', USER], settingsRow);
    queryClient.setQueryData(sessionKeys.every(USER), []);
    act(() => onlineManager.setOnline(false));
    const { play, pause, seconds } = await openPage({ queryClient });

    await play();
    seconds(45);
    await pause();

    expect(await screen.findByTestId('session-waiting')).toHaveTextContent(
      "Practice saved on this device. It's logged when you're back online.",
    );
    expect(logged()).toEqual([]);

    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(logged()).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId('session-waiting')).not.toBeInTheDocument());
  });
});

describe('left running', () => {
  beforeEach(fakeIdleTimers);

  it.each([false, true])(
    'an hour unattended pauses playback, explains why and ends the session (routines open %s)',
    async (browsing) => {
      const { engine, user, play, answer } = await openPage();
      await play();
      if (browsing) {
        await user.click(step('Routines'));
        expect(screen.getByRole('region', { name: 'Routine workspace' })).toBeVisible();
      }
      expect(idleLine()).toHaveTextContent('');

      minutes(59);
      expect(engine.stop).not.toHaveBeenCalled();
      minutes(1);
      expect(engine.stop).toHaveBeenCalledTimes(1);
      answer(false);

      expect(idleLine()).toBeVisible();
      expect(idleLine()).toHaveTextContent(IDLE_PAUSED_COPY);
      expect(idleLine()).toHaveAttribute('role', 'status');
      await waitFor(() => expect(logged()).toHaveLength(1));
      expect(logged()[0]).toMatchObject({ duration_seconds: 3600 });
    },
  );

  it('any press while it plays starts the hour again', async () => {
    const { engine, user, play } = await openPage();
    await play();

    minutes(40);
    await user.click(step('Faster by 1 BPM'));
    minutes(40);
    expect(engine.stop).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'Shift' });
    minutes(59);
    expect(engine.stop).not.toHaveBeenCalled();
    minutes(1);
    expect(engine.stop).toHaveBeenCalledTimes(1);
  });

  it('a timer that fires late ends the session at the hour, not when it fired', async () => {
    const { engine, play, answer, seconds } = await openPage();
    await play();

    // A background tab at its worst: the click sounds on for five hours (the synth goes on
    // reporting) and no timer of the page gets a turn until the end of them.
    seconds(5 * 60 * 60);
    expect(engine.stop).not.toHaveBeenCalled();
    minutes(1);
    expect(engine.stop).toHaveBeenCalledTimes(1);
    answer(false);

    await waitFor(() => expect(logged()).toHaveLength(1));
    // An hour from the start, to the second (the clock runs on a little while the test does).
    expect(logged()[0]).toMatchObject({ duration_seconds: 3600 });
    expect(Date.parse(String(logged()[0]!.started_at)) - T0).toBeLessThan(2000);
  });

  it('a laptop asleep with the click on: the timer that fires on waking ends a session of what was heard', async () => {
    const { engine, play, answer } = await openPage();
    await play();
    minutes(10);

    // The lid closes. Five hours on it opens, and the idle stop's check is the first thing to run.
    asleep(5 * 60 * 60);
    minutes(1);
    expect(engine.stop).toHaveBeenCalledTimes(1);
    answer(false);

    await waitFor(() => expect(logged()).toHaveLength(1));
    // Ten minutes, not the hour the idle stop allows: nothing sounded after them.
    expect(Number(logged()[0]!.duration_seconds)).toBeGreaterThanOrEqual(600);
    expect(Number(logged()[0]!.duration_seconds)).toBeLessThan(605);
    expect(idleLine()).toHaveTextContent(IDLE_PAUSED_COPY);
  });

  it('asleep across the end of the hour: 50 minutes heard are 50 minutes, the last ten are nobody’s', async () => {
    const { engine, play, answer } = await openPage();
    await play();
    minutes(50);

    // Asleep from minute 50 to an hour and twenty.
    asleep(30 * 60);
    // Awake, the click sounds for a few seconds before the idle stop's check gets its turn.
    act(() => engine.runFor(3000));
    minutes(1);
    expect(engine.stop).toHaveBeenCalledTimes(1);
    answer(false);

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(Number(logged()[0]!.duration_seconds)).toBeGreaterThanOrEqual(3000);
    expect(Number(logged()[0]!.duration_seconds)).toBeLessThan(3005);
  });

  it('Play carries on, and the line goes', async () => {
    const { engine, play, answer } = await openPage();
    await play();
    minutes(60);
    answer(false);
    expect(idleLine()).toHaveTextContent(IDLE_PAUSED_COPY);

    await play();
    expect(engine.play).toHaveBeenCalledTimes(2);
    expect(idleLine()).toHaveTextContent('');
    // A fresh hour from this press.
    minutes(59);
    expect(engine.stop).toHaveBeenCalledTimes(1);
  });

  it('paused by hand, nothing pauses it again and nothing is said', async () => {
    const { engine, play, pause } = await openPage();
    await play();
    minutes(10);
    await pause();
    minutes(120);

    expect(engine.stop).toHaveBeenCalledTimes(1);
    expect(idleLine()).toHaveTextContent('');
  });

  it('what is no press: moving the mouse, scrolling, a key let go, the page hidden and shown, the click itself', async () => {
    const { engine, play } = await openPage();
    await play();

    minutes(40);
    fireEvent.mouseMove(document.body);
    fireEvent.pointerMove(document.body);
    fireEvent.wheel(document.body);
    fireEvent.scroll(window);
    fireEvent.keyUp(document.body, { key: 'Shift' });
    fireEvent.focus(window);
    setVisibility('hidden');
    setVisibility('visible');
    // The click's own events are nobody's press.
    act(() => engine.fire('position', { tick: sectionTicks(FOUR_FOUR).startTick }));

    minutes(19);
    expect(engine.stop).not.toHaveBeenCalled();
    minutes(1);
    expect(engine.stop).toHaveBeenCalledTimes(1);
  });

  it('what is a press: a tap or click anywhere on the page, and any key', async () => {
    const { engine, play } = await openPage();
    await play();

    minutes(40);
    // A touch on nothing in particular (the heading), as a thumb resting on the phone gives.
    fireEvent.pointerDown(screen.getByRole('heading', { level: 1 }));
    minutes(40);
    expect(engine.stop).not.toHaveBeenCalled();
    // A pedal's key, with nothing here for it to do.
    fireEvent.keyDown(document.body, { key: 'PageDown' });
    minutes(59);
    expect(engine.stop).not.toHaveBeenCalled();
    minutes(1);
    expect(engine.stop).toHaveBeenCalledTimes(1);
  });

  it('the hour runs from when the click starts sounding, not from the press that asked for it', async () => {
    const { engine, user, answer } = await openPage();

    await user.click(playButton());
    // The sounds are slow to start: two minutes between the press and the click.
    minutes(2);
    answer(true);

    // An hour from the press, 58 minutes of click: not yet.
    minutes(58);
    expect(engine.stop).not.toHaveBeenCalled();
    minutes(1);
    expect(engine.stop).not.toHaveBeenCalled();
    minutes(1);
    expect(engine.stop).toHaveBeenCalledTimes(1);
  });

  it('a press made while it was paused gives no extra time to the next run', async () => {
    const { engine, user, play, pause } = await openPage();
    await play();
    minutes(1);
    await pause();
    minutes(30);
    await user.click(step('Faster by 1 BPM'));
    minutes(30);

    await play();
    minutes(59);
    expect(engine.stop).toHaveBeenCalledTimes(1);
    minutes(1);
    expect(engine.stop).toHaveBeenCalledTimes(2);
  });

  it('with the page hidden the whole hour it still pauses itself, and the hour is logged from the hidden page', async () => {
    const sentWithKeepalive = stubKeepalive();
    const { engine, play, answer } = await openPage();
    await play();
    minutes(1);
    setVisibility('hidden');

    minutes(58);
    expect(engine.stop).not.toHaveBeenCalled();
    minutes(1);
    expect(engine.stop).toHaveBeenCalledTimes(1);
    answer(false);

    await waitFor(() => expect(sentWithKeepalive()).toHaveLength(1));
    expect(sentWithKeepalive()[0]).toMatchObject({ duration_seconds: 3600, bpm: 120 });
    // Nothing more, however long the tab stays in the background.
    minutes(600);
    setVisibility('visible');
    await settle();
    expect(sentWithKeepalive()).toHaveLength(1);
    expect(logged()).toEqual([]);
    expect(idleLine()).toHaveTextContent(IDLE_PAUSED_COPY);
  });

  it('a press after the hour is up takes nothing back: asleep for eight hours, Pause logs what was heard', async () => {
    const { engine, user, play, answer } = await openPage();
    await play();
    minutes(10);

    // The laptop slept with the click on. Eight hours later it wakes, and the first thing
    // to happen is the drummer pressing Pause, before any timer of the page has run.
    asleep(8 * 60 * 60);
    await user.click(playButton());
    expect(engine.stop).toHaveBeenCalledTimes(1);
    answer(false);

    await waitFor(() => expect(logged()).toHaveLength(1));
    // Neither the eight hours nor the idle stop's one: the ten minutes before the lid closed.
    expect(Number(logged()[0]!.duration_seconds)).toBeGreaterThanOrEqual(600);
    expect(Number(logged()[0]!.duration_seconds)).toBeLessThan(605);
  });

  it('nor does any other press after the hour: the click is paused at the next check, and an hour is logged', async () => {
    const { engine, user, play, answer, seconds } = await openPage();
    await play();

    // The click sounds on for eight hours with no timer of the page run (a tab throttled
    // to nothing): the hour is long up when the first thing to happen is a press.
    seconds(8 * 60 * 60);
    // A step of the tempo, not a pause: it must not start a ninth hour.
    await user.click(step('Faster by 1 BPM'));
    seconds(30);
    minutes(1);
    expect(engine.stop).toHaveBeenCalledTimes(1);
    answer(false);

    expect(idleLine()).toHaveTextContent(IDLE_PAUSED_COPY);
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 3600, bpm: 120 });
  });

  it('after it has paused itself nothing more is recorded, and leaving the page adds nothing', async () => {
    const { play, answer, leave } = await openPage();
    await play();
    minutes(60);
    answer(false);
    await waitFor(() => expect(logged()).toHaveLength(1));

    minutes(600);
    leave();
    await settle();
    expect(logged()).toHaveLength(1);
    expect(logged()[0]).toMatchObject({ duration_seconds: 3600 });
  });

  it('a press restarts the hour, not the session: an hour, a press and another hour are one session', async () => {
    const { engine, user, play, answer } = await openPage();
    await play();
    minutes(59);
    await user.click(step('Faster by 1 BPM'));
    await user.click(step('Slower by 1 BPM'));
    minutes(60);
    expect(engine.stop).toHaveBeenCalledTimes(1);
    answer(false);

    await waitFor(() => expect(logged()).toHaveLength(1));
    const [session] = logged();
    // 59 minutes, the press, then the hour of the idle stop.
    expect(Number(session!.duration_seconds)).toBeGreaterThanOrEqual(119 * 60);
    expect(Number(session!.duration_seconds)).toBeLessThan(119 * 60 + 5);
  });

  it('the page left while it plays takes the timer with it: nothing is paused later', async () => {
    const { engine, play, leave } = await openPage();
    await play();
    minutes(10);
    leave();
    const stops = engine.stop.mock.calls.length;
    minutes(120);
    expect(engine.stop.mock.calls.length).toBe(stops);
  });
});

describe('before the player opens', () => {
  it('waits for the settings, then opens with them', async () => {
    let answerSettings: (row: FakeResult) => void = () => {};
    const held = new Promise<FakeResult>((resolve) => {
      answerSettings = resolve;
    });
    queryResult.mockImplementation(async (call: QueryCall) =>
      call.table === 'user_settings' ? held : ok([]),
    );
    renderRoutes(<Route path="/practice" element={<FreePracticePage />} />, { path: '/practice' });

    expect(await screen.findByText('Loading the metronome…')).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: 'Free practice' })).toBeInTheDocument();
    expect(engines).toHaveLength(0);

    await act(async () => answerSettings(ok({ ...settingsRow, metronome_volume: 0.25 })));
    await waitFor(() => expect(engines[0]?.loadScore).toHaveBeenCalled());
    act(() => engines[0]!.finishLoading(loadedScore));
    expect(engines[0]!.setMetronomeVolume).toHaveBeenLastCalledWith(0.25);
  });

  it('offline with no settings on the device, opens on the defaults and keeps the click when they arrive', async () => {
    act(() => onlineManager.setOnline(false));
    const { engine, play } = await openPage();
    await play();

    // Back online the settings read starts (pending, now fetching): the page must not unmount.
    act(() => onlineManager.setOnline(true));
    await waitFor(() =>
      expect(queryResult.mock.calls.some(([call]) => call.table === 'user_settings')).toBe(true),
    );
    await settle();

    expect(engines).toHaveLength(1);
    expect(engine.destroy).not.toHaveBeenCalled();
    expect(playButton()).toHaveAccessibleName('Pause');
  });

  it('says so when the settings can’t be read, and plays on the defaults', async () => {
    queryResult.mockImplementation(async (call: QueryCall) =>
      call.table === 'user_settings'
        ? { data: null, error: { message: 'permission denied', code: '42501' } }
        : ok([]),
    );
    renderRoutes(<Route path="/practice" element={<FreePracticePage />} />, { path: '/practice' });

    expect(
      await screen.findByText(
        "Couldn't load your settings, so the metronome is using the defaults.",
        {},
        { timeout: 10_000 },
      ),
    ).toBeVisible();
    await waitFor(() => expect(engines[0]?.loadScore).toHaveBeenCalled());
  });
});

describe('what is recorded: the BPM and meter most of it was played at', () => {
  it('60 seconds at 105 and then a step to 106 for 10 is a session at 105', async () => {
    const { user, play, pause, seconds } = await openPage();
    await typeBpm(user, '105');

    await play();
    seconds(60);
    // 105 and 106 are both "88%" of the click score: the page still tells them apart.
    await user.click(step('Faster by 1 BPM'));
    expect(bpm()).toHaveTextContent('106');
    seconds(10);
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 70, bpm: 105 });
  });

  it('a tie goes to the BPM played later', async () => {
    const { user, play, pause, seconds } = await openPage();
    await typeBpm(user, '105');

    await play();
    seconds(20);
    await user.click(step('Faster by 1 BPM'));
    seconds(20);
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 40, bpm: 106 });
  });

  it('a BPM typed mid-click is live, and is the session’s once most of it was played there', async () => {
    const { engine, user, play, pause, seconds } = await openPage();
    await play();
    seconds(20);
    const restarts = engine.restartCalls();

    await typeBpm(user, '96');
    await waitFor(() => expect(engine.setSpeed).toHaveBeenLastCalledWith(0.8));
    // Typing stopped nothing: not the field opening, not a key in it, not Enter.
    expect(engine.restartCalls()).toBe(restarts);
    expect(playButton()).toHaveAccessibleName('Pause');
    seconds(45);
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 65, bpm: 96 });
  });

  it('a BPM tapped mid-click is the session’s once most of it was played there', async () => {
    const { engine, user, play, pause, seconds } = await openPage();
    await play();
    seconds(20);
    const restarts = engine.restartCalls();

    await user.click(step('Tap tempo'));
    seconds(0.6);
    await user.click(step('Tap tempo'));
    expect(bpm()).toHaveTextContent('100');
    expect(engine.restartCalls()).toBe(restarts);
    seconds(45);
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    // 20.6 s at 120, then 45 s at the 100 that was tapped.
    expect(logged()[0]).toMatchObject({ duration_seconds: 66, bpm: 100 });
  });

  it('a last few seconds at a tapped, typed and stepped BPM leave the session where it was played', async () => {
    const { user, play, pause, seconds } = await openPage();
    await typeBpm(user, '84');
    await play();
    seconds(50);

    await user.click(step('Tap tempo'));
    seconds(0.4);
    await user.click(step('Tap tempo'));
    expect(bpm()).toHaveTextContent('150');
    seconds(5);
    await typeBpm(user, '200');
    seconds(5);
    await user.click(step('Faster by 5 BPM'));
    await user.keyboard('{ArrowUp}');
    expect(bpm()).toHaveTextContent('210');
    seconds(5);
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ bpm: 84, beats_per_bar: 4, beat_unit: 4 });
  });

  it.each([
    { typed: '30', bpmShown: '30', ratio: 0.25 },
    { typed: '240', bpmShown: '240', ratio: 2 },
    // Past either end goes to the end, and that is what is played and logged.
    { typed: '7', bpmShown: '30', ratio: 0.25 },
    { typed: '999', bpmShown: '240', ratio: 2 },
  ])(
    'typed $typed plays and is logged at $bpmShown, the player’s own limit',
    async ({ typed, bpmShown, ratio }) => {
      const { engine, user, play, pause, seconds } = await openPage();
      await typeBpm(user, typed);
      expect(bpm()).toHaveTextContent(bpmShown);
      await waitFor(() => expect(engine.setSpeed).toHaveBeenLastCalledWith(ratio));

      await play();
      seconds(60);
      await pause();

      await waitFor(() => expect(logged()).toHaveLength(1));
      expect(logged()[0]).toMatchObject({ duration_seconds: 60, bpm: Number(bpmShown) });
    },
  );

  it('a step past 30 does nothing: no slower speed is sent, and a key says nothing', async () => {
    const { engine, user } = await openPage();
    await typeBpm(user, '32');
    await user.click(step('Slower by 5 BPM'));
    expect(bpm()).toHaveTextContent('30');
    await waitFor(() => expect(engine.setSpeed).toHaveBeenLastCalledWith(0.25));
    const sent = engine.setSpeed.mock.calls.length;

    await user.click(step('Slower by 1 BPM'));
    await user.click(step('Slower by 5 BPM'));
    await user.keyboard('{ArrowDown}');
    await settle();

    expect(bpm()).toHaveTextContent('30');
    expect(engine.setSpeed.mock.calls.length).toBe(sent);
    for (const [ratioSent] of engine.setSpeed.mock.calls as [number][]) {
      expect(ratioSent).toBeGreaterThanOrEqual(0.25);
      expect(ratioSent).toBeLessThanOrEqual(2);
    }
    // The key changed nothing, so it has nothing to say.
    expect(screen.getByTestId('tempo-announcement')).toHaveTextContent('');
  });

  it('a change of meter mid-click: the session is in the meter most of it was played in', async () => {
    const { user, play, pause, seconds } = await openPage();
    await play();
    seconds(20);
    await user.click(meterRadio('6/8'));
    seconds(45);
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({
      duration_seconds: 65,
      bpm: 120,
      beats_per_bar: 6,
      beat_unit: 8,
    });
  });

  it('a last try in another meter leaves the session in the meter it was played in', async () => {
    const { user, play, pause, seconds } = await openPage();
    await user.click(meterRadio('5/4'));
    await play();
    seconds(40);
    await user.click(meterRadio('7/8'));
    seconds(10);
    await user.click(meterRadio('2/4'));
    seconds(10);
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 60, beats_per_bar: 5, beat_unit: 4 });
  });

  it('opened where it was left and played at once, the session is at what was on show', async () => {
    const queryClient = testQueryClient();
    queryClient.setQueryData(sessionKeys.every(USER), [{ ...freeRow(), kind: 'free' }]);
    serve({ free: [freeRow()] });
    const { play, pause, seconds } = await openPage({ queryClient });
    expect(bpm()).toHaveTextContent('104');

    await play();
    seconds(60);
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ bpm: 104, beats_per_bar: 6, beat_unit: 8 });
  });

  it('where it was left, with only the meter changed, keeps its BPM; with only the BPM, its meter', async () => {
    const queryClient = testQueryClient();
    queryClient.setQueryData(sessionKeys.every(USER), [{ ...freeRow(), kind: 'free' }]);
    serve({ free: [freeRow()] });
    const { user, play, pause, seconds } = await openPage({ queryClient });

    await user.click(meterRadio('3/4'));
    expect(bpm()).toHaveTextContent('104');
    await play();
    seconds(60);
    await pause();
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ bpm: 104, beats_per_bar: 3, beat_unit: 4 });

    await user.click(step('Faster by 1 BPM'));
    expect(meterRadio('3/4')).toBeChecked();
    await play();
    seconds(60);
    await pause();
    await waitFor(() => expect(logged()).toHaveLength(2));
    expect(logged()[1]).toMatchObject({ bpm: 105, beats_per_bar: 3, beat_unit: 4 });
  });
});

describe('what is never recorded', () => {
  it('nothing before the sounds are in: Play and Space do nothing, and no time counts', async () => {
    const { engine, user, seconds, leave } = await openPage({ loaded: false });

    await user.click(playButton());
    await user.keyboard(' ');
    seconds(600);
    await settle();
    expect(engine.play).not.toHaveBeenCalled();
    expect(playButton()).toHaveAccessibleName('Play');

    // The sounds arrive ten minutes on: the presses made before are not remembered.
    act(() => engine.finishLoading(loadedScore));
    await waitFor(() => expect(playButton()).toBeEnabled());
    expect(engine.play).not.toHaveBeenCalled();
    seconds(600);
    leave();
    await settle();

    expect(logged()).toEqual([]);
  });

  it('nothing between the press and the click really starting', async () => {
    const { user, answer, pause, seconds } = await openPage();

    await user.click(playButton());
    // The engine takes five seconds to say it plays.
    seconds(5);
    answer(true);
    seconds(31);
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({
      started_at: new Date(T0 + 5000).toISOString(),
      duration_seconds: 31,
    });
  });

  it('a press that never became sound is no session, however long it is waited for', async () => {
    const { user, seconds, leave } = await openPage();

    await user.click(playButton());
    seconds(3600);
    // Pause before the engine ever said "playing".
    await user.click(playButton());
    seconds(60);
    leave();
    await settle();

    expect(logged()).toEqual([]);
  });

  it('nothing while paused: only the two stretches that sounded add up', async () => {
    const { play, pause, seconds } = await openPage();
    await play();
    seconds(20);
    await pause();
    seconds(3600);
    await play();
    seconds(15);
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({
      started_at: new Date(T0).toISOString(),
      duration_seconds: 35,
    });
  });

  it('nothing with the page hidden and the click paused', async () => {
    const sentWithKeepalive = stubKeepalive();
    const { play, pause, seconds, leave } = await openPage();
    await play();
    seconds(20);
    await pause();

    setVisibility('hidden');
    seconds(7200);
    setVisibility('visible');
    seconds(60);
    leave();
    await settle();

    expect(logged()).toEqual([]);
    expect(sentWithKeepalive()).toEqual([]);
  });

  it('but the page hidden and the click sounding is practice: all of it, in one session', async () => {
    const sentWithKeepalive = stubKeepalive();
    const { play, pause, seconds } = await openPage();
    await play();
    seconds(20);
    setVisibility('hidden');
    seconds(600);
    await settle();
    // Hiding ended nothing and sent nothing.
    expect(logged()).toEqual([]);
    expect(sentWithKeepalive()).toEqual([]);

    setVisibility('visible');
    seconds(10);
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 630 });
    expect(sentWithKeepalive()).toEqual([]);
  });

  it('a player that fails mid-click ends the session there: nothing after the failure counts', async () => {
    const { engine, play, seconds, leave } = await openPage();
    await play();
    seconds(40);
    act(() => engine.fire('error', { error: new Error('the audio device went away') }));
    expect(await screen.findByRole('alert')).toHaveTextContent("The metronome couldn't start.");

    seconds(3600);
    leave();
    await settle();

    expect(logged()).toHaveLength(1);
    expect(logged()[0]).toMatchObject({ duration_seconds: 40 });
  });

  it('explains a player failure while browsing routines and after closing them', async () => {
    const { engine, user, play } = await openPage();
    await play();
    await user.click(step('Routines'));
    const workspace = screen.getByRole('region', { name: 'Routine workspace' });
    expect(step('Pause')).toBeVisible();

    act(() => engine.fire('error', { error: new Error('the audio device went away') }));
    const alert = within(workspace).getByRole('alert');
    expect(alert).toBeVisible();
    expect(alert).toHaveTextContent("The metronome couldn't start.");
    expect(alert).not.toHaveTextContent('audio device');
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();

    await user.click(step('Close'));
    expect(screen.getByRole('alert')).toBeVisible();
    expect(playButton()).toBeDisabled();
  });

  it('a player that fails 20 seconds in logs nothing, then or later', async () => {
    const { engine, user, play, seconds, leave } = await openPage();
    await play();
    seconds(20);
    act(() => engine.fire('error', { error: new Error('the audio device went away') }));
    await screen.findByRole('alert');

    // Every way to start again is off, so nothing can add to it.
    expect(playButton()).toBeDisabled();
    await user.keyboard(' ');
    seconds(3600);
    leave();
    await settle();

    expect(engine.play).toHaveBeenCalledTimes(1);
    expect(logged()).toEqual([]);
  });

  it('nothing with the metronome’s volume at 0: a silent click is not practice', async () => {
    serve({ settings: { ...settingsRow, metronome_volume: 0 } });
    const { engine, play, pause, seconds } = await openPage();
    expect(engine.setMetronomeVolume).toHaveBeenLastCalledWith(0);
    expect(volumeSlider()).toHaveValue('0');

    await play();
    seconds(600);
    await pause();
    await settle();

    expect(logged()).toEqual([]);
    expect(today()).toHaveTextContent('');
  });

  it('the volume taken to 0 mid-click stops the time, and raising it carries the session on', async () => {
    const { play, pause, seconds } = await openPage();
    await play();
    seconds(20);
    setVolume(0);
    // Ten minutes of a click nobody can hear.
    seconds(600);
    await settle();
    expect(logged()).toEqual([]);

    setVolume(50);
    seconds(15);
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({
      started_at: new Date(T0).toISOString(),
      duration_seconds: 35,
    });
  });

  it('a session opens when the click is first heard, not while it ran silent', async () => {
    serve({ settings: { ...settingsRow, metronome_volume: 0 } });
    const { play, pause, seconds } = await openPage();
    await play();
    seconds(300);
    setVolume(40);
    seconds(45);
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({
      started_at: new Date(T0 + 300_000).toISOString(),
      duration_seconds: 45,
    });
  });

  it('time at 0 is no BPM’s share: the session is at the BPM that was heard', async () => {
    const { user, play, pause, seconds } = await openPage();
    await play();
    seconds(40);
    setVolume(0);
    await user.click(step('Faster by 5 BPM'));
    // Ten silent minutes at 125.
    seconds(600);
    setVolume(80);
    seconds(10);
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 50, bpm: 120 });
  });

  it('the quietest step above 0 is sound, and counts', async () => {
    const { play, pause, seconds } = await openPage();
    setVolume(5);
    await play();
    seconds(60);
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 60 });
  });

  describe('asleep with the click on (QA issue 1): the clock moved on and nothing ran', () => {
    it('five seconds of click, half an hour asleep, then Pause: no session, and today’s line claims nothing', async () => {
      const { play, pause, seconds, leave } = await openPage();
      await play();
      seconds(5);
      asleep(30 * 60);
      await pause();
      await settle();

      expect(logged()).toEqual([]);
      expect(today()).toHaveTextContent('');
      leave();
      await settle();
      expect(logged()).toEqual([]);
    });

    it('forty seconds of click and half an hour asleep is a session of forty seconds', async () => {
      const { play, pause, seconds } = await openPage();
      await play();
      seconds(40);
      asleep(30 * 60);
      await pause();

      await waitFor(() => expect(logged()).toHaveLength(1));
      expect(logged()[0]).toMatchObject({
        started_at: new Date(T0).toISOString(),
        duration_seconds: 40,
        bpm: 120,
      });
      // Forty seconds, as the line writes it: not the half hour.
      await waitFor(() => expect(today()).toHaveTextContent(todayLine(40)!));
    });

    it('awake again with the click still going, it is one session of both stretches and none of the sleep', async () => {
      const { play, pause, seconds } = await openPage();
      await play();
      seconds(40);
      asleep(30 * 60);
      seconds(20);
      await pause();

      await waitFor(() => expect(logged()).toHaveLength(1));
      expect(logged()[0]).toMatchObject({
        started_at: new Date(T0).toISOString(),
        duration_seconds: 60,
      });
      await settle();
      expect(logged()).toHaveLength(1);
    });

    it('asleep with the page hidden, and paused before it is shown: the row sent with keepalive has no sleep in it', async () => {
      const sentWithKeepalive = stubKeepalive();
      const { play, pause, seconds } = await openPage();
      await play();
      seconds(40);
      setVisibility('hidden');
      asleep(30 * 60);
      await pause();

      await waitFor(() => expect(sentWithKeepalive()).toHaveLength(1));
      expect(sentWithKeepalive()[0]).toMatchObject({ duration_seconds: 40 });
      expect(logged()).toEqual([]);
    });

    it('the BPM on show through the night takes no share: a minute at 120 and ten seconds at 125 is 120', async () => {
      const { user, play, pause, seconds } = await openPage();
      await play();
      seconds(60);
      await user.click(step('Faster by 5 BPM'));
      seconds(10);
      asleep(8 * 60 * 60);
      await pause();

      await waitFor(() => expect(logged()).toHaveLength(1));
      expect(logged()[0]).toMatchObject({ duration_seconds: 70, bpm: 120 });
    });

    it('a step of the tempo as the first thing after waking takes none of the sleep for either BPM', async () => {
      const { user, play, pause, seconds } = await openPage();
      await play();
      seconds(40);
      asleep(30 * 60);
      await user.click(step('Faster by 5 BPM'));
      seconds(10);
      await pause();

      await waitFor(() => expect(logged()).toHaveLength(1));
      expect(logged()[0]).toMatchObject({ duration_seconds: 50, bpm: 120 });
    });

    it('a meter chosen as the first thing after waking: the same', async () => {
      const { user, play, pause, seconds } = await openPage();
      await play();
      seconds(40);
      asleep(30 * 60);
      await user.click(meterRadio('3/4'));
      seconds(10);
      await pause();

      await waitFor(() => expect(logged()).toHaveLength(1));
      expect(logged()[0]).toMatchObject({ duration_seconds: 50, beats_per_bar: 4 });
    });

    it('the page left as the first thing after waking logs what was heard', async () => {
      const { play, seconds, leave } = await openPage();
      await play();
      seconds(45);
      asleep(30 * 60);
      leave();

      await waitFor(() => expect(logged()).toHaveLength(1));
      expect(logged()[0]).toMatchObject({ duration_seconds: 45 });
    });

    it('a real background tab is not asleep: ten hidden minutes with the synth reporting are ten minutes', async () => {
      const { play, pause, seconds } = await openPage();
      await play();
      setVisibility('hidden');
      // No timer runs in this file's clock: the proof is the player's own events.
      seconds(600);
      setVisibility('visible');
      await pause();

      await waitFor(() => expect(logged()).toHaveLength(1));
      expect(logged()[0]).toMatchObject({ duration_seconds: 600 });
    });
  });

  it('leaving the page ends the session: the time after it is nobody’s', async () => {
    const { engine, play, seconds, leave } = await openPage();
    await play();
    seconds(45);
    leave();
    expect(engine.destroy).toHaveBeenCalledTimes(1);
    seconds(3600);

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 45 });
    await settle();
    expect(logged()).toHaveLength(1);
  });

  it('leaving 20 seconds in logs nothing', async () => {
    const { play, seconds, leave } = await openPage();
    await play();
    seconds(20);
    leave();
    await settle();
    expect(logged()).toEqual([]);
  });
});

describe('while something else is going on', () => {
  it('a BPM and a meter set while the sounds load are what plays once they are in', async () => {
    const { engine, user } = await openPage({ loaded: false });

    await user.click(step('Slower by 5 BPM'));
    await user.click(meterRadio('7/8'));
    expect(bpm()).toHaveTextContent('115');
    act(() => engine.finishLoading(loadedScore));
    await waitFor(() => expect(playButton()).toBeEnabled());

    await waitFor(() =>
      expect(engine.setPlaybackRange).toHaveBeenLastCalledWith(
        sectionTicks({ beatsPerBar: 7, beatUnit: 8 }),
      ),
    );
    expect(engine.setSpeed).toHaveBeenLastCalledWith(0.958333);
    expect(engine.setLooping).toHaveBeenLastCalledWith(true);
  });

  it('the page left while the sounds load takes its player with it, and logs nothing', async () => {
    const { engine, seconds, leave } = await openPage({ loaded: false });
    leave();
    expect(engine.destroy).toHaveBeenCalledTimes(1);
    seconds(600);
    // The sounds arrive for a page that has gone.
    act(() => engine.finishLoading(loadedScore));
    await settle();

    expect(engine.play).not.toHaveBeenCalled();
    expect(logged()).toEqual([]);
  });

  it('a Space before the sounds are in is no touch: the last session’s BPM still arrives', async () => {
    let answerSessions: (rows: FakeResult) => void = () => {};
    const held = new Promise<FakeResult>((resolve) => {
      answerSessions = resolve;
    });
    queryResult.mockImplementation(async (call: QueryCall) => {
      if (call.table === 'user_settings') return ok(settingsRow);
      if (call.table === 'free_sessions' && !opArgs(call, 'upsert')) return held;
      return ok([]);
    });
    const { user } = await openPage({ loaded: false });

    await user.keyboard(' ');
    await user.click(playButton());
    await act(async () =>
      answerSessions(ok([freeRow({ bpm: 92, beats_per_bar: 3, beat_unit: 4 })])),
    );

    await waitFor(() => expect(bpm()).toHaveTextContent('92'));
    expect(meterRadio('3/4')).toBeChecked();
  });

  it('after a change of meter, a position still on its way from the old one marks no beat', async () => {
    const { engine, user, play } = await openPage();
    await play();
    const fourFour = sectionTicks(FOUR_FOUR);
    act(() => engine.fire('position', { tick: fourFour.startTick + 3 * QUARTER_TICKS }));
    expect(beatDisplay()).toHaveAttribute('data-beat', '4');

    await user.click(meterRadio('3/4'));
    expect(screen.getAllByTestId('beat-mark')).toHaveLength(3);
    // No beat of the old bar is carried over to the new marks.
    expect(beatDisplay()).toHaveAttribute('data-beat', '');
    // Posted before the change: beat four of a bar that is no longer the one playing.
    act(() => engine.fire('position', { tick: fourFour.startTick + 3 * QUARTER_TICKS + 40 }));
    expect(beatDisplay()).toHaveAttribute('data-beat', '');

    const threeFour = sectionTicks({ beatsPerBar: 3, beatUnit: 4 });
    act(() => engine.fire('position', { tick: threeFour.startTick + QUARTER_TICKS }));
    expect(beatDisplay()).toHaveAttribute('data-beat', '2');
  });

  it('with the BPM’s field open Space is a space, and Play takes what was typed', async () => {
    const { engine, user, answer, pause, seconds } = await openPage();
    await user.click(screen.getByRole('button', { name: 'Type a tempo, now 120 BPM' }));
    const field = screen.getByRole('textbox', { name: 'BPM' });
    await user.clear(field);
    await user.type(field, '9 ');
    // The key went to the field, not to the click.
    expect(engine.play).not.toHaveBeenCalled();
    expect(field).toHaveValue('9 ');
    await user.type(field, '{Backspace}0');

    // Play pressed with the field still open: the field commits as it loses focus, then it plays.
    await user.click(playButton());
    answer(true);
    expect(bpm()).toHaveTextContent('90');
    expect(engine.play).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(engine.setSpeed).toHaveBeenLastCalledWith(0.75));
    seconds(60);
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 60, bpm: 90 });
  });

  it('a metronome sound changed mid-click stops nothing, and the session is one', async () => {
    const { engine, user, play, pause, seconds } = await openPage();
    await play();
    seconds(20);
    const restarts = engine.restartCalls();

    await user.click(screen.getByText('Metronome sounds'));
    await user.selectOptions(screen.getByLabelText('Metronome sound'), 'cowbell');
    expect(engine.setMetronomeVoice).toHaveBeenLastCalledWith(
      expect.objectContaining({ sound: 'cowbell' }),
    );
    expect(engine.restartCalls()).toBe(restarts);
    expect(playButton()).toHaveAccessibleName('Pause');
    seconds(40);
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 60, bpm: 120 });
  });

  it('a failed player turns the volume and the sounds off too, and no key changes the tempo', async () => {
    const { engine, user } = await openPage({ loaded: false });
    act(() => engine.fire('error', { error: new Error('alphaTab says something') }));
    await screen.findByRole('alert');
    const volumeCalls = engine.setMetronomeVolume.mock.calls.length;
    const speedCalls = engine.setSpeed.mock.calls.length;

    expect(volumeSlider()).toBeDisabled();
    await user.click(screen.getByText('Metronome sounds'));
    expect(screen.getByLabelText('Metronome sound')).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Type a tempo/ })).toBeDisabled();
    await user.keyboard('{ArrowUp}');
    await user.keyboard(' ');
    fireEvent.click(step('Tap tempo'));
    fireEvent.click(step('Tap tempo'));
    await settle();

    expect(bpm()).toHaveTextContent('120');
    expect(screen.getByTestId('tempo-announcement')).toHaveTextContent('');
    expect(engine.play).not.toHaveBeenCalled();
    expect(engine.setMetronomeVolume.mock.calls.length).toBe(volumeCalls);
    expect(engine.setSpeed.mock.calls.length).toBe(speedCalls);
  });

  it.each([false, true])(
    'a refused session shows Try again and resends only that session (routines open %s)',
    async (browsing) => {
      let refuse = true;
      queryResult.mockImplementation(async (call: QueryCall) => {
        if (call.table === 'user_settings') return ok(settingsRow);
        if (call.table === 'free_sessions' && opArgs(call, 'upsert') && refuse) {
          return { data: null, error: { message: 'new row violates a check', code: '23514' } };
        }
        return ok([]);
      });
      const { user, play, pause, seconds } = await openPage();
      await play();
      seconds(60);
      if (browsing) {
        await user.click(step('Routines'));
        expect(screen.getByRole('region', { name: 'Routine workspace' })).toBeVisible();
      }
      await pause();

      const alert = await screen.findByRole('alert');
      expect(alert).toBeVisible();
      expect(alert).toHaveTextContent("Couldn't save your last practice session.");
      // The server's own words are never shown.
      expect(alert).not.toHaveTextContent('violates');
      const refused = logged();
      expect(refused).toHaveLength(1);

      refuse = false;
      await user.click(within(alert).getByRole('button', { name: 'Try again' }));
      await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
      expect(logged()).toHaveLength(2);
      expect(logged()[1]).toEqual(refused[0]);
    },
  );

  it('a second session ending while the first is still being sent: both are logged, each once', async () => {
    let answerFirst: () => void = () => {};
    let held = false;
    queryResult.mockImplementation(async (call: QueryCall) => {
      if (call.table === 'user_settings') return ok(settingsRow);
      if (call.table === 'free_sessions' && opArgs(call, 'upsert')) {
        const sent = opArgs(call, 'upsert')?.[0] as FreeRow;
        if (!held) {
          held = true;
          await new Promise<void>((resolve) => {
            answerFirst = resolve;
          });
        }
        served.free = [...served.free, sent];
        return ok(null);
      }
      if (call.table === 'free_sessions') return ok(served.free);
      return ok([]);
    });
    served.free = [];
    const { user, play, pause, seconds } = await openPage();

    await play();
    seconds(40);
    await pause();
    await waitFor(() => expect(logged()).toHaveLength(1));

    await user.click(step('Faster by 5 BPM'));
    await play();
    seconds(80);
    await pause();
    await waitFor(() => expect(logged()).toHaveLength(2));
    await act(async () => answerFirst());

    await waitFor(() => expect(today()).toHaveTextContent('Today: 2 min of free practice'));
    await settle();
    expect(logged()).toHaveLength(2);
    expect(logged().map((row) => [row.duration_seconds, row.bpm])).toEqual([
      [40, 120],
      [80, 125],
    ]);
    expect(new Set(logged().map((row) => row.id)).size).toBe(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('what a screen reader is told', () => {
  it('the same tempo said twice is still a change, so it is read again', async () => {
    const { user } = await openPage();
    const region = () => screen.getByTestId('tempo-announcement');
    expect(region()).toHaveAttribute('role', 'status');

    await user.keyboard('{ArrowUp}');
    const first = region().textContent;
    expect(first).toContain('125 BPM');
    // Back by the button, which says nothing, then the key again: the same words.
    await user.click(step('Slower by 5 BPM'));
    await user.keyboard('{ArrowUp}');

    expect(region()).toHaveTextContent('125 BPM');
    expect(region().textContent).not.toBe(first);
  });

  it('the pause nobody pressed is said in a region that was there, empty, from the start', async () => {
    fakeIdleTimers();
    const { play, answer } = await openPage();
    const region = idleLine();
    expect(region).toHaveAttribute('role', 'status');
    expect(region).toBeEmptyDOMElement();

    await play();
    act(() => vi.advanceTimersByTime(60 * 60_000));
    answer(false);

    // The same element, now with its words: a change a screen reader reads.
    expect(idleLine()).toBe(region);
    expect(region).toHaveTextContent(IDLE_PAUSED_COPY);
  });
});

describe('time that isn’t counted is said (QA issue 6): the volume at 0 while the click runs', () => {
  it('says so in the room today’s line has, and gives the room back when the volume is raised', async () => {
    serve({ free: [freeRow({ started_at: new Date(T0 - 3_600_000).toISOString() })] });
    const { play, seconds } = await openPage();
    await waitFor(() => expect(today()).toHaveTextContent(todayLine(600)!));
    expect(uncounted()).toBeEmptyDOMElement();
    await play();
    seconds(20);
    expect(uncounted()).toBeEmptyDOMElement();

    setVolume(0);

    expect(uncounted()).toHaveTextContent(SILENT_UNCOUNTED_COPY);
    // One line in that row, not two: today's gives way for as long as this is said.
    expect(today()).not.toBeVisible();
    expect(uncounted().parentElement).toBe(today().parentElement);

    setVolume(40);
    expect(uncounted()).toBeEmptyDOMElement();
    expect(today()).toBeVisible();
    expect(today()).toHaveTextContent(todayLine(600)!);
  });

  it('is fixed copy that says why nothing is counted', () => {
    expect(SILENT_UNCOUNTED_COPY).toBe("Volume is at 0, so this time isn't counted.");
  });

  it('a screen reader hears it once: in a status region there from the start, the same element, its words unchanged while it stands', async () => {
    const { user, play, seconds } = await openPage();
    const region = uncounted();
    expect(region).toHaveAttribute('role', 'status');
    expect(region).toBeEmptyDOMElement();
    await play();
    setVolume(0);
    expect(uncounted()).toBe(region);
    expect(region).toHaveTextContent(SILENT_UNCOUNTED_COPY);

    // Whatever else changes while it stands, a live region whose text is the same says nothing more.
    const changes: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) changes.push(record.type);
    });
    observer.observe(region, { childList: true, characterData: true, subtree: true });
    seconds(30);
    await user.click(step('Faster by 5 BPM'));
    await user.click(meterRadio('3/4'));
    seconds(30);
    await settle();
    observer.disconnect();

    expect(changes).toEqual([]);
    expect(region).toHaveTextContent(SILENT_UNCOUNTED_COPY);
  });

  it('says nothing while nothing runs, whatever the volume: paused time was never going to count', async () => {
    serve({ settings: { ...settingsRow, metronome_volume: 0 } });
    const { play, pause, seconds } = await openPage();
    expect(volumeSlider()).toHaveValue('0');
    expect(uncounted()).toBeEmptyDOMElement();

    await play();
    expect(uncounted()).toHaveTextContent(SILENT_UNCOUNTED_COPY);
    seconds(60);
    await pause();

    expect(uncounted()).toBeEmptyDOMElement();
    await settle();
    expect(logged()).toEqual([]);
  });

  it('agrees with what is counted: said exactly while the click’s time is left out', async () => {
    const { play, pause, seconds } = await openPage();
    await play();
    seconds(20);
    setVolume(0);
    expect(uncounted()).toHaveTextContent(SILENT_UNCOUNTED_COPY);
    seconds(600);
    // The quietest step above 0 is sound: it counts, and the line goes.
    setVolume(5);
    expect(uncounted()).toBeEmptyDOMElement();
    seconds(15);
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 35 });
  });

  it('a failed player says its failure, not this', async () => {
    const { engine, play } = await openPage();
    await play();
    setVolume(0);
    act(() => engine.fire('error', { error: new Error('synth') }));

    expect(uncounted()).toBeEmptyDOMElement();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });
});

describe('every line has its row from the first render (QA issues 2 and 4)', () => {
  it('today’s line, the idle line and the session’s notice are three rows of one block, there while empty', async () => {
    await openPage();
    const rows = screen.getByTestId('free-status');
    const [todayRow, idleRow, noticeRow] = Array.from(rows.children);

    expect(todayRow).toContainElement(today());
    expect(todayRow).toContainElement(uncounted());
    expect(idleRow).toBe(idleLine());
    expect(idleRow).toBeEmptyDOMElement();
    expect(noticeRow).toBeEmptyDOMElement();
    expect(today()).toHaveTextContent('');
  });

  it('a line that arrives fills the row that was there: the same elements, in the same order', async () => {
    const { play, pause, seconds } = await openPage();
    const rows = screen.getByTestId('free-status');
    const before = Array.from(rows.children);
    const todayBefore = today();

    act(() => onlineManager.setOnline(false));
    await play();
    seconds(45);
    await pause();

    const waiting = await screen.findByTestId('session-waiting');
    expect(Array.from(rows.children)).toEqual(before);
    expect(before[2]).toContainElement(waiting);
    expect(today()).toBe(todayBefore);
  });

  it('the rows come before the controls, so nothing they hold is under Play', async () => {
    await openPage();
    const rows = screen.getByTestId('free-status');
    const follows = (node: Element) =>
      Boolean(rows.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING);

    expect(follows(playButton())).toBe(true);
    expect(follows(bpm())).toBe(true);
    expect(follows(volumeSlider())).toBe(true);
    // "Metronome sounds" is the page's last control: opened, it grows past the page's foot.
    const sounds = screen.getByText('Metronome sounds');
    expect(
      Boolean(volumeSlider().compareDocumentPosition(sounds) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
  });
});

// 23 Test, round 2: the fix round's guard, its line and its rows, from the other side.
describe('with the sound gone while the player says it plays (23 Test round 2)', () => {
  /** The clock alone moves and the synth reports nothing: the same as a sleep, with the machine awake. */
  const unheard = asleep;

  it('Play and Pause ten times, four seconds each, with nothing ever reported: no session, and today’s line claims nothing', async () => {
    const { user, answer, leave } = await openPage();
    for (let go = 0; go < 10; go++) {
      await user.click(playButton());
      answer(true);
      unheard(4);
      await user.click(playButton());
      answer(false);
      unheard(3);
    }
    await settle();

    expect(logged()).toEqual([]);
    expect(today()).toHaveTextContent('');
    leave();
    await settle();
    expect(logged()).toEqual([]);
  });

  it('the tempo tapped for a minute with the sound gone since the sleep: every tap sets the tempo, and none of them is practice', async () => {
    const { play, pause, seconds } = await openPage();
    await play();
    seconds(40);
    // Asleep, then awake with the sound taken; the drummer taps along to find out why it is quiet.
    unheard(30 * 60);
    const tempos = new Set<string>();
    // The simulated clock sets the tap cadence. Avoid 70 real pointer delays on Windows.
    const tapButton = step('Tap tempo');
    for (let tap = 0; tap < 70; tap++) {
      fireEvent.click(tapButton);
      tempos.add(bpm().textContent ?? '');
      unheard(tap % 2 === 0 ? 0.4 : 0.6);
    }
    // The taps really moved the tempo: each change is a new stretch the tracker hears of.
    expect(tempos.size).toBeGreaterThan(2);
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 40, bpm: 120 });
    // 70 real presses take most of the default 5 s on an idle machine.
  }, 20_000);

  it('the tempo stepped, the meter changed and the volume turned down and up, each a few seconds apart, with nothing reported: none of it is counted', async () => {
    const { user, play, pause, seconds } = await openPage();
    await play();
    seconds(40);
    unheard(30 * 60);
    for (let round = 0; round < 5; round++) {
      await user.click(step('Faster by 1 BPM'));
      unheard(3);
      await user.click(meterRadio(round % 2 === 0 ? '3/4' : '4/4'));
      unheard(3);
      setVolume(0);
      unheard(1);
      setVolume(60);
      unheard(3);
    }
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({
      duration_seconds: 40,
      bpm: 120,
      beats_per_bar: 4,
      beat_unit: 4,
    });
  });

  it('heard again after all that, the session carries on from there: one row, of what was heard', async () => {
    const { user, play, pause, seconds } = await openPage();
    await play();
    seconds(40);
    unheard(30 * 60);
    await user.click(step('Faster by 5 BPM'));
    unheard(4);
    // The sound is back at 125, four seconds after the press: inside the tolerance, so the
    // stretch counts from the press now that it has been heard.
    seconds(50);
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 94, bpm: 125 });
  });
});

describe('the silent line, attacked (23 Test round 2)', () => {
  it('is said anew each time the click runs at 0, and never while it is heard: down, up and down again are two sayings', async () => {
    const { play, seconds } = await openPage();
    const observer = new MutationObserver(() => undefined);
    observer.observe(uncounted(), { childList: true, characterData: true, subtree: true });
    /** Whether the region's words changed since the last look: what a screen reader would read. */
    const changed = () => observer.takeRecords().length > 0;
    await play();
    seconds(10);
    expect(changed()).toBe(false);

    setVolume(0);
    expect([changed(), uncounted().textContent]).toEqual([true, SILENT_UNCOUNTED_COPY]);
    seconds(10);
    expect(changed()).toBe(false);
    setVolume(35);
    expect([changed(), uncounted().textContent]).toEqual([true, '']);
    seconds(10);
    setVolume(0);
    expect([changed(), uncounted().textContent]).toEqual([true, SILENT_UNCOUNTED_COPY]);
    // Standing at 0, or set to 0 again, changes nothing: it is not read a second time.
    seconds(10);
    setVolume(0);
    expect(changed()).toBe(false);
    observer.disconnect();
  });

  it('with the volume at 0 before Play, nothing is said until the player says it plays, and it is said from then', async () => {
    const { user, answer } = await openPage();
    setVolume(0);
    expect(uncounted()).toBeEmptyDOMElement();

    await user.click(playButton());
    // Asked to play, not playing yet: nothing runs, so there is nothing to say.
    expect(uncounted()).toBeEmptyDOMElement();
    answer(true);

    expect(uncounted()).toHaveTextContent(SILENT_UNCOUNTED_COPY);
  });

  it('paused while silent, the line goes with the click; Play again at 0 says it again', async () => {
    const { play, pause, seconds } = await openPage();
    setVolume(0);
    await play();
    seconds(30);
    await pause();
    expect(uncounted()).toBeEmptyDOMElement();

    await play();
    expect(uncounted()).toHaveTextContent(SILENT_UNCOUNTED_COPY);
    await pause();
    await settle();
    expect(logged()).toEqual([]);
  });

  it('the line and the count agree at every step of a sitting: only the seconds it was not said, with the click running, are logged', async () => {
    const { user, play, pause, seconds } = await openPage();
    let counted = 0;
    /** Ten seconds pass; they count exactly when the click runs and the line is not said. */
    const tenSeconds = (running: boolean) => {
      const lineSaid = uncounted().textContent !== '';
      expect(lineSaid, 'the line is only ever said while the click runs').toBe(lineSaid && running);
      if (running && !lineSaid) counted += 10;
      seconds(10);
    };

    await play();
    tenSeconds(true);
    setVolume(0);
    tenSeconds(true);
    await user.click(step('Faster by 5 BPM'));
    tenSeconds(true);
    setVolume(5);
    tenSeconds(true);
    await user.click(meterRadio('6/8'));
    setVolume(0);
    tenSeconds(true);
    await pause();
    tenSeconds(false);
    setVolume(80);
    tenSeconds(false);
    await play();
    tenSeconds(true);
    setVolume(0);
    tenSeconds(true);
    setVolume(100);
    tenSeconds(true);
    await pause();

    // 10 heard, 20 silent, 10 heard, 10 silent, paused for 20, 10 heard, 10 silent, 10 heard:
    // 40 seconds, under the minimum until the second run, so one row.
    expect(counted).toBe(40);
    await waitFor(() => expect(logged()).toHaveLength(1));
    await settle();
    expect(logged().map((row) => row.duration_seconds)).toEqual([40]);
  });

  describe('left running', () => {
    beforeEach(fakeIdleTimers);

    it('silent for the whole hour it still pauses itself: the silent line gives way to the pause’s, today’s line is back, and nothing is recorded', async () => {
      serve({ free: [freeRow({ started_at: new Date(T0 - 3_600_000).toISOString() })] });
      const { engine, play, answer } = await openPage();
      await waitFor(() => expect(today()).toHaveTextContent(todayLine(600)!));
      setVolume(0);
      await play();
      expect(uncounted()).toHaveTextContent(SILENT_UNCOUNTED_COPY);
      expect(today()).not.toBeVisible();

      minutes(60);
      expect(engine.stop).toHaveBeenCalledTimes(1);
      answer(false);

      expect(idleLine()).toHaveTextContent(IDLE_PAUSED_COPY);
      expect(uncounted()).toBeEmptyDOMElement();
      expect(today()).toBeVisible();
      expect(today()).toHaveTextContent(todayLine(600)!);
      await settle();
      expect(logged()).toEqual([]);
    });

    it('every row full at once: today’s line, the pause nobody pressed and a session kept on this device, each in its own row', async () => {
      const queryClient = testQueryClient();
      queryClient.setQueryData(['settings', USER], settingsRow);
      queryClient.setQueryData(sessionKeys.every(USER), [
        { kind: 'free', ...freeRow({ started_at: new Date(T0 - 3_600_000).toISOString() }) },
      ]);
      act(() => onlineManager.setOnline(false));
      const { engine, play, answer } = await openPage({ queryClient });
      const [todayRow, idleRow, noticeRow] = Array.from(screen.getByTestId('free-status').children);

      await play();
      minutes(60);
      expect(engine.stop).toHaveBeenCalledTimes(1);
      answer(false);

      const kept = await screen.findByTestId('session-waiting');
      expect(todayRow).toContainElement(today());
      expect(today()).toHaveTextContent(todayLine(600)!);
      expect(idleRow).toHaveTextContent(IDLE_PAUSED_COPY);
      expect(noticeRow).toContainElement(kept);
      // Three rows, three lines, and no line in another's row.
      expect(todayRow).not.toHaveTextContent(IDLE_PAUSED_COPY);
      expect(idleRow).not.toContainElement(kept);
      expect(Array.from(screen.getByTestId('free-status').children).slice(0, 3)).toEqual([
        todayRow,
        idleRow,
        noticeRow,
      ]);
      act(() => onlineManager.setOnline(true));
    });
  });
});

describe('the page’s heading (23 Test round 2)', () => {
  it('is a level-one heading for a screen reader whatever the window: left out of the drawing only by a class', async () => {
    await openPage();
    const heading = screen.getByRole('heading', { level: 1, name: 'Free practice' });

    // Drawn in a tall window, a pixel in any other: never `hidden`, never out of the tree.
    expect(heading).toHaveClass('sr-only', 'tall:not-sr-only');
    expect(heading).not.toHaveAttribute('hidden');
    expect(heading).not.toHaveAttribute('aria-hidden');
    expect(heading.closest('[inert], [aria-hidden="true"], [hidden]')).toBeNull();
  });
});

describe('named practice interleavings', () => {
  function holdPracticeInsert() {
    let answer!: (result: FakeResult) => void;
    const pending = new Promise<FakeResult>((resolve) => {
      answer = resolve;
    });
    const respond = queryResult.getMockImplementation()!;
    queryResult.mockImplementation((call) =>
      call.table === 'free_practices' && opArgs(call, 'insert') ? pending : respond(call),
    );
    return answer;
  }

  it('locks the choice through a name conflict and keeps the whole sounding stretch under the winning id', async () => {
    const practices = [{ id: 'first', name: 'Existing' }];
    serve({ practices });
    const answer = holdPracticeInsert();
    const { user, play, pause, seconds } = await openPage();
    await play();
    seconds(40);
    await user.click(step('New'));
    await user.click(step('Fills'));
    await waitFor(() => expect(step('Save')).toBeDisabled());
    await user.click(step('Routines'));
    expect(screen.queryByRole('region', { name: 'Routine workspace' })).toBeNull();
    expect(step('New')).toHaveAttribute('aria-disabled', 'true');
    for (const name of ['Just practising', 'Existing', 'Cancel', 'Fills']) {
      expect(step(name)).toBeDisabled();
    }
    expect(screen.getByLabelText('Practice name')).toBeDisabled();
    expect(playButton()).toBeEnabled();
    seconds(10);
    practices.push({ id: 'winner', name: 'FILLS' });
    answer({ data: null, error: { code: '23505', message: 'duplicate' } });
    await waitFor(() => expect(step('FILLS')).toHaveAttribute('aria-pressed', 'true'));
    seconds(15);
    await pause();
    await waitFor(() => expect(logged()).toHaveLength(1));
    await settle();
    expect(logged()).toEqual([
      expect.objectContaining({ practice_id: 'winner', duration_seconds: 65 }),
    ]);
  });

  it('keeps a silent switch out of both names and stops credit at the idle guard', async () => {
    fakeIdleTimers();
    serve({
      practices: [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
    });
    const { user, play, answer } = await openPage();
    await user.click(step('A'));
    await play();
    minutes(1);
    setVolume(0);
    await user.click(step('B'));
    minutes(3);
    setVolume(80);
    minutes(61);
    answer(false);
    await waitFor(() => expect(logged()).toHaveLength(2));
    await settle();
    // The last press was B. Three silent minutes leave 57 before the idle stop.
    expect(logged().map((row) => row.practice_id)).toEqual(['a', 'b']);
    expect(logged()[0]?.duration_seconds).toBeCloseTo(60, -1);
    expect(logged()[1]?.duration_seconds).toBeCloseTo(57 * 60, -1);
  });

  it('returns focus to New after a delayed save and refuses a press until then', async () => {
    const answer = holdPracticeInsert();
    const { user } = await openPage();
    await user.click(step('New'));
    await user.click(step('Fills'));
    try {
      await waitFor(() => expect(step('Cancel')).toBeDisabled());
      fireEvent.click(step('New'));
      await settle();
      expect(step('Cancel')).toBeDisabled();
    } finally {
      answer(ok({ id: 'created', name: 'Fills' }));
    }
    await waitFor(() => expect(step('New')).toHaveFocus());
  });
  it('keeps editing locked across navigation while an earlier save is pending', async () => {
    const answer = holdPracticeInsert();
    const { user, leave, queryClient } = await openPage();
    await user.click(step('New'));
    await user.click(step('Fills'));
    await waitFor(() => expect(step('Cancel')).toBeDisabled());
    leave();
    engines.length = 0;
    try {
      await openPage({ queryClient });
      expect(step('New')).toHaveAttribute('aria-disabled', 'true');
      expect(playButton()).toBeEnabled();
    } finally {
      answer(ok({ id: 'created', name: 'Fills' }));
      queryClient.unmount();
    }
    await waitFor(() => expect(step('New')).toHaveAttribute('aria-disabled', 'false'));
  });

  it('reports a failed practice save after leaving and returning during the write', async () => {
    const answer = holdPracticeInsert();
    const { user, leave, queryClient } = await openPage();
    await user.click(step('New'));
    await user.click(step('Fills'));
    await waitFor(() => expect(step('Cancel')).toBeDisabled());
    leave();
    engines.length = 0;
    try {
      await openPage({ queryClient });
      expect(step('New')).toHaveAttribute('aria-disabled', 'true');
    } finally {
      answer({ data: null, error: { code: '42501', message: 'private detail' } });
      queryClient.unmount();
    }
    await waitFor(() => expect(step('New')).toHaveAttribute('aria-disabled', 'false'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't save this change. The server refused it.",
    );
    await user.click(step('Dismiss'));
    await settle();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps a running unnamed click when a late list would otherwise select the previous practice', async () => {
    serve({
      free: [
        freeRow({
          practice_id: 'a',
          last_click_bpm: 175,
          last_click_beats_per_bar: 4,
          last_click_beat_unit: 4,
        }),
      ],
    });
    const respond = queryResult.getMockImplementation()!;
    let answer!: (result: FakeResult) => void;
    const pending = new Promise<FakeResult>((resolve) => {
      answer = resolve;
    });
    queryResult.mockImplementation((call) =>
      call.table === 'free_practices' ? pending : respond(call),
    );
    const { play, pause, seconds } = await openPage();
    await waitFor(() => expect(bpm()).toHaveTextContent('104'));
    await play();
    seconds(40);
    answer(ok([{ id: 'a', name: 'Fills' }]));
    await screen.findByRole('button', { name: 'Fills' });
    expect(step('Just practising')).toHaveAttribute('aria-pressed', 'true');
    expect(bpm()).toHaveTextContent('104');
    seconds(20);
    await pause();
    await waitFor(() => expect(logged()).toHaveLength(1));
    await settle();
    expect(logged()[0]).toMatchObject({ bpm: 104, duration_seconds: 60 });
    expect(logged()[0]).not.toHaveProperty('practice_id');
  });

  it('keeps the click writable on the old schema and offers names after migration', async () => {
    const respond = queryResult.getMockImplementation()!;
    queryResult.mockImplementation(async (call) => {
      if (call.table === 'free_practices')
        return { data: null, error: { code: 'PGRST205', message: 'missing' } };
      if (call.table === 'free_sessions' && String(opArgs(call, 'select')).includes('practice_id'))
        return { data: null, error: { code: '42703', message: 'missing' } };
      return respond(call);
    });
    const { queryClient, play, pause, seconds } = await openPage();
    await waitFor(() => expect(queryClient.getQueryData(practiceKeys.list(USER))).toBeNull());
    expect(screen.queryByRole('button', { name: 'New' })).toBeNull();
    await play();
    seconds(35);
    await pause();
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(Object.keys(logged()[0]!).sort()).toEqual([
      'beat_unit',
      'beats_per_bar',
      'bpm',
      'duration_seconds',
      'id',
      'started_at',
      'user_id',
    ]);
    queryResult.mockImplementation(respond);
    await queryClient.invalidateQueries({ queryKey: practiceKeys.list(USER) });
    expect(await screen.findByRole('button', { name: 'New' })).toHaveAttribute(
      'aria-disabled',
      'false',
    );
  });
});

describe('returning from a practice review', () => {
  it.each([
    { link: /Fills.*Click.*3\/4/, tempo: 88, backing: '' },
    { link: /Fills.*Jazz swing/, tempo: 142, backing: 'swing' },
  ])(
    'reopens the chosen setup paused from $link despite a newer 4/4 click',
    async ({ link, tempo, backing }) => {
      const practices = [{ id: 'a', name: 'Fills' }];
      const free = [
        freeRow({ id: '1', practice_id: 'a', beats_per_bar: 3, beat_unit: 4, bpm: 88 }),
        freeRow({
          id: '2',
          practice_id: 'a',
          beats_per_bar: 4,
          beat_unit: 4,
          groove: 'swing',
          bpm: 142,
        }),
        freeRow({
          id: '3',
          practice_id: 'a',
          beats_per_bar: 4,
          beat_unit: 4,
          bpm: 115,
          started_at: new Date(T0).toISOString(),
        }),
      ];
      serve({ practices, free });
      const sessions = free.map((row) => ({ ...row, kind: 'free' as const }));
      renderRoutes(
        <>
          <Route
            path="/"
            element={
              <PracticeReview
                userId={USER}
                data={{ sessions, loops: [] }}
                names={practices}
                range="week"
                now={new Date(T0)}
                incomplete={false}
              />
            }
          />
          <Route path="/practice" element={<FreePracticePage />} />
        </>,
      );
      const user = userEvent.setup();
      await user.click(screen.getByRole('link', { name: link }));
      await waitFor(() => expect(engines[0]?.loadScore).toHaveBeenCalled());
      const engine = engines[0]!;
      act(() => engine.finishLoading(loadedScore));
      await waitFor(() => expect(step('Fills')).toHaveAttribute('aria-pressed', 'true'));
      await waitFor(() => expect(playButton()).toBeEnabled());
      expect(bpm()).toHaveTextContent(String(tempo));
      expect(screen.getByRole('combobox', { name: 'Backing' })).toHaveValue(backing);
      if (!backing) expect(meterRadio('3/4')).toBeChecked();
      await settle();
      expect(engine.play).not.toHaveBeenCalled();
      expect(logged()).toEqual([]);
    },
  );
});

describe('Working on', () => {
  it.each([false, true])(
    'uses one timestamp tie-break for name and setting (reversed: %s)',
    async (reversed) => {
      const free = [
        freeRow({ id: 'a', practice_id: 'name', bpm: 100 }),
        freeRow({ id: 'z', practice_id: null, bpm: 140 }),
      ];
      serve({ practices: [{ id: 'name', name: 'Fills' }], free: reversed ? free.reverse() : free });
      await openPage();
      await screen.findByRole('button', { name: 'Fills' });
      expect(step('Just practising')).toHaveAttribute('aria-pressed', 'true');
      expect(bpm()).toHaveTextContent('140');
    },
  );
  it.each([false, true])(
    'focuses New and Rename without forcing a keyboard, fine pointer %s',
    async (fine) => {
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: fine && query === '(pointer: fine)',
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }));
      serve({ practices: [{ id: 'a', name: 'Fills' }] });
      const { user } = await openPage();
      await user.click(step('New'));
      expect(
        screen.getByRole(fine ? 'textbox' : 'form', {
          name: fine ? 'Practice name' : 'New practice',
        }),
      ).toHaveFocus();
      await user.click(step('Cancel'));
      await user.click(step('Fills'));
      await user.click(step('More actions for Fills'));
      await user.click(screen.getByRole('menuitem', { name: 'Rename' }));
      expect(
        screen.getByRole(fine ? 'textbox' : 'form', {
          name: fine ? 'Practice name' : 'Rename practice',
        }),
      ).toHaveFocus();
    },
  );
  it('returns focus to New after offline cancellation and refuses offline activation', async () => {
    const { user } = await openPage();
    await user.click(step('New'));
    act(() => onlineManager.setOnline(false));
    await user.click(step('Cancel'));
    expect(step('New')).toHaveFocus();
    fireEvent.click(step('New'));
    await settle();
    expect(screen.queryByRole('form')).toBeNull();
  });

  it('reopens on the latest unnamed offline practice instead of an older name', async () => {
    const queryClient = testQueryClient();
    queryClient.setQueryData(['settings', USER], settingsRow);
    queryClient.setQueryData(sessionKeys.every(USER), [
      { ...freeRow({ practice_id: 'a' }), kind: 'free' },
    ]);
    queryClient.setQueryData(practiceKeys.list(USER), [{ id: 'a', name: 'Fills' }]);
    act(() => onlineManager.setOnline(false));
    const { user, play, seconds, pause, leave } = await openPage({ queryClient });
    await user.click(step('Just practising'));
    await typeBpm(user, '115');
    await play();
    seconds(45);
    await pause();
    await screen.findByTestId('session-waiting');
    leave();
    engines.length = 0;
    try {
      await openPage({ queryClient });
      await waitFor(() => expect(step('Just practising')).toHaveAttribute('aria-pressed', 'true'));
      expect(bpm()).toHaveTextContent('115');
    } finally {
      act(() => onlineManager.setOnline(true));
      await waitFor(() => expect(logged()).toHaveLength(1));
      queryClient.unmount();
    }
  });

  it('names the open session through a muted gap without counting silence', async () => {
    const { user, play, seconds, pause } = await openPage();
    await play();
    seconds(20);
    setVolume(0);
    await user.click(step('New'));
    await user.click(step('Fills'));
    await waitFor(() => expect(step('Fills')).toHaveAttribute('aria-pressed', 'true'));
    seconds(40);
    setVolume(80);
    seconds(25);
    await pause();
    await waitFor(() => expect(logged()).toHaveLength(1));
    await settle();
    expect(logged()).toEqual([
      expect.objectContaining({ practice_id: expect.any(String), duration_seconds: 45 }),
    ]);
  });

  it('keeps the end of a named session on this device and replays it after a remote delete', async () => {
    const queryClient = testQueryClient();
    const practice = {
      id: 'a',
      name: 'Fills',
      created_at: new Date(T0).toISOString(),
      last_practiced_at: null,
    };
    queryClient.setQueryData(['settings', USER], settingsRow);
    queryClient.setQueryData(sessionKeys.every(USER), []);
    queryClient.setQueryData(practiceKeys.list(USER), [practice]);
    act(() => onlineManager.setOnline(false));
    const { user, play, pause, seconds } = await openPage({ queryClient });
    expect(step('New')).toHaveAttribute('aria-disabled', 'true');
    await user.click(step('Fills'));
    await typeBpm(user, '100');
    await play();
    seconds(480);
    await typeBpm(user, '130');
    seconds(60);
    await pause();
    await screen.findByText(/Ended at 130 BPM/);
    await typeBpm(user, '140');
    await user.click(step('Just practising'));
    await user.click(step('Fills'));
    expect(bpm()).toHaveTextContent('130');
    expect(logged()).toEqual([]);
    queryResult.mockImplementation(async (call) => {
      if (call.table === 'user_settings') return ok(settingsRow);
      const sent = opArgs(call, 'upsert')?.[0] as FreeRow | undefined;
      if (!sent) return ok([]);
      return sent.practice_id
        ? { data: null, error: { code: '23503', message: 'gone' } }
        : ok(null);
    });
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(logged()).toHaveLength(2));
    expect(logged()[1]).toEqual({ ...logged()[0], practice_id: null });
    await waitFor(() => expect(screen.queryByTestId('session-waiting')).not.toBeInTheDocument());
  });
  it('keeps a short try out of history and offers all thirty names including a long name', async () => {
    const long = 'a'.repeat(60);
    serve({
      practices: Array.from({ length: 30 }, (_, i) => ({
        id: String(i),
        name: i === 29 ? long : 'Practice ' + i,
      })),
    });
    const { user, play, pause, seconds } = await openPage();
    await user.click(step('All'));
    await user.click(step(long));
    await play();
    seconds(15);
    await pause();
    await user.click(step('Just practising'));
    await settle();
    expect(logged()).toHaveLength(0);
    expect(screen.queryByText(/Last time:/)).toBeNull();
  });

  it('names an open session and records only the last audible click alongside the most played click', async () => {
    const { user, play, pause, seconds } = await openPage();
    await typeBpm(user, '100');
    await play();
    seconds(480);
    await user.click(step('New'));
    await user.click(step('Double strokes'));
    await waitFor(() => expect(step('Double strokes')).toHaveAttribute('aria-pressed', 'true'));
    await typeBpm(user, '130');
    seconds(60);
    await pause();
    await typeBpm(user, '140');
    await waitFor(() =>
      expect(logged()).toEqual([
        expect.objectContaining({
          practice_id: expect.any(String),
          bpm: 100,
          last_click_bpm: 130,
          duration_seconds: 540,
        }),
      ]),
    );
    expect(bpm()).toHaveTextContent('140');
    await user.click(step('History'));
    expect(screen.getByText('9 min · 100 BPM · ended at 130 BPM')).toBeVisible();
  });
  it('switches named sessions without stopping, never remembers an unplayed dial', async () => {
    const a = freeRow({
      practice_id: 'a',
      last_click_bpm: 130,
      last_click_beats_per_bar: 4,
      last_click_beat_unit: 4,
    });
    serve({
      practices: [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
      free: [
        a,
        freeRow({
          id: 'second',
          practice_id: 'b',
          started_at: new Date(T0 - 86400000 * 2).toISOString(),
          bpm: 93,
        }),
      ],
    });
    const { user, play, pause, seconds } = await openPage();
    await waitFor(() => expect(bpm()).toHaveTextContent('130'));
    await play();
    seconds(45);
    await user.click(step('B'));
    expect(bpm()).toHaveTextContent('93');
    expect(playButton()).toHaveAccessibleName('Pause');
    seconds(35);
    await pause();
    await waitFor(() => expect(logged().map((s) => s.practice_id)).toEqual(['a', 'b']));
    await typeBpm(user, '140');
    await user.click(step('A'));
    await user.click(step('B'));
    expect(bpm()).toHaveTextContent('93');
  });
});

describe('switching backing without replacing the player', () => {
  const backing = () => screen.getByRole('combobox', { name: 'Backing' });
  const practice = { id: 'one', name: 'Warm-up' };
  it('selects the predominant backing and its own tempo, with one clock through changes', async () => {
    serve({
      practices: [practice],
      free: [
        freeRow({ practice_id: 'one', groove: 'funk', bpm: 90, beats_per_bar: 4, beat_unit: 4 }),
      ],
    });
    const { user, play, pause, seconds, engine } = await openPage();
    await waitFor(() => expect(backing()).toHaveValue('funk'));
    expect(bpm()).toHaveTextContent('90');
    expect(engine.setSpeed).toHaveBeenLastCalledWith(0.9375);
    await play();
    seconds(20);
    await user.click(step('Faster by 5 BPM'));
    seconds(20);
    await user.selectOptions(backing(), 'swing');
    expect(bpm()).toHaveTextContent('140');
    await user.click(step('Faster by 5 BPM'));
    await user.click(step('Faster by 5 BPM'));
    seconds(30);
    await pause();
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({
      practice_id: 'one',
      groove: 'funk',
      bpm: 95,
      duration_seconds: 70,
      last_click_bpm: null,
    });
    expect(engine.play).toHaveBeenCalledTimes(1);
    expect(engine.loadScore).toHaveBeenCalledTimes(1);
  });

  it('uses a review link once, so going back to the page picks up the latest practice', async () => {
    const now = Date.now();
    serve({
      practices: [practice, { id: 'two', name: 'Flams' }],
      free: [
        freeRow({ practice_id: 'one', bpm: 90, started_at: new Date(now - 60_000).toISOString() }),
        freeRow({
          id: 'newer',
          practice_id: 'two',
          bpm: 105,
          started_at: new Date(now).toISOString(),
        }),
      ],
    });
    renderRoutes(
      <>
        <Route path="/practice" element={<FreePracticePage />} />
        <Route path="/" element={<p>Elsewhere</p>} />
      </>,
      { before: ['/'], path: { pathname: '/practice', state: { reviewPractice: 'one' } } },
    );
    await waitFor(() => expect(bpm()).toHaveTextContent('90'));
    historyBack();
    await screen.findByText('Elsewhere');
    historyForward();
    await waitFor(() => expect(bpm()).toHaveTextContent('105'));
  });

  it('preserves a current click when returning from a band before the session ends', async () => {
    serve({ practices: [practice], free: [freeRow({ practice_id: 'one', bpm: 90 })] });
    const { user, play, pause, seconds } = await openPage();
    await waitFor(() => expect(bpm()).toHaveTextContent('90'));
    await user.click(step('Faster by 5 BPM'));
    await play();
    seconds(12);
    await user.selectOptions(backing(), 'blues');
    expect(bpm()).toHaveTextContent('180');
    expect(meterRadio('12/8')).toBeDisabled();
    seconds(25);
    await user.selectOptions(backing(), '');
    expect(meterRadio('6/8')).toBeChecked();
    expect(bpm()).toHaveTextContent('95');
    seconds(5);
    await pause();
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({
      groove: 'blues',
      bpm: 180,
      beats_per_bar: 12,
      beat_unit: 8,
      last_click_bpm: 95,
      duration_seconds: 42,
    });
  });

  it.each(['reselect', 'name'])(
    'keeps the open click when I %s an unnamed backing',
    async (action) => {
      const { user, play, seconds, pause } = await openPage();
      await user.click(step('Slower by 5 BPM'));
      await user.click(meterRadio('3/4'));
      await play();
      seconds(10);
      await user.selectOptions(backing(), 'funk');
      seconds(15);
      if (action === 'name') {
        await user.click(step('New'));
        await user.click(step('Fills'));
        await waitFor(() => expect(step('Fills')).toHaveAttribute('aria-pressed', 'true'));
      } else {
        await user.click(step('Just practising'));
      }
      seconds(10);
      await user.selectOptions(backing(), '');
      expect(bpm()).toHaveTextContent('115');
      expect(meterRadio('3/4')).toBeChecked();
      seconds(5);
      await pause();
      await waitFor(() => expect(logged()).toHaveLength(1));
      expect(logged()[0]).toMatchObject({ groove: 'funk', duration_seconds: 40 });
      if (action === 'name') expect(logged()[0]).toMatchObject({ last_click_bpm: 115 });
    },
  );

  it('disables exactly the steps that cannot change a backing tempo', async () => {
    const { user } = await openPage();
    await user.selectOptions(backing(), 'blues');
    for (let i = 0; i < 27; i++) await user.click(step('Slower by 5 BPM'));
    expect(bpm()).toHaveTextContent('45');
    expect(step('Slower by 5 BPM')).toBeDisabled();
    expect(step('Slower by 1 BPM')).toBeDisabled();
    await user.click(step('Faster by 1 BPM'));
    expect(step('Slower by 1 BPM')).toBeEnabled();
  });

  it('keeps the guide muted by default and logs nothing from a silent band and click', async () => {
    const { user, play, pause, seconds } = await openPage();
    await user.selectOptions(backing(), 'rock');
    expect(step('Mute drums')).toHaveAttribute('aria-pressed', 'true');
    await user.click(step('Mute all'));
    setVolume(0);
    await play();
    seconds(65);
    expect(uncounted()).toHaveTextContent('All sound is off');
    await pause();
    await settle();
    expect(logged()).toHaveLength(0);
  });

  it('labels a retired backing and falls back to the last actual click', async () => {
    serve({
      practices: [practice],
      free: [
        freeRow({
          practice_id: 'one',
          groove: 'retired',
          bpm: 88,
          last_click_bpm: 91,
          last_click_beats_per_bar: 3,
          last_click_beat_unit: 4,
        }),
      ],
    });
    await openPage();
    expect(await screen.findByText(/A groove no longer in the app/)).toBeVisible();
    expect(backing()).toHaveValue('');
    expect(bpm()).toHaveTextContent('91');
    expect(meterRadio('3/4')).toBeChecked();
  });

  it('keeps a guide deliberately unmuted during load until another backing is chosen', async () => {
    const { user, engine } = await openPage({ loaded: false });
    await waitFor(() => expect(backing()).toBeEnabled());
    await user.selectOptions(backing(), 'swing');
    await user.click(step('Drums only'));
    expect(step('Mute drums')).toHaveAttribute('aria-pressed', 'false');
    expect(step('Drums only')).toHaveAttribute('aria-pressed', 'true');
    act(() => engine.finishLoading(loadedScore));
    await waitFor(() => expect(playButton()).toBeEnabled());
    expect(step('Mute drums')).toHaveAttribute('aria-pressed', 'false');
    expect(step('Drums only')).toHaveAttribute('aria-pressed', 'true');
    await user.selectOptions(backing(), 'rock');
    expect(step('Mute drums')).toHaveAttribute('aria-pressed', 'true');
    expect(step('Drums only')).toHaveAttribute('aria-pressed', 'false');
  });

  it('uses the current practice history even when two names share a backing', async () => {
    serve({
      practices: [practice, { id: 'two', name: 'Contrasts' }],
      free: [
        freeRow({ practice_id: 'one', groove: 'funk', bpm: 94 }),
        freeRow({
          id: 'second',
          practice_id: 'two',
          groove: 'funk',
          bpm: 101,
          started_at: new Date(T0 - 2 * 86400000).toISOString(),
        }),
        freeRow({
          id: 'third',
          practice_id: 'two',
          bpm: 87,
          started_at: new Date(T0 - 3 * 86400000).toISOString(),
        }),
      ],
    });
    const { user, play, pause, seconds } = await openPage();
    await waitFor(() => expect(backing()).toHaveValue('funk'));
    await play();
    seconds(34);
    await user.click(step('Contrasts'));
    expect(backing()).toHaveValue('funk');
    expect(bpm()).toHaveTextContent('101');
    seconds(33);
    await user.selectOptions(backing(), '');
    expect(bpm()).toHaveTextContent('87');
    seconds(2);
    await pause();
    await waitFor(() => expect(logged()).toHaveLength(2));
    expect(logged()[0]).toMatchObject({
      practice_id: 'one',
      groove: 'funk',
      bpm: 94,
      duration_seconds: 34,
      last_click_bpm: null,
    });
    expect(logged()[1]).toMatchObject({
      practice_id: 'two',
      groove: 'funk',
      bpm: 101,
      duration_seconds: 35,
      last_click_bpm: 87,
    });
  });

  it('keeps named clicks usable across an old-schema read and a refused backing change', async () => {
    serve({ practices: [practice], free: [freeRow({ practice_id: 'one', bpm: 105 })] });
    const respond = queryResult.getMockImplementation()!;
    queryResult.mockImplementation(async (call) => {
      if (call.table === 'free_sessions' && String(opArgs(call, 'select')).includes('groove'))
        return { data: null, error: { code: 'PGRST204', message: 'missing' } };
      return respond(call);
    });
    const { queryClient, play, seconds, pause } = await openPage();
    await waitFor(() => expect(bpm()).toHaveTextContent('105'));
    expect(backing()).toBeDisabled();
    fireEvent.change(backing(), { target: { value: 'swing' } });
    await play();
    seconds(40);
    await pause();
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ practice_id: 'one', bpm: 105, last_click_bpm: 105 });
    expect(logged()[0]).not.toHaveProperty('groove');
    queryResult.mockImplementation(respond);
    await queryClient.invalidateQueries({ queryKey: sessionKeys.every(USER) });
    await waitFor(() => expect(backing()).toBeEnabled());
    expect(backing()).toHaveValue('');
  });

  it('ends a band-only run at its idle deadline even after switching to a muted mix', async () => {
    fakeIdleTimers();
    const { user, play, answer, engine } = await openPage();
    await user.selectOptions(backing(), 'swing');
    fireEvent.keyDown(document.body, { key: 'm' });
    await play();
    minutes(1);
    await user.click(step('Mute all'));
    expect(uncounted()).toHaveTextContent('All sound is off');
    minutes(60);
    expect(engine.stop).toHaveBeenCalledTimes(1);
    answer(false);
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ groove: 'swing', duration_seconds: 60, bpm: 140 });
  });
});

describe('Timed routines', () => {
  const show = (name: string) => fireEvent.click(step(name));
  function startRiff() {
    show('Routines');
    show('Try it: One riff, three feels');
  }
  function addFive() {
    show('Routines');
    show('Add current');
    fireEvent.click(screen.getByText('5 min'));
  }

  it.each([
    { suggestedBpm: null, expected: 125 },
    { suggestedBpm: 95, expected: 95 },
  ])(
    'returns to an unnamed click before the outbox loads with suggestion $suggestedBpm',
    async ({ suggestedBpm, expected }) => {
      const visit: RoutineVisit = {
        steps: [
          {
            id: 'return',
            label: 'Just practising',
            practiceId: null,
            grooveKey: null,
            meter: { beatsPerBar: 4, beatUnit: 4 },
            suggestedBpm,
            minutes: null,
            cue: '',
          },
        ],
        id: 'run',
        entry: 'here',
        panel: false,
        returned: false,
        fromLibrary: true,
        index: 0,
        pending: [{ ...freeRow({ bpm: 125, practice_id: null }), kind: 'free' }],
      };
      renderRoutes(
        <Route
          path="/practice"
          element={
            <VisitContext value={visiting(visit)}>
              <FreePracticePage />
            </VisitContext>
          }
        />,
        { path: '/practice' },
      );
      const current = await screen.findByRole('region', { name: 'Current step' });
      expect(bpm()).toHaveTextContent(String(expected));
      expect(current).toHaveTextContent('4/4');
    },
  );

  it('keeps Pause available while browsing and returns the keys to the player only on Close', async () => {
    const { engine, user, play, seconds, answer } = await openPage();
    await play();
    seconds(31);
    await user.click(step('Routines'));
    const heading = screen.getByRole('heading', { name: 'Routines', level: 1 });
    expect(heading).toHaveFocus();
    expect(bpm()).not.toBeVisible();
    await user.keyboard('{ArrowUp} ?');
    expect(engine.stop).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(step('Pause'));
    expect(engine.stop).toHaveBeenCalledOnce();
    answer(false);
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 31, bpm: 120 });
    expect(screen.queryByRole('button', { name: /^(Play|Pause)$/ })).toBeNull();
    await user.keyboard(' {ArrowDown}{ArrowDown}');
    await settle();
    expect(engine.play).toHaveBeenCalledOnce();
    await user.click(step('Close'));
    expect(step('Routines')).toHaveFocus();
    expect(bpm()).toHaveTextContent('120');
    await user.keyboard('{ArrowUp}');
    expect(bpm()).toHaveTextContent('125');
    expect(logged()).toHaveLength(1);
  });

  it('waits for the next account settings before opening a new player', async () => {
    const Wrapper = wrapperFor(testQueryClient());
    const page = (id: string) => (
      <Wrapper>
        <MemoryRouter>
          <AuthContext value={signedInAs(id)}>
            <FreePracticePage />
          </AuthContext>
        </MemoryRouter>
      </Wrapper>
    );
    const { rerender } = render(page(USER));
    await waitFor(() => expect(engines[0]?.loadScore).toHaveBeenCalled());
    addFive();
    served.settings = ok({ ...settingsRow, metronome_volume: 0.37 });
    rerender(page('user-2'));
    expect(screen.getByText(/Loading the metronome/)).toBeVisible();
    await waitFor(() => expect(engines[1]?.loadScore).toHaveBeenCalled());
    act(() => engines[1]!.finishLoading(loadedScore));
    expect(volumeSlider()).toHaveValue('37');
    show('Routines');
    expect(step('Start')).toBeDisabled();
  });

  it('keeps disabled click suggestions available across Close and End on a backing', async () => {
    const { user } = await openPage();
    addFive();
    show('Close');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Backing' }), 'rock');
    show('Routines');
    show('Add current');
    const checkbox = () => screen.getByRole('checkbox', { name: 'Suggest 120 BPM if new' });
    fireEvent.click(checkbox());
    show('Close');
    show('Routines');
    expect(checkbox()).not.toBeChecked();
    show('Start');
    show('Next');
    show('End');
    show('Routines');
    expect(checkbox()).not.toBeChecked();
    fireEvent.click(checkbox());
    expect(checkbox()).toBeChecked();
  });

  it('blocks playback when a prepared step is removed remotely', async () => {
    serve({ practices: [{ id: 'a', name: 'Doubles' }] });
    const { play, queryClient, seconds, answer, engine } = await openPage();
    show('Doubles');
    addFive();
    show('Start');
    await play();
    seconds(35);
    serve();
    queryClient.setQueryData(practiceKeys.list(USER), []);
    await screen.findByText('This practice is unavailable.');
    expect(playButton()).toBeDisabled();
    expect(screen.queryByRole('timer')).toBeNull();
    answer(true);
    fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
    await settle();
    expect(engine.play).toHaveBeenCalledTimes(1);
    expect(logged()).toEqual([expect.objectContaining({ practice_id: 'a', duration_seconds: 35 })]);
    show('Use unnamed');
    expect(playButton()).toBeEnabled();
    expect(screen.getByRole('timer')).toHaveTextContent('5:00');
  });

  /** Holds the first read of the named history. The rest of the page loads as usual. */
  function holdHistory() {
    const answered = queryResult.getMockImplementation()!;
    let release: (answer: FakeResult) => void = () => {};
    const held = new Promise<FakeResult>((resolve) => (release = resolve));
    queryResult.mockImplementation((call: QueryCall) =>
      call.table === 'free_sessions' && !opArgs(call, 'upsert') ? held : answered(call),
    );
    return release;
  }
  const doublesAt91 = freeRow({ practice_id: 'a', bpm: 91, beats_per_bar: 4, beat_unit: 4 });

  it('waits for the named history with Play off, then opens at the last click without moving focus', async () => {
    serve({ practices: [{ id: 'a', name: 'Doubles' }] });
    const release = holdHistory();
    const { engine, play } = await openPage();
    await screen.findByRole('button', { name: 'Doubles' });
    show('Doubles');
    addFive();
    show('Duplicate');
    show('Start');
    expect(screen.getByText('Finding your last tempo…')).toBeVisible();
    expect(playButton()).toBeDisabled();
    fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
    await settle();
    expect(engine.play).not.toHaveBeenCalled();
    step('End').focus();
    release(ok([doublesAt91]));
    await waitFor(() => expect(playButton()).toBeEnabled());
    expect(bpm()).toHaveTextContent('91');
    expect(screen.getByText(/Last click/)).toBeVisible();
    expect(step('End')).toHaveFocus();
    await play();
    expect(engine.play).toHaveBeenCalledTimes(1);
  });

  it('waits for the exercises too when a saved routine starts on a device that has not read them', async () => {
    serve({ practices: [{ id: 'a', name: 'Doubles' }], free: [doublesAt91] });
    const answered = queryResult.getMockImplementation()!;
    let release: (answer: FakeResult) => void = () => {};
    const held = new Promise<FakeResult>((resolve) => (release = resolve));
    const saved = {
      id: 'one',
      practiceId: 'a',
      label: 'Doubles',
      grooveKey: null,
      meter: { beatsPerBar: 4, beatUnit: 4 } as const,
      suggestedBpm: 70,
      minutes: 5,
      cue: '',
    };
    const routines = ok([
      { id: 'plan', name: 'Morning', revision: 1, routine_steps: [stepToRow(saved)] },
    ]);
    queryResult.mockImplementation(async (call: QueryCall) => {
      if (call.table === 'free_practices') return held;
      return call.table === 'routines' ? routines : answered(call);
    });
    await openPage();
    show('Routines');
    const morning = await screen.findByRole('button', { name: 'Morning' });
    await waitFor(() => expect(morning).toBeEnabled());
    fireEvent.click(morning);
    expect(screen.getByText('Finding your last tempo…')).toBeVisible();
    expect(screen.queryByText('This practice is unavailable.')).toBeNull();
    expect(playButton()).toBeDisabled();
    release(ok([{ id: 'a', name: 'Doubles' }]));
    await waitFor(() => expect(playButton()).toBeEnabled());
    expect(bpm()).toHaveTextContent('91');
  });

  it('goes by the suggestion once a hanging history read has had its time, and a late answer moves nothing', async () => {
    serve({ practices: [{ id: 'a', name: 'Doubles' }] });
    const release = holdHistory();
    await openPage();
    await screen.findByRole('button', { name: 'Doubles' });
    show('Doubles');
    addFive();
    show('Duplicate');
    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'clearTimeout'],
      shouldAdvanceTime: true,
      now: T0,
    });
    show('Start');
    expect(playButton()).toBeDisabled();
    act(() => vi.advanceTimersByTime(FRESH_READ_WAIT_MS));
    expect(playButton()).toBeEnabled();
    expect(bpm()).toHaveTextContent('120');
    // The wait is for the read, not for each step.
    show('Next');
    expect(playButton()).toBeEnabled();
    release(ok([doublesAt91]));
    await settle();
    expect(bpm()).toHaveTextContent('120');
    show('Previous');
    expect(bpm()).toHaveTextContent('91');
  });

  it('keeps the suggestion when the history read fails', async () => {
    serve({ practices: [{ id: 'a', name: 'Doubles' }] });
    const release = holdHistory();
    await openPage();
    await screen.findByRole('button', { name: 'Doubles' });
    show('Doubles');
    addFive();
    show('Start');
    expect(playButton()).toBeDisabled();
    release({ data: null, error: { message: 'refused', code: '42501' } });
    await waitFor(() => expect(playButton()).toBeEnabled());
    expect(bpm()).toHaveTextContent('120');
    expect(screen.getByText(/Suggested/)).toBeVisible();
  });

  it('never waits for the history offline, nor for an unnamed click', async () => {
    serve({ practices: [{ id: 'a', name: 'Doubles' }] });
    holdHistory();
    await openPage();
    addFive();
    show('Start');
    expect(playButton()).toBeEnabled();
    show('End');
    cleanup();
    engines.length = 0;

    const queryClient = testQueryClient();
    queryClient.setQueryData(practiceKeys.list(USER), [
      { id: 'a', name: 'Doubles', last_practiced_at: null, created_at: '' },
    ]);
    act(() => onlineManager.setOnline(false));
    await openPage({ queryClient });
    show('Doubles');
    addFive();
    show('Start');
    expect(playButton()).toBeEnabled();
    expect(bpm()).toHaveTextContent('120');
  });

  it('keeps focus on Routines as the practice list arrives', async () => {
    serve({ practices: [{ id: 'a', name: 'Doubles' }] });
    const answered = queryResult.getMockImplementation()!;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    queryResult.mockImplementation(async (call: QueryCall) => {
      if (call.table === 'free_practices') await held;
      return answered(call);
    });
    await openPage();
    expect(screen.queryByRole('group', { name: 'Working on' })).not.toBeInTheDocument();
    step('Routines').focus();
    release();
    await screen.findByRole('button', { name: 'Doubles' });
    expect(step('Routines')).toHaveFocus();
  });

  it('puts the status lines after Play during a step, and keeps the same lines', async () => {
    await openPage();
    const status = screen.getByTestId('free-status');
    const comesAfterPlay = () =>
      !!(playButton().compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(comesAfterPlay()).toBe(false);
    addFive();
    show('Start');
    expect(screen.getByTestId('free-status')).toBe(status);
    expect(comesAfterPlay()).toBe(true);
    show('End');
    expect(screen.getByTestId('free-status')).toBe(status);
    expect(comesAfterPlay()).toBe(false);
  });

  it.each([
    ['Play, which the removal turns off', () => playButton()],
    ['a tempo step, which it takes away', () => step('Faster by 5 BPM')],
  ])('says a removed practice and hands on focus from %s', async (_, control) => {
    serve({ practices: [{ id: 'a', name: 'Doubles' }] });
    const { queryClient } = await openPage();
    await screen.findByRole('button', { name: 'Doubles' });
    show('Doubles');
    addFive();
    show('Start');
    const region = screen.getByTestId('step-recovery');
    expect(region).toHaveAttribute('role', 'status');
    expect(region).toBeEmptyDOMElement();
    control().focus();
    act(() => queryClient.setQueryData(practiceKeys.list(USER), []));
    await waitFor(() => expect(region).toHaveTextContent('This practice is unavailable.'));
    expect(screen.getByTestId('step-recovery')).toBe(region);
    expect(step('Use unnamed')).toHaveFocus();
  });

  it('leaves focus on a control a removed practice did not take away', async () => {
    serve({ practices: [{ id: 'a', name: 'Doubles' }] });
    const { queryClient } = await openPage();
    await screen.findByRole('button', { name: 'Doubles' });
    show('Doubles');
    addFive();
    show('Start');
    step('End').focus();
    act(() => queryClient.setQueryData(practiceKeys.list(USER), []));
    await screen.findByText('This practice is unavailable.');
    expect(step('End')).toHaveFocus();
  });

  it('freezes at one second, lets the phrase finish, and keeps Repeat in one session', async () => {
    const { play, pause, seconds, engine } = await openPage();
    addFive();
    show('Start');
    expect(screen.getByRole('timer')).toHaveTextContent('5:00');
    await play();
    seconds(299);
    await pause();
    asleep(20);
    await waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('0:01'));
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 299 });
    await play();
    seconds(1);
    await waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('Time up'));
    expect(playButton()).toHaveTextContent('Pause');
    expect(logged()).toHaveLength(1);
    show('Repeat');
    expect(screen.getByRole('timer')).toHaveTextContent('5:00');
    expect(playButton()).toHaveTextContent('Pause');
    seconds(40);
    show('End');
    expect(engine.stop).toHaveBeenCalled();
    await waitFor(() => expect(logged()).toHaveLength(2));
    expect(logged()[1]).toMatchObject({ duration_seconds: 41 });
  });

  it('uses eligible playback including short intervals, never a muted minute or stopped time', async () => {
    const { play, pause, seconds } = await openPage();
    addFive();
    show('Start');
    await play();
    seconds(10);
    await pause();
    asleep(60);
    await play();
    setVolume(0);
    seconds(60);
    setVolume(80);
    seconds(21);
    await pause();
    await waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('4:29'));
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 31, bpm: 120 });
  });

  it('does not play the previous practice if the selected name disappears', async () => {
    serve({
      practices: [
        { id: 'a', name: 'Doubles' },
        { id: 'b', name: 'Singles' },
      ],
    });
    const { queryClient, engine } = await openPage();
    show('Doubles');
    addFive();
    show('Close');
    show('Singles');
    queryClient.setQueryData(practiceKeys.list(USER), [{ id: 'b', name: 'Singles' }]);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Doubles' })).toBeNull());
    show('Routines');
    show('Start');
    expect(screen.getByText('This practice is unavailable.')).toBeVisible();
    fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
    await settle();
    expect(engine.play).not.toHaveBeenCalled();
    show('Use unnamed');
    expect(screen.getByRole('timer')).toHaveTextContent('5:00');
    expect(playButton()).toBeEnabled();
  });

  it('never carries a different click through a backing for another practice', async () => {
    serve({
      practices: [
        { id: 'a', name: 'Doubles' },
        { id: 'b', name: 'Singles' },
      ],
      free: [freeRow({ practice_id: 'a', bpm: 91 })],
    });
    const { user } = await openPage();
    const backing = () => screen.getByRole('combobox', { name: 'Backing' });
    await waitFor(() => expect(bpm()).toHaveTextContent('91'));
    await user.selectOptions(backing(), 'rock');
    addFive();
    show('Close');
    await user.selectOptions(backing(), '');
    show('Singles');
    show('Faster by 5 BPM');
    expect(bpm()).toHaveTextContent('96');
    show('Routines');
    show('Start');
    show('End');
    expect(backing()).toHaveValue('rock');
    await user.selectOptions(backing(), '');
    expect(bpm()).toHaveTextContent('91');
    expect(meterRadio('6/8')).toBeChecked();
  });

  it('keeps the exercise with the routines, off the metronome', async () => {
    await openPage();
    expect(screen.queryByRole('button', { name: /One riff/ })).not.toBeInTheDocument();
    startRiff();
    expect(screen.getByText(/Kick on 1 and 3/)).toBeVisible();
  });

  it('keeps a closed draft and records nothing for moving between feels', async () => {
    const { engine } = await openPage();
    addFive();
    show('Close');
    startRiff();
    fireEvent.change(screen.getByLabelText('Feel'), { target: { value: '3' } });
    expect(screen.getByText(/Lift the chorus/)).toBeVisible();
    asleep(60);
    show('Repeat');
    show('Previous');
    expect(screen.getByText(/offbeat hats/)).toBeVisible();
    show('End');
    show('Routines');
    show('Start');
    expect(screen.getByRole('timer')).toHaveTextContent('5:00');
    await settle();
    expect(engine.play).not.toHaveBeenCalled();
    expect(logged()).toHaveLength(0);
  });

  it('repeats a riff paused with the guide out and ignores the previous pass starting late', async () => {
    const { answer, seconds } = await openPage();
    startRiff();
    show('Faster by 5 BPM');
    show('Drums only');
    expect(step('Mute drums')).toHaveAttribute('aria-pressed', 'false');
    show('Play');
    show('Repeat');
    expect(step('Mute drums')).toHaveAttribute('aria-pressed', 'true');
    expect(step('Drums only')).toHaveAttribute('aria-pressed', 'false');
    expect(bpm()).toHaveTextContent('101');
    show('Next');
    show('Previous');
    answer(true);
    seconds(45);
    await settle();
    expect(playButton()).toHaveTextContent('Play');
    expect(screen.getByText(/Kick on 1 and 3/)).toBeVisible();
    expect(bpm()).toHaveTextContent('101');
    expect(logged()).toHaveLength(0);
  });

  it('separates named playing from the riff even when both use the same band', async () => {
    serve({
      practices: [{ id: 'a', name: 'My band' }],
      free: [
        freeRow({ practice_id: 'a', bpm: 81, groove: 'funk', beats_per_bar: 4, beat_unit: 4 }),
      ],
    });
    const { play, seconds, answer } = await openPage();
    await waitFor(() => expect(bpm()).toHaveTextContent('81'));
    await play();
    seconds(34);
    startRiff();
    answer(false);
    expect(bpm()).toHaveTextContent('96');
    expect(playButton()).toHaveTextContent('Play');
    show('Slower by 5 BPM');
    await play();
    seconds(39);
    show('Next');
    answer(false);
    await waitFor(() => expect(logged()).toHaveLength(2));
    expect(logged()[0]).toMatchObject({
      practice_id: 'a',
      groove: 'funk',
      bpm: 81,
      duration_seconds: 34,
    });
    expect(logged()[1]).toMatchObject({ groove: 'funk', bpm: 91, duration_seconds: 39 });
    expect(logged()[1]?.practice_id).toBeFalsy();
    expect(bpm()).toHaveTextContent('91');
  });

  it('says whose drums the chart shows, since no feel has that part', async () => {
    await openPage();
    startRiff();
    expect(screen.getByText(/Kick on 1 and 3/)).toBeVisible();
    expect(screen.getByText('Chart: Funk in E’s own drums · 8 bars')).toBeVisible();
  });

  it('keeps keyboard focus on Feel after a selection', async () => {
    await openPage();
    startRiff();
    const picker = screen.getByLabelText('Feel');
    picker.focus();
    fireEvent.change(picker, { target: { value: '1' } });
    expect(picker).toHaveFocus();
  });

  it.each(['Return', 'End', 'Click only'])(
    'handles a late backing check after choosing %s',
    async (choice) => {
      const respond = queryResult.getMockImplementation()!;
      let finish!: (result: FakeResult) => void;
      const pending = new Promise<FakeResult>((resolve) => {
        finish = resolve;
      });
      queryResult.mockImplementation((call) =>
        call.table === 'free_sessions' ? pending : respond(call),
      );
      const { engine, queryClient } = await openPage();
      startRiff();
      expect(screen.getByText('Checking backing…')).toBeVisible();
      expect(playButton()).toBeDisabled();
      fireEvent.change(screen.getByLabelText('Feel'), { target: { value: '3' } });
      if (choice !== 'Return') show(choice);
      finish(ok([]));
      await waitFor(() => expect(queryClient.getQueryData(sessionKeys.grooves(USER))).toBe(true));
      await waitFor(() => expect(playButton()).toBeEnabled());
      await settle();
      expect(engine.play).not.toHaveBeenCalled();
      if (choice === 'End') expect(step('Routines')).toHaveFocus();
      else expect(screen.getByText(/Lift the chorus/)).toBeVisible();
      if (choice === 'Return') expect(bpm()).toHaveTextContent('96');
      else expect(screen.queryByRole('button', { name: 'Mute drums' })).not.toBeInTheDocument();
    },
  );

  it('offers the click when the exercise backing is unavailable', async () => {
    const { queryClient } = await openPage();
    queryClient.setQueryData(sessionKeys.grooves(USER), false);
    await settle();
    startRiff();
    expect(screen.getByText('This backing is unavailable.')).toBeVisible();
    expect(playButton()).toBeDisabled();
    show('Click only');
    expect(playButton()).toBeEnabled();
    expect(screen.getByText(/Kick on 1 and 3/)).toBeVisible();
    await settle();
    expect(logged()).toHaveLength(0);
  });

  it('requires an explicit fallback when the backing is unavailable', async () => {
    const { user, queryClient } = await openPage();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Backing' }), 'rock');
    addFive();
    show('Add current');
    queryClient.setQueryData(sessionKeys.grooves(USER), false);
    await settle();
    show('Start');
    expect(screen.getByText('This backing is unavailable.')).toBeVisible();
    expect(playButton()).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Mute drums' })).not.toBeInTheDocument();
    show('Skip');
    show('Click only');
    expect(screen.getByRole('timer')).toHaveTextContent('Untimed');
    expect(playButton()).toBeEnabled();
    await settle();
    expect(logged()).toHaveLength(0);
  });

  it('keeps the last played click on immediate advance and rejects a stale start', async () => {
    serve({ practices: [{ id: 'a', name: 'Doubles' }] });
    const { play, seconds, answer, engine } = await openPage();
    show('Doubles');
    addFive();
    show('Add current');
    show('Start');
    show('Faster by 5 BPM');
    await play();
    seconds(31);
    show('Next');
    expect(screen.getByRole('timer')).toHaveTextContent('Untimed');
    expect(bpm()).toHaveTextContent('125');
    answer(true);
    expect(playButton()).toHaveTextContent('Play');
    expect(engine.play).toHaveBeenCalledTimes(1);
    show('Previous');
    show('Next');
    show('End');
    await waitFor(() => expect(logged()).toHaveLength(1));
    await settle();
    expect(logged()).toEqual([
      expect.objectContaining({ practice_id: 'a', duration_seconds: 31, last_click_bpm: 125 }),
    ]);
  });

  it('matches manual practice in Stats through a short pause, a muted minute and an overrun', async () => {
    serve({ practices: [{ id: 'a', name: 'Doubles' }] });
    const { play, pause, seconds } = await openPage();
    show('Doubles');

    async function exercise() {
      await play();
      seconds(10);
      await pause();
      asleep(60);
      await play();
      setVolume(0);
      seconds(60);
      setVolume(80);
      seconds(295);
      show('Faster by 5 BPM');
      seconds(5);
    }

    await exercise();
    await pause();
    await waitFor(() => expect(logged()).toHaveLength(1));
    const expected = {
      practice_id: 'a',
      duration_seconds: 310,
      bpm: 120,
      last_click_bpm: 125,
    };
    expect(logged()[0]).toMatchObject(expected);
    addFive();
    show('Start');
    expect(bpm()).toHaveTextContent('125');
    show('Slower by 5 BPM');
    await exercise();
    await waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('Time up'));
    expect(logged()).toHaveLength(1);
    show('End');
    await waitFor(() => expect(logged()).toHaveLength(2));
    expect(logged()[1]).toMatchObject(expected);
    await waitFor(() => expect(today()).toHaveTextContent('10 min'));
  });

  it('refreshes a renamed practice in the draft and the next cue while preserving its ID', async () => {
    const practices = [{ id: 'a', name: 'Doubles' }];
    serve({ practices });
    const { queryClient, play, seconds } = await openPage();
    show('Doubles');
    addFive();
    show('Duplicate');
    show('Start');
    practices[0] = { id: 'a', name: 'Pairs' };
    queryClient.setQueryData(practiceKeys.list(USER), [...practices]);
    await screen.findByRole('heading', { name: /1\/2 .*Pairs/ });
    expect(screen.getByText('Next: Pairs')).toBeVisible();
    show('Next');
    await play();
    seconds(31);
    show('End');
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ practice_id: 'a', duration_seconds: 31 });
    show('Routines');
    expect(screen.getByRole('heading', { name: /1\. Pairs/ })).toBeVisible();
    expect(screen.getByRole('heading', { name: /2\. Pairs/ })).toBeVisible();
  });

  it('restores a missing name without asking to replace a click with a backing', async () => {
    const practices = [{ id: 'a', name: 'Doubles' }];
    serve({ practices });
    const { queryClient } = await openPage();
    show('Doubles');
    addFive();
    show('Close');
    queryClient.setQueryData(practiceKeys.list(USER), []);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Doubles' })).toBeNull());
    show('Routines');
    show('Start');
    expect(screen.getByText('This practice is unavailable.')).toBeVisible();
    queryClient.setQueryData(practiceKeys.list(USER), practices);
    await screen.findByRole('button', { name: 'Retry' });
    await settle();
    expect(screen.queryByText('This backing is unavailable.')).not.toBeInTheDocument();
    show('Retry');
    expect(screen.getByRole('timer')).toHaveTextContent('5:00');
    expect(playButton()).toBeEnabled();
    await settle();
    expect(logged()).toHaveLength(0);
  });
});

/** The page under the run's provider and the players' routes, as the app has it. */
const inRun = (
  <RoutineRunProvider>
    <RoutineRoutes />
  </RoutineRunProvider>
);

describe('changing a step while it is played', () => {
  const show = (name: string) => fireEvent.click(step(name));
  const current = () => screen.getByRole('region', { name: 'Current step' });
  const field = (name: string) => screen.getByRole('textbox', { name });
  const timer = () => screen.getByRole('timer');
  const notice = () => screen.getByTestId('step-change');
  const pick = (name: RegExp) =>
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Swap for' })).getByRole('button', { name }),
    );
  const mixed: RoutineStep = {
    id: 'one',
    practiceId: null,
    label: 'Singles and doubles',
    grooveKey: null,
    meter: FOUR_FOUR,
    suggestedBpm: 80,
    minutes: 5,
    cue: 'One bar of each',
  };
  const accents: RoutineStep = { ...mixed, id: 'two', label: 'Accents', suggestedBpm: 70, cue: '' };

  interface Saved {
    p_revision: number;
    p_write_id: string;
    p_steps: { label: string; practice_id: string | null; suggested_bpm: number | null }[];
  }
  const saves = () =>
    queryResult.mock.calls
      .map(([call]) => call)
      .filter((call) => call.table === 'rpc:save_routine')
      .map((call) => opArgs(call, 'rpc')?.[0] as Saved);
  const named = () =>
    queryResult.mock.calls
      .map(([call]) => call)
      .filter((call) => call.table === 'free_practices' && opArgs(call, 'insert'))
      .map((call) => (opArgs(call, 'insert')?.[0] as { name: string }).name);

  const withStats = (
    <RoutineRunProvider>
      <BackToRoutine />
      <Link to="/stats">Stats</Link>
      <Routes>
        <Route element={<RoutineRoutes />}>
          <Route path="/practice" element={<FreePracticePage />} />
        </Route>
        <Route path="/stats" element={<p>Stats page</p>} />
      </Routes>
    </RoutineRunProvider>
  );

  /** Starts the saved routine "Hands". `onSave` and `onName` answer in the server's place. */
  async function startHands({
    steps = [mixed, accents],
    onSave,
    onName,
    onDelete,
    layout = inRun,
    ...data
  }: {
    steps?: RoutineStep[];
    layout?: ReactNode;
    onDelete?: () => Promise<FakeResult>;
    onSave?: () => Promise<FakeResult>;
    onName?: () => Promise<FakeResult>;
  } & Parameters<typeof serve>[0] = {}) {
    serve(data);
    const answered = queryResult.getMockImplementation()!;
    queryResult.mockImplementation(async (call: QueryCall) => {
      if (onDelete && call.table === 'routines' && opArgs(call, 'delete')) return onDelete();
      if (call.table === 'routines')
        return ok([
          {
            id: 'plan',
            name: 'Hands',
            revision: 1,
            routine_steps: steps.map((s, position) => ({ ...stepToRow(s), position })),
          },
        ]);
      if (call.table === 'rpc:save_routine')
        return onSave?.() ?? ok((opArgs(call, 'rpc')?.[0] as Saved).p_revision + 1);
      if (onName && call.table === 'free_practices' && opArgs(call, 'insert')) return onName();
      return answered(call);
    });
    const page = await openPage({ layout });
    show('Routines');
    const hands = await screen.findByRole('button', { name: 'Hands' });
    await waitFor(() => expect(hands).toBeEnabled());
    fireEvent.click(hands);
    await waitFor(() => expect(playButton()).toBeEnabled());
    return page;
  }
  /** An answer the test lets go of when it likes. */
  function held() {
    let release: (answer: FakeResult) => void = () => {};
    const answer = new Promise<FakeResult>((resolve) => (release = resolve));
    return { answer: () => answer, release: (result: FakeResult) => release(result) };
  }
  afterEach(() => {
    clearPosition();
    act(() => onlineManager.setOnline(true));
  });

  it('new words save without stopping the click, its clock or its keys’ silence in a field', async () => {
    const { engine, user, play, seconds, pause } = await startHands();
    await play();
    seconds(40);
    await waitFor(() => expect(timer()).toHaveTextContent('4:20'));
    const stops = engine.stop.mock.calls.length;
    await user.click(step('Change'));
    await user.clear(field('Name'));
    await user.type(field('Name'), 'Just doubles ?');
    await user.type(field('Instruction (optional)'), '{ArrowUp} m');
    fireEvent.click(screen.getByText('10 min'));
    seconds(5);
    await user.click(step('Save to routine'));
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Just doubles ?');
    expect(current()).toHaveTextContent('One bar of each m');
    await waitFor(() => expect(timer()).toHaveTextContent('9:15'));
    expect(step('Change')).toHaveFocus();
    await waitFor(() => expect(notice()).toHaveTextContent('Saved'));
    expect(engine.stop).toHaveBeenCalledTimes(stops);
    expect(engine.play).toHaveBeenCalledOnce();
    expect(playButton()).toHaveAccessibleName('Pause');
    expect(bpm()).toHaveTextContent('80');
    expect(saves()).toHaveLength(1);
    expect(saves()[0]?.p_steps.map((s) => s.label)).toEqual(['Just doubles ?', 'Accents']);
    await pause();
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 45, bpm: 80 });
  });

  it('just this time lasts for the run, back and forth, and reaches no server', async () => {
    await startHands();
    show('Change');
    fireEvent.change(field('Name'), { target: { value: 'Just doubles' } });
    show('Just this time');
    show('Next');
    show('Previous');
    expect(current()).toHaveTextContent('Just doubles');
    expect(current()).toHaveTextContent('This run only');
    await settle();
    expect(saves()).toEqual([]);
  });

  it('another exercise opens paused on a fresh clock at its own last tempo and meter', async () => {
    const { play, seconds, answer } = await startHands({
      practices: [{ id: 'ghosts', name: 'Ghost notes' }],
      free: [freeRow({ practice_id: 'ghosts', bpm: 91, beats_per_bar: 3, beat_unit: 4 })],
    });
    await play();
    seconds(40);
    show('Change');
    show('Swap for');
    pick(/^Ghost notes/);
    // Nothing has changed until it is pressed: the old one still plays.
    expect(playButton()).toHaveAccessibleName('Pause');
    expect(field('Instruction (optional)')).toHaveValue('');
    show('Save to routine');
    answer(false);
    expect(playButton()).toHaveAccessibleName('Play');
    expect(timer()).toHaveTextContent('5:00');
    expect(bpm()).toHaveTextContent('91');
    expect(current()).toHaveTextContent('3/4 · Last click');
    expect(screen.getByRole('heading', { level: 2 })).toHaveFocus();
    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(saves()[0]?.p_steps[0]).toMatchObject({ label: 'Ghost notes', practice_id: 'ghosts' });
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 40, bpm: 80 });
    expect(logged()[0]?.practice_id).toBeUndefined();
  });

  it('a drill starts at its own tempo at once, and the click already going takes its name when that comes', async () => {
    const name = held();
    const made = { id: 'made', name: 'Single paradiddle' };
    const practices: (typeof made)[] = [];
    const { engine, play, pause, seconds } = await startHands({ onName: name.answer, practices });
    show('Change');
    show('Swap for');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'single paradiddle' } });
    pick(/^Single paradiddle [A-Z]/);
    show('Save to routine');
    await waitFor(() => expect(named()).toEqual(['Single paradiddle']));
    const start = bpm().textContent;
    expect(current()).toHaveTextContent('Suggested');
    await play();
    seconds(20);
    const stops = engine.stop.mock.calls.length;
    practices.push(made);
    name.release(ok(made));
    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(saves()[0]?.p_steps[0]).toMatchObject({
      practice_id: 'made',
      suggested_bpm: Number(start),
    });
    await waitFor(() => expect(current()).not.toHaveTextContent('Just practising'));
    seconds(20);
    expect(engine.stop).toHaveBeenCalledTimes(stops);
    await waitFor(() => expect(timer()).toHaveTextContent('4:20'));
    await pause();
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ practice_id: 'made', duration_seconds: 40 });
  });

  it('a name already taken on another device brings its tempo to a drill not started yet', async () => {
    const name = held();
    const practices: { id: string; name: string }[] = [];
    await startHands({
      onName: name.answer,
      practices,
      free: [freeRow({ practice_id: 'theirs', bpm: 99, beats_per_bar: 4, beat_unit: 4 })],
    });
    show('Change');
    show('Swap for');
    pick(/^Single paradiddle [A-Z]/);
    show('Save to routine');
    await waitFor(() => expect(named()).toHaveLength(1));
    expect(bpm()).not.toHaveTextContent('99');
    practices.push({ id: 'theirs', name: 'Single Paradiddle' });
    name.release(ok(practices[0]));
    await waitFor(() => expect(bpm()).toHaveTextContent('99'));
    expect(current()).toHaveTextContent('Last click');
  });

  it('a drill that cannot be named is played unnamed for this run, and says so', async () => {
    let refuse = true;
    const made = { id: 'made', name: 'Single paradiddle' };
    const practices: (typeof made)[] = [];
    await startHands({
      practices,
      onName: async () => {
        if (refuse) return { data: null, error: { message: 'secret detail', code: '42501' } };
        practices.push(made);
        return ok(made);
      },
    });
    show('Change');
    show('Swap for');
    pick(/^Single paradiddle [A-Z]/);
    show('Save to routine');
    await waitFor(() => expect(notice()).toHaveTextContent(/not saved.*no exercise name yet/));
    expect(current()).toHaveTextContent('Single paradiddle');
    expect(current()).toHaveTextContent('Just practising');
    expect(current()).not.toHaveTextContent('secret detail');
    expect(playButton()).toBeEnabled();
    expect(saves()).toEqual([]);
    refuse = false;
    show('Save again');
    await waitFor(() => expect(notice()).toHaveTextContent(/^Saved$/));
    expect(saves()[0]?.p_steps[0]?.practice_id).toBe('made');
  });

  it('just this time makes no exercise for a drill', async () => {
    await startHands();
    show('Change');
    show('Swap for');
    pick(/^Single paradiddle [A-Z]/);
    show('Just this time');
    await settle();
    expect(current()).toHaveTextContent('Single paradiddle');
    expect(named()).toEqual([]);
    expect(saves()).toEqual([]);
  });

  it('a drill first tried just this time has its exercise once it is saved', async () => {
    const made = { id: 'made', name: 'Single paradiddle' };
    const practices: (typeof made)[] = [];
    const { play, seconds, pause } = await startHands({
      practices,
      onName: async () => {
        practices.push(made);
        return ok(made);
      },
    });
    show('Change');
    show('Swap for');
    pick(/^Single paradiddle [A-Z]/);
    show('Just this time');
    await play();
    seconds(20);
    expect(named()).toEqual([]);
    show('Change');
    fireEvent.change(field('Name'), { target: { value: 'Slow paradiddle' } });
    show('Save to routine');
    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(saves()[0]?.p_steps[0]).toMatchObject({ label: 'Slow paradiddle', practice_id: 'made' });
    await waitFor(() => expect(current()).toHaveTextContent('Single paradiddle'));
    seconds(20);
    await pause();
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ practice_id: 'made', duration_seconds: 40 });
  });

  it('Next, Previous and End stay alive while a save travels, and Resume finds the new revision', async () => {
    const save = held();
    await startHands({ onSave: save.answer });
    show('Change');
    fireEvent.change(field('Name'), { target: { value: 'Just doubles' } });
    show('Save to routine');
    await waitFor(() => expect(saves()).toHaveLength(1));
    show('Next');
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Accents');
    show('Previous');
    show('Next');
    expect(positionFor(USER)).toMatchObject({ revision: 1, stepId: 'two' });
    show('Change');
    fireEvent.change(field('Name'), { target: { value: 'Loud accents' } });
    show('Save to routine');
    save.release(ok(2));
    await waitFor(() => expect(saves()).toHaveLength(2));
    expect(saves()[1]).toMatchObject({ p_revision: 2 });
    expect(saves()[1]?.p_steps.map((s) => s.label)).toEqual(['Just doubles', 'Loud accents']);
    await waitFor(() => expect(positionFor(USER)).toMatchObject({ stepId: 'two' }));
    expect(positionFor(USER)!.revision).toBeGreaterThan(1);
  });

  it('End works while a save travels, and the routine starts again with the change once it is in', async () => {
    const save = held();
    await startHands({ onSave: save.answer });
    show('Change');
    fireEvent.change(field('Name'), { target: { value: 'Just doubles' } });
    show('Save to routine');
    await waitFor(() => expect(saves()).toHaveLength(1));
    show('End');
    expect(screen.queryByRole('region', { name: 'Current step' })).toBeNull();
    show('Routines');
    await settle();
    expect(await screen.findByRole('button', { name: 'Hands' })).toBeDisabled();
    save.release(ok(2));
    await waitFor(() => expect(step('Hands')).toBeEnabled());
    expect(positionFor(USER)).toBeNull();
  });

  it('a routine changed on another device is left alone, and only this run keeps the change', async () => {
    await startHands({
      onSave: async () => ({ data: null, error: { message: 'Routine changed', code: 'PT409' } }),
    });
    show('Change');
    fireEvent.change(field('Name'), { target: { value: 'Just doubles' } });
    show('Save to routine');
    await waitFor(() => expect(notice()).toHaveTextContent(/not saved.*another device/));
    expect(screen.queryByRole('button', { name: 'Save again' })).toBeNull();
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Just doubles');
    show('Change');
    expect(screen.queryByRole('button', { name: 'Save to routine' })).toBeNull();
    show('Just this time');
    expect(saves()).toHaveLength(1);
  });

  it('offline it changes the run and offers the save again once back', async () => {
    await startHands();
    act(() => onlineManager.setOnline(false));
    show('Change');
    fireEvent.change(field('Name'), { target: { value: 'Just doubles' } });
    show('Save to routine');
    await waitFor(() => expect(notice()).toHaveTextContent(/not saved.*back online/));
    expect(screen.queryByRole('button', { name: 'Save again' })).toBeNull();
    show('Next');
    expect(notice()).toHaveTextContent('“Just doubles” is changed for this run, not saved.');
    act(() => onlineManager.setOnline(true));
    show('Save again');
    await waitFor(() => expect(saves()).toHaveLength(1));
    await waitFor(() => expect(notice()).toBeEmptyDOMElement());
  });

  it('End keeps a change asked for offline, says so in Routines, and saves it once back', async () => {
    await startHands();
    act(() => onlineManager.setOnline(false));
    show('Change');
    fireEvent.change(field('Name'), { target: { value: 'Just doubles' } });
    show('Save to routine');
    await waitFor(() => expect(notice()).toHaveTextContent(/not saved/));
    show('End');
    show('Routines');
    expect(await screen.findByText(/“Just doubles” in “Hands” isn’t saved yet/)).toBeVisible();
    expect(step('Discard')).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Save again' })).toBeNull();
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(saves()[0]?.p_steps[0]?.label).toBe('Just doubles');
    await waitFor(() => expect(screen.queryByText(/isn’t saved yet/)).toBeNull());
  });

  it('a change that failed can be sent again or let go of after End, and is said once', async () => {
    let refuse = true;
    await startHands({
      onSave: async () =>
        refuse ? { data: null, error: { message: 'secret detail', code: '42501' } } : ok(2),
    });
    show('Change');
    fireEvent.change(field('Name'), { target: { value: 'Just doubles' } });
    show('Save to routine');
    await waitFor(() => expect(notice()).toHaveTextContent(/not saved/));
    show('End');
    show('Routines');
    await screen.findByText(/“Just doubles” in “Hands” isn’t saved yet/);
    expect(screen.queryByText(/Couldn’t confirm/)).toBeNull();
    show('Save again');
    await waitFor(() => expect(saves()).toHaveLength(2));
    await screen.findByText(/isn’t saved yet/);
    refuse = false;
    show('Discard');
    expect(screen.queryByText(/isn’t saved yet/)).toBeNull();
    expect(screen.queryByText(/Couldn’t confirm/)).toBeNull();
    await settle();
    expect(saves()).toHaveLength(2);
  });

  it('an unsaved draft takes the change with nothing sent, past a rename of its exercise', async () => {
    serve({ practices: [{ id: 'a', name: 'Doubles' }] });
    await openPage({ layout: inRun });
    await screen.findByRole('button', { name: 'Doubles' });
    show('Doubles');
    show('Routines');
    show('Add current');
    show('Start');
    show('Change');
    expect(screen.queryByRole('button', { name: 'Save to routine' })).toBeNull();
    fireEvent.change(field('Name'), { target: { value: 'Slow doubles' } });
    fireEvent.change(field('Instruction (optional)'), { target: { value: 'Even' } });
    show('Update draft');
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Slow doubles');
    show('End');
    show('Routines');
    expect(field('Instruction (optional)')).toHaveValue('Even');
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Slow doubles');
    await settle();
    expect(saves()).toEqual([]);
  });

  it('the ready-made exercise has no Change, and Next puts an open editor away', async () => {
    await startHands();
    show('Change');
    fireEvent.change(field('Name'), { target: { value: 'Unsaved' } });
    show('Next');
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
    show('Previous');
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Singles and doubles');
    show('End');
    show('Routines');
    show('Try it: One riff, three feels');
    expect(current()).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Change' })).toBeNull();
  });

  it('a step that lost its exercise is matched to another, for good', async () => {
    await startHands({
      practices: [{ id: 'ghosts', name: 'Ghost notes' }],
      steps: [accents, { ...mixed, unavailable: 'click' }],
    });
    show('Next');
    show('Replace');
    pick(/^Ghost notes/);
    expect(field('Name')).toHaveValue('Singles and doubles');
    show('Save to routine');
    expect(playButton()).toBeEnabled();
    expect(current()).toHaveTextContent('One bar of each');
    await waitFor(() => expect(saves()[0]?.p_steps[1]?.practice_id).toBe('ghosts'));
  });

  describe('going back', () => {
    const title = () => screen.getByRole('heading', { level: 2 });
    const back = async (name: string) => {
      historyBack();
      await waitFor(() => expect(title()).toHaveTextContent(name));
    };

    it('Back stops the step being played and opens the one before afresh, and Forward returns', async () => {
      const { engine, play, seconds, answer } = await startHands();
      show('Next');
      await play();
      seconds(40);
      const stops = engine.stop.mock.calls.length;
      await back('Singles and doubles');
      answer(false);
      expect(engine.stop.mock.calls.length).toBeGreaterThan(stops);
      expect(playButton()).toHaveAccessibleName('Play');
      expect(timer()).toHaveTextContent('5:00');
      expect(title()).toHaveFocus();
      await waitFor(() => expect(logged()).toHaveLength(1));
      expect(logged()[0]).toMatchObject({ duration_seconds: 40 });
      historyForward();
      await waitFor(() => expect(title()).toHaveTextContent('Accents'));
      expect(timer()).toHaveTextContent('5:00');
      await settle();
      expect(logged()).toHaveLength(1);
    });

    it('from the first step leads to the routines, and Resume has what was only for this run', async () => {
      await startHands();
      show('Change');
      fireEvent.change(field('Name'), { target: { value: 'Just doubles' } });
      show('Just this time');
      historyBack();
      expect(await screen.findByRole('heading', { name: 'Routines', level: 1 })).toHaveFocus();
      expect(screen.queryByRole('region', { name: 'Current step' })).toBeNull();
      fireEvent.click(await screen.findByRole('button', { name: 'Resume' }));
      expect(title()).toHaveTextContent('Just doubles');
      show('End');
      await settle();
      show('Routines');
      const hands = await screen.findByRole('button', { name: 'Hands' });
      await waitFor(() => expect(hands).toBeEnabled());
      fireEvent.click(hands);
      expect(title()).toHaveTextContent('Singles and doubles');
    });

    it.each(['save', 'delete'] as const)(
      'a %s answered after the page was left still ends the run of that routine',
      async (kind) => {
        const answer = held();
        await startHands({
          layout: withStats,
          onSave: answer.answer,
          ...(kind === 'delete' && { onDelete: answer.answer }),
        });
        historyBack();
        const more = await screen.findByRole('button', { name: 'More actions for Hands' });
        await waitFor(() => expect(more).toBeEnabled());
        fireEvent.click(more);
        fireEvent.click(
          screen.getByRole('menuitem', { name: kind === 'save' ? 'Edit' : 'Delete' }),
        );
        if (kind === 'save') {
          fireEvent.change(field('Routine name'), { target: { value: 'Feet' } });
          show('Save routine');
        } else show('Delete routine');
        fireEvent.click(screen.getByRole('link', { name: 'Stats' }));
        expect(await screen.findByRole('button', { name: /^Back to routine/ })).toBeVisible();
        answer.release(kind === 'save' ? ok(2) : ok([{ id: 'plan' }]));
        await waitFor(() =>
          expect(screen.queryByRole('button', { name: /^Back to routine/ })).toBeNull(),
        );
      },
    );

    it('choosing a feel further on is one step back to where it was chosen from', async () => {
      serve();
      await openPage({ layout: inRun });
      show('Routines');
      show('Try it: One riff, three feels');
      fireEvent.change(screen.getByRole('combobox', { name: 'Feel' }), { target: { value: '2' } });
      expect(title()).toHaveTextContent('Disco');
      await back('Rock');
      historyForward();
      await waitFor(() => expect(title()).toHaveTextContent('Disco'));
    });

    it('a draft left by Back keeps its run until it is changed', async () => {
      serve();
      await openPage({ layout: inRun });
      show('Routines');
      show('Add current');
      show('Start');
      show('Change');
      fireEvent.change(field('Instruction (optional)'), { target: { value: 'Even' } });
      show('Update draft');
      historyBack();
      const line = await screen.findByRole('button', { name: /^Back to routine/ });
      expect(field('Instruction (optional)')).toHaveValue('Even');
      fireEvent.click(line);
      expect(current()).toHaveTextContent('Even');
      historyBack();
      await screen.findByRole('button', { name: /^Back to routine/ });
      fireEvent.change(field('Instruction (optional)'), { target: { value: 'Softer' } });
      expect(screen.queryByRole('button', { name: /^Back to routine/ })).toBeNull();
      show('Start');
      expect(current()).toHaveTextContent('Softer');
    });
  });
});
