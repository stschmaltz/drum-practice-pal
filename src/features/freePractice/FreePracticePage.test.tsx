import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { onlineManager } from '@tanstack/react-query';
import { Route } from 'react-router';
import type { BarTicks } from '@/features/player/barTicks';
import type { Meter } from '@/features/player/countIn';
import type { EngineMount } from '@/features/player/playerEngine';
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
import { renderRoutes, settle, testQueryClient } from '@/test/render';
import { clickSectionOf, clickSections, type FreeMeter } from './clickScore';
import { clickScoreBytes } from './clickScoreFile';
import { FreePracticePage } from './FreePracticePage';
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

function serve({ settings = settingsRow, free = [] as FreeRow[] } = {}) {
  served.settings = ok(settings);
  served.free = free;
  queryResult.mockImplementation(async (call: QueryCall) => {
    if (call.table === 'user_settings') return served.settings;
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
  for (const { meter, startBar, endBar, quarterTempo } of clickSections()) {
    const length = meter.beatsPerBar * ((QUARTER_TICKS * 4) / meter.beatUnit);
    for (let barNumber = startBar; barNumber <= endBar; barNumber++) {
      bars.push({ barIndex: barNumber - 1, start: tick, end: tick + length });
      barTempos.push(quarterTempo);
      barMeters.push({ beats: meter.beatsPerBar, beatValue: meter.beatUnit });
      tick += length;
    }
  }
  return { barCount: bars.length, trackCount: 1, bars, barTempos, barMeters };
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

/** Opens the page; `loaded` false leaves the player still loading its sounds. */
async function openPage({ loaded = true, queryClient = testQueryClient() } = {}) {
  renderRoutes(<Route path="/practice" element={<FreePracticePage />} />, {
    path: '/practice',
    queryClient,
  });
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
    /** Moves the clock; nothing else is on a timer. */
    seconds: (count: number) => vi.setSystemTime(Date.now() + count * 1000),
  };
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
    expect(screen.getByTestId('beat-display')).toHaveAttribute('data-beat', '');
    expect(engine.play).not.toHaveBeenCalled();
    expect(today()).toHaveTextContent('');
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
    const display = () => screen.getByTestId('beat-display');
    const marksOn = () =>
      screen.getAllByTestId('beat-mark').map((mark) => mark.getAttribute('data-on'));
    await play();
    const { startTick } = sectionTicks(FOUR_FOUR);

    act(() => engine.fire('position', { tick: startTick }));
    expect(display()).toHaveAttribute('data-beat', '1');
    expect(screen.getByTestId('beat-number')).toHaveTextContent('1');
    expect(marksOn()).toEqual(['true', 'false', 'false', 'false']);

    act(() => engine.fire('position', { tick: startTick + 2 * QUARTER_TICKS + 5 }));
    expect(display()).toHaveAttribute('data-beat', '3');
    expect(marksOn()).toEqual(['false', 'false', 'true', 'false']);

    await pause();
    expect(display()).toHaveAttribute('data-beat', '');
    expect(marksOn()).toEqual(['false', 'false', 'false', 'false']);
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
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    vi.setSystemTime(T0);
    window.__drumPalFreeIdleMs = 60 * 60 * 1000;
  });

  const minutes = (count: number) => act(() => vi.advanceTimersByTime(count * 60_000));
  const idleLine = () => screen.getByTestId('idle-paused');

  it('untouched for an hour, it pauses itself, says so, and the session ends there', async () => {
    const { engine, play, answer } = await openPage();
    await play();
    expect(idleLine()).toHaveTextContent('');

    minutes(59);
    expect(engine.stop).not.toHaveBeenCalled();
    minutes(1);
    expect(engine.stop).toHaveBeenCalledTimes(1);
    answer(false);

    expect(idleLine()).toHaveTextContent(IDLE_PAUSED_COPY);
    expect(idleLine()).toHaveAttribute('role', 'status');
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 3600 });
  });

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
    const { engine, play, answer } = await openPage();
    await play();

    // The laptop slept: the clock is five hours on when anything next runs.
    vi.setSystemTime(T0 + 5 * 60 * 60 * 1000);
    minutes(1);
    expect(engine.stop).toHaveBeenCalledTimes(1);
    answer(false);

    await waitFor(() => expect(logged()).toHaveLength(1));
    // An hour from the start, to the second (the clock runs on a little while the test does).
    expect(logged()[0]).toMatchObject({ duration_seconds: 3600 });
    expect(Date.parse(String(logged()[0]!.started_at)) - T0).toBeLessThan(2000);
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
