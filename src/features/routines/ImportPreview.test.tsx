import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { practiceKeys } from '@/features/freePractice/freePractices';
import { queryResult, resetFakeSupabase } from '@/test/fakeSupabase';
import { testQueryClient, wrapperFor } from '@/test/render';
import { ImportPreview } from './ImportPreview';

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
