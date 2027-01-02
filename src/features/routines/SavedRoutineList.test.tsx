import { createRef } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { addDays, dayKeyOf } from '@/features/stats/days';
import { freeStatsSession } from '@/test/freeStatsSession';
import type { Played } from './routineDays';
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
    played: new Map(),
    sessions: [],
    first: null,
    unfinished: null,
    onResume: vi.fn(),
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

const daysAgo = (days: number) => addDays(new Date(), -days);
const played = (days: number, ago: number): Played => ({
  days,
  last: dayKeyOf(daysAgo(ago)),
  since: '',
});
const buttons = (name: string) => screen.queryAllByRole('button', { name });

it('puts the routine played last in a card with Play again, over the others in their order', async () => {
  const { props, view, user } = setup();
  const days = new Map([
    ['9', played(3, 0)],
    ['2', played(1, 1)],
  ]);
  view.rerender(<SavedRoutineList {...props} played={days} first={month[8]!} />);
  expect(screen.getByRole('heading', { level: 3, name: 'Session 9' })).toBeVisible();
  expect(screen.getByText('Played on 3 days · last today')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
  const others = screen.getAllByRole('button', { name: /^Session / });
  expect(others.map((button) => button.textContent)).toEqual(
    month.filter((plan) => plan.id !== '9').map((plan) => plan.name),
  );
  // Only one that has been played says so.
  expect(buttons('Session 2')[0]).toHaveAccessibleDescription(
    '3 steps · 15 min · 1 untimed · 1 unavailable Played on 1 day · yesterday',
  );
  expect(buttons('Session 3')[0]).not.toHaveAccessibleDescription(/Played/);
  const again = screen.getByRole('button', { name: 'Play again' });
  expect(again).toHaveAccessibleDescription('Session 9');
  await user.click(again);
  expect(props.onStart).toHaveBeenCalledExactlyOnceWith(month[8], 0);
  // Its steps, its menu and a search are as any routine's.
  await user.click(screen.getByRole('button', { name: 'Steps in Session 9' }));
  await user.click(screen.getByRole('button', { name: 'Start at step 2 · Feet · Session 9' }));
  expect(props.onStart).toHaveBeenLastCalledWith(month[8], 1);
  await user.click(screen.getByRole('button', { name: 'More actions for Session 9' }));
  await user.click(screen.getByRole('menuitem', { name: 'Edit' }));
  expect(props.onEdit).toHaveBeenCalledExactlyOnceWith(month[8]);
  await user.type(screen.getByRole('searchbox'), 'Session 2');
  expect(buttons('Play again')).toEqual([]);
  expect(buttons('Session 2')).toHaveLength(1);
  await user.clear(screen.getByRole('searchbox'));
  await user.type(screen.getByRole('searchbox'), 'Session 9');
  expect(buttons('Play again')).toHaveLength(1);
  expect(screen.queryByRole('status')).toBeNull();
});

it('has one main button in the card, whichever routine was left part way', async () => {
  const { props, view, user } = setup();
  const days = new Map([['9', played(3, 2)]]);
  const show = (unfinished: { plan: SavedRoutine; index: number }, canStart = () => true) =>
    view.rerender(
      <SavedRoutineList {...props} {...{ unfinished, canStart }} played={days} first={month[8]!} />,
    );
  const main = () =>
    [...buttons('Resume'), ...buttons('Play again')]
      .filter((button) => button.className.includes('bg-brand '))
      .map((button) => button.textContent);
  show({ plan: month[8]!, index: 1 });
  expect(screen.getByText('Step 2 of 3 · Feet')).toBeVisible();
  expect(main()).toEqual(['Resume']);
  await user.click(screen.getByRole('button', { name: 'Resume' }));
  expect(props.onResume).toHaveBeenLastCalledWith(month[8], 1);

  // Left at the last step there is nothing after, so it is from the top that it goes on.
  show({ plan: month[8]!, index: 2 });
  expect(screen.getByText('Step 3 of 3 · Encore')).toBeVisible();
  expect(main()).toEqual(['Play again']);
  await user.click(screen.getByRole('button', { name: 'Resume' }));
  expect(props.onResume).toHaveBeenLastCalledWith(month[8], 2);

  show({ plan: month[3]!, index: 2 });
  expect(main()).toEqual(['Play again']);
  const resume = screen.getByRole('button', { name: 'Resume' });
  expect(resume).toHaveAccessibleDescription('Session 4 · Step 3 of 3 · Encore');
  await user.click(resume);
  expect(props.onResume).toHaveBeenLastCalledWith(month[3], 2);
  // It is still in the list as well, to be started from the top.
  expect(buttons('Session 4')).toHaveLength(1);

  show({ plan: month[3]!, index: 2 }, () => false);
  for (const name of ['Resume', 'Play again'])
    expect(screen.getByRole('button', { name })).toBeDisabled();
});

it('tells the card’s buttons apart from another routine of the same name', () => {
  const { props, view } = setup();
  const second = {
    ...session(1),
    id: 'second',
    steps: session(1).steps.map((step) => ({ ...step, cue: 'Play quietly' })),
  };
  view.rerender(
    <SavedRoutineList
      {...props}
      plans={[month[0]!, second]}
      played={new Map([['second', played(1, 0)]])}
      first={second}
    />,
  );
  expect(screen.getByRole('button', { name: 'Play again' })).toHaveAccessibleDescription(
    'Session 1 Step 1 · Hands · Play quietly',
  );
});

it('says in the steps where a tempo began and is now', async () => {
  const { props, view, user } = setup();
  const plan = session(1);
  const steps = [{ ...plan.steps[0]!, practiceId: 'hands' }, plan.steps[1]!];
  const sessions = [
    freeStatsSession(daysAgo(3), { bpm: 70, practice_id: 'hands' }),
    freeStatsSession(daysAgo(1), { bpm: 110, practice_id: 'hands' }),
  ];
  view.rerender(<SavedRoutineList {...props} plans={[{ ...plan, steps }]} sessions={sessions} />);
  await user.click(screen.getByRole('button', { name: 'Steps in Session 1' }));
  const items = within(screen.getByRole('list', { name: 'Steps in Session 1' })).getAllByRole(
    'listitem',
  );
  expect(items[0]).toHaveTextContent('Hands · 5 min · 70 → 110 BPM');
  expect(items[1]).not.toHaveTextContent('→');
});

it('says that deleting a routine takes its days, where it has any', () => {
  const { props, view } = setup();
  const ask = (plan: SavedRoutine) =>
    view.rerender(
      <SavedRoutineList
        {...props}
        played={new Map([['1', played(2, 1)]])}
        first={month[0]!}
        deletion={{ ...props.deletion, plan }}
      />,
    );
  ask(month[0]!);
  expect(screen.getByRole('group', { name: 'Confirm deletion' })).toHaveTextContent(
    'Delete Session 1? The days it was played go with it. Your music and practice history stay.',
  );
  expect(screen.getByRole('button', { name: 'Play again' })).toBeDisabled();
  ask(month[1]!);
  expect(screen.getByRole('group', { name: 'Confirm deletion' })).toHaveTextContent(
    'Delete Session 2? Your music and practice history stay.',
  );
});
