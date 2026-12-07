import { describe, expect, it, vi } from 'vitest';
import { createSpaceKeyupGuard } from './spaceKeyup';

const press = (key: string) => ({ key, preventDefault: vi.fn() });

describe('createSpaceKeyupGuard', () => {
  it('cancels the keyup of a Space the page took, once', () => {
    const guard = createSpaceKeyupGuard();
    guard.keydown({ key: ' ' });
    guard.taken({ key: ' ' });

    const up = press(' ');
    guard.keyup(up);
    expect(up.preventDefault).toHaveBeenCalledTimes(1);
    // Only the one keyup that followed.
    const again = press(' ');
    guard.keyup(again);
    expect(again.preventDefault).not.toHaveBeenCalled();
  });

  it('leaves the keyup of a Space the page did not take', () => {
    const guard = createSpaceKeyupGuard();
    guard.keydown({ key: ' ' });

    const up = press(' ');
    guard.keyup(up);
    expect(up.preventDefault).not.toHaveBeenCalled();
  });

  it('a Space whose keyup never came leaves the next Space alone', () => {
    const guard = createSpaceKeyupGuard();
    guard.keydown({ key: ' ' });
    guard.taken({ key: ' ' });
    // No keyup: it went to another window. The next Space is one the page leaves alone.
    guard.keydown({ key: ' ' });

    const up = press(' ');
    guard.keyup(up);
    expect(up.preventDefault).not.toHaveBeenCalled();
  });

  it('is about Space only: another key taken cancels no keyup, and another key pressed keeps the flag', () => {
    const guard = createSpaceKeyupGuard();
    guard.keydown({ key: 'ArrowUp' });
    guard.taken({ key: 'ArrowUp' });
    const arrowUp = press('ArrowUp');
    guard.keyup(arrowUp);
    const stray = press(' ');
    guard.keyup(stray);
    expect(arrowUp.preventDefault).not.toHaveBeenCalled();
    expect(stray.preventDefault).not.toHaveBeenCalled();

    // Space held, an arrow pressed and let go meanwhile: Space's keyup is still the page's.
    guard.keydown({ key: ' ' });
    guard.taken({ key: ' ' });
    guard.keydown({ key: 'ArrowUp' });
    guard.keyup(press('ArrowUp'));
    const held = press(' ');
    guard.keyup(held);
    expect(held.preventDefault).toHaveBeenCalledTimes(1);
  });
});
