import { fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { expect, it, vi } from 'vitest';
import { DEFAULT_FREE_METER } from '@/features/freePractice/clickScore';
import type { RoutineStep } from './routine';
import { StepCue, StepHeading, StepNavigation, StepTime } from './StepPanel';

const doubles: RoutineStep = {
  id: 'warmup',
  label: 'Warm up',
  minutes: 5,
  cue: 'Start quietly.\n' + 'Alternate four accented bars and four soft bars. '.repeat(9),
  practiceId: 'hands',
  grooveKey: null,
  meter: DEFAULT_FREE_METER,
  suggestedBpm: null,
};
const steps = [
  doubles,
  { ...doubles, id: 'return', label: 'Drum fills', minutes: 15, grooveKey: 'rock' },
];

it('keeps the plan label, live practice and next duration distinct when time runs out', () => {
  const move = vi.fn();
  const end = vi.fn();
  render(
    <>
      <StepHeading
        heading={createRef()}
        steps={steps}
        index={0}
        title={doubles.label}
        target="Double strokes"
      >
        <StepTime run={{ step: doubles, startMs: 0 }} running={false} eligibleMs={() => 300_000} />
      </StepHeading>
      <StepNavigation index={0} steps={steps} move={move} end={end} ready />
    </>,
  );
  expect(screen.getByRole('heading')).toHaveAccessibleName('1/2 · Warm up Double strokes');
  expect(screen.getByRole('timer')).toHaveTextContent('Time up');
  expect(screen.getByText('Next: Drum fills · Straight-eighths rock')).toBeVisible();
  expect(screen.getByText('15 min')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
  expect(move).not.toHaveBeenCalled();
  expect(end).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(move).toHaveBeenCalledExactlyOnceWith(1);
});

it('says Untimed as soon as its minutes go, and counts on from the same start when they return', () => {
  const clock = (minutes: number | null) => (
    <StepTime
      run={{ step: { ...doubles, minutes }, startMs: 30_000 }}
      running
      eligibleMs={() => 90_000}
    />
  );
  const view = render(clock(5));
  expect(screen.getByRole('timer')).toHaveTextContent('4:00');
  view.rerender(clock(null));
  expect(screen.getByRole('timer')).toHaveTextContent('Untimed');
  view.rerender(clock(10));
  expect(screen.getByRole('timer')).toHaveTextContent('9:00');
});

it.each([true, false])(
  'the next occurrence opens its entire instruction from the top (compact %s)',
  (compact) => {
    const onKeyDown = vi.fn();
    const show = (step: RoutineStep) => (
      <div onKeyDown={onKeyDown}>
        <StepCue step={step} compact={compact} />
      </div>
    );
    const view = render(show(doubles));
    const cue = screen.getByText(/^Start quietly/);
    expect(cue.textContent).toBe(doubles.cue);
    cue.scrollTop = 80;
    for (const key of ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown']) {
      // Leave native scrolling intact without forwarding the key to the player.
      expect(fireEvent.keyDown(cue, { key })).toBe(true);
    }
    expect(onKeyDown).not.toHaveBeenCalled();
    view.rerender(show({ ...doubles }));
    expect(screen.getByText(/^Start quietly/).scrollTop).toBe(80);
    view.rerender(show({ ...doubles, id: 'return' }));
    expect(screen.getByText(/^Start quietly/).scrollTop).toBe(0);
  },
);
