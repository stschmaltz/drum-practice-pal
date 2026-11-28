import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '@/components/icons';
import { primaryButtonClass } from '@/components/styles';
import { useOnline } from '@/lib/network';
import { applyWaitingUpdate, useUpdateWaiting } from './appUpdate';

/**
 * The app-wide line about the connection and the app itself, at the top of
 * every signed-in screen: offline, what still works; with a new build
 * waiting, the reload that brings it in.
 *
 * `keepsRoom` on a screen that draws a score (20.7a): the banner is in the
 * page's flow above the song, so its coming and going moved the score, and
 * the bars being read, by its height each time the connection did. There,
 * once it has been shown it keeps its box when its lines go, empty, until
 * the screen is left or the window's width changes. Its coming the first
 * time is made up for by the screen itself (`useStaysOnScreen`); its going
 * then moves nothing, wherever the window is.
 */
export function OfflineBanner({ keepsRoom = false }: { keepsRoom?: boolean }) {
  const online = useOnline();
  const updateWaiting = useUpdateWaiting();
  const boxRef = useRef<HTMLDivElement>(null);
  // The room kept, and the window's width it was measured at.
  const [kept, setKept] = useState({ room: 0, width: 0 });
  const shown = !online || updateWaiting;
  // State from the previous render: leaving the score's screens gives the room back at once.
  if (!keepsRoom && kept.room !== 0) setKept({ room: 0, width: 0 });
  const { room, width } = kept;

  // Its height as drawn whenever its lines change, the room it keeps included, so the room
  // only ever grows (a second line joining the first), and again at a new width.
  useLayoutEffect(() => {
    if (!keepsRoom || !shown || !boxRef.current) return;
    const height = boxRef.current.getBoundingClientRect().height;
    setKept((was) => (height > was.room ? { ...was, room: height } : was));
  }, [keepsRoom, shown, online, updateWaiting, width]);

  // At another width its words wrap to another height: the room kept is for the old one.
  useEffect(() => {
    if (!keepsRoom) return;
    const onResize = () =>
      setKept((was) =>
        was.width === window.innerWidth ? was : { room: 0, width: window.innerWidth },
      );
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [keepsRoom]);

  if (!shown && room === 0) return null;

  return (
    <div
      ref={boxRef}
      className="mb-4 flex flex-col gap-2"
      data-testid="app-banner"
      style={room > 0 ? { minHeight: `${room}px` } : undefined}
    >
      {!online && (
        <p
          role="status"
          className="flex items-start gap-3 rounded-card border border-warning-line bg-warning-soft px-4 py-3 text-sm text-ink"
        >
          <Icon name="offline" className="mt-0.5 size-5 text-warning" />
          You're offline. Songs opened on this device still play, and your practice, saved speeds
          and finished loops are sent when you're back online.
        </p>
      )}
      {updateWaiting && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-card border border-brand-line bg-brand-soft px-4 py-2 text-sm text-ink"
        >
          <p>A new version of the app is ready.</p>
          <button type="button" className={primaryButtonClass} onClick={applyWaitingUpdate}>
            Reload to update
          </button>
        </div>
      )}
    </div>
  );
}
