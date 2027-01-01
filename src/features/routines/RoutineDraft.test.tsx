import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { RoutineDraft } from './RoutineDraft';
import type { RoutineStep } from './routine';

const click: Omit<RoutineStep, 'id'> = {
  practiceId: 'a',
  label: 'Doubles',
  grooveKey: null,
  meter: { beatsPerBar: 4, beatUnit: 4 },
  minutes: null,
  suggestedBpm: 105,
  cue: '',
};

function setup() {
  const onStart = vi.fn();
  const changed = vi.fn<(steps: RoutineStep[]) => void>();
  function Draft({ current = click, locked = false }) {
    const [steps, setSteps] = useState<RoutineStep[]>([]);
    return (
      <RoutineDraft
        steps={steps}
        current={current}
        onChange={(next) => {
          changed(next);
          setSteps(next);
        }}
        onStart={onStart}
        startDisabled={locked}
      />
    );
  }
  const { rerender } = render(<Draft />);
  return {
    user: userEvent.setup(),
    steps: () => changed.mock.calls.at(-1)?.[0] ?? [],
    onStart,
    update: (current: typeof click, locked = false) =>
      rerender(<Draft current={current} locked={locked} />),
  };
}

const button = (name: string) => screen.getByRole('button', { name });
const row = (index: number) => within(screen.getAllByRole('listitem')[index]!);

it('keeps the visit temporary, accepts an unnamed setup and gates Start until ready', async () => {
  const { user, onStart, steps, update } = setup();
  expect(screen.getByRole('region', { name: 'Routine draft' })).toBeVisible();
  expect(screen.getByText(/this visit/i)).toBeVisible();
  await user.click(button('Start'));
  expect(onStart).not.toHaveBeenCalled();
  const unnamed = { ...click, practiceId: null, label: 'Just practising' };
  update(unnamed, true);
  await user.click(button('Add current'));
  expect(steps()[0]).toMatchObject(unnamed);
  await user.click(button('Start'));
  expect(onStart).not.toHaveBeenCalled();
  update(unnamed);
  await user.click(button('Start'));
  expect(onStart).toHaveBeenCalledOnce();
});

it('preserves occurrence IDs, cues and duration through repeat, reorder and removal', async () => {
  const { user, steps } = setup();
  await user.click(button('Add current'));
  const id = steps()[0]!.id;
  await user.click(screen.getByText('5 min'));
  await user.type(screen.getByRole('textbox'), 'Quiet');
  await user.click(button('Duplicate'));
  const copy = steps()[1]!;
  expect(copy.id).not.toBe(id);
  expect(copy).toMatchObject({ minutes: 5, cue: 'Quiet' });
  await user.click(row(1).getByText('10 min'));
  await user.type(row(1).getByRole('textbox'), ' finish');
  await user.click(row(1).getByRole('button', { name: 'Move up' }));
  expect(steps()[0]).toMatchObject({ id: copy.id, minutes: 10, cue: 'Quiet finish' });
  expect(steps()[1]).toMatchObject({ id, minutes: 5, cue: 'Quiet' });
  await user.click(row(0).getByRole('button', { name: 'Move down' }));
  await user.click(row(0).getByRole('button', { name: 'Remove' }));
  expect(steps()).toHaveLength(1);
  expect(row(0).getByRole('textbox')).toHaveValue('Quiet finish');
  expect(row(0).getByRole('radio', { name: '10 min' })).toBeChecked();
  await user.click(row(0).getByText('Untimed'));
  expect(steps()[0]?.minutes).toBeNull();
  await user.click(button('Remove'));
  expect(button('Add current')).toHaveFocus();
  expect(button('Start')).toBeDisabled();
});

it('can pick a custom duration again after a preset or Untimed', async () => {
  const { user, steps, update } = setup();
  update({ ...click, minutes: 3 });
  await user.click(button('Add current'));
  const other = row(0).getByRole('combobox', { name: 'Other duration in minutes' });
  expect(other).toHaveValue('3');
  expect(row(0).queryByRole('radio', { checked: true })).toBeNull();
  await user.click(row(0).getByText('5 min'));
  expect(other).toHaveValue('');
  expect(steps()[0]?.minutes).toBe(5);
  await user.selectOptions(other, '3');
  expect(steps()[0]?.minutes).toBe(3);
  await user.click(row(0).getByText('Untimed'));
  expect(other).toHaveValue('');
  expect(steps()[0]?.minutes).toBeNull();
  await user.selectOptions(other, '1');
  expect(steps()[0]?.minutes).toBe(1);
  await user.selectOptions(other, '180');
  expect(steps()[0]?.minutes).toBe(180);
  expect(row(0).queryByRole('radio', { checked: true })).toBeNull();
});

it('keeps a suggestion separate from a new dial value and never offers a BPM for grooves', async () => {
  const { user, steps, update } = setup();
  await user.click(button('Add current'));
  update({ ...click, suggestedBpm: 119 });
  expect(steps()[0]?.suggestedBpm).toBe(105);
  await user.click(screen.getByRole('checkbox', { name: /105 BPM/ }));
  expect(steps()[0]?.suggestedBpm).toBeNull();
  await user.click(screen.getByRole('checkbox'));
  expect(steps()[0]?.suggestedBpm).toBe(119);
  update({ ...click, grooveKey: 'funk', suggestedBpm: null });
  await user.click(button('Add current'));
  expect(row(1).getByText(/Funk in E/)).toBeVisible();
  expect(row(1).queryByRole('checkbox')).not.toBeInTheDocument();
  expect(steps()[1]?.suggestedBpm).toBeNull();
});

it('can undo opting out of a click suggestion while the current target is a backing', async () => {
  const { user, steps, update } = setup();
  await user.click(button('Add current'));
  update({ ...click, grooveKey: 'funk', suggestedBpm: null });
  await user.click(screen.getByRole('checkbox'));
  expect(steps()[0]?.suggestedBpm).toBeNull();
  expect(screen.getByRole('checkbox')).toHaveFocus();
  await user.keyboard(' ');
  expect(steps()[0]?.suggestedBpm).toBe(105);
});
