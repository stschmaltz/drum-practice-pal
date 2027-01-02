import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FRESH_READ_WAIT_MS } from '@/features/song/useGaveUpWaiting';
import { useCheckingStepTarget } from './visit';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const hanging = { isFetching: true, isFetchedAfterMount: false };
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

it('goes by the cached target once a check that never answers has had its time', () => {
  const view = renderHook(useCheckingStepTarget, { initialProps: { ...hanging, data: ['row'] } });
  wait(FRESH_READ_WAIT_MS - 1);
  expect(view.result.current).toBe(true);
  wait(1);
  expect(view.result.current).toBe(false);
  // The player is up: a later read, hanging or not, must not take it away.
  view.rerender({ isFetching: true, isFetchedAfterMount: true, data: ['row'] });
  expect(view.result.current).toBe(false);
});

it.each([undefined, null])('keeps checking when the device holds %s', (data) => {
  const view = renderHook(useCheckingStepTarget, {
    initialProps: { ...hanging, data } as Parameters<typeof useCheckingStepTarget>[0],
  });
  wait(FRESH_READ_WAIT_MS * 5);
  expect(view.result.current).toBe(true);
  view.rerender({ isFetching: false, isFetchedAfterMount: true, data: ['row'] });
  expect(view.result.current).toBe(false);
});
