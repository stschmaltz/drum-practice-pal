import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route } from 'react-router';
import { it, vi, expect, beforeEach } from 'vitest';
import { queryResult, resetFakeSupabase } from '@/test/fakeSupabase';
import { renderRoutes } from '@/test/render';
import { StatsPage } from './StatsPage';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);
beforeEach(resetFakeSupabase);

const names = Array.from({ length: 7 }, (_, i) => ({ id: String(i), name: `Exercise ${i}` }));
const now = new Date();
function free(id: string, practice_id: string | null, daysAgo: number, bpm: number) {
  return {
    id,
    practice_id,
    started_at: new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - daysAgo,
      12,
    ).toISOString(),
    bpm,
    beats_per_bar: 4,
    beat_unit: 4,
    duration_seconds: 540,
    last_click_bpm: 170,
    last_click_beats_per_bar: 4,
    last_click_beat_unit: 4,
  };
}
function renderPage(fail = false) {
  const sessions = [
    ...names.map((row) => free(row.id, row.id, 1, 105)),
    free('earlier', '0', 9, 120),
    free('unnamed', null, 1, 124),
  ];
  queryResult.mockImplementation(async ({ table }) => {
    if (table === 'free_practices' && fail) {
      fail = false;
      return { data: null, error: { message: 'private' } };
    }
    const data =
      table === 'free_practices'
        ? names
        : table === 'free_sessions'
          ? sessions
          : table === 'user_settings'
            ? { week_starts_on: 1 }
            : [];
    return { data, error: null };
  });
  renderRoutes(<Route path="/stats" element={<StatsPage />} />, { path: '/stats' });
  return userEvent.setup();
}
it('ranks named time within the period while keeping the first and latest working tempos over all days', async () => {
  const user = renderPage();
  const list = within(await screen.findByRole('list', { name: 'Practice tempo' }));
  const rows = list.getAllByRole('listitem');
  expect(rows).toHaveLength(6);
  expect(rows[0]).toHaveTextContent('Exercise 0');
  expect(rows[0]).toHaveTextContent('120 → 105 BPM');
  expect(rows[0]).toHaveTextContent('18 min · 2 days');
  expect(rows[1]).toHaveTextContent('105 BPM');
  expect(rows[1]).not.toHaveTextContent('→');
  expect(list.getAllByTestId('sparkline')).toHaveLength(6);
  expect(rows[0]!.querySelector('circle')).toHaveClass('fill-selected-line');
  expect(screen.getAllByTestId('practice-time')[0]).toHaveTextContent('Exercise 09 min');
  expect(screen.getByTestId('free-time')).toHaveTextContent('Free practice9 min');
  await user.click(screen.getByRole('radio', { name: 'All time' }));
  expect(screen.getAllByTestId('practice-time')[0]).toHaveTextContent('Exercise 018 min');
  await user.click(screen.getByRole('button', { name: 'Show all 7 practices' }));
  expect(list.getAllByRole('listitem')).toHaveLength(7);
});
it('shows time once even when names fail and allows a retry', async () => {
  const user = renderPage(true);
  expect(await screen.findByRole('alert')).toHaveTextContent(/practice names/i);
  expect(screen.getByTestId('free-time')).toHaveTextContent('Free practice1 h 12 min');
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findAllByTestId('practice-time')).toHaveLength(7);
  expect(screen.getByTestId('free-time')).toHaveTextContent('Free practice9 min');
});
