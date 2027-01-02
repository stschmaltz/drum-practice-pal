import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { onlineManager } from '@tanstack/react-query';
import { Route } from 'react-router';
import { FRESH_READ_WAIT_MS } from '@/features/song/useGaveUpWaiting';
import { queryResult, resetFakeSupabase, type QueryCall } from '@/test/fakeSupabase';
import { renderRoutes, settle } from '@/test/render';
import { DRILLS, drillOf, drillsInGroup } from './catalogue';
import { DRILL_GROUPS } from './drill';
import { drillGroupName } from './drillList';
import { DrillsPage } from './DrillsPage';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);

const NOW = new Date(2026, 11, 20, 18);
const row = (drill: string | null, daysAgo: number, bpm: number) => ({
  id: `free-${drill}-${daysAgo}`,
  started_at: new Date(2026, 11, 20 - daysAgo, 12).toISOString(),
  duration_seconds: 600,
  bpm,
  beats_per_bar: 4,
  beat_unit: 4,
  drill,
});

function serve(free: unknown[] | Promise<unknown[]> | 'fails') {
  queryResult.mockImplementation(async (call: QueryCall) => {
    if (call.table !== 'free_sessions') return { data: [], error: null };
    if (free === 'fails') return { data: null, error: { message: 'no', code: 'XX000' } };
    return { data: await free, error: null };
  });
}

const open = (path = '/practice/drills') =>
  renderRoutes(<Route path="/practice/drills" element={<DrillsPage />} />, { path });
const section = (name: string) => screen.getByRole('region', { name });
const rowsOf = (list: HTMLElement) =>
  within(list)
    .getAllByRole('link')
    .map((link) => link.textContent);
const searchField = () => screen.getByRole('searchbox', { name: 'Search by name' });
const groupSelect = () => screen.getByRole('combobox', { name: 'Show' });

beforeEach(() => {
  resetFakeSupabase();
  serve([]);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe('the list of drills', () => {
  it('has every drill under its group, each with what it trains and the way to it', async () => {
    open();
    const flams = await screen.findByRole('region', { name: drillGroupName('flams') });
    for (const { key, name } of DRILL_GROUPS) {
      expect(within(section(name)).getAllByRole('listitem')).toHaveLength(
        drillsInGroup(key).length,
      );
    }
    const flam = drillsInGroup('flams')[0]!;
    const link = within(flams).getAllByRole('link')[0]!;
    expect(link).toHaveTextContent(`${flam.name} ${flam.trains}`);
    expect(link).toHaveAttribute('href', `/practice/drills/${flam.key}`);
    // Nothing practised: no "Lately" and no "Last".
    expect(screen.queryByRole('region', { name: 'Lately' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Last:/)).not.toBeInTheDocument();
  });

  it('puts what was practised last on top, with the BPM and the day, and in its group too', async () => {
    serve([
      row('single-paradiddle', 9, 70),
      row('flam-tap', 5, 60),
      row('single-paradiddle', 3, 92),
      row('gone-since', 1, 100),
      row(null, 0, 180),
    ]);
    open();
    const lately = await screen.findByRole('region', { name: 'Lately' });
    expect(rowsOf(lately)).toEqual([
      expect.stringMatching(/^Single paradiddle .*Last: 92 BPM · 3 days ago$/),
      expect.stringMatching(/^Flam tap .*Last: 60 BPM · 5 days ago$/),
    ]);
    expect(rowsOf(section(drillGroupName('diddles')))[0]).toMatch(/Last: 92 BPM/);
  });

  it('shows one group, kept in the address and carried to the drill', async () => {
    serve([row('single-paradiddle', 3, 92)]);
    open();
    await screen.findByRole('region', { name: 'Lately' });
    await userEvent.setup().selectOptions(groupSelect(), 'flams');

    expect(screen.getByTestId('location')).toHaveTextContent('/practice/drills?group=flams');
    expect(screen.getAllByRole('listitem')).toHaveLength(drillsInGroup('flams').length);
    expect(screen.queryByRole('region', { name: 'Lately' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('listitem')[0]!.querySelector('a')).toHaveAttribute(
      'href',
      `/practice/drills/${drillsInGroup('flams')[0]!.key}?group=flams`,
    );

    await userEvent.setup().selectOptions(groupSelect(), '');
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/practice\/drills$/);
  });

  it('finds drills by name over every group, in the address, with no "Lately" in the way', async () => {
    serve([row('single-paradiddle', 3, 92), row('flam-tap', 1, 60)]);
    open();
    await screen.findByRole('region', { name: 'Lately' });
    const user = userEvent.setup();
    await user.type(searchField(), 'paradiddle');

    expect(screen.getByTestId('location')).toHaveTextContent('/practice/drills?q=paradiddle');
    expect(screen.getAllByRole('listitem')).toHaveLength(12);
    expect(screen.queryByRole('region', { name: 'Lately' })).not.toBeInTheDocument();
    // Still under their groups, and a group with none isn't there.
    expect(section(drillGroupName('diddles'))).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: drillGroupName('timing') })).toBeNull();
    const first = within(screen.getAllByRole('listitem')[0]!).getByRole('link');
    expect(first.getAttribute('href')).toMatch(/\?q=paradiddle$/);
    expect(searchField()).toHaveFocus();

    await user.clear(searchField());
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/practice\/drills$/);
    expect(screen.getByRole('region', { name: 'Lately' })).toBeInTheDocument();
  });

  it('puts the group with the plainest match first', async () => {
    open('/practice/drills?q=doubles');
    await waitFor(() => expect(screen.getAllByRole('listitem').length).toBeGreaterThan(0));
    const headings = screen.getAllByRole('heading', { level: 2 }).map((each) => each.textContent);
    expect(headings.slice(0, 2)).toEqual([drillGroupName('doubles'), drillGroupName('rolls')]);
    expect(rowsOf(section(drillGroupName('doubles')))[0]).toMatch(/^Doubles in sixteenths/);
    expect(rowsOf(section(drillGroupName('rolls')))[0]).toMatch(/^Double stroke open roll/);
  });

  it('searches within the group on show, and says so plainly when nothing matches', async () => {
    open('/practice/drills?group=flams&q=paradiddle');
    await waitFor(() => expect(screen.getAllByRole('listitem').length).toBeGreaterThan(0));
    expect(searchField()).toHaveValue('paradiddle');
    for (const text of rowsOf(screen.getByRole('list'))) expect(text).toMatch(/^Flam paradiddle/);

    const user = userEvent.setup();
    await user.type(searchField(), ' <b>polka');
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
    expect(screen.getByText('No drills in this group match your search.')).toBeInTheDocument();
    await user.selectOptions(groupSelect(), '');
    expect(screen.getByText('No drills match your search.')).toBeInTheDocument();
    expect(screen.queryByText(/polka/, { selector: 'p' })).not.toBeInTheDocument();
  });

  it('shows every drill for a group the address made up', async () => {
    open('/practice/drills?group=polkas');
    await screen.findByRole('region', { name: drillGroupName('flams') });
    expect(groupSelect()).toHaveValue('');
    expect(screen.queryByText(/polkas/, { selector: 'p, h1, h2, option' })).not.toBeInTheDocument();
  });

  it('is there at once offline with nothing cached, saying what it can’t know', async () => {
    act(() => onlineManager.setOnline(false));
    open();
    expect(screen.getAllByRole('listitem')).toHaveLength(DRILLS.length);
    expect(screen.getByText(/couldn't be read/)).toBeInTheDocument();
  });

  it('is there when the read fails', async () => {
    serve('fails');
    open();
    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(DRILLS.length));
    expect(screen.getByText(/couldn't be read/)).toBeInTheDocument();
  });

  it('gives up on a read that hangs, and never moves under a finger when it lands after all', async () => {
    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'clearTimeout'],
      shouldAdvanceTime: true,
    });
    let land: (rows: unknown[]) => void = () => {};
    serve(new Promise<unknown[]>((resolve) => (land = resolve)));
    open();
    await settle();
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();

    act(() => vi.advanceTimersByTime(FRESH_READ_WAIT_MS));
    expect(screen.getAllByRole('listitem')).toHaveLength(DRILLS.length);
    const before = screen.getAllByRole('link').map((link) => link.textContent);

    land([row('single-paradiddle', 3, 92)]);
    await settle();
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(before);
  });

  it('names no drill the catalogue lacks', () => {
    expect(drillOf('gone-since')).toBeNull();
  });
});
