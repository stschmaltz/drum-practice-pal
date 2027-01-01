import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { practiceKeys } from '@/features/freePractice/freePractices';
import { queryResult, resetFakeSupabase } from '@/test/fakeSupabase';
import { testQueryClient, wrapperFor } from '@/test/render';
import { ImportPreview } from './ImportPreview';
import type { PortablePlan, PortableRoutine } from './portablePlan';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);
beforeEach(resetFakeSupabase);

it('includes a named practice created on another device just before matching', async () => {
  const client = testQueryClient();
  client.setQueryDefaults([], { staleTime: Infinity });
  client.setQueryData(practiceKeys.list('user-1'), []);
  queryResult.mockResolvedValue({ data: [{ id: 'new', name: 'Singles' }], error: null });
  render(
    <ImportPreview
      plan={{
        version: 1,
        routines: [
          {
            name: 'Warm up',
            steps: [
              { kind: 'click', label: 'Hands', targetKey: 'hands', beatsPerBar: 4, beatUnit: 4 },
            ],
          },
        ],
      }}
      saved={[]}
      canSave
      close={vi.fn()}
      onSave={vi.fn()}
    />,
    { wrapper: wrapperFor(client) },
  );
  await userEvent.setup().click(screen.getByRole('button', { name: 'Match hands' }));
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Singles' }));
  expect(screen.getByRole('button', { name: 'Clear match hands' })).toBeVisible();
});

it('previews one session in a month and saves only the chosen session', async () => {
  const user = userEvent.setup();
  const save = vi.fn();
  render(
    <ImportPreview
      plan={{
        version: 1,
        routines: Array.from({ length: 16 }, (_, i) => ({
          name: 'Session ' + (i + 1),
          steps: [
            { kind: 'loop', label: 'Riff', targetKey: 'riff', minutes: 20, cue: 'Keep time' },
            { kind: 'tab', label: 'Track', targetKey: 'track-' + i, minutes: 10 },
            ...Array.from({ length: 3 }, () => ({
              kind: 'click' as const,
              label: 'Pulse',
              beatsPerBar: 4,
              beatUnit: 4,
              minutes: 10,
            })),
          ],
        })),
      }}
      saved={[]}
      canSave
      close={vi.fn()}
      onSave={save}
    />,
    { wrapper: wrapperFor(testQueryClient()) },
  );
  const status = screen.getByRole('status');
  expect(status).toHaveTextContent('80 steps · 16 hr');
  expect(status).toHaveTextContent('0 of 17 items matched');
  expect(screen.queryByText('Keep time')).toBeNull();
  const button = (name: string) => screen.getByRole('button', { name });
  await user.click(button('Steps for 16. Session 16'));
  expect(screen.getByText('Keep time')).toBeVisible();
  await user.click(button('Clear selection'));
  expect(screen.queryByRole('region', { name: 'Materials' })).toBeNull();
  expect(button('Save selected')).toBeDisabled();
  await user.click(screen.getByRole('checkbox', { name: '16. Session 16' }));
  expect(status).toHaveTextContent('1 of 16 selected');
  expect(status).toHaveTextContent('5 steps · 60 min');
  expect(status).toHaveTextContent('0 of 2 items matched');
  expect(screen.queryByRole('button', { name: 'Match track-0' })).toBeNull();
  expect(button('Match track-15')).toBeVisible();
  await user.click(button('Save selected'));
  expect(save).toHaveBeenCalledWith([expect.objectContaining({ name: 'Session 16' })]);
});

it('closing an inapplicable picker on deselection releases Save and preserves prior matches', async () => {
  const user = userEvent.setup();
  queryResult.mockResolvedValue({ data: [{ id: 'new', name: 'Singles' }], error: null });
  render(
    <ImportPreview
      plan={{
        version: 1,
        routines: ['hands', 'feet'].map((key) => ({
          name: key,
          steps: [{ kind: 'click', label: key, targetKey: key, beatsPerBar: 4, beatUnit: 4 }],
        })),
      }}
      saved={[]}
      canSave
      close={vi.fn()}
      onSave={vi.fn()}
    />,
    { wrapper: wrapperFor(testQueryClient()) },
  );
  await user.click(screen.getByRole('button', { name: 'Match hands' }));
  await user.click(await screen.findByRole('button', { name: 'Singles' }));
  await user.click(screen.getByRole('button', { name: 'Match feet' }));
  expect(screen.getByRole('button', { name: 'Save selected' })).toBeDisabled();
  await user.click(screen.getByRole('checkbox', { name: '2. feet' }));
  expect(screen.queryByRole('region', { name: 'Match practice' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Save selected' })).toBeEnabled();
  expect(screen.getByRole('status')).toHaveTextContent('1 of 1 item matched');
  await user.click(screen.getByRole('button', { name: 'Select all' }));
  expect(screen.getByRole('status')).toHaveTextContent('1 of 2 items matched');
});

function preview(routines: PortableRoutine[]) {
  const plan: PortablePlan = { version: 1, routines };
  const onSave = vi.fn();
  render(<ImportPreview plan={plan} saved={[]} canSave close={vi.fn()} onSave={onSave} />, {
    wrapper: wrapperFor(testQueryClient()),
  });
  return { user: userEvent.setup(), onSave };
}

it('draws a large file a page of materials at a time and still saves every step', async () => {
  const steps = Array.from({ length: 60 }, (_, i) => ({
    kind: 'tab' as const,
    label: 'Chart ' + (i + 1),
  }));
  const { user, onSave } = preview([
    { name: 'One', steps },
    { name: 'Two', steps },
  ]);
  const matches = () => screen.getAllByRole('button', { name: /^Match / });
  expect(matches()).toHaveLength(50);
  await user.click(screen.getByRole('button', { name: 'Show 50 more materials' }));
  expect(matches()).toHaveLength(100);
  expect(matches()[50]).toHaveFocus();
  await user.click(screen.getByRole('button', { name: 'Show 20 more materials' }));
  expect(matches()).toHaveLength(120);
  expect(matches()[100]).toHaveFocus();
  expect(screen.queryByRole('button', { name: /more materials/ })).toBeNull();

  await user.click(screen.getByRole('button', { name: 'Save selected' }));
  const [writes] = onSave.mock.calls[0]!;
  expect(writes.map((w: { steps: unknown[] }) => w.steps.length)).toEqual([60, 60]);
});

it('opens the steps of a plan with several routines on request, and a single one at once', async () => {
  const step = (label: string) => ({ kind: 'groove' as const, grooveKey: 'rock', label });
  const { user } = preview([
    { name: 'One', steps: [step('Left')] },
    { name: 'Two', steps: [step('Right')] },
  ]);
  expect(screen.queryByText(/Left|Right/)).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Steps for 2. Two' }));
  expect(screen.getByText(/Right/)).toBeVisible();
  expect(screen.queryByText(/Left/)).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Steps for 2. Two' }));
  expect(screen.queryByText(/Right/)).toBeNull();

  cleanup();
  preview([{ name: 'Only', steps: [step('Both hands')] }]);
  expect(screen.getByText(/Both hands/)).toBeVisible();
});
