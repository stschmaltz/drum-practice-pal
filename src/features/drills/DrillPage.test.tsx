import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { onlineManager } from '@tanstack/react-query';
import { Link, Route } from 'react-router';
import { BAND_UNCOUNTED_COPY, SILENT_UNCOUNTED_COPY } from '@/features/freePractice/freeSetting';
import { ratioOfBpm } from '@/features/freePractice/freeTempo';
import { IDLE_PAUSED_COPY } from '@/features/freePractice/idleStop';
import type { EngineMount } from '@/features/player/playerEngine';
import type { Settings } from '@/features/settings/settingsForm';
import {
  opArgs,
  queryResult,
  resetFakeSupabase,
  type FakeResult,
  type QueryCall,
} from '@/test/fakeSupabase';
import { barsInPlayOrder, FakePlayerEngine } from '@/test/fakePlayerEngine';
import { renderRoutes, settle, testQueryClient } from '@/test/render';
import { drillOf, drillsInGroup } from './catalogue';
import { forgetBacking } from './drillBacking';
import { DrillPage } from './DrillPage';
import { drillPath, FROM_DRILLS_STATE } from '@/lib/routes';
import { DRILL_PLAYER_ERROR_MESSAGES } from './drillPlayer';
import { drillScoreBytes } from './drillScores';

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

const T0 = new Date(2026, 11, 20, 18).getTime();
const daysAgo = (days: number) => new Date(2026, 11, 20 - days, 18).toISOString();

const DRILL = drillOf('single-paradiddle')!;
const GROUP = drillsInGroup(DRILL.group);
const NEXT = GROUP[GROUP.findIndex((drill) => drill.key === DRILL.key) + 1]!;

const ok = (data: unknown): FakeResult => ({ data, error: null });
const settingsRow: Settings = {
  week_starts_on: 1,
  metronome_on: true,
  metronome_volume: 0.8,
  count_in_bars: 0,
  count_in_mode: 'every_repeat',
  metronome_sound: 'click',
  metronome_accent: true,
  metronome_accent_sound: 'click',
  metronome_subdivision: 1,
  drums_muted_default: false,
};

interface FreeRow {
  id: string;
  started_at: string;
  duration_seconds: number;
  bpm: number;
  beats_per_bar: number;
  beat_unit: number;
  drill?: string | null;
}
const freeRow = (overrides: Partial<FreeRow> = {}): FreeRow => ({
  id: 'free-earlier',
  started_at: daysAgo(3),
  duration_seconds: 720,
  bpm: 92,
  beats_per_bar: 4,
  beat_unit: 4,
  drill: DRILL.key,
  ...overrides,
});

const served: { free: FreeRow[] } = { free: [] };
function serve(free: FreeRow[] = []) {
  served.free = free;
  queryResult.mockImplementation(async (call: QueryCall) => {
    if (call.table === 'user_settings') return ok(settingsRow);
    if (call.table === 'free_sessions') {
      const sent = opArgs(call, 'upsert')?.[0] as FreeRow | undefined;
      if (!sent) return ok(served.free);
      served.free = [...served.free, sent];
      return ok(null);
    }
    return ok([]);
  });
}

/** Every free_sessions row sent. */
const logged = () =>
  queryResult.mock.calls
    .map(([call]) => call)
    .filter((call) => call.table === 'free_sessions' && opArgs(call, 'upsert'))
    .map((call) => opArgs(call, 'upsert')?.[0] as Record<string, unknown>);

const FOUR_BARS = { barCount: 4, bars: barsInPlayOrder([1, 2, 3, 4]), trackCount: 1 };

const playButton = () => screen.getByRole('button', { name: /^(Play|Pause)$/ });
const bpm = () => screen.getByTestId('free-bpm');
const hearIt = () => screen.getByRole('button', { name: 'Hear it' });
const lastTime = () => screen.getByTestId('drill-last-time');
const today = () => screen.getByTestId('drill-today');
const backing = () => screen.getByRole('combobox', { name: 'Backing' });
const bandDrums = () => screen.getByRole('button', { name: 'Band drums' });
const statusText = () => screen.getByTestId('player-status');
const uncounted = () => screen.getByTestId('free-uncounted');
const setVolume = (percent: number) =>
  fireEvent.change(screen.getByRole('slider', { name: 'Metronome volume' }), {
    target: { value: String(percent) },
  });

async function openDrill(path = `/practice/drills/${DRILL.key}`, { loaded = true } = {}) {
  const queryClient = testQueryClient();
  const view = renderRoutes(<Route path="/practice/drills/:drillKey" element={<DrillPage />} />, {
    path,
    queryClient,
  });
  await waitFor(() => expect(engines[0]?.loadScore).toHaveBeenCalled());
  const user = userEvent.setup();
  /** The player of the drill on show: each drill has one of its own. */
  const engine = () => engines.at(-1)!;
  const load = async () => {
    act(() => engine().finishLoading(FOUR_BARS));
    await waitFor(() => expect(playButton()).toBeEnabled());
  };
  if (loaded) await load();
  const answer = (playing: boolean) => act(() => engine().fire('stateChanged', { playing }));
  return {
    engine,
    user,
    load,
    play: async () => {
      await user.click(playButton());
      answer(true);
    },
    pause: async () => {
      await user.click(playButton());
      answer(false);
    },
    /** That long with the synth going on reporting what it played. */
    seconds: (count: number) => act(() => engine().runFor(count * 1000)),
    /** The clock alone moves: a machine asleep, or the sound gone. */
    asleep: (count: number) => vi.setSystemTime(Date.now() + count * 1000),
    leave: () => {
      view.unmount();
      queryClient.mount();
    },
  };
}

beforeEach(() => {
  resetFakeSupabase();
  forgetBacking();
  engines.length = 0;
  serve();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.useRealTimers();
  delete window.__drumPalFreeIdleMs;
});

describe('a drill’s screen', () => {
  it('shows the drill: its name, how to play it, and its score through the song screens’ player', async () => {
    const { engine } = await openDrill();

    expect(screen.getByRole('heading', { level: 1, name: DRILL.name })).toBeInTheDocument();
    expect(screen.getByText(DRILL.how)).toBeInTheDocument();
    expect(engine().loadScore).toHaveBeenCalledWith(drillScoreBytes(DRILL.key), [0]);
    // All of it, round and round (no range: it is written out as many rounds), in lines down
    // the page with the cursor followed.
    expect(engine().mount?.exercise).toBe(true);
    expect(engine().setPlaybackRange).not.toHaveBeenCalledWith(expect.anything());
    expect(engine().setLooping).toHaveBeenLastCalledWith(true);
    expect(engine().mount?.layout).toBe('page');
    expect(engine().setCursorScroll).toHaveBeenLastCalledWith(true);
  });

  it('opens a drill never practised at its own starting BPM, and says there is no practice on it', async () => {
    const { engine } = await openDrill();

    expect(bpm()).toHaveTextContent(String(DRILL.startBpm));
    expect(engine().setSpeed).toHaveBeenLastCalledWith(ratioOfBpm(DRILL.startBpm));
    await waitFor(() => expect(lastTime()).toHaveTextContent(/^No practice logged yet$/));
    expect(today()).toBeEmptyDOMElement();
  });

  it('opens where it was left, and says so beside where it was begun', async () => {
    serve([
      freeRow({ id: 'a', started_at: daysAgo(9), bpm: 70 }),
      freeRow({ id: 'b', started_at: daysAgo(3), bpm: 92 }),
      // Another drill, and the metronome, since: neither is this drill's.
      freeRow({ id: 'c', started_at: daysAgo(1), bpm: 60, drill: NEXT.key }),
      freeRow({ id: 'd', started_at: daysAgo(0.5), bpm: 180, drill: null }),
    ]);
    const { engine } = await openDrill();

    await waitFor(() => expect(bpm()).toHaveTextContent('92'));
    expect(engine().setSpeed).toHaveBeenLastCalledWith(ratioOfBpm(92));
    expect(lastTime()).toHaveTextContent('Last time: 92 BPM · 12 min · 3 days ago');
    expect(today()).toHaveTextContent(/^Started at 70 BPM$/);
  });

  it('says nothing of practice it has not read: not that there is none', async () => {
    const answers: ((result: FakeResult) => void)[] = [];
    const serving = queryResult.getMockImplementation()!;
    queryResult.mockImplementation((call: QueryCall) =>
      call.table === 'free_sessions'
        ? new Promise<FakeResult>((resolve) => answers.push(resolve))
        : serving(call),
    );
    await openDrill();
    await settle();
    expect(answers.length).toBeGreaterThan(0);
    expect(lastTime()).toBeEmptyDOMElement();
    for (const answer of answers) answer(ok([]));
    await waitFor(() => expect(lastTime()).toHaveTextContent('No practice logged yet'));
  });

  it('says which bar is playing only where there is more than one', async () => {
    const view = await openDrill();
    expect(DRILL.bars).toHaveLength(1);
    expect(statusText()).toBeEmptyDOMElement();
    expect(screen.getByTestId('drill-bar')).not.toHaveTextContent('·');
    act(() => view.engine().fire('error', { error: new Error('no') }));
    expect(statusText()).toHaveTextContent("Can't play");
    view.leave();

    engines.length = 0;
    const longer = drillsInGroup('hands').find((drill) => drill.bars.length > 1)!;
    await openDrill(`/practice/drills/${longer.key}`);
    expect(statusText()).toHaveTextContent('Bar 1 of 4');
    expect(screen.getByTestId('drill-bar')).toHaveTextContent('Hand builders · Bar 1 of 4');
  });

  it('says whose hand a letter is on a drill with grace notes, and not on one without', async () => {
    const view = await openDrill('/practice/drills/flam');
    expect(screen.getByText(/^Letter: the main stroke's hand/)).toBeInTheDocument();
    view.leave();
    engines.length = 0;
    await openDrill();
    expect(screen.queryByText(/main stroke's hand/)).not.toBeInTheDocument();
  });

  it('plays the click with the written part silent, and "Hear it" plays it, live', async () => {
    const { engine, user, play } = await openDrill();
    expect(hearIt()).toHaveAttribute('aria-pressed', 'false');
    expect(engine().soundingTracks(1)).toEqual([]);
    expect(engine().setMetronomeVolume).toHaveBeenLastCalledWith(0.8);

    await play();
    const restarts = engine().restartCalls();
    await user.click(hearIt());
    expect(hearIt()).toHaveAttribute('aria-pressed', 'true');
    expect(engine().soundingTracks(1)).toEqual([0]);
    await user.click(hearIt());
    expect(engine().soundingTracks(1)).toEqual([]);
    expect(engine().restartCalls()).toBe(restarts);
  });

  it('changes the BPM live by the steps, the keys, typing and tapping, and never plays', async () => {
    const { engine, user } = await openDrill();
    await user.click(screen.getByRole('button', { name: 'Faster by 5 BPM' }));
    expect(bpm()).toHaveTextContent(String(DRILL.startBpm + 5));
    await user.click(screen.getByRole('button', { name: 'Slower by 1 BPM' }));
    expect(bpm()).toHaveTextContent(String(DRILL.startBpm + 4));
    await user.keyboard('{ArrowUp}');
    expect(bpm()).toHaveTextContent(String(DRILL.startBpm + 9));
    expect(screen.getByTestId('tempo-announcement')).toHaveTextContent(`${DRILL.startBpm + 9} BPM`);

    const tap = screen.getByRole('button', { name: 'Tap tempo' });
    fireEvent.click(tap);
    vi.setSystemTime(Date.now() + 600);
    fireEvent.click(tap);
    expect(bpm()).toHaveTextContent('100');
    expect(engine().setSpeed).toHaveBeenLastCalledWith(ratioOfBpm(100));
    expect(engine().play).not.toHaveBeenCalled();
  });

  it('starts and stops with Space as with the button, from the first bar each time', async () => {
    const { engine, user } = await openDrill();
    await user.keyboard(' ');
    expect(engine().play).toHaveBeenCalledTimes(1);
    act(() => engine().fire('stateChanged', { playing: true }));
    await user.keyboard(' ');
    expect(engine().stop).toHaveBeenCalledTimes(1);
    expect(engine().pause).not.toHaveBeenCalled();
  });

  it('says a failure in its own words and never alphaTab’s, with nothing left to press', async () => {
    const { engine } = await openDrill(undefined, { loaded: false });
    act(() => engine().fire('error', { error: new Error('alphaTab says something') }));

    expect(await screen.findByRole('alert')).toHaveTextContent(DRILL_PLAYER_ERROR_MESSAGES.score);
    expect(screen.queryByText(/alphaTab says/)).not.toBeInTheDocument();
    expect(playButton()).toBeDisabled();
    expect(hearIt()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Tap tempo' })).toBeDisabled();
  });
});

describe('what a drill records', () => {
  it('a minute is one free session with the drill’s key, at the BPM and meter it was played in', async () => {
    const { user, play, pause, seconds } = await openDrill();
    await user.click(screen.getByRole('button', { name: 'Faster by 5 BPM' }));
    await play();
    seconds(60);
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({
      drill: DRILL.key,
      bpm: DRILL.startBpm + 5,
      beats_per_bar: DRILL.beatsPerBar,
      beat_unit: 4,
      duration_seconds: 60,
      started_at: new Date(T0).toISOString(),
    });
  });

  it('its own sessions change neither the tempo on show nor "last time"', async () => {
    serve([freeRow()]);
    const { user, play, pause, seconds } = await openDrill();
    await waitFor(() => expect(bpm()).toHaveTextContent('92'));
    await play();
    seconds(40);
    await user.click(screen.getByRole('button', { name: 'Slower by 5 BPM' }));
    seconds(10);
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    // Logged at the 92 most of it was played at; the screen stays where the drummer put it.
    expect(logged()[0]).toMatchObject({ bpm: 92 });
    await settle();
    expect(bpm()).toHaveTextContent('87');
    expect(lastTime()).toHaveTextContent('Last time: 92 BPM · 12 min · 3 days ago');
  });

  it('says what was logged on a drill never practised before, once it is and not before', async () => {
    const { play, pause, seconds } = await openDrill();
    await waitFor(() => expect(lastTime()).toHaveTextContent('No practice logged yet'));
    await play();
    seconds(20);
    await pause();
    await settle();
    // Too short to be a session: nothing has been logged, whatever has been played.
    expect(lastTime()).toHaveTextContent('No practice logged yet');
    await play();
    seconds(130);
    expect(lastTime()).toHaveTextContent('No practice logged yet');
    await pause();
    await waitFor(() => expect(lastTime()).toHaveTextContent(/^Today: 2 min on this drill$/));
  });

  it('adds today’s time beside where the drill was begun, with last time as it was', async () => {
    serve([
      freeRow({ id: 'a', started_at: daysAgo(9), bpm: 70 }),
      freeRow({ id: 'b', started_at: daysAgo(3), bpm: 92 }),
    ]);
    const { play, pause, seconds } = await openDrill();
    await waitFor(() => expect(today()).toHaveTextContent(/^Started at 70 BPM$/));
    await play();
    seconds(45);
    await pause();
    await waitFor(() => expect(today()).toHaveTextContent(/^Today: <1 min · Started at 70 BPM$/));
    expect(lastTime()).toHaveTextContent('Last time: 92 BPM · 12 min · 3 days ago');
  });

  it('the next drill ends one session and opens another player, each under its own key', async () => {
    const { user, load, play, pause, seconds } = await openDrill();
    await play();
    seconds(45);
    const next = screen.getByRole('link', { name: `Next drill: ${NEXT.name}` });
    await user.click(next);

    expect(await screen.findByRole('heading', { level: 1, name: NEXT.name })).toBeInTheDocument();
    await waitFor(() => expect(engines).toHaveLength(2));
    expect(engines[0]!.destroy).toHaveBeenCalled();
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ drill: DRILL.key, duration_seconds: 45 });
    // The button pressed is still there, with focus, now naming the drill after.
    expect(next).toHaveFocus();
    expect(next).not.toHaveAccessibleName(`Next drill: ${NEXT.name}`);
    expect(screen.getByTestId('location')).toHaveTextContent(`/practice/drills/${NEXT.key}`);

    await load();
    expect(bpm()).toHaveTextContent(String(NEXT.startBpm));
    await play();
    seconds(35);
    await pause();
    await waitFor(() => expect(logged()).toHaveLength(2));
    expect(logged()[1]).toMatchObject({ drill: NEXT.key, duration_seconds: 35 });
  });

  it('two short goes on two drills are neither one’s practice', async () => {
    const { user, load, play, pause, seconds } = await openDrill();
    await play();
    seconds(20);
    await user.click(screen.getByRole('link', { name: /^Next drill/ }));
    await waitFor(() => expect(engines).toHaveLength(2));
    await load();
    await play();
    seconds(20);
    await pause();
    await settle();
    expect(logged()).toEqual([]);
  });

  it('time with nothing sounding isn’t counted and is said: the click at 0 and the part silent', async () => {
    const { user, play, pause, seconds } = await openDrill();
    setVolume(0);
    // Paused, there is nothing to say yet.
    expect(uncounted()).toBeEmptyDOMElement();
    await play();
    seconds(60);
    expect(uncounted()).toHaveTextContent(SILENT_UNCOUNTED_COPY);

    // The part heard is something to play to: from here it counts, with the click still at 0.
    await user.click(hearIt());
    expect(uncounted()).toBeEmptyDOMElement();
    seconds(40);
    await pause();
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 40 });
  });

  it('time asleep isn’t counted, nor a play that never became sound', async () => {
    const { play, pause, seconds, asleep } = await openDrill();
    await play();
    seconds(40);
    asleep(1800);
    await pause();
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 40 });

    await play();
    asleep(600);
    await pause();
    await settle();
    expect(logged()).toHaveLength(1);
  });

  it('left running it pauses itself, says so, and the session ends there', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    vi.setSystemTime(T0);
    window.__drumPalFreeIdleMs = 60_000;
    const { engine, play } = await openDrill();
    await play();
    act(() => engine().runFor(90_000, (ms) => vi.advanceTimersByTime(ms)));
    act(() => engine().fire('stateChanged', { playing: false }));

    expect(engine().stop).toHaveBeenCalled();
    expect(screen.getByTestId('idle-paused')).toHaveTextContent(IDLE_PAUSED_COPY);
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]!.duration_seconds).toBeLessThanOrEqual(60);
  });

  it('leaving the screen mid-drill logs what was played', async () => {
    const { play, seconds, leave } = await openDrill();
    await play();
    seconds(50);
    leave();
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ drill: DRILL.key, duration_seconds: 50 });
  });
});

describe('a backing under a drill', () => {
  const bands = () =>
    within(backing())
      .getAllByRole('option')
      .map((option) => option.textContent);
  /** The band the engine was last given. */
  const playing = (engine: FakePlayerEngine) => engine.setBacking.mock.lastCall?.[0]?.key ?? null;
  const bandVolume = (percent: number) =>
    fireEvent.change(screen.getByRole('slider', { name: 'Backing volume' }), {
      target: { value: String(percent) },
    });

  it('is none until one is chosen, with nothing on the page that would act on none', async () => {
    const { engine } = await openDrill();
    expect(backing()).toHaveValue('');
    expect(bands()).toEqual([
      'None',
      'Straight-eighths rock',
      'Funk in E',
      'Pop progression',
      'Reggae one-drop',
      'Bossa nova',
    ]);
    expect(engine().setBacking).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Band drums' })).not.toBeInTheDocument();
    expect(screen.queryByRole('slider', { name: 'Backing volume' })).not.toBeInTheDocument();
  });

  it('isn’t offered on a drill no band fits', async () => {
    await openDrill('/practice/drills/four-over-three');
    expect(screen.queryByRole('combobox', { name: 'Backing' })).not.toBeInTheDocument();
  });

  it('is chosen, changed and dropped with playback going on, the click with it and the tempo its own', async () => {
    const { engine, user, play } = await openDrill();
    await user.click(screen.getByRole('button', { name: 'Faster by 5 BPM' }));
    await play();
    const restarts = engine().restartCalls();
    await user.selectOptions(backing(), 'rock');
    expect(playing(engine())).toBe('rock');
    await user.selectOptions(backing(), 'reggae');
    expect(playing(engine())).toBe('reggae');
    expect(playButton()).toHaveTextContent('Pause');
    // A band's own tempo is nothing to a drill, and the steps go as far as without one.
    expect(bpm()).toHaveTextContent(String(DRILL.startBpm + 5));
    await user.click(screen.getByRole('button', { name: /^Type a tempo/ }));
    await user.clear(screen.getByRole('textbox', { name: 'BPM' }));
    await user.type(screen.getByRole('textbox', { name: 'BPM' }), '999{Enter}');
    expect(bpm()).toHaveTextContent('240');
    expect(engine().setSpeed).toHaveBeenLastCalledWith(ratioOfBpm(240));
    await user.selectOptions(backing(), '');
    expect(playing(engine())).toBeNull();
    expect(engine().restartCalls()).toBe(restarts);
    expect(engine().setMetronomeVolume).toHaveBeenLastCalledWith(0.8);
  });

  it('has its drums off until asked for, apart from "Hear it"', async () => {
    const { engine, user } = await openDrill();
    await user.selectOptions(backing(), 'rock');
    expect(bandDrums()).toHaveAttribute('aria-pressed', 'false');
    expect(engine().setBackingMix).toHaveBeenLastCalledWith({ volume: 1, drumsMuted: true });
    await user.click(bandDrums());
    expect(engine().setBackingMix).toHaveBeenLastCalledWith({ volume: 1, drumsMuted: false });
    expect(engine().soundingTracks(1)).toEqual([]);
    await user.click(hearIt());
    expect(engine().soundingTracks(1)).toEqual([0]);
    expect(bandDrums()).toHaveAttribute('aria-pressed', 'true');
  });

  it('is on the next drill too, in its first MIDI, and silent until Play', async () => {
    const { engine, user, load } = await openDrill();
    await user.selectOptions(backing(), 'funk');
    await user.click(bandDrums());
    bandVolume(50);
    await user.click(screen.getByRole('link', { name: /^Next drill/ }));
    await waitFor(() => expect(engines).toHaveLength(2));
    // As loud as it was left from the first MIDI on: never at its full level first.
    await waitFor(() => expect(engine().loadScore).toHaveBeenCalled());
    for (const [mix] of engine().setBackingMix.mock.calls) expect(mix.volume).toBe(0.25);
    expect(engine().setBackingMix.mock.invocationCallOrder[0]!).toBeLessThan(
      engine().loadScore.mock.invocationCallOrder[0]!,
    );
    await load();
    expect(screen.getByRole('slider', { name: 'Backing volume' })).toHaveValue('50');
    expect(backing()).toHaveValue('funk');
    expect(bandDrums()).toHaveAttribute('aria-pressed', 'true');
    expect(engine().setBacking).toHaveBeenCalledTimes(1);
    expect(engine().setBacking.mock.invocationCallOrder[0]!).toBeLessThan(
      engine().loadScore.mock.invocationCallOrder[0]!,
    );
    expect(engine().play).not.toHaveBeenCalled();
  });

  it('is never in what is recorded, and a band heard with the click at 0 counts', async () => {
    const { user, play, pause, seconds } = await openDrill();
    await user.selectOptions(backing(), 'rock');
    setVolume(0);
    await play();
    seconds(40);
    expect(uncounted()).toBeEmptyDOMElement();
    bandVolume(0);
    expect(uncounted()).toHaveTextContent(BAND_UNCOUNTED_COPY);
    seconds(60);
    bandVolume(50);
    expect(uncounted()).toBeEmptyDOMElement();
    seconds(20);
    await pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({
      drill: DRILL.key,
      bpm: DRILL.startBpm,
      beats_per_bar: 4,
      beat_unit: 4,
      duration_seconds: 60,
    });
    expect(JSON.stringify(logged()[0])).not.toContain('rock');
  });

  it('a change of band mid-drill is one session, and dropping it with the click at 0 is silence', async () => {
    const { user, play, pause, seconds } = await openDrill();
    await play();
    seconds(20);
    await user.selectOptions(backing(), 'rock');
    seconds(20);
    setVolume(0);
    await user.selectOptions(backing(), '');
    expect(uncounted()).toHaveTextContent(SILENT_UNCOUNTED_COPY);
    seconds(60);
    await pause();
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 40 });
  });

  it('can’t be changed once nothing will play', async () => {
    const { engine } = await openDrill();
    act(() => engine().fire('error', { error: new Error('no') }));
    expect(backing()).toBeDisabled();
  });
});

describe('getting to a drill and back', () => {
  it('goes round its group with the address replaced, and back to the list it came from', async () => {
    const last = GROUP.at(-1)!;
    const { user } = await openDrill(`/practice/drills/${last.key}?group=${last.group}`);
    const nav = screen.getByRole('navigation', { name: 'Drills in this group' });
    expect(nav).toHaveTextContent(`${GROUP.length} of ${GROUP.length}`);
    expect(screen.getByRole('link', { name: 'Drills' })).toHaveAttribute(
      'href',
      `/practice/drills?group=${last.group}`,
    );
    await user.click(within(nav).getByRole('link', { name: `Next drill: ${GROUP[0]!.name}` }));
    expect(screen.getByTestId('location')).toHaveTextContent(
      `/practice/drills/${GROUP[0]!.key}?group=${last.group}`,
    );
  });

  /** From Free practice to the list (a stand-in for each) and into the drill, as the app's links go. */
  async function fromTheList(listPath: string) {
    renderRoutes(
      <>
        <Route path="/practice" element={<Link to={listPath}>To the list</Link>} />
        <Route
          path="/practice/drills"
          element={
            <Link to={drillPath(DRILL.key)} state={FROM_DRILLS_STATE}>
              To the drill
            </Link>
          }
        />
        <Route path="/practice/drills/:drillKey" element={<DrillPage />} />
      </>,
      { path: '/practice' },
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('link', { name: 'To the list' }));
    await user.click(screen.getByRole('link', { name: 'To the drill' }));
    await screen.findByRole('heading', { level: 1, name: DRILL.name });
    return user;
  }
  const back = () => screen.getByRole('link', { name: 'Drills' });
  const location = () => screen.getByTestId('location');

  it('goes back to the list as the browser would, from the next drill along too', async () => {
    // The list's own address, which the drill's link here doesn't carry: only Back has it.
    const user = await fromTheList('/practice/drills?q=diddle&kept=1');
    await user.click(screen.getByRole('link', { name: /^Next drill/ }));
    await screen.findByRole('heading', { level: 1, name: NEXT.name });
    await user.click(back());
    expect(location()).toHaveTextContent('/practice/drills?q=diddle&kept=1');
  });

  it('goes back once, however fast it is pressed', async () => {
    await fromTheList('/practice/drills?kept=1');
    const link = back();
    act(() => {
      fireEvent.click(link);
      fireEvent.click(link);
    });
    expect(location()).toHaveTextContent('/practice/drills?kept=1');
  });

  it('is a plain link to the list for a drill opened by its address', async () => {
    const { user } = await openDrill(`/practice/drills/${DRILL.key}?group=diddles&q=single`);
    expect(back()).toHaveAttribute('href', '/practice/drills?group=diddles&q=single');
    await user.click(back());
    expect(location()).toHaveTextContent('/practice/drills?group=diddles&q=single');
  });

  it.each(['no-such-drill', 'constructor', 'SINGLE-PARADIDDLE'])(
    'says so at an address with no drill, with the way back: %s',
    async (key) => {
      renderRoutes(<Route path="/practice/drills/:drillKey" element={<DrillPage />} />, {
        path: `/practice/drills/${key}`,
      });
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Drill not found' }),
      ).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Go to Drills' })).toHaveAttribute(
        'href',
        '/practice/drills',
      );
      // The address is never read back out: only the test's own location says it.
      expect(screen.getAllByText(new RegExp(key))).toEqual([screen.getByTestId('location')]);
      expect(engines).toEqual([]);
    },
  );

  it('opens offline with nothing read yet, on the defaults', async () => {
    act(() => onlineManager.setOnline(false));
    await openDrill();
    expect(bpm()).toHaveTextContent(String(DRILL.startBpm));
    expect(playButton()).toBeEnabled();
  });
});
