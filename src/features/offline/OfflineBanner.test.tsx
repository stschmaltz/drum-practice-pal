import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { onlineManager } from '@tanstack/react-query';
import { setUpdateWaiting } from './appUpdate';
import { OfflineBanner } from './OfflineBanner';
import { useAppBannerLayout } from './useAppBannerLayout';

describe('OfflineBanner', () => {
  it('shows nothing online with no update waiting', () => {
    render(<OfflineBanner />);
    expect(screen.queryByTestId('app-banner')).not.toBeInTheDocument();
  });

  it('says what still works while offline, and goes when the connection is back', () => {
    render(<OfflineBanner />);
    act(() => onlineManager.setOnline(false));
    expect(screen.getByRole('status')).toHaveTextContent("You're offline.");
    act(() => onlineManager.setOnline(true));
    expect(screen.queryByTestId('app-banner')).not.toBeInTheDocument();
  });

  it('offers a waiting update, and swaps it in only when asked', async () => {
    const apply = vi.fn();
    render(<OfflineBanner />);
    act(() => setUpdateWaiting(apply));
    expect(apply).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Reload to update' }));
    expect(apply).toHaveBeenCalledTimes(1);
  });
});

describe('OfflineBanner on a screen with a score (20.7a)', () => {
  /** jsdom lays nothing out: the banner's box is `height` px tall. */
  function drawnAt(height: number) {
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ height } as DOMRect);
    return (next: number) => rect.mockReturnValue({ height: next } as DOMRect);
  }

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('keeps its room when the connection is back: its box stays as tall, with nothing in it', () => {
    drawnAt(64);
    render(<OfflineBanner keepsRoom />);
    expect(screen.queryByTestId('app-banner')).not.toBeInTheDocument();
    act(() => onlineManager.setOnline(false));
    expect(screen.getByRole('status')).toHaveTextContent("You're offline.");
    act(() => onlineManager.setOnline(true));
    const box = screen.getByTestId('app-banner');
    expect(box).toHaveStyle({ minHeight: '64px' });
    expect(box).toBeEmptyDOMElement();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    // And the next time it comes it is in that room: the page under it doesn't move.
    act(() => onlineManager.setOnline(false));
    expect(screen.getByTestId('app-banner')).toHaveStyle({ minHeight: '64px' });
  });

  it('opened offline, it keeps its room all the same when the connection comes', () => {
    drawnAt(64);
    act(() => onlineManager.setOnline(false));
    render(<OfflineBanner keepsRoom />);
    act(() => onlineManager.setOnline(true));
    expect(screen.getByTestId('app-banner')).toHaveStyle({ minHeight: '64px' });
  });

  it('a second line joining the first makes the room bigger, and it never gets smaller', () => {
    const redrawnAt = drawnAt(64);
    render(<OfflineBanner keepsRoom />);
    act(() => onlineManager.setOnline(false));
    redrawnAt(120);
    act(() => setUpdateWaiting(vi.fn()));
    act(() => onlineManager.setOnline(true));
    // One line left, in the room of two.
    expect(screen.getByTestId('app-banner')).toHaveStyle({ minHeight: '120px' });
    expect(screen.getByRole('button', { name: 'Reload to update' })).toBeInTheDocument();
  });

  // 20 batch 3 Test: effects run twice under StrictMode; the room is measured and kept once.
  it('under StrictMode it keeps the same room, and one resize listener while it is up', () => {
    drawnAt(64);
    const live = new Set<unknown>();
    vi.spyOn(window, 'addEventListener').mockImplementation((type, fn) => {
      if (type === 'resize') live.add(fn);
    });
    vi.spyOn(window, 'removeEventListener').mockImplementation((type, fn) => {
      if (type === 'resize') live.delete(fn);
    });
    const view = render(<OfflineBanner keepsRoom />, { reactStrictMode: true });
    expect(live.size).toBe(1);
    act(() => onlineManager.setOnline(false));
    act(() => onlineManager.setOnline(true));
    const box = screen.getByTestId('app-banner');
    expect(box).toHaveStyle({ minHeight: '64px' });
    expect(box).toBeEmptyDOMElement();
    expect(live.size).toBe(1);
    view.unmount();
    expect(live.size).toBe(0);
  });

  // The song is opened from the library while offline: the banner is already up when the
  // screen with a score mounts, and must keep its room from there on.
  it('already on show when a screen with a score is opened, it keeps its room from then', () => {
    drawnAt(64);
    const view = render(<OfflineBanner />);
    act(() => onlineManager.setOnline(false));
    expect(screen.getByTestId('app-banner').style.minHeight).toBe('');
    view.rerender(<OfflineBanner keepsRoom />);
    act(() => onlineManager.setOnline(true));
    const box = screen.getByTestId('app-banner');
    expect(box).toHaveStyle({ minHeight: '64px' });
    expect(box).toBeEmptyDOMElement();
  });

  // What is left is a box and nothing else: no words for a screen reader, nothing to Tab to.
  it('the room it keeps says nothing and takes no focus', () => {
    drawnAt(64);
    render(<OfflineBanner keepsRoom />);
    act(() => onlineManager.setOnline(false));
    act(() => onlineManager.setOnline(true));
    const box = screen.getByTestId('app-banner');
    expect(box).toBeEmptyDOMElement();
    expect(box).not.toHaveAttribute('role');
    expect(box).not.toHaveAttribute('aria-live');
    expect(box).not.toHaveAttribute('tabindex');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('gives the room back on leaving the score’s screens', () => {
    drawnAt(64);
    const view = render(<OfflineBanner keepsRoom />);
    act(() => onlineManager.setOnline(false));
    act(() => onlineManager.setOnline(true));
    expect(screen.getByTestId('app-banner')).toBeInTheDocument();
    view.rerender(<OfflineBanner keepsRoom={false} />);
    expect(screen.queryByTestId('app-banner')).not.toBeInTheDocument();
    // And back on one, it starts with none.
    view.rerender(<OfflineBanner keepsRoom />);
    expect(screen.queryByTestId('app-banner')).not.toBeInTheDocument();
  });

  it('gives the room back at a new width, and measures again when it is shown there', () => {
    const redrawnAt = drawnAt(64);
    vi.stubGlobal('innerWidth', 390);
    render(<OfflineBanner keepsRoom />);
    act(() => onlineManager.setOnline(false));
    act(() => onlineManager.setOnline(true));
    expect(screen.getByTestId('app-banner')).toHaveStyle({ minHeight: '64px' });

    // Turned on its side: its words wrap to fewer lines.
    redrawnAt(44);
    vi.stubGlobal('innerWidth', 844);
    act(() => void window.dispatchEvent(new Event('resize')));
    expect(screen.queryByTestId('app-banner')).not.toBeInTheDocument();
    act(() => onlineManager.setOnline(false));
    act(() => onlineManager.setOnline(true));
    expect(screen.getByTestId('app-banner')).toHaveStyle({ minHeight: '44px' });
  });

  it('a new width while it is on show: the room is the new height, not the old', () => {
    const redrawnAt = drawnAt(100);
    vi.stubGlobal('innerWidth', 390);
    render(<OfflineBanner keepsRoom />);
    act(() => onlineManager.setOnline(false));
    redrawnAt(44);
    vi.stubGlobal('innerWidth', 844);
    act(() => void window.dispatchEvent(new Event('resize')));
    act(() => onlineManager.setOnline(true));
    expect(screen.getByTestId('app-banner')).toHaveStyle({ minHeight: '44px' });
  });

  it('a change of height alone (a toolbar) keeps the room', () => {
    drawnAt(64);
    render(<OfflineBanner keepsRoom />);
    act(() => onlineManager.setOnline(false));
    act(() => onlineManager.setOnline(true));
    act(() => void window.dispatchEvent(new Event('resize')));
    expect(screen.getByTestId('app-banner')).toHaveStyle({ minHeight: '64px' });
  });

  it('elsewhere it is as before: gone with the connection’s return, and no listener left', () => {
    drawnAt(64);
    const added = vi.spyOn(window, 'addEventListener');
    render(<OfflineBanner />);
    act(() => onlineManager.setOnline(false));
    act(() => onlineManager.setOnline(true));
    expect(screen.queryByTestId('app-banner')).not.toBeInTheDocument();
    expect(added.mock.calls.filter(([type]) => type === 'resize')).toHaveLength(0);
  });

  it('leaves no resize listener once it has gone', () => {
    const added = vi.spyOn(window, 'addEventListener');
    const removed = vi.spyOn(window, 'removeEventListener');
    const view = render(<OfflineBanner keepsRoom />, { reactStrictMode: true });
    view.unmount();
    const count = (calls: unknown[][]) => calls.filter(([type]) => type === 'resize').length;
    expect(count(added.mock.calls)).toBeGreaterThan(0);
    expect(count(removed.mock.calls)).toBe(count(added.mock.calls));
  });
});

describe('useAppBannerLayout', () => {
  function Shown() {
    return <p data-testid="layout">{useAppBannerLayout()}</p>;
  }

  it('changes whenever the banner’s lines do, and is the same string for the same lines', () => {
    render(<Shown />);
    const layout = () => screen.getByTestId('layout').textContent;
    const none = layout();
    act(() => onlineManager.setOnline(false));
    const offline = layout();
    act(() => setUpdateWaiting(vi.fn()));
    const both = layout();
    act(() => onlineManager.setOnline(true));
    const update = layout();
    expect(new Set([none, offline, both, update]).size).toBe(4);
    act(() => onlineManager.setOnline(false));
    expect(layout()).toBe(both);
  });
});
