import type { ReactNode } from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { onlineManager, QueryClient } from '@tanstack/react-query';
import { Route } from 'react-router';
import type { Song } from '@/features/library/songForm';
import { songKeys } from '@/features/library/useSongs';
import type { Loop } from '@/features/loops/loopForm';
import { loopKeys } from '@/features/loops/loopKeys';
import { offlineDb } from '@/features/offline/offlineDb';
import { restoredCacheIsStale } from '@/features/offline/queryPersister';
import type { EngineMount } from '@/features/player/playerEngine';
import { readVisitSittings } from '@/features/practice/visitSittings';
import type { Settings } from '@/features/settings/settingsForm';
import { songFilePath } from '@/lib/schema';
import {
  opArgs,
  queryResult,
  resetFakeSupabase,
  storageResult,
  type FakeResult,
  type QueryCall,
  type StorageCall,
} from '@/test/fakeSupabase';
import { FakePlayerEngine, startOfBar, TEMPO_CHANGE_BAR_TEMPOS } from '@/test/fakePlayerEngine';
import { loopRow, loopTable, type LoopTable } from '@/test/loopTable';
import { historyBack, renderRoutes, RouteMarker, settle, testQueryClient } from '@/test/render';
import { LoopPracticePage } from './LoopPracticePage';
import { SongOverviewPage } from './SongOverviewPage';
import { FRESH_READ_WAIT_MS } from './useGaveUpWaiting';
import { loopTarget } from '@/features/practice/sessionTracker';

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
const SONG = '11111111-1111-4111-8111-111111111111';
const CHORUS_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const VERSE_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const MISSING_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const song: Song = {
  id: SONG,
  title: 'Tempo Change',
  artist: 'Fixture Band',
  original_tempo: 120,
  bar_count: 16,
  drum_track_index: 1,
  created_at: '2026-11-20T12:00:00Z',
};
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
  week_starts_on: 1,
};
// 90 BPM from bar 9 (the tempo-change fixture): 71% of it is 64 BPM.
const chorus = loopRow(CHORUS_ID, {
  song_id: SONG,
  name: 'Chorus fill',
  start_bar: 9,
  end_bar: 12,
  speed_ratio: 0.708333,
});
const verse = loopRow(VERSE_ID, { song_id: SONG, name: 'Verse', start_bar: 1, end_bar: 2 });

const ok = (data: unknown): FakeResult => ({ data, error: null });
let loops: LoopTable = loopTable();

function serve(saved: Loop[] = [chorus, verse]) {
  loops = loopTable(saved);
  queryResult.mockImplementation(async (call) => {
    if (call.table === 'user_settings') return ok(settingsRow);
    if (call.table === 'loops') return loops.answer(call);
    if (
      call.table === 'practice_sessions' ||
      call.table === 'song_sessions' ||
      call.table === 'outside_practice'
    )
      return ok([]);
    return ok(song);
  });
  storageResult.mockImplementation(async ({ method, args }: StorageCall) =>
    method === 'download' && args[0] === songFilePath(USER, SONG)
      ? ok(new Blob([new Uint8Array([1, 2, 3])]))
      : ok({}),
  );
}

function renderPracticeWithClient(
  loopId: string,
  queryClient?: QueryClient,
  before?: string[],
  /** The song's route, when a test wants the real overview there. */
  songRoute: ReactNode = <Route path="/songs/:id" element={<RouteMarker name="song overview" />} />,
) {
  const { queryClient: client } = renderRoutes(
    <>
      <Route path="/songs/:id/loops/:loopId" element={<LoopPracticePage />} />
      {songRoute}
    </>,
    { path: `/songs/${SONG}/loops/${loopId}`, queryClient, before },
  );
  return { user: userEvent.setup(), queryClient: client };
}

function renderPractice(loopId: string, queryClient?: QueryClient, before?: string[]) {
  return renderPracticeWithClient(loopId, queryClient, before).user;
}

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

const playButton = () => screen.getByRole('button', { name: /^(Play|Pause)$/ });
const speed = () => screen.getByTestId('practice-speed');
const location = () => screen.getByTestId('location');

/**
 * Loads the score and sounds. Waits for Play to be on unless `beforeTheLoop`: then the loops
 * read is held, and Play stays off until the loop is open (16 Test bug 1).
 */
async function loadPlayer({ beforeTheLoop = false } = {}) {
  await waitFor(() => expect(engines[0]?.loadScore).toHaveBeenCalled());
  const engine = engines[0]!;
  act(() =>
    engine.finishLoading({ barCount: 16, trackCount: 3, barTempos: TEMPO_CHANGE_BAR_TEMPOS }),
  );
  if (beforeTheLoop) await settle();
  else await waitFor(() => expect(playButton()).toBeEnabled());
  return engine;
}

beforeEach(() => {
  resetFakeSupabase();
  engines.length = 0;
});

describe('LoopPracticePage', () => {
  it('sets the loop up at its saved speed, ready for Play, without starting playback', async () => {
    serve();
    const user = renderPractice(CHORUS_ID);
    const engine = await loadPlayer();

    expect(screen.getByRole('heading', { level: 1, name: 'Chorus fill' })).toBeInTheDocument();
    await waitFor(() => expect(speed()).toHaveTextContent('71%'));
    expect(
      within(screen.getByRole('group', { name: 'Loop speed' })).getByText('64 BPM'),
    ).toBeVisible();
    expect(screen.getByTestId('practice-to-full-speed')).toHaveTextContent('29% to full speed');
    expect(screen.getByTestId('practice-progress')).toHaveTextContent(
      'Bars 9 to 12 · 0:00 · 0 passes',
    );
    expect(engine.setPlaybackRange).toHaveBeenLastCalledWith({
      startTick: startOfBar(9),
      endTick: startOfBar(13),
    });
    expect(engine.setLooping).toHaveBeenLastCalledWith(true);
    expect(engine.play).not.toHaveBeenCalled();

    await user.click(playButton());
    expect(engine.play).toHaveBeenCalledTimes(1);
    expect(engine.setSpeed).toHaveBeenLastCalledWith(0.708333);
  });

  it('has its way back to the song', async () => {
    serve();
    renderPractice(CHORUS_ID);
    expect(await screen.findByRole('link', { name: 'Tempo Change' })).toHaveAttribute(
      'href',
      `/songs/${SONG}`,
    );
  });

  it.each([
    ['none of this song’s loops', MISSING_ID],
    ['not an id', 'not-an-id'],
  ])('says the loop is not found for an id that is %s, and loads no player', async (_what, id) => {
    serve();
    renderPractice(id);
    expect(await screen.findByRole('heading', { name: 'Loop not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to the song' })).toHaveAttribute(
      'href',
      `/songs/${SONG}`,
    );
    expect(engines).toHaveLength(0);
  });

  it('nudges the speed with the round buttons and saves each nudge as it is made', async () => {
    serve();
    const user = renderPractice(CHORUS_ID);
    await loadPlayer();
    await waitFor(() => expect(speed()).toHaveTextContent('71%'));
    // Opening the loop at its saved speed is no change of speed: nothing is sent.
    await settle();
    expect(loops.sent('update')).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Faster by 5%' }));
    expect(speed()).toHaveTextContent('76%');
    await waitFor(() => expect(loops.sent('update')).toEqual([{ speed_ratio: 0.76 }]));
    expect(screen.queryByRole('button', { name: 'Save speed' })).not.toBeInTheDocument();
  });

  describe('setting the speed exactly', () => {
    const bpm = () =>
      within(screen.getByRole('group', { name: 'Loop speed' })).getByTestId('practice-bpm');

    async function openChorus() {
      serve();
      const user = renderPractice(CHORUS_ID);
      await loadPlayer();
      await waitFor(() => expect(speed()).toHaveTextContent('71%'));
      await settle();
      return user;
    }

    it('steps one BPM at a time, to the exact ratio of each whole BPM, saving each', async () => {
      const user = await openChorus();
      // 0.708333 of 90 BPM is 63.75, shown as 64.
      expect(bpm()).toHaveTextContent('64 BPM');

      await user.click(screen.getByRole('button', { name: 'Faster by 1 BPM' }));
      expect(bpm()).toHaveTextContent('65 BPM');
      await waitFor(() => expect(loops.sent('update')).toEqual([{ speed_ratio: 0.722222 }]));

      await user.click(screen.getByRole('button', { name: 'Slower by 1 BPM' }));
      await user.click(screen.getByRole('button', { name: 'Slower by 1 BPM' }));
      expect(bpm()).toHaveTextContent('63 BPM');
      await waitFor(() => expect(loops.sent('update').at(-1)).toEqual({ speed_ratio: 0.7 }));
    });

    it('takes a typed BPM: tap it, type, Enter, saved as the ratio it implies', async () => {
      const user = await openChorus();
      await user.click(screen.getByRole('button', { name: 'Type a BPM, now 64' }));
      const field = screen.getByRole('textbox', { name: 'BPM' });
      expect(field).toHaveFocus();
      await user.clear(field);
      await user.type(field, '60{Enter}');

      expect(bpm()).toHaveTextContent('60 BPM');
      expect(speed()).toHaveTextContent('67%');
      await waitFor(() => expect(loops.sent('update')).toEqual([{ speed_ratio: 0.666667 }]));
      // Back to the value, with focus on it for the next change.
      expect(screen.getByRole('button', { name: 'Type a BPM, now 60' })).toHaveFocus();
    });

    it('takes a typed percent the same way', async () => {
      const user = await openChorus();
      await user.click(screen.getByRole('button', { name: 'Type a speed, now 71%' }));
      const field = screen.getByRole('textbox', { name: 'Speed %' });
      await user.clear(field);
      await user.type(field, '85{Enter}');

      expect(speed()).toHaveTextContent('85%');
      await waitFor(() => expect(loops.sent('update')).toEqual([{ speed_ratio: 0.85 }]));
    });

    it('clamps a typed value to the bounds a loop can be saved at', async () => {
      const user = await openChorus();
      await user.click(screen.getByRole('button', { name: 'Type a speed, now 71%' }));
      await user.clear(screen.getByRole('textbox', { name: 'Speed %' }));
      await user.type(screen.getByRole('textbox', { name: 'Speed %' }), '900{Enter}');
      expect(speed()).toHaveTextContent('200%');
      await waitFor(() => expect(loops.sent('update')).toEqual([{ speed_ratio: 2 }]));
    });

    it('changes nothing for Escape, for what is not a number, or for the value left as it was', async () => {
      const user = await openChorus();
      await user.click(screen.getByRole('button', { name: 'Type a speed, now 71%' }));
      await user.clear(screen.getByRole('textbox', { name: 'Speed %' }));
      await user.type(screen.getByRole('textbox', { name: 'Speed %' }), '50{Escape}');
      expect(screen.getByRole('button', { name: 'Type a speed, now 71%' })).toHaveFocus();

      await user.click(screen.getByRole('button', { name: 'Type a speed, now 71%' }));
      await user.clear(screen.getByRole('textbox', { name: 'Speed %' }));
      await user.type(screen.getByRole('textbox', { name: 'Speed %' }), 'fast{Enter}');

      // Opened and left as it was: 71% shown must not become 0.71 over the saved 0.708333.
      await user.click(screen.getByRole('button', { name: 'Type a BPM, now 64' }));
      await user.keyboard('{Enter}');

      await settle();
      expect(speed()).toHaveTextContent('71%');
      expect(loops.sent('update')).toEqual([]);
    });
  });

  it('saves nothing when a loop key moves to another loop at its own speed', async () => {
    serve();
    const user = renderPractice(CHORUS_ID);
    await loadPlayer();
    await waitFor(() => expect(speed()).toHaveTextContent('71%'));

    await user.keyboard('{ArrowLeft}');
    expect(await screen.findByRole('heading', { level: 1, name: 'Verse' })).toBeInTheDocument();
    expect(speed()).toHaveTextContent('100%');
    await settle();
    expect(loops.sent('update')).toEqual([]);
  });

  it('asks "Mark finished?" once the speed is worked up to 100%, not for a loop opened there unpractised', async () => {
    serve([loopRow(CHORUS_ID, { ...chorus, speed_ratio: 0.9 }), verse]);
    const user = renderPractice(CHORUS_ID);
    await loadPlayer();
    await waitFor(() => expect(speed()).toHaveTextContent('90%'));
    expect(screen.queryByTestId('finish-prompt')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Faster by 5%' }));
    await settle();
    expect(screen.queryByTestId('finish-prompt')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Faster by 5%' }));
    expect(await screen.findByTestId('finish-prompt')).toHaveTextContent(
      "You're playing it at full speed",
    );

    // Verse was saved at 100% and never practised: nothing to ask about yet.
    await user.keyboard('{ArrowLeft}');
    expect(await screen.findByRole('heading', { level: 1, name: 'Verse' })).toBeInTheDocument();
    await settle();
    expect(screen.queryByTestId('finish-prompt')).not.toBeInTheDocument();
  });

  // 20 batch 8, Test (13.21, 13.35c): the practice screen's own "Mark finished?" prompt. Its
  // write is held first, so the prompt is seen to go (the loop is finished, optimistically)
  // before the refusal brings it back.
  describe('a refused "Mark finished" from the prompt', () => {
    const prompt = () => within(screen.getByTestId('finish-prompt'));
    /** What any screen says of a refused status change (the recordings' own alert aside). */
    const STATUS_REFUSAL = /Couldn't (mark the loop finished|reopen the loop)/;
    const statusWrites = () =>
      loops.sent('update').filter((sent) => (sent as Partial<Loop>).status !== undefined);

    /** Chorus fill worked up to 100%, its "Mark finished" pressed by keyboard and held. */
    async function heldFinish(songRoute?: ReactNode) {
      serve([loopRow(CHORUS_ID, { ...chorus, speed_ratio: 0.95 }), verse]);
      const { user, queryClient } = renderPracticeWithClient(
        CHORUS_ID,
        undefined,
        undefined,
        songRoute,
      );
      await loadPlayer();
      await waitFor(() => expect(speed()).toHaveTextContent('95%'));
      await user.click(screen.getByRole('button', { name: 'Faster by 5%' }));
      await screen.findByTestId('finish-prompt');
      // The speed saves itself, a write of the same loop: through before the next is held.
      await waitFor(() => expect(loops.sent('update')).toContainEqual({ speed_ratio: 1 }));
      await settle();
      const refuse = loops.holdNext('update');
      loops.failNext('update', 'nope');
      prompt().getByRole('button', { name: 'Mark finished' }).focus();
      await user.keyboard('{Enter}');
      await waitFor(() => expect(screen.queryByTestId('finish-prompt')).not.toBeInTheDocument());
      // The prompt went with the press: focus goes on to Play.
      await waitFor(() => expect(playButton()).toHaveFocus());
      const refused = async () => {
        refuse();
        await waitFor(() =>
          expect(screen.getByTestId('finish-prompt')).toHaveTextContent(
            "Couldn't mark the loop finished. Something went wrong. Try again.",
          ),
        );
      };
      return { user, queryClient, refused };
    }

    it('brings the prompt back with the reason and Dismiss, and focus stays on Play, not on <body>', async () => {
      const { refused } = await heldFinish();
      await refused();
      await settle();
      expect(document.body).not.toHaveFocus();
      expect(playButton()).toHaveFocus();
      expect(prompt().getByRole('button', { name: /^Dismiss/ })).toBeInTheDocument();
      expect(screen.getAllByRole('alert')).toHaveLength(1);
      expect(statusWrites()).toEqual([{ status: 'finished' }]);
    });

    it('with focus fallen to <body> meanwhile, the prompt coming back takes no focus', async () => {
      const { refused } = await heldFinish();
      (document.activeElement as HTMLElement).blur();
      await refused();
      await settle();
      // Pinned: nothing here hands focus on (see Bugs found); the user is where they were.
      expect(document.body).toHaveFocus();
    });

    it('Dismiss puts the message away, sends nothing, and leaves focus on the prompt’s Mark finished', async () => {
      const { user, refused } = await heldFinish();
      await refused();
      const sent = loops.sent('update').length;

      await user.click(prompt().getByRole('button', { name: /^Dismiss/ }));

      await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
      expect(prompt().queryByRole('button', { name: /^Dismiss/ })).not.toBeInTheDocument();
      expect(prompt().getByRole('button', { name: 'Mark finished' })).toHaveFocus();
      await settle();
      expect(loops.sent('update')).toHaveLength(sent);
      // The prompt still asks, and its button still works.
      await user.keyboard('{Enter}');
      await waitFor(() => expect(statusWrites()).toHaveLength(2));
    });

    it('Dismiss by keyboard leaves focus on a control of the prompt, never on <body>', async () => {
      const { user, refused } = await heldFinish();
      await refused();
      prompt()
        .getByRole('button', { name: /^Dismiss/ })
        .focus();
      await user.keyboard('{Enter}');
      await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
      expect(prompt().getByRole('button', { name: 'Mark finished' })).toHaveFocus();
    });

    it('is not said again under the loop on the song’s page: leaving the screen puts it away', async () => {
      const { user, queryClient, refused } = await heldFinish(
        <Route path="/songs/:id" element={<SongOverviewPage />} />,
      );
      await refused();
      expect(queryClient.getMutationCache().findAll({ status: 'error' })).toHaveLength(1);

      await user.click(screen.getByRole('link', { name: 'Tempo Change' }));

      const onTheGo = await screen.findByRole('list', { name: 'Loops on the go' });
      expect(within(onTheGo).getByRole('link', { name: 'Chorus fill' })).toBeInTheDocument();
      await waitFor(() =>
        expect(queryClient.getMutationCache().findAll({ status: 'error' })).toHaveLength(0),
      );
      await settle();
      expect(screen.queryByText(STATUS_REFUSAL)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Dismiss/ })).not.toBeInTheDocument();
    });

    // 20 batch 8, Review (Test's bug 1): a change made on the song's page and refused while
    // another loop's practice screen is up is not that screen's to say or to put away. The
    // song's page says it on coming back, or the loop would be back where it was, unsaid.
    it('a refusal of the song page’s change that lands on another loop’s practice screen is said on the song’s page on coming back', async () => {
      serve();
      const { user, queryClient } = renderPracticeWithClient(
        CHORUS_ID,
        undefined,
        undefined,
        <Route path="/songs/:id" element={<SongOverviewPage />} />,
      );
      await loadPlayer();
      await user.click(screen.getByRole('link', { name: 'Tempo Change' }));
      const refuse = loops.holdNext('update');
      loops.failNext('update', 'nope');
      await user.click(await screen.findByRole('button', { name: 'More actions for Verse' }));
      await user.click(screen.getByRole('menuitem', { name: 'Mark finished' }));
      await within(await screen.findByRole('list', { name: 'Mastered loops' })).findByRole('link', {
        name: 'Verse',
      });

      await user.click(screen.getByRole('link', { name: 'Practise Chorus fill' }));
      await screen.findByRole('heading', { level: 1, name: 'Chorus fill' });
      await settle();
      refuse();
      await waitFor(() =>
        expect(queryClient.getMutationCache().findAll({ status: 'error' })).toHaveLength(1),
      );
      // Nothing on the practice screen says it.
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      await user.click(screen.getByRole('link', { name: 'Tempo Change' }));

      const onTheGo = await screen.findByRole('list', { name: 'Loops on the go' });
      expect(within(onTheGo).getByRole('link', { name: 'Verse' })).toBeInTheDocument();
      await settle();
      expect(within(onTheGo).getByRole('alert')).toHaveTextContent(
        "Couldn't mark the loop finished. Something went wrong. Try again.",
      );
      expect(
        within(onTheGo).getByRole('button', { name: 'Dismiss the message about Verse' }),
      ).toBeInTheDocument();
      expect(statusWrites()).toEqual([{ status: 'finished' }]);
    });

    // The practice loop's own change, refused with no prompt up to say it (the loop is below
    // full speed): the same. It was made from the song's page on the way here.
    it('a refusal of this loop’s change with no prompt up is kept for the song’s page', async () => {
      serve();
      const { user, queryClient } = renderPracticeWithClient(
        CHORUS_ID,
        undefined,
        undefined,
        <Route path="/songs/:id" element={<SongOverviewPage />} />,
      );
      await loadPlayer();
      await user.click(screen.getByRole('link', { name: 'Tempo Change' }));
      const refuse = loops.holdNext('update');
      loops.failNext('update', 'nope');
      await user.click(await screen.findByRole('button', { name: 'More actions for Verse' }));
      await user.click(screen.getByRole('menuitem', { name: 'Mark finished' }));
      const mastered = await screen.findByRole('list', { name: 'Mastered loops' });
      await user.click(within(mastered).getByRole('link', { name: 'Practise Verse' }));
      await screen.findByRole('heading', { level: 1, name: 'Verse' });
      await settle();
      refuse();
      await waitFor(() =>
        expect(queryClient.getMutationCache().findAll({ status: 'error' })).toHaveLength(1),
      );
      await settle();
      expect(screen.queryByTestId('finish-prompt')).not.toBeInTheDocument();

      await user.click(screen.getByRole('link', { name: 'Tempo Change' }));

      const onTheGo = await screen.findByRole('list', { name: 'Loops on the go' });
      expect(await within(onTheGo).findByRole('alert')).toHaveTextContent(
        "Couldn't mark the loop finished.",
      );
    });
  });

  it('moves to the next loop with a loop key, and the URL follows, replaced', async () => {
    serve();
    const user = renderPractice(CHORUS_ID);
    await loadPlayer();
    await waitFor(() => expect(speed()).toHaveTextContent('71%'));

    // The panel's order is song order: Verse (bars 1 to 2), then Chorus fill.
    await user.keyboard('{ArrowLeft}');

    expect(await screen.findByRole('heading', { level: 1, name: 'Verse' })).toBeInTheDocument();
    expect(location()).toHaveTextContent(`/songs/${SONG}/loops/${VERSE_ID}`);
    expect(speed()).toHaveTextContent('100%');
  });

  describe('the score: the loop, or the whole song', () => {
    // One button, named for what a press shows next.
    const wholeSong = () => screen.getByRole('button', { name: /^Show (whole song|the loop)$/ });
    const SHOWS_LOOP = 'Show whole song';
    const SHOWS_SONG = 'Show the loop';
    const saveForm = () => screen.getByRole('form', { name: 'New loop' });
    const tap = (engine: FakePlayerEngine, barNumber: number) =>
      act(() => engine.fire('barTapped', { barIndex: barNumber - 1 }));
    const drag = (engine: FakePlayerEngine, fromBar: number, toBar: number) =>
      act(() => {
        engine.fire('barsDragged', {
          fromBarIndex: fromBar - 1,
          toBarIndex: toBar - 1,
          done: false,
        });
        engine.fire('barsDragged', {
          fromBarIndex: fromBar - 1,
          toBarIndex: toBar - 1,
          done: true,
        });
      });

    async function openChorus(before?: string[]) {
      serve();
      const { user, queryClient } = renderPracticeWithClient(CHORUS_ID, undefined, before);
      const engine = await loadPlayer();
      await waitFor(() => expect(speed()).toHaveTextContent('71%'));
      return { user, engine, queryClient };
    }

    it('draws only the loop and a bar either side, from the first drawing on', async () => {
      const { engine } = await openChorus();
      // Chorus fill is bars 9 to 12: bars 8 to 13 are drawn, 0-based 7 to 12.
      expect(engine.setVisibleBars).toHaveBeenCalledTimes(1);
      expect(engine.setVisibleBars).toHaveBeenCalledWith({ startBarIndex: 7, endBarIndex: 12 });
      expect(engine.setVisibleBars.mock.invocationCallOrder[0]).toBeLessThan(
        engine.loadScore.mock.invocationCallOrder[0] ?? 0,
      );
      expect(wholeSong()).toHaveAccessibleName(SHOWS_LOOP);
      expect(screen.queryByRole('form', { name: 'New loop' })).not.toBeInTheDocument();
    });

    it('a tap in the loop seeks there; a tap on a bar drawn around it never leaves the loop', async () => {
      const { engine } = await openChorus();
      engine.seek.mockClear();
      tap(engine, 13);
      tap(engine, 8);
      expect(engine.seek).not.toHaveBeenCalled();
      tap(engine, 10);
      expect(engine.seek).toHaveBeenCalledWith(startOfBar(10));
      expect(engine.setPlaybackRange).toHaveBeenLastCalledWith({
        startTick: startOfBar(9),
        endTick: startOfBar(13),
      });
    });

    it('a mouse drag in the loop view picks nothing and opens no form', async () => {
      const { engine } = await openChorus();
      drag(engine, 9, 11);
      await settle();
      expect(screen.queryByRole('form', { name: 'New loop' })).not.toBeInTheDocument();
      expect(engine.setVisibleBars).toHaveBeenCalledTimes(1);
    });

    it('"Show whole song" draws every bar and keeps the loop on screen, live; again goes back to the loop', async () => {
      const { user, engine } = await openChorus();
      await user.click(playButton());
      act(() => engine.fire('stateChanged', { playing: true }));
      const restartsBefore = engine.restartCalls();

      await user.click(wholeSong());
      // The button now offers the way back, and the loop stays marked on the score.
      expect(wholeSong()).toHaveAccessibleName(SHOWS_SONG);
      expect(engine.setVisibleBars).toHaveBeenLastCalledWith(null);
      expect(engine.setHighlight).toHaveBeenLastCalledWith({ startBarIndex: 8, endBarIndex: 11 });
      expect(saveForm()).toBeInTheDocument();
      expect(screen.getByTestId('loop-bars-hint')).toHaveTextContent('Tap the first bar');

      await user.click(wholeSong());
      expect(wholeSong()).toHaveAccessibleName(SHOWS_LOOP);
      expect(engine.setVisibleBars).toHaveBeenLastCalledWith({ startBarIndex: 7, endBarIndex: 12 });
      expect(screen.queryByRole('form', { name: 'New loop' })).not.toBeInTheDocument();
      // A drawing only: the loop played on throughout.
      expect(engine.restartCalls()).toBe(restartsBefore);
      expect(engine.setPlaybackRange).toHaveBeenLastCalledWith({
        startTick: startOfBar(9),
        endTick: startOfBar(13),
      });
    });

    it('scrolls back to the loop once the new drawing is done', async () => {
      const { user, engine } = await openChorus();
      engine.scrollToBar.mockClear();
      // The new drawing hasn't finished: the engine can't scroll yet.
      engine.laidOut = false;
      await user.click(wholeSong());
      expect(engine.scrollToBar).toHaveBeenLastCalledWith(8);
      engine.laidOut = true;
      engine.scrollToBar.mockClear();
      act(() => engine.fire('rendered', undefined));
      expect(engine.scrollToBar).toHaveBeenCalledWith(8);
    });

    it('in the whole song, the bars picked are what plays, so a new loop is heard before it is saved', async () => {
      const { user, engine } = await openChorus();
      await user.click(playButton());
      act(() => engine.fire('stateChanged', { playing: true }));
      await user.click(wholeSong());
      const restartsBefore = engine.restartCalls();

      // Half a pick plays nothing new: the loop goes on.
      tap(engine, 3);
      expect(engine.setPlaybackRange).toHaveBeenLastCalledWith({
        startTick: startOfBar(9),
        endTick: startOfBar(13),
      });
      tap(engine, 5);
      expect(engine.setPlaybackRange).toHaveBeenLastCalledWith({
        startTick: startOfBar(3),
        endTick: startOfBar(6),
      });
      expect(engine.restartCalls()).toBe(restartsBefore);

      // Back to the loop: its own bars play again.
      await user.click(wholeSong());
      expect(engine.setPlaybackRange).toHaveBeenLastCalledWith({
        startTick: startOfBar(9),
        endTick: startOfBar(13),
      });
    });

    /** In the whole song, picks the bars, names the loop and presses Save as loop. */
    async function saveAs(
      { user, engine }: Awaited<ReturnType<typeof openChorus>>,
      name: string,
      firstBar: number,
      lastBar: number,
    ) {
      tap(engine, firstBar);
      tap(engine, lastBar);
      await user.type(screen.getByRole('textbox', { name: 'Name' }), name);
      await user.click(screen.getByRole('button', { name: 'Save as loop' }));
    }
    /** The choice a save leaves in the form's place: practise it now, or make another? */
    const savedChoice = (name: string) => screen.findByRole('group', { name: `Saved “${name}”` });
    const practiseNow = () => screen.getByRole('button', { name: 'Practise it now' });
    const makeAnother = () => screen.getByRole('button', { name: 'Make another loop' });

    // Shane, practising: several loops are made in one go, then practised, and it has to be
    // plain what a save did and what comes next ("right now it just sort of happens").
    it('a save asks "practise it now, or make another?" in the form’s place, and takes focus', async () => {
      const view = await openChorus([`/songs/${SONG}`]);
      await view.user.click(wholeSong());
      view.engine.seek.mockClear();
      tap(view.engine, 3);
      // A first tap only starts a pick: nothing moves.
      expect(view.engine.seek).not.toHaveBeenCalled();
      tap(view.engine, 5);
      expect(screen.getByRole('textbox', { name: 'First bar' })).toHaveValue('3');
      expect(screen.getByRole('textbox', { name: 'Last bar' })).toHaveValue('5');
      await view.user.type(screen.getByRole('textbox', { name: 'Name' }), 'Intro');
      await view.user.click(screen.getByRole('button', { name: 'Save as loop' }));

      const choice = await savedChoice('Intro');
      expect(choice).toHaveTextContent('Bars 3 to 5');
      // It replaced the form the press was in: focus is on it, not on <body>.
      expect(choice).toHaveFocus();
      expect(screen.queryByRole('form', { name: 'New loop' })).not.toBeInTheDocument();
      expect(practiseNow()).toBeInTheDocument();
      expect(makeAnother()).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Back to Chorus fill' })).toBeInTheDocument();
      // Nothing else moved: still the loop being practised, still the whole song.
      expect(screen.getByRole('heading', { level: 1, name: 'Chorus fill' })).toBeInTheDocument();
      expect(location()).toHaveTextContent(`/songs/${SONG}/loops/${CHORUS_ID}`);
      expect(wholeSong()).toHaveAccessibleName(SHOWS_SONG);
    });

    it('"Make another loop" brings back an empty form, and the second loop is its own row', async () => {
      const view = await openChorus();
      await view.user.click(wholeSong());
      await saveAs(view, 'Intro', 3, 5);
      await savedChoice('Intro');

      await view.user.click(makeAnother());
      expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('');
      expect(screen.getByRole('textbox', { name: 'First bar' })).toHaveValue('');
      // A loop has been saved here: nothing to cancel, only to finish.
      expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();

      await saveAs(view, 'Outro', 14, 15);
      expect(await savedChoice('Outro')).toHaveFocus();
      const sent = loops.sent('insert') as Loop[];
      expect(sent.map((loop) => loop.name)).toEqual(['Intro', 'Outro']);
      expect(sent[0]).toMatchObject({ start_bar: 3, end_bar: 5, speed_ratio: 0.708333 });
      // A new id, not the first one sent again.
      expect(sent[0]?.id).not.toBe(sent[1]?.id);
    });

    it('picking bars on the score while it asks is "make another": the form comes back holding them', async () => {
      const view = await openChorus();
      await view.user.click(wholeSong());
      await saveAs(view, 'Intro', 3, 5);
      await savedChoice('Intro');

      tap(view.engine, 14);
      expect(await screen.findByRole('form', { name: 'New loop' })).toBeInTheDocument();
      expect(screen.queryByRole('group', { name: 'Saved “Intro”' })).not.toBeInTheDocument();
      tap(view.engine, 15);
      expect(screen.getByRole('textbox', { name: 'First bar' })).toHaveValue('14');
      expect(screen.getByRole('textbox', { name: 'Last bar' })).toHaveValue('15');
      expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('');
    });

    it('"Practise it now" opens the loop just saved at its saved speed, replaces the URL and hands focus to Play', async () => {
      const view = await openChorus([`/songs/${SONG}`]);
      await view.user.click(wholeSong());
      await saveAs(view, 'Intro', 3, 5);
      await savedChoice('Intro');
      // The loop being practised moves on to 76%; the one saved was saved at 71%.
      await view.user.click(screen.getByRole('button', { name: 'Faster by 5%' }));
      await waitFor(() => expect(speed()).toHaveTextContent('76%'));

      await view.user.click(practiseNow());

      expect(await screen.findByRole('heading', { level: 1, name: 'Intro' })).toBeInTheDocument();
      const [sent] = loops.sent('insert') as Loop[];
      expect(location()).toHaveTextContent(`/songs/${SONG}/loops/${sent?.id}`);
      await waitFor(() => expect(speed()).toHaveTextContent('71%'));
      expect(view.engine.setSpeed).toHaveBeenLastCalledWith(0.708333);
      // The new loop plays, drawn with a bar either side; the sheet has gone.
      expect(view.engine.setPlaybackRange).toHaveBeenLastCalledWith({
        startTick: startOfBar(3),
        endTick: startOfBar(6),
      });
      await waitFor(() =>
        expect(view.engine.setVisibleBars).toHaveBeenLastCalledWith({
          startBarIndex: 1,
          endBarIndex: 5,
        }),
      );
      expect(screen.queryByRole('form', { name: 'New loop' })).not.toBeInTheDocument();
      // The button and its sheet have gone: focus is on Play, not on <body>.
      await waitFor(() => expect(playButton()).toHaveFocus());
      // Opening a loop at its own speed is no change of speed to save.
      await settle();
      expect(loops.sent('update')).toEqual([{ speed_ratio: 0.76 }]);

      historyBack();
      expect(await screen.findByText('At song overview')).toBeInTheDocument();
    });

    it('"Back to <the loop>" from the choice goes back to the loop being practised', async () => {
      const view = await openChorus();
      await view.user.click(wholeSong());
      await saveAs(view, 'Intro', 3, 5);
      await savedChoice('Intro');
      await view.user.click(screen.getByRole('button', { name: 'Back to Chorus fill' }));

      expect(wholeSong()).toHaveAccessibleName(SHOWS_LOOP);
      expect(screen.getByRole('heading', { level: 1, name: 'Chorus fill' })).toBeInTheDocument();
      expect(view.engine.setPlaybackRange).toHaveBeenLastCalledWith({
        startTick: startOfBar(9),
        endTick: startOfBar(13),
      });
      // Copilot review on #33: the button went with its sheet and focus fell to <body>.
      await waitFor(() => expect(playButton()).toHaveFocus());
    });

    it('the whole song opened again after a save starts on the form, not on an old question', async () => {
      const view = await openChorus();
      await view.user.click(wholeSong());
      await saveAs(view, 'Intro', 3, 5);
      await savedChoice('Intro');
      await view.user.click(screen.getByRole('button', { name: 'Back to Chorus fill' }));

      await view.user.click(wholeSong());
      expect(await screen.findByRole('form', { name: 'New loop' })).toBeInTheDocument();
      expect(screen.queryByRole('group', { name: 'Saved “Intro”' })).not.toBeInTheDocument();
    });

    it('a mouse drag in the whole song picks the bars', async () => {
      const { user, engine } = await openChorus();
      await user.click(wholeSong());
      drag(engine, 14, 16);
      expect(screen.getByRole('textbox', { name: 'First bar' })).toHaveValue('14');
      expect(screen.getByRole('textbox', { name: 'Last bar' })).toHaveValue('16');
    });

    it('Cancel goes back to the loop, saving nothing', async () => {
      const { user, engine } = await openChorus();
      await user.click(wholeSong());
      tap(engine, 3);
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(wholeSong()).toHaveAccessibleName(SHOWS_LOOP);
      expect(engine.setVisibleBars).toHaveBeenLastCalledWith({ startBarIndex: 7, endBarIndex: 12 });
      // The form went with its sheet: focus goes to Play, as from the sheet's other ways out.
      await waitFor(() => expect(playButton()).toHaveFocus());
      await settle();
      expect(loops.sent('insert')).toEqual([]);
    });

    it('while the save is on its way, taps pick nothing and the view stays', async () => {
      const { user, engine } = await openChorus();
      await user.click(wholeSong());
      tap(engine, 3);
      tap(engine, 4);
      await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Intro');
      const release = loops.holdNext('insert');
      await user.click(screen.getByRole('button', { name: 'Save as loop' }));
      expect(await screen.findByRole('button', { name: 'Saving…' })).toBeDisabled();

      expect(wholeSong()).toBeDisabled();
      tap(engine, 10);
      expect(screen.getByRole('textbox', { name: 'First bar' })).toHaveValue('3');

      release();
      expect(await savedChoice('Intro')).toBeInTheDocument();
      expect(loops.sent('insert')).toHaveLength(1);
    });

    it('offline, Save as loop is off and says why; a submit anyway sends nothing', async () => {
      const { user, engine } = await openChorus();
      await user.click(wholeSong());
      tap(engine, 3);
      tap(engine, 4);
      await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Intro');
      act(() => onlineManager.setOnline(false));
      expect(screen.getByRole('button', { name: 'Save as loop' })).toBeDisabled();
      expect(screen.getByText(/Loops can be saved once you're back online/)).toBeInTheDocument();
      fireEvent.submit(saveForm());
      await settle();
      expect(loops.sent('insert')).toEqual([]);
    });

    it('is off until the score is in', async () => {
      serve();
      renderPractice(CHORUS_ID);
      expect(await screen.findByRole('button', { name: 'Show whole song' })).toBeDisabled();
    });
  });

  it('waits for the loops when the score is in first, then opens the loop', async () => {
    serve();
    const release = loops.holdNext('select');
    renderPractice(CHORUS_ID);
    expect(await screen.findByText('Loading the loop…')).toBeInTheDocument();
    release();
    await loadPlayer();
    await waitFor(() => expect(speed()).toHaveTextContent('71%'));
  });

  describe('the sitting', () => {
    // Only the clock: the queries and Testing Library keep their real timers.
    beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
    afterEach(() => vi.useRealTimers());

    const progress = () => screen.getByTestId('practice-progress');
    const at = (seconds: number) => vi.setSystemTime(new Date(2026, 10, 26, 18, 0, seconds));

    /** Starts the loop playing at 18:00, with `serve()` already called. */
    async function startPlaying(routes?: Parameters<typeof renderPracticeWithClient>[3]) {
      at(0);
      const { user } = renderPracticeWithClient(CHORUS_ID, undefined, undefined, routes);
      const engine = await loadPlayer();
      await waitFor(() => expect(speed()).toHaveTextContent('71%'));
      await user.click(playButton());
      act(() => engine.fire('stateChanged', { playing: true }));
      return { user, engine };
    }
    type Playing = Awaited<ReturnType<typeof startPlaying>>;

    /** Pauses at `seconds` past 18:00. */
    async function pauseAt({ user, engine }: Playing, seconds: number) {
      at(seconds);
      await user.click(playButton());
      act(() => engine.fire('stateChanged', { playing: false }));
    }

    /** Presses Play at `seconds` past 18:00. */
    async function playAt({ user, engine }: Playing, seconds: number) {
      at(seconds);
      await user.click(playButton());
      act(() => engine.fire('stateChanged', { playing: true }));
    }

    /** The loop reaches its end and wraps, that many times. */
    const finishPasses = ({ engine }: Playing, count: number) => {
      for (let pass = 0; pass < count; pass++) act(() => engine.fire('finished', undefined));
    };

    /** Plays the loop for `seconds` (nudged 5% faster on the way) and pauses. */
    async function practise(seconds: number, routes?: Parameters<typeof startPlaying>[0]) {
      serve();
      const playing = await startPlaying(routes);
      await playing.user.click(screen.getByRole('button', { name: 'Faster by 5%' }));
      await pauseAt(playing, seconds);
      return playing;
    }

    const sessionLogs = () =>
      queryResult.mock.calls.filter(
        ([call]) =>
          call.table === 'practice_sessions' && call.ops.some((op) => op.method === 'upsert'),
      );

    /** Answers every session log through `answer`, leaving the other tables as served. After serve(). */
    function answerSessionLogs(answer: () => Promise<FakeResult>) {
      const served = queryResult.getMockImplementation()!;
      queryResult.mockImplementation(async (call) =>
        call.table === 'practice_sessions' && call.ops.some((op) => op.method === 'upsert')
          ? answer()
          : served(call),
      );
    }

    it('a pause that logs a session shows nothing', async () => {
      await practise(45);

      // The log went, and was answered: this is the moment the sheet used to come up.
      await waitFor(() => expect(sessionLogs()).toHaveLength(1));
      await settle();
      expect(screen.queryByTestId('session-complete')).not.toBeInTheDocument();
      expect(screen.queryByText(/Session complete/)).not.toBeInTheDocument();
      expect(screen.queryByTestId('session-logged')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Keep going' })).not.toBeInTheDocument();
      // Focus stays on what was pressed.
      expect(playButton()).toHaveFocus();
      expect(playButton()).toHaveAccessibleName('Play');
      expect(location()).toHaveTextContent(`/songs/${SONG}/loops/${CHORUS_ID}`);
    });

    it('counts the time and passes of every session since the loop was opened', async () => {
      serve();
      const playing = await startPlaying();
      finishPasses(playing, 1);
      await pauseAt(playing, 45);
      await waitFor(() => expect(sessionLogs()).toHaveLength(1));
      expect(progress()).toHaveTextContent('0:45 · 1 pass');

      // A minute's rest is no practice; then a second session.
      await playAt(playing, 105);
      finishPasses(playing, 2);
      await pauseAt(playing, 145);
      await waitFor(() => expect(sessionLogs()).toHaveLength(2));
      expect(progress()).toHaveTextContent('1:25 · 3 passes');
    });

    it('counts the session still open on top of the ones logged', async () => {
      serve();
      const playing = await startPlaying();
      await pauseAt(playing, 45);
      await waitFor(() => expect(sessionLogs()).toHaveLength(1));

      // Ten seconds more, too short to log: still part of the sitting.
      await playAt(playing, 60);
      finishPasses(playing, 1);
      await pauseAt(playing, 70);
      expect(progress()).toHaveTextContent('0:55 · 1 pass');
      await settle();
      expect(sessionLogs()).toHaveLength(1);
    });

    it('starts again when a loop key moves to another loop', async () => {
      serve();
      const playing = await startPlaying();
      finishPasses(playing, 2);
      await pauseAt(playing, 45);
      expect(progress()).toHaveTextContent('0:45 · 2 passes');

      await playing.user.keyboard('{ArrowLeft}');

      await screen.findByRole('heading', { level: 1, name: 'Verse' });
      await waitFor(() => expect(progress()).toHaveTextContent('Bars 1 to 2 · 0:00 · 0 passes'));
    });

    it('shows nothing and logs nothing for a stretch too short to log', async () => {
      await practise(10);
      expect(progress()).toHaveTextContent('0:10');
      await settle();
      expect(sessionLogs()).toHaveLength(0);
    });

    it('a refused log still says so, with its "Try again"', async () => {
      serve();
      let refusing = true;
      answerSessionLogs(async () =>
        refusing
          ? { data: null, error: { message: 'permission denied', code: '42501' } }
          : ok(null),
      );
      const playing = await startPlaying();
      await pauseAt(playing, 45);

      expect(await screen.findByText("Couldn't save your last practice session.")).toBeVisible();
      // Not logged, but played: the sitting counts it.
      expect(progress()).toHaveTextContent('0:45');

      refusing = false;
      await playing.user.click(screen.getByRole('button', { name: 'Try again' }));
      await waitFor(() =>
        expect(
          screen.queryByText("Couldn't save your last practice session."),
        ).not.toBeInTheDocument(),
      );
    });

    it('a session ended by the page being hidden still counts once the page is back', async () => {
      serve();
      const fetchMock = vi.fn(async () => new Response(null, { status: 201 }));
      vi.stubGlobal('fetch', fetchMock);
      try {
        const playing = await startPlaying();
        at(45);
        setVisibility('hidden');
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

        // Twenty seconds in a pocket are nobody's practice.
        at(65);
        setVisibility('visible');
        await pauseAt(playing, 75);
        expect(progress()).toHaveTextContent('0:55');
      } finally {
        vi.unstubAllGlobals();
        Reflect.deleteProperty(document, 'visibilityState');
      }
    });

    describe('when the loop is left', () => {
      it('going back to the song keeps the sitting: the loop, its time, passes and both speeds', async () => {
        serve();
        const playing = await startPlaying();
        await playing.user.click(screen.getByRole('button', { name: 'Faster by 5%' }));
        finishPasses(playing, 3);
        await pauseAt(playing, 45);
        await playAt(playing, 60);
        await pauseAt(playing, 100);

        await playing.user.click(screen.getByRole('link', { name: 'Tempo Change' }));
        expect(await screen.findByText('At song overview')).toBeInTheDocument();

        expect(readVisitSittings()).toEqual([
          {
            songId: SONG,
            target: loopTarget(CHORUS_ID),
            name: 'Chorus fill',
            beganAt: expect.any(Number) as number,
            playedSeconds: 85,
            repeats: 3,
            startSpeedRatio: 0.708333,
            endSpeedRatio: 0.76,
          },
        ]);
        expect(readVisitSittings()[0]!.beganAt).toBeLessThanOrEqual(
          new Date(2026, 10, 26, 18).getTime(),
        );
      });

      it('leaving while it still plays counts the stretch that was sounding', async () => {
        serve();
        const playing = await startPlaying();
        at(50);
        await playing.user.click(screen.getByRole('link', { name: 'Tempo Change' }));
        expect(await screen.findByText('At song overview')).toBeInTheDocument();

        expect(readVisitSittings()).toMatchObject([
          { target: loopTarget(CHORUS_ID), playedSeconds: 50 },
        ]);
        // And the session is logged as it always was, by the screen's unmount.
        await waitFor(() => expect(sessionLogs()).toHaveLength(1));
      });

      it('a sitting shorter than a session needs is not kept', async () => {
        const { user } = await practise(10);
        await user.click(screen.getByRole('link', { name: 'Tempo Change' }));
        expect(await screen.findByText('At song overview')).toBeInTheDocument();
        expect(readVisitSittings()).toEqual([]);
      });

      it('another loop becoming the one open ends the sitting, and each loop has its own', async () => {
        serve();
        const playing = await startPlaying();
        await pauseAt(playing, 45);
        await playing.user.keyboard('{ArrowLeft}');
        await screen.findByRole('heading', { level: 1, name: 'Verse' });

        expect(readVisitSittings()).toMatchObject([
          { target: loopTarget(CHORUS_ID), name: 'Chorus fill', playedSeconds: 45 },
        ]);

        await waitFor(() => expect(speed()).toHaveTextContent('100%'));
        await playAt(playing, 60);
        await pauseAt(playing, 100);
        await playing.user.click(screen.getByRole('link', { name: 'Tempo Change' }));
        expect(await screen.findByText('At song overview')).toBeInTheDocument();

        expect(readVisitSittings()).toMatchObject([
          { target: loopTarget(CHORUS_ID), playedSeconds: 45, startSpeedRatio: 0.708333 },
          { target: loopTarget(VERSE_ID), name: 'Verse', playedSeconds: 40, startSpeedRatio: 1 },
        ]);
      });

      it("the song's overview sums the sitting up in the render that replaces the screen", async () => {
        const { user } = await practise(
          45,
          <Route path="/songs/:id" element={<SongOverviewPage />} />,
        );
        await waitFor(() => expect(sessionLogs()).toHaveLength(1));

        await user.click(screen.getByRole('link', { name: 'Tempo Change' }));

        // No waiting: it is there with the overview, not a frame after it.
        const summary = screen.getByTestId('visit-summary');
        expect(summary).toHaveTextContent('Chorus fill: 45 s, 71% → 76%');
        expect(await within(summary).findByText('Streak: 1 day')).toBeVisible();
      });
    });
  });

  describe('Play before the loop is open (16 Test bug 1)', () => {
    /** The sounds are in, from a list cached on an earlier visit, while the fresh read is held. */
    async function soundsInBeforeTheRead() {
      serve();
      const queryClient = testQueryClient();
      // Cached from an earlier visit, so the screen and the player open before the read.
      queryClient.setQueryData(loopKeys.forSong(USER, SONG), [
        { ...chorus, speed_ratio: 1 },
        verse,
      ]);
      const release = loops.holdNext('select');
      const user = renderPractice(CHORUS_ID, queryClient);
      await waitFor(() => expect(engines[0]?.loadScore).toHaveBeenCalled());
      const engine = engines[0]!;
      act(() =>
        engine.finishLoading({ barCount: 16, trackCount: 3, barTempos: TEMPO_CHANGE_BAR_TEMPOS }),
      );
      await settle();
      return { user, engine, release };
    }

    it('stays off while the fresh loops read is on its way, then plays the loop', async () => {
      const { user, engine, release } = await soundsInBeforeTheRead();

      // The sounds are in; the loop isn't open yet. Play is off.
      expect(playButton()).toBeDisabled();

      release();
      await waitFor(() => expect(speed()).toHaveTextContent('71%'));
      await waitFor(() => expect(playButton()).toBeEnabled());
      await user.click(playButton());
      expect(engine.play).toHaveBeenCalledTimes(1);
      expect(engine.setPlaybackRange).toHaveBeenLastCalledWith({
        startTick: startOfBar(9),
        endTick: startOfBar(13),
      });
      expect(engine.setSpeed).toHaveBeenLastCalledWith(0.708333);
    });

    it('takes Space but plays nothing in that window, and Space plays the loop once it is open', async () => {
      const { user, engine, release } = await soundsInBeforeTheRead();

      // Focus on the page, not the disabled button: the key alone has to refuse.
      expect(document.activeElement).toBe(document.body);
      await user.keyboard(' ');
      await settle();
      expect(engine.play).not.toHaveBeenCalled();

      release();
      await waitFor(() => expect(playButton()).toBeEnabled());
      await user.keyboard(' ');
      expect(engine.play).toHaveBeenCalledTimes(1);
      expect(engine.setPlaybackRange).toHaveBeenLastCalledWith({
        startTick: startOfBar(9),
        endTick: startOfBar(13),
      });
    });
  });

  describe('a loops read that hangs (Unit 20, 13.06)', () => {
    const loopsKey = loopKeys.forSong(USER, SONG);
    // Only the timers are faked, and they still run in real time, so Testing Library's
    // waits and TanStack Query work as ever; `later` jumps the wait for the fresh read.
    beforeEach(() =>
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true }),
    );
    afterEach(() => vi.useRealTimers());
    const later = (ms: number) => act(() => vi.advanceTimersByTime(ms));

    /** The screen on a list cached at 100%, the sounds in, the fresh read (71%) held. */
    async function openOnAHungRead(cached: Loop[] = [{ ...chorus, speed_ratio: 1 }, verse]) {
      serve();
      const queryClient = testQueryClient();
      queryClient.setQueryData(loopsKey, cached);
      const release = loops.holdNext('select');
      const user = renderPractice(CHORUS_ID, queryClient);
      const engine = await loadPlayer({ beforeTheLoop: true });
      return { user, engine, release, queryClient };
    }

    it('opens the loop from the cached list once the wait is over, and Play plays it', async () => {
      const { user, engine } = await openOnAHungRead();
      later(FRESH_READ_WAIT_MS - 500);
      await settle();
      expect(playButton()).toBeDisabled();
      expect(engine.setLooping).not.toHaveBeenCalledWith(true);

      later(500);

      await waitFor(() => expect(playButton()).toBeEnabled());
      expect(engine.setPlaybackRange).toHaveBeenLastCalledWith({
        startTick: startOfBar(9),
        endTick: startOfBar(13),
      });
      expect(engine.setLooping).toHaveBeenLastCalledWith(true);
      expect(engine.setSpeed).toHaveBeenLastCalledWith(1);
      await user.click(playButton());
      expect(engine.play).toHaveBeenCalledTimes(1);
    });

    it('the answer that comes after all neither opens the loop again nor restarts it, and writes nothing', async () => {
      const { user, engine, release, queryClient } = await openOnAHungRead();
      later(FRESH_READ_WAIT_MS);
      await waitFor(() => expect(playButton()).toBeEnabled());
      await user.click(playButton());
      act(() => engine.fire('stateChanged', { playing: true }));
      const before = {
        ranges: engine.setPlaybackRange.mock.calls.length,
        speeds: engine.setSpeed.mock.calls.length,
        seeks: engine.seek.mock.calls.length,
      };

      release();

      // The answer did land: the list holds the speed the other device saved.
      await waitFor(() =>
        expect(queryClient.getQueryData<Loop[]>(loopsKey)?.[0]?.speed_ratio).toBe(0.708333),
      );
      await settle();
      expect(engine.play).toHaveBeenCalledTimes(1);
      expect(engine.pause).not.toHaveBeenCalled();
      expect(engine.stop).not.toHaveBeenCalled();
      expect(engine.setPlaybackRange).toHaveBeenCalledTimes(before.ranges);
      expect(engine.setSpeed).toHaveBeenCalledTimes(before.speeds);
      expect(engine.seek).toHaveBeenCalledTimes(before.seeks);
      expect(playButton()).toHaveTextContent('Pause');
      // Still the speed it was opened at; the other device's isn't written over.
      expect(speed()).toHaveTextContent('100%');
      expect(loops.sent('update')).toEqual([]);
    });

    it('an answer inside the wait still opens the loop at the speed it brings', async () => {
      const { engine, release } = await openOnAHungRead();
      later(FRESH_READ_WAIT_MS - 500);
      release();
      await waitFor(() => expect(speed()).toHaveTextContent('71%'));
      await waitFor(() => expect(playButton()).toBeEnabled());

      later(FRESH_READ_WAIT_MS);
      await settle();
      expect(engine.setSpeed).toHaveBeenLastCalledWith(0.708333);
      // Opened once, on the answer: the wait ending afterwards opens nothing.
      expect(engine.setSpeed.mock.calls.filter(([ratio]) => ratio === 0.708333)).toHaveLength(1);
    });

    it('still waits for a loop the cached list lacks: there is nothing to open', async () => {
      serve();
      const queryClient = testQueryClient();
      queryClient.setQueryData(loopsKey, [verse]);
      const release = loops.holdNext('select');
      renderPractice(CHORUS_ID, queryClient);
      expect(await screen.findByText('Loading the loop…')).toBeInTheDocument();

      later(FRESH_READ_WAIT_MS * 2);
      await settle();
      expect(screen.getByText('Loading the loop…')).toBeInTheDocument();

      release();
      await waitFor(() =>
        expect(screen.getByRole('heading', { level: 1, name: 'Chorus fill' })).toBeVisible(),
      );
    });

    it('counts the wait from the screen opening, so sounds that come in late open the loop at once', async () => {
      serve();
      const queryClient = testQueryClient();
      queryClient.setQueryData(loopsKey, [chorus, verse]);
      loops.holdNext('select');
      renderPractice(CHORUS_ID, queryClient);
      await waitFor(() => expect(engines[0]?.loadScore).toHaveBeenCalled());
      later(FRESH_READ_WAIT_MS);

      act(() =>
        engines[0]!.finishLoading({
          barCount: 16,
          trackCount: 3,
          barTempos: TEMPO_CHANGE_BAR_TEMPOS,
        }),
      );
      await waitFor(() => expect(playButton()).toBeEnabled());
      expect(speed()).toHaveTextContent('71%');
    });

    // Unit 20 Test: the inputs the Build's list reasoned about but didn't test.

    it('a late answer carrying another device’s speed leaves the player alone; the next nudge saves the speed played here', async () => {
      const { user, engine, release, queryClient } = await openOnAHungRead();
      later(FRESH_READ_WAIT_MS);
      await waitFor(() => expect(playButton()).toBeEnabled());
      release();
      // The other device's 71% is in the list; the player still plays the cached 100%.
      await waitFor(() =>
        expect(queryClient.getQueryData<Loop[]>(loopsKey)?.[0]?.speed_ratio).toBe(0.708333),
      );
      await settle();
      expect(speed()).toHaveTextContent('100%');
      expect(loops.sent('update')).toEqual([]);

      await user.click(screen.getByRole('button', { name: 'Slower by 5%' }));

      // 5% under what is playing here, not under the speed the answer brought.
      expect(speed()).toHaveTextContent('95%');
      await waitFor(() => expect(loops.sent('update')).toEqual([{ speed_ratio: 0.95 }]));
      await waitFor(() => expect(loops.rows()[0]?.speed_ratio).toBe(0.95));
      await settle();
      expect(queryClient.getQueryData<Loop[]>(loopsKey)?.[0]?.speed_ratio).toBe(0.95);
      expect(engine.setSpeed).toHaveBeenLastCalledWith(0.95);
      expect(loops.sent('update')).toHaveLength(1);
    });

    it('a nudge while the read still hangs is saved, and the read answering with the rows from before it puts nothing back', async () => {
      serve();
      const queryClient = testQueryClient();
      queryClient.setQueryData(loopsKey, [{ ...chorus, speed_ratio: 1 }, verse]);
      // The read sent as the screen opens answers only when told to, with the rows the
      // server had when it was sent (71%): an answer older than anything done since.
      const asServed = queryResult.getMockImplementation()!;
      const isLoopsRead = (call: QueryCall) =>
        call.table === 'loops' &&
        !['insert', 'update', 'delete'].some((write) => opArgs(call, write));
      let answerTheHungRead: (() => void) | null = null;
      queryResult.mockImplementation((call) => {
        if (!isLoopsRead(call) || answerTheHungRead) return asServed(call);
        const rowsThen = loops.rows();
        return new Promise((resolve) => {
          answerTheHungRead = () => resolve(ok(rowsThen));
        });
      });
      const user = renderPractice(CHORUS_ID, queryClient);
      const engine = await loadPlayer({ beforeTheLoop: true });
      later(FRESH_READ_WAIT_MS);
      await waitFor(() => expect(playButton()).toBeEnabled());
      expect(answerTheHungRead).not.toBeNull();

      const releaseWrite = loops.holdNext('update');
      await user.click(screen.getByRole('button', { name: 'Slower by 5%' }));
      expect(speed()).toHaveTextContent('95%');
      await waitFor(() => expect(loops.sent('update')).toEqual([{ speed_ratio: 0.95 }]));

      // The hung read answers now, while the save is on its way.
      answerTheHungRead!();
      await settle();
      expect(queryClient.getQueryData<Loop[]>(loopsKey)?.[0]?.speed_ratio).toBe(0.95);
      expect(speed()).toHaveTextContent('95%');

      releaseWrite();
      await waitFor(() => expect(loops.rows()[0]?.speed_ratio).toBe(0.95));
      await settle();
      expect(queryClient.getQueryData<Loop[]>(loopsKey)?.[0]?.speed_ratio).toBe(0.95);
      expect(speed()).toHaveTextContent('95%');
      expect(engine.setSpeed).toHaveBeenLastCalledWith(0.95);
      // One save, of the nudge: nothing wrote the old speed, or the cached one, back.
      expect(loops.sent('update')).toEqual([{ speed_ratio: 0.95 }]);
    });

    // Unit 20 Review: a nudge made before the loop was open was played and then dropped
    // (nothing saved it, and the loop opened at its saved speed over it). The stepper and
    // the speed keys wait for the loop, as Play does.
    it('the speed stepper and the speed keys are off until the loop is open, so no nudge is played and then dropped', async () => {
      const { user, engine } = await openOnAHungRead();
      const stepper = within(screen.getByRole('group', { name: 'Loop speed' }));
      for (const control of stepper.getAllByRole('button')) expect(control).toBeDisabled();
      const speedsSet = engine.setSpeed.mock.calls.length;
      await user.keyboard('{ArrowDown}');
      await settle();
      expect(speed()).toHaveTextContent('100%');
      expect(engine.setSpeed).toHaveBeenCalledTimes(speedsSet);

      later(FRESH_READ_WAIT_MS);
      await waitFor(() => expect(playButton()).toBeEnabled());
      for (const control of stepper.getAllByRole('button')) expect(control).toBeEnabled();
      expect(speed()).toHaveTextContent('100%');
      expect(loops.sent('update')).toEqual([]);

      // The same key is heard once the loop is open, and what it sets is saved.
      await user.keyboard('{ArrowDown}');
      expect(speed()).toHaveTextContent('95%');
      await waitFor(() => expect(loops.sent('update')).toEqual([{ speed_ratio: 0.95 }]));
    });

    it('Space plays nothing inside the wait, and plays the loop once the wait is over', async () => {
      const { user, engine } = await openOnAHungRead();
      expect(document.activeElement).toBe(document.body);
      later(FRESH_READ_WAIT_MS - 500);
      await user.keyboard(' ');
      await settle();
      expect(engine.play).not.toHaveBeenCalled();

      later(500);
      await waitFor(() => expect(playButton()).toBeEnabled());
      await user.keyboard(' ');
      expect(engine.play).toHaveBeenCalledTimes(1);
      expect(engine.setPlaybackRange).toHaveBeenLastCalledWith({
        startTick: startOfBar(9),
        endTick: startOfBar(13),
      });
    });

    it('a loop key inside the wait opens the loop it moves to; neither the wait ending nor the answer opens the requested one over it', async () => {
      const { user, engine, release, queryClient } = await openOnAHungRead();
      expect(playButton()).toBeDisabled();

      // From no loop, "next" is the first in the panel's order: Verse, not the one the URL names.
      await user.keyboard('{ArrowRight}');
      expect(await screen.findByRole('heading', { level: 1, name: 'Verse' })).toBeInTheDocument();
      await waitFor(() => expect(location()).toHaveTextContent(`/songs/${SONG}/loops/${VERSE_ID}`));
      await waitFor(() => expect(playButton()).toBeEnabled());
      const verseRange = { startTick: startOfBar(1), endTick: startOfBar(3) };
      expect(engine.setPlaybackRange).toHaveBeenLastCalledWith(verseRange);
      await settle();
      const before = {
        ranges: engine.setPlaybackRange.mock.calls.length,
        speeds: engine.setSpeed.mock.calls.length,
        seeks: engine.seek.mock.calls.length,
      };
      const unchanged = () => {
        expect(screen.getByRole('heading', { level: 1, name: 'Verse' })).toBeInTheDocument();
        expect(engine.setPlaybackRange).toHaveBeenCalledTimes(before.ranges);
        expect(engine.setSpeed).toHaveBeenCalledTimes(before.speeds);
        expect(engine.seek).toHaveBeenCalledTimes(before.seeks);
        expect(location()).toHaveTextContent(`/songs/${SONG}/loops/${VERSE_ID}`);
      };

      // The wait ends, for the loop the URL named first and for the one it names now.
      later(FRESH_READ_WAIT_MS * 2);
      await settle();
      unchanged();

      release();
      await waitFor(() =>
        expect(queryClient.getQueryData<Loop[]>(loopsKey)?.[0]?.speed_ratio).toBe(0.708333),
      );
      await settle();
      unchanged();
      expect(loops.sent('update')).toEqual([]);

      await user.click(playButton());
      expect(engine.play).toHaveBeenCalledTimes(1);
      expect(engine.setPlaybackRange).toHaveBeenLastCalledWith(verseRange);
    });
  });

  describe('a loop deleted on another device', () => {
    it('says the loop is gone once a read lacks it, and lets the player go', async () => {
      serve();
      const { queryClient } = renderPracticeWithClient(CHORUS_ID);
      const engine = await loadPlayer();
      await waitFor(() => expect(speed()).toHaveTextContent('71%'));

      loops.setRows([verse]);
      await act(() => queryClient.invalidateQueries({ queryKey: loopKeys.forSong(USER, SONG) }));

      expect(await screen.findByRole('heading', { name: 'Loop not found' })).toBeVisible();
      expect(engine.destroy).toHaveBeenCalled();
    });

    it('keeps the loop and the player when a background read fails', async () => {
      serve();
      const { queryClient } = renderPracticeWithClient(CHORUS_ID);
      const engine = await loadPlayer();
      await waitFor(() => expect(speed()).toHaveTextContent('71%'));

      loops.failNext('select', 'offline');
      await act(() => queryClient.invalidateQueries({ queryKey: loopKeys.forSong(USER, SONG) }));

      await waitFor(() =>
        expect(queryClient.getQueryState(loopKeys.forSong(USER, SONG))?.status).toBe('error'),
      );
      expect(screen.getByRole('heading', { level: 1, name: 'Chorus fill' })).toBeVisible();
      expect(engine.destroy).not.toHaveBeenCalled();
      expect(playButton()).toBeEnabled();
    });
  });

  it('Back after a loop key goes to the song, not to the loop before', async () => {
    serve();
    const user = renderPractice(CHORUS_ID, undefined, [`/songs/${SONG}`]);
    await loadPlayer();
    await waitFor(() => expect(speed()).toHaveTextContent('71%'));
    await user.keyboard('{ArrowLeft}');
    await waitFor(() => expect(location()).toHaveTextContent(`/songs/${SONG}/loops/${VERSE_ID}`));

    historyBack();
    expect(await screen.findByText('At song overview')).toBeInTheDocument();
  });

  describe('with a list cached from an earlier visit', () => {
    const loopsKey = loopKeys.forSong(USER, SONG);

    it('opens a loop another device saved since: the cached list lacks it, the read brings it', async () => {
      serve();
      const queryClient = testQueryClient();
      queryClient.setQueryData(loopsKey, [verse]);
      const release = loops.holdNext('select');
      renderPractice(CHORUS_ID, queryClient);
      expect(await screen.findByText('Loading the loop…')).toBeInTheDocument();

      release();

      expect(await screen.findByRole('heading', { level: 1, name: 'Chorus fill' })).toBeVisible();
      await loadPlayer();
      await waitFor(() => expect(speed()).toHaveTextContent('71%'));
    });

    it('opens at the speed another device saved since, not the cached one', async () => {
      serve();
      const queryClient = testQueryClient();
      queryClient.setQueryData(loopsKey, [{ ...chorus, speed_ratio: 1 }, verse]);
      const release = loops.holdNext('select');
      renderPractice(CHORUS_ID, queryClient);
      await loadPlayer({ beforeTheLoop: true });
      expect(speed()).toHaveTextContent('100%');

      release();

      await waitFor(() => expect(speed()).toHaveTextContent('71%'));
      await waitFor(() => expect(playButton()).toBeEnabled());
    });

    it('opens on a cold start offline, from the restored cache', async () => {
      serve();
      const queryClient = testQueryClient();
      queryClient.setQueryData(songKeys.detail(USER, SONG), song);
      queryClient.setQueryData(loopsKey, [chorus, verse]);
      restoredCacheIsStale(queryClient);
      await offlineDb.songFiles.put({
        userId: USER,
        songId: SONG,
        bytes: new Uint8Array([1, 2, 3]),
      });
      act(() => onlineManager.setOnline(false));

      renderPractice(CHORUS_ID, queryClient);
      await loadPlayer();

      await waitFor(() => expect(speed()).toHaveTextContent('71%'));
      expect(queryClient.getQueryState(loopsKey)?.fetchStatus).toBe('paused');
      expect(queryResult).not.toHaveBeenCalled();
    });

    it('offline with nothing cached says so', async () => {
      serve();
      const queryClient = testQueryClient();
      queryClient.setQueryData(songKeys.detail(USER, SONG), song);
      act(() => onlineManager.setOnline(false));
      renderPractice(CHORUS_ID, queryClient);
      expect(
        await screen.findByText("This song's loops haven't been opened on this device yet."),
      ).toBeInTheDocument();
    });
  });
});
