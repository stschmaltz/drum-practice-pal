import { useOnline } from '@/lib/network';
import { useUpdateWaiting } from './appUpdate';

/**
 * What the app-wide banner (`OfflineBanner`) shows, as one string that changes
 * whenever its lines do. A screen that keeps something still while the page
 * around it changes (`useStaysOnScreen`'s `layout`) reads this: it comes from
 * the same two stores the banner draws from, so the screen re-renders in the
 * render that draws the banner, and can read where things were before it.
 */
export function useAppBannerLayout(): string {
  const online = useOnline();
  const updateWaiting = useUpdateWaiting();
  return `${online ? '' : 'offline'}|${updateWaiting ? 'update' : ''}`;
}
