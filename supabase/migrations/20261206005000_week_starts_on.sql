-- The day a calendar week begins on, for everything the app counts in weeks:
-- weekly streaks and the practice-days map (Shane, 2026-12-07: "might as well
-- add a setting for week start day"). On the account, not the device, so a
-- phone and a laptop count the same streak.
--
-- Numbered as JavaScript's Date.getDay(): 0 is Sunday, 1 is Monday, up to 6,
-- Saturday. The default is Monday, the week every week-based number has used
-- so far, so nothing changes for anyone who never touches it. Mirrored by
-- WEEK_START_DAYS in src/lib/schema.ts.
--
-- Additive: the build before it never names the column.

alter table public.user_settings
  add column week_starts_on smallint not null default 1
    check (week_starts_on between 0 and 6);

-- The table's grants (select, update to authenticated) are table-wide, so the
-- new column is covered; anon still has nothing.
