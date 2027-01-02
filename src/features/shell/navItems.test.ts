import { expect, it } from 'vitest';
import { isNavItemActive, NAV_ITEMS } from './navItems';

it('lists Songs, Free practice, Stats and Settings', () => {
  expect(NAV_ITEMS.map((item) => item.label)).toEqual([
    'Songs',
    'Free practice',
    'Stats',
    'Settings',
  ]);
});

it.each([
  ['/', 'Songs'],
  ['/songs/abc', 'Songs'],
  ['/songs/abc/loops/def', 'Songs'],
  ['/songs/abc/play', 'Songs'],
  ['/practice', 'Free practice'],
  ['/practice/drills', 'Free practice'],
  ['/practice/drills/flam-tap', 'Free practice'],
  ['/stats', 'Stats'],
  ['/settings', 'Settings'],
  ['/no-such-page', null],
])('%s is under %s', (pathname, label) => {
  const active = NAV_ITEMS.filter((item) => isNavItemActive(item, pathname));
  expect(active.map((item) => item.label)).toEqual(label === null ? [] : [label]);
});
