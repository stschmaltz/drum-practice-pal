import { WEEK_START_DEFAULT, type WeekStartDay } from '@/lib/schema';
import { weekStartFrom } from '@/lib/weekStart';
import { useSettings } from './useSettings';

/**
 * The day the account's calendar week begins on, for everything counted in
 * weeks (weekly streaks, the practice-days map). Undefined while the settings
 * are still being read for the first time: a screen waits before it says
 * anything counted in weeks, since a streak said in Monday weeks and then
 * corrected would have been a number that was untrue. Monday when there is
 * nothing to wait for: the read failed, or the device is offline with no
 * settings cached.
 */
export function useWeekStart(): WeekStartDay | undefined {
  const settings = useSettings();
  if (settings.data) return weekStartFrom(settings.data.week_starts_on);
  if (settings.isPending && settings.fetchStatus === 'fetching') return undefined;
  return WEEK_START_DEFAULT;
}
