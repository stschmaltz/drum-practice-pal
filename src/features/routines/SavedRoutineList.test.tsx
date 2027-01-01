import { createRef } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { SavedRoutineList } from './SavedRoutineList';
import type { SavedRoutine } from './savedRoutine';

function session(day: number): SavedRoutine {
  const step = {
    id: 'hands',
    label: 'Hands',
    practiceId: null,
    grooveKey: null,
    meter: { beatsPerBar: 4, beatUnit: 4 },
    suggestedBpm: null,
    minutes: 5,
    cue: 'Start softly',
  };
  return {
    id: String(day),
    revision: 1,
    name: 'Session ' + day,
    steps: [
      step,
      { ...step, id: 'feet', label: 'Feet', minutes: 10, cue: 'Keep time' },
      { ...step, id: 'song', label: 'Encore', unavailable: 'tab', minutes: null, cue: '' },
    ],
  };
}

const month = Array.from({ length: 16 }, (_, index) => session(index + 1));

function setup() {
  const props = {
    plans: month,
    hasDraft: false,
    writable: true,
    canStart: () => true,
    onStart: vi.fn(),
    onEdit: vi.fn(),
    onDuplicate: vi.fn(),
    deletion: {
      plan: null,
      cancelRef: createRef<HTMLButtonElement>(),
      request: vi.fn(),
      cancel: vi.fn(),
      remove: vi.fn(),
    },
  };
  const view = render(<SavedRoutineList {...props} />);
  return { props, view, user: userEvent.setup() };
}

it('finds a session in a month, previews its full order and starts the chosen day only', async () => {
  const { props, user } = setup();
  const search = screen.getByRole('searchbox', { name: 'Search routines' });
  await user.type(search, '  SESSION 16 ');
  expect(screen.getByRole('listitem')).toHaveTextContent('Session 16');
  const start = screen.getByRole('button', { name: 'Session 16' });
  expect(start).toHaveAccessibleDescription('3 steps · 15 min · 1 untimed · 1 unavailable');
  expect(screen.queryByText('Keep time')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Steps in Session 16' }));
  const outline = screen.getByRole('list', { name: 'Steps in Session 16' });
  const items = within(outline).getAllByRole('listitem');
  expect(items[0]).toHaveTextContent(/Hands.*5 min.*Start softly/);
  expect(items[1]).toHaveTextContent(/Feet.*10 min.*Keep time/);
  expect(items[2]).toHaveTextContent(/Encore.*Unavailable.*Untimed/);
  expect(props.onStart).not.toHaveBeenCalled();
  await user.click(start);
  expect(props.onStart).toHaveBeenCalledExactlyOnceWith(month[15], 0);
  await user.type(search, 'missing');
  expect(screen.getByRole('status')).toHaveTextContent('No routines match');
  await user.clear(search);
  expect(screen.getAllByRole('button', { name: /^Session / })).toHaveLength(16);
});

it('offers edits in More, protecting a draft and allowing playback while offline', async () => {
  const { props, view, user } = setup();
  const more = screen.getByRole('button', { name: 'More actions for Session 3' });
  expect(screen.queryByRole('menuitem')).toBeNull();
  await user.click(more);
  await user.click(screen.getByRole('menuitem', { name: 'Edit' }));
  expect(props.onEdit).toHaveBeenCalledExactlyOnceWith(month[2]);
  for (const lock of [{ hasDraft: true }, { writable: false }]) {
    view.rerender(<SavedRoutineList {...props} {...lock} />);
    await user.click(more);
    for (const action of screen.getAllByRole('menuitem')) {
      expect(action).toHaveAttribute('aria-disabled', 'true');
      await user.click(action);
    }
    await user.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: 'Session 3' })).toBeEnabled();
  }
  expect(props.onDuplicate).not.toHaveBeenCalled();
  expect(props.deletion.request).not.toHaveBeenCalled();
  expect(props.onEdit).toHaveBeenCalledTimes(1);
});

it('keeps the confirmation on the requested revision and prevents searching it away', async () => {
  const { props, view, user } = setup();
  const original = session(3);
  await user.type(screen.getByRole('searchbox'), 'Session 3');
  view.rerender(
    <SavedRoutineList
      {...props}
      plans={month.map((plan) => ({ ...plan, name: 'Updated ' + plan.id, revision: 2 }))}
      deletion={{ ...props.deletion, plan: original }}
    />,
  );
  expect(screen.getByRole('searchbox')).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Delete routine' }));
  expect(props.deletion.remove).toHaveBeenCalledExactlyOnceWith(original);
});

it('starts at the chosen occurrence and respects the same lock on every entry point', async () => {
  const { props, view, user } = setup();
  await user.click(screen.getByRole('button', { name: 'Steps in Session 8' }));
  const start = screen.getByRole('button', { name: 'Session 8' });
  const step = screen.getByRole('button', { name: 'Start at step 2 · Feet · Session 8' });
  view.rerender(<SavedRoutineList {...props} canStart={() => false} />);
  expect(start).toBeDisabled();
  expect(step).toBeDisabled();
  await user.click(step);
  expect(props.onStart).not.toHaveBeenCalled();
  view.rerender(<SavedRoutineList {...props} />);
  await user.click(step);
  expect(props.onStart).toHaveBeenCalledExactlyOnceWith(month[7], 1);
});

it('finds an exercise by its step name even if the routine name is unrelated', async () => {
  const { props, view, user } = setup();
  const extra = session(17);
  view.rerender(
    <SavedRoutineList
      {...props}
      plans={[...month, { ...extra, steps: [{ ...extra.steps[0]!, label: 'Slow shuffle' }] }]}
    />,
  );
  await user.type(screen.getByRole('searchbox'), 'shuffle');
  expect(screen.getByRole('button', { name: 'Session 17' })).toHaveAccessibleDescription(
    '1 step · 5 min',
  );
  expect(screen.getByRole('list', { name: 'Steps in Session 17' })).toHaveTextContent(
    'Slow shuffle',
  );
});

it('counts a retired backing with deleted targets and labels only the affected steps', async () => {
  const { props, view, user } = setup();
  const plan = session(1);
  const steps = [
    { ...plan.steps[0]!, grooveKey: 'retired' },
    { ...plan.steps[1]!, grooveKey: 'funk' },
    plan.steps[2]!,
  ];
  view.rerender(<SavedRoutineList {...props} plans={[{ ...plan, steps }]} />);
  expect(screen.getByRole('button', { name: plan.name })).toHaveAccessibleDescription(
    '3 steps · 15 min · 1 untimed · 2 unavailable',
  );
  await user.click(screen.getByRole('button', { name: 'Steps in Session 1' }));
  const outline = screen.getByRole('list', { name: 'Steps in Session 1' });
  const rows = within(outline).getAllByRole('listitem');
  expect(rows[0]).toHaveTextContent('Hands · Unavailable');
  expect(rows[1]).not.toHaveTextContent('Unavailable');
  expect(rows[2]).toHaveTextContent('Encore · Unavailable');
});

it('distinguishes the same exercise in two open outlines for identically named routines', async () => {
  const { props, view, user } = setup();
  const first = session(1);
  const second = {
    ...first,
    id: 'second',
    steps: first.steps.map((step) =>
      step.id === 'feet' ? { ...step, cue: 'Play quietly' } : step,
    ),
  };
  view.rerender(<SavedRoutineList {...props} plans={[first, second]} />);
  for (const expand of screen.getAllByRole('button', { name: 'Steps in Session 1' })) {
    await user.click(expand);
  }
  const buttons = screen.getAllByRole('button', { name: /^Start at step 1/ });
  expect(buttons[0]).toHaveAccessibleName(
    'Start at step 1 · Hands · Session 1 · Step 2 · Feet · Keep time',
  );
  expect(buttons[1]).toHaveAccessibleName(
    'Start at step 1 · Hands · Session 1 · Step 2 · Feet · Play quietly',
  );
  await user.click(buttons[1]!);
  expect(props.onStart).toHaveBeenCalledExactlyOnceWith(second, 0);
});

it('finds an unnamed exercise by the instruction the player wrote', async () => {
  const { props, view, user } = setup();
  const extra = session(17);
  const step = { ...extra.steps[0]!, label: 'Just practising', cue: 'Accent every third note' };
  view.rerender(<SavedRoutineList {...props} plans={[...month, { ...extra, steps: [step] }]} />);
  const row = screen.getByRole('button', { name: 'Session 17' }).closest('li')!;
  const scroll = vi.fn();
  row.scrollIntoView = scroll;
  // A long first instruction extends below the phone keyboard.
  const bounds = vi
    .spyOn(HTMLLIElement.prototype, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(0, 0, 320, window.innerHeight + 100));
  try {
    await user.type(screen.getByRole('searchbox'), ' EVERY THIRD ');
    expect(screen.getByRole('heading', { name: 'Saved routines 1 of 17' })).toBeVisible();
    expect(screen.getByText(step.cue)).toBeVisible();
    expect(scroll).not.toHaveBeenCalled();
    const toggle = screen.getByRole('button', { name: 'Steps in Session 17' });
    await user.click(toggle);
    expect(screen.queryByText(step.cue)).toBeNull();
    await user.click(toggle);
    expect(scroll).toHaveBeenCalledWith({ block: 'start' });
  } finally {
    bounds.mockRestore();
  }
});
