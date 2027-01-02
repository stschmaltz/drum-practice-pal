import { Link, Outlet, useLocation } from 'react-router';
import { Wordmark } from '@/components/Brand';
import { Icon } from '@/components/icons';
import { focusRing, ghostButtonClass } from '@/components/styles';
import { SignOutButton } from '@/features/auth/SignOutButton';
import { OfflineBanner } from '@/features/offline/OfflineBanner';
import { BackToRoutine } from '@/features/routines/BackToRoutine';
import { useOutboxReplay } from '@/features/offline/useOutboxReplay';
import { useSignedInUser } from '@/lib/auth';
import { fillsWindow, offersRoutine, showsScore } from '@/lib/routes';
import { isNavItemActive, NAV_ITEMS } from './navItems';

// Bottom tabs below 768 px (md), a sidebar from there up: the same split the
// player uses for page vs horizontal layout.
export function AppShell() {
  const user = useSignedInUser();
  // Writes an earlier page queued and never heard back about go once the user is known.
  useOutboxReplay();
  // The score is the app's most important spot: a screen that draws it takes the
  // whole width beside the sidebar. Other pages keep a readable line length.
  const { pathname } = useLocation();
  const fullWidth = showsScore(pathname);
  // A screen that is one window (Free practice) is given the window's height to lay itself
  // out in: `main` is a column as tall as the window, the banner takes what it needs at the
  // top, and the screen (`flex-1`) has the rest, so the banner's coming moves nothing at
  // the screen's foot.
  const oneWindow = fillsWindow(pathname);

  return (
    <div className="min-h-dvh md:flex">
      {/* Four nav items (Unit 23) no longer fit a phone on its side (390 px tall) at the full
          gaps: they are tighter in a short window, and a window shorter still scrolls the
          sidebar itself, never the page (a player screen there is laid out as one screen). */}
      <aside className="hidden md:sticky md:top-0 md:flex md:h-dvh md:w-sidebar md:shrink-0 md:flex-col md:gap-8 md:overflow-y-auto md:border-r md:border-line md:bg-surface md:p-4 short:gap-3 short:pt-2">
        <p className="px-2 pt-2">
          <Wordmark />
        </p>
        <nav aria-label="Main" className="flex flex-col gap-1">
          <NavLinks
            linkClass={(isActive) =>
              `flex min-h-touch items-center gap-3 rounded-control px-3 transition-colors duration-150 ${focusRing} ${
                // The current page: a quiet fill and an edge, in the selected colour, not the brand.
                isActive
                  ? 'bg-selected font-semibold text-ink shadow-[inset_3px_0_0_var(--color-selected-line)]'
                  : 'text-ink-soft hover:bg-raised hover:text-ink'
              }`
            }
          />
        </nav>
        <div className="mt-auto flex flex-col gap-2 border-t border-line px-1 pt-4 text-sm">
          <AccountLine email={user.email ?? ''} />
          {/* The sidebar has no room for the "Sign out anyway" question: Settings asks it. */}
          <SignOutButton
            className={`${ghostButtonClass} w-full justify-start`}
            anyway="inSettings"
          />
        </div>
      </aside>

      {/* Bottom padding keeps content clear of the fixed tab bar and the iOS home indicator.
          min-w-0 lets main shrink below a wide child (alphaTab's rendered score) when the window narrows. */}
      <main
        className={`mx-auto w-full min-w-0 p-4 pb-[calc(5rem+env(safe-area-inset-bottom))] md:p-gutter ${
          fullWidth ? '' : 'max-w-5xl'
        } ${oneWindow ? 'flex min-h-dvh flex-col' : ''}`}
      >
        {/* On a screen with a score its room stays once shown, so the score doesn't move. */}
        <OfflineBanner keepsRoom={fullWidth} />
        {offersRoutine(pathname) && <BackToRoutine />}
        <Outlet />
      </main>

      {/* h-14 plus the 1px border: the loop sheet and the score's scroll margin sit above exactly this. */}
      <nav
        aria-label="Main"
        // What lies under it can't be read: a screen that scrolls a bar on show measures this.
        data-bottom-tabs
        className="fixed inset-x-0 bottom-0 z-10 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <NavLinks
          linkClass={(isActive) =>
            `flex h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs ${focusRing} focus-visible:-outline-offset-2 ${
              // Bold and a bar along the top as well as the colour, so the current tab isn't told by colour alone.
              isActive
                ? 'font-semibold text-ink shadow-[inset_0_2px_0_var(--color-selected-line)]'
                : 'text-ink-muted'
            }`
          }
        />
      </nav>
    </div>
  );
}

/**
 * Who is signed in: the address's first letter in a circle, as account
 * pickers draw it, and the address cut short with the whole of it in `title`.
 */
function AccountLine({ email }: { email: string }) {
  const initial = email.trim().charAt(0).toUpperCase() || '?';
  return (
    <p className="flex min-w-0 items-center gap-2 px-2 text-ink-soft" title={email}>
      <span
        aria-hidden="true"
        className="flex size-7 shrink-0 items-center justify-center rounded-full bg-selected font-semibold text-ink ring-1 ring-selected-line"
      >
        {initial}
      </span>
      <span className="truncate">{email}</span>
    </p>
  );
}

/** The main nav's links; each nav styles them its own way. */
function NavLinks({ linkClass }: { linkClass: (isActive: boolean) => string }) {
  const { pathname } = useLocation();
  return NAV_ITEMS.map((item) => {
    const active = isNavItemActive(item, pathname);
    return (
      <Link
        key={item.to}
        to={item.to}
        aria-current={active ? 'page' : undefined}
        className={linkClass(active)}
      >
        <Icon name={item.icon} />
        {item.label}
      </Link>
    );
  });
}
