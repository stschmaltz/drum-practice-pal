import { useState } from 'react';
import { onlineManager } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_FREE_METER } from '@/features/freePractice/clickScore';
import { songKeys } from '@/features/library/useSongs';
import { loopKeys } from '@/features/loops/loopKeys';
import { songLinkKeys } from '@/features/recordings/songLinkKeys';
import { queryResult, resetFakeSupabase } from '@/test/fakeSupabase';
import { spotifyLink, videoLink, VIDEO_ID } from '@/test/linkTable';
import { loopRow } from '@/test/loopTable';
import { settle, testQueryClient, wrapperFor } from '@/test/render';
import { SongStepPicker } from './SongStepPicker';
import { RoutineDraft } from './RoutineDraft';
import type { RoutineStep } from './routine';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);
beforeEach(resetFakeSupabase);

const song = {
  id: 'song-a',
  title: 'Night',
  artist: 'Band Alpha',
  drum_track_index: 0,
  original_tempo: 120,
  bar_count: 20,
  created_at: '2026-01-01',
};
const other = { ...song, id: 'song-b', artist: 'Band Bravo', drum_track_index: null };
const songs = songKeys.forUser('user-1');
const sourceKey = loopKeys.forSong('user-1', song.id);
const linksKey = songLinkKeys.forSong('user-1', song.id);

function openMatch(client = testQueryClient()) {
  client.setQueryDefaults([], { staleTime: Infinity });
  client.setQueryData(songs, [song]);
  render(<SongStepPicker required={{ kind: 'first' }} onPick={vi.fn()} onCancel={vi.fn()} />, {
    wrapper: wrapperFor(client),
  });
}

it('includes a chart added on another device just before matching a plan', async () => {
  queryResult.mockResolvedValue({
    data: [
      { ...song, loops: [] },
      { ...other, loops: [] },
    ],
    error: null,
  });
  openMatch();
  expect(await screen.findByRole('button', { name: 'Night · Band Bravo' })).toBeVisible();
});

it.each([
  ['loop', loopRow('fill', { song_id: song.id, name: 'Fill' }), /Fill/],
  ['recording', videoLink('original', { song_id: song.id }), /Original/],
] as const)('refreshes the %s choices on a cached chart when matching', async (kind, row, name) => {
  const client = testQueryClient();
  client.setQueryDefaults([], { staleTime: Infinity });
  client.setQueryData(songs, [song]);
  client.setQueryData(sourceKey, []);
  client.setQueryData(linksKey, []);
  queryResult
    .mockResolvedValueOnce({ data: [{ ...song, loops: [] }], error: null })
    .mockResolvedValue({ data: [row], error: null });
  render(<SongStepPicker required={{ kind }} onPick={vi.fn()} onCancel={vi.fn()} />, {
    wrapper: wrapperFor(client),
  });
  await userEvent.setup().click(await screen.findByRole('button', { name: /Night/ }));
  expect(await screen.findByRole('button', { name })).toBeVisible();
});

it('keeps cached charts available when matching offline', async () => {
  onlineManager.setOnline(false);
  openMatch();
  expect(await screen.findByRole('button', { name: 'Night · Band Alpha' })).toBeVisible();
  await settle();
  expect(queryResult).not.toHaveBeenCalled();
});

it.each([songKeys.plays, songKeys.writes])(
  'keeps optimistic song data during a pending write (%#)',
  async (key) => {
    const client = testQueryClient();
    let finish!: () => void;
    const waiting = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const write = client
      .getMutationCache()
      .build(client, {
        mutationKey: key('user-1'),
        mutationFn: () => waiting,
      })
      .execute(undefined);
    try {
      openMatch(client);
      expect(await screen.findByRole('button', { name: 'Night · Band Alpha' })).toBeVisible();
      await settle();
      expect(queryResult).not.toHaveBeenCalled();
    } finally {
      finish();
      await write;
    }
  },
);

function openDraft() {
  const client = testQueryClient();
  client.setQueryDefaults([], { staleTime: Infinity });
  client.setQueryData(songs, [song, other]);
  client.setQueryData(sourceKey, [
    loopRow('fill', { song_id: song.id, name: 'Fill', speed_ratio: 0.8 }),
  ]);
  client.setQueryData(linksKey, [
    videoLink('original', { song_id: song.id }),
    spotifyLink('drumless', { song_id: song.id }),
    videoLink('more', { song_id: song.id, kind: 'other' }),
  ]);
  const save = vi.fn();
  function Editor() {
    const [steps, setSteps] = useState<RoutineStep[]>([]);
    return (
      <RoutineDraft
        steps={steps}
        current={{
          label: 'Just practising',
          grooveKey: null,
          practiceId: null,
          suggestedBpm: 100,
          meter: DEFAULT_FREE_METER,
          cue: '',
          minutes: null,
        }}
        onChange={setSteps}
        onStart={() => save(steps)}
        onClose={() => {}}
      />
    );
  }
  render(<Editor />, { wrapper: wrapperFor(client) });
  const user = userEvent.setup();
  const press = async (name: string) => user.click(await screen.findByRole('button', { name }));
  async function choose(title = 'Night · Band Alpha') {
    await press('Add song');
    await press(title);
  }
  return { client, user, press, choose, save };
}

it('combines explicit tab, First listen, loop and recording identities without suggesting a click tempo', async () => {
  const { choose, press, save } = openDraft();
  await choose();
  expect(screen.queryByRole('button', { name: 'Drumless' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Other' })).toBeNull();
  await press('Whole tab');
  await choose();
  await press('First listen');
  await choose();
  await press('Fill · Bars 5 to 8 · 80%');
  await choose();
  await press('Original');
  expect(screen.queryByRole('checkbox')).toBeNull();
  await press('Start');
  const steps: RoutineStep[] = save.mock.calls[0]![0];
  expect(steps.map((step) => step.song)).toEqual([
    { kind: 'tab', songId: song.id },
    { kind: 'first', songId: song.id },
    { kind: 'loop', songId: song.id, loopId: 'fill' },
    {
      kind: 'recording',
      songId: song.id,
      kindName: 'original',
      linkId: 'original',
      videoId: VIDEO_ID,
    },
  ]);
  expect(steps.every((step) => step.suggestedBpm === null)).toBe(true);
  expect(new Set(steps.map((step) => step.id)).size).toBe(4);
});

it('can add the other song with the same title offline without cached loops or recordings', async () => {
  onlineManager.setOnline(false);
  const { choose, press, save } = openDraft();
  await choose('Night · Band Bravo');
  expect(screen.queryByRole('button', { name: 'First listen' })).toBeNull();
  await press('Whole tab');
  await press('Start');
  expect(save).toHaveBeenCalledWith([
    expect.objectContaining({ song: { kind: 'tab', songId: other.id } }),
  ]);
  await settle();
  expect(queryResult).not.toHaveBeenCalled();
});

it('drops a removed selection, lets the drummer cancel and returns focus without adding anything', async () => {
  const { choose, press, client } = openDraft();
  await choose();
  expect(screen.getByRole('button', { name: 'Whole tab' })).toBeVisible();
  act(() => client.setQueryData(songs, [other]));
  expect(await screen.findByRole('button', { name: 'Night · Band Bravo' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Whole tab' })).toBeNull();
  await press('Cancel');
  expect(screen.getByRole('button', { name: 'Add song' })).toHaveFocus();
  expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled();
});

it('filters by artist and keeps separate cue and timing for repeated sources', async () => {
  const { user, client, press, save } = openDraft();
  client.setQueryData(sourceKey, [
    loopRow('fill', { song_id: song.id, name: 'Outro', start_bar: 6, end_bar: 6 }),
  ]);
  await press('Add song');
  await user.type(screen.getByRole('searchbox', { name: 'Find a song' }), 'alpha');
  expect(screen.queryByRole('button', { name: 'Night · Band Bravo' })).toBeNull();
  await press('Night · Band Alpha');
  await press('Outro · Bar 6 · 100%');
  expect(
    screen.getByRole('heading', { name: '1. Night · Band Alpha · Outro · Bar 6' }),
  ).toHaveFocus();
  await user.click(screen.getByText('5 min'));
  await press('Duplicate');
  await user.type(screen.getAllByLabelText('Instruction (optional)')[1]!, 'From memory');
  await user.click(screen.getAllByText('10 min')[1]!);
  await user.click(screen.getAllByRole('button', { name: 'Move down' })[0]!);
  await press('Start');
  const steps: RoutineStep[] = save.mock.calls[0]![0];
  expect(steps[0]?.song).toEqual(steps[1]?.song);
  expect(steps[0]?.id).not.toEqual(steps[1]?.id);
  expect(steps.map(({ minutes, cue }) => [minutes, cue])).toEqual([
    [10, 'From memory'],
    [5, ''],
  ]);
});
