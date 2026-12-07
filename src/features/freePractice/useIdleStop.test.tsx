/**
 * The idle stop's hook over a real PlayerService (23 Test): when it calls the
 * page to pause, what its limit (`countsUntil`) is at each moment, and what it
 * leaves behind. The rule itself is idleStop.ts, tested in
 * freePracticeLogic.test.ts; the page's side (the pause, the line, the session)
 * is FreePracticePage.test.tsx, "left running".
 */
import { act, fireEvent, renderHook } from '@testing-library/react';
import type { PlayerService } from '@/features/player/PlayerService';
import { loopPlayer } from '@/test/loopPlayer';
import { FREE_PRACTICE_IDLE_MS } from './idleStop';
import { useIdleStop } from './useIdleStop';

const T0 = new Date(2026, 11, 6, 18).getTime();
const MINUTE = 60_000;
const HOUR = FREE_PRACTICE_IDLE_MS;

function renderIdleStop({ strict = false, withPlayer = true } = {}) {
  const { engine, player } = loopPlayer();
  act(() => player.setCountInBars(0));
  const onIdle = vi.fn();
  const hook = renderHook(({ of }: { of: PlayerService | null }) => useIdleStop(of, onIdle), {
    initialProps: { of: withPlayer ? player : null },
    reactStrictMode: strict,
  });
  const answer = (playing: boolean) => act(() => engine.fire('stateChanged', { playing }));
  return {
    engine,
    player,
    onIdle,
    hook,
    countsUntil: () => hook.result.current.countsUntil(),
    play: () => {
      act(() => player.play());
      answer(true);
    },
    stop: () => {
      act(() => player.stop());
      answer(false);
    },
    minutes: (count: number) => act(() => vi.advanceTimersByTime(count * MINUTE)),
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, 'visibilityState');
});

describe('useIdleStop', () => {
  it('has no limit before the click has ever started, whatever is pressed', () => {
    const view = renderIdleStop();
    expect(view.countsUntil()).toBeNull();
    fireEvent.keyDown(document.body, { key: 'a' });
    fireEvent.pointerDown(document.body);
    view.minutes(600);

    expect(view.countsUntil()).toBeNull();
    expect(view.onIdle).not.toHaveBeenCalled();
  });

  it('calls the page once, an hour after the click started, and not a minute sooner', () => {
    const view = renderIdleStop();
    view.play();
    expect(view.countsUntil()).toBe(T0 + HOUR);

    view.minutes(59);
    expect(view.onIdle).not.toHaveBeenCalled();
    view.minutes(1);
    expect(view.onIdle).toHaveBeenCalledTimes(1);
  });

  it('the limit is set by the time the player says it plays: nothing has to render first', () => {
    const view = renderIdleStop();
    const limits: (number | null)[] = [];
    // A listener of the player's, like the page's own render: it runs in the same notification.
    view.player.subscribe(() => limits.push(view.countsUntil()));
    view.play();

    expect(limits.at(-1)).toBe(T0 + HOUR);
  });

  it('a press moves the limit an hour on from the press, and the call with it', () => {
    const view = renderIdleStop();
    view.play();
    view.minutes(40);
    fireEvent.pointerDown(document.body);
    expect(view.countsUntil()).toBe(T0 + 40 * MINUTE + HOUR);

    view.minutes(59);
    expect(view.onIdle).not.toHaveBeenCalled();
    view.minutes(1);
    expect(view.onIdle).toHaveBeenCalledTimes(1);
  });

  it('hears a press no control lets through: one whose event a handler stopped', () => {
    const view = renderIdleStop();
    const button = document.createElement('button');
    button.addEventListener('keydown', (event) => event.stopPropagation());
    button.addEventListener('pointerdown', (event) => event.stopPropagation());
    document.body.append(button);
    view.play();
    view.minutes(30);
    fireEvent.keyDown(button, { key: 'Enter' });

    expect(view.countsUntil()).toBe(T0 + 30 * MINUTE + HOUR);
    button.remove();
  });

  it('a press once the hour is up moves nothing: the limit stays where the hour ended', () => {
    const view = renderIdleStop();
    view.play();
    // The clock is past the hour and no timer has run yet (a laptop that slept).
    vi.setSystemTime(T0 + 9 * HOUR);
    fireEvent.keyDown(document.body, { key: ' ' });
    fireEvent.pointerDown(document.body);

    expect(view.countsUntil()).toBe(T0 + HOUR);
    view.minutes(1);
    expect(view.onIdle).toHaveBeenCalledTimes(1);
  });

  it('a press in the last moment before the hour still counts', () => {
    const view = renderIdleStop();
    view.play();
    vi.setSystemTime(T0 + HOUR - 1);
    fireEvent.pointerDown(document.body);

    expect(view.countsUntil()).toBe(T0 + 2 * HOUR - 1);
  });

  it('the page coming back on show asks the clock at once, without waiting for a timer', () => {
    const view = renderIdleStop();
    view.play();
    // Frozen in the background for three hours: no timer of the page ran.
    vi.setSystemTime(T0 + 3 * HOUR);
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(view.onIdle).toHaveBeenCalledTimes(1);
  });

  it('so does a page back from the back/forward cache', () => {
    const view = renderIdleStop();
    view.play();
    vi.setSystemTime(T0 + 3 * HOUR);
    act(() => {
      window.dispatchEvent(new Event('pageshow'));
    });

    expect(view.onIdle).toHaveBeenCalledTimes(1);
  });

  it('coming back on show before the hour calls nothing', () => {
    const view = renderIdleStop();
    view.play();
    view.minutes(30);
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(view.onIdle).not.toHaveBeenCalled();
    view.minutes(30);
    expect(view.onIdle).toHaveBeenCalledTimes(1);
  });

  it('stopped by hand, it never calls, and the limit stays that run’s until the next start', () => {
    const view = renderIdleStop();
    view.play();
    view.minutes(10);
    view.stop();
    // The tracker hears of the stop a render later: its limit is still the run that ended.
    expect(view.countsUntil()).toBe(T0 + HOUR);
    view.minutes(600);
    expect(view.onIdle).not.toHaveBeenCalled();

    view.play();
    expect(view.countsUntil()).toBe(T0 + 610 * MINUTE + HOUR);
  });

  it('each start has its own hour: a stop and a start again are not added together', () => {
    const view = renderIdleStop();
    view.play();
    view.minutes(50);
    view.stop();
    view.play();
    view.minutes(59);
    expect(view.onIdle).not.toHaveBeenCalled();
    view.minutes(1);
    expect(view.onIdle).toHaveBeenCalledTimes(1);
  });

  it('with effects run twice it still calls once', () => {
    const view = renderIdleStop({ strict: true });
    view.play();
    view.minutes(60);
    expect(view.onIdle).toHaveBeenCalledTimes(1);
    // The page hasn't paused it yet (this one never does): it is not asked again in a burst.
    view.minutes(5);
    expect(view.onIdle).toHaveBeenCalledTimes(1);
  });

  it('keeps one `countsUntil` for the life of the screen: the tracker reads it through a ref', () => {
    const view = renderIdleStop();
    const first = view.hook.result.current.countsUntil;
    view.play();
    view.hook.rerender({ of: view.player });
    fireEvent.pointerDown(document.body);
    view.hook.rerender({ of: view.player });

    expect(view.hook.result.current.countsUntil).toBe(first);
  });

  it('watches the player once it is there: a click started on a player handed over late is still stopped', () => {
    const view = renderIdleStop({ withPlayer: false });
    view.minutes(30);
    view.hook.rerender({ of: view.player });
    view.play();
    expect(view.countsUntil()).toBe(T0 + 30 * MINUTE + HOUR);
    view.minutes(60);

    expect(view.onIdle).toHaveBeenCalledTimes(1);
  });

  it('the screen gone, nothing is called and nothing listens: no timer, no press, no page event', () => {
    const added = [
      ...vi.spyOn(window, 'addEventListener').mock.calls,
      ...vi.spyOn(document, 'addEventListener').mock.calls,
    ];
    const windowAdds = vi.mocked(window.addEventListener).mock.calls;
    const documentAdds = vi.mocked(document.addEventListener).mock.calls;
    const windowRemoves = vi.spyOn(window, 'removeEventListener').mock.calls;
    const documentRemoves = vi.spyOn(document, 'removeEventListener').mock.calls;
    expect(added).toEqual([]);

    const view = renderIdleStop();
    view.play();
    view.minutes(10);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    view.hook.unmount();

    expect(vi.getTimerCount()).toBe(0);
    // Every listener the hook put on the window or the document has been taken off again,
    // the same function in the same phase.
    const own = (calls: unknown[][]) =>
      calls.filter(([type]) =>
        ['pointerdown', 'keydown', 'pageshow', 'visibilitychange'].includes(String(type)),
      );
    expect(own(windowAdds).map(([type]) => type)).toEqual(['pointerdown', 'keydown', 'pageshow']);
    expect(own(documentAdds).map(([type]) => type)).toEqual(['visibilitychange']);
    expect(own(windowRemoves)).toEqual(own(windowAdds));
    expect(own(documentRemoves)).toEqual(own(documentAdds));

    vi.setSystemTime(T0 + 5 * HOUR);
    fireEvent.pointerDown(document.body);
    fireEvent.keyDown(document.body, { key: 'a' });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pageshow'));
    });
    view.minutes(120);
    expect(view.onIdle).not.toHaveBeenCalled();
  });
});
