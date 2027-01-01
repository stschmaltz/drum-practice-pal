/**
 * Song lists: a name the drummer chooses, and the songs under it. A song is in
 * any number of lists, or none. The selected columns, and the pure rules of the
 * forms that change them; no client import, so the API, components and tests
 * share it.
 */
import type { Database } from '@/lib/database.types';
import { COPY_LOCALE } from '@/lib/copyLocale';
import { SONG_LIST_NAME_MAX_LENGTH } from '@/lib/schema';

type Tables = Database['public']['Tables'];
export type ListRow = Pick<Tables['song_lists']['Row'], 'id' | 'name'>;
export type ListItemRow = Pick<Tables['song_list_items']['Row'], 'list_id' | 'song_id'>;

export const LIST_SELECT = 'id, name';
export const LIST_ITEM_SELECT = 'list_id, song_id';

export interface NamedList {
  id: string;
  name: string;
  songIds: readonly string[];
}

const byName = new Intl.Collator(COPY_LOCALE, { sensitivity: 'base', numeric: true });

export const sortLists = (lists: readonly NamedList[]): NamedList[] =>
  [...lists].sort((a, b) => byName.compare(a.name, b.name) || (a.id < b.id ? -1 : 1));

/** The lists with their songs. An item whose list a page read missed is left out. */
export function joinLists(lists: readonly ListRow[], items: readonly ListItemRow[]): NamedList[] {
  const songs = new Map(lists.map(({ id }) => [id, new Set<string>()]));
  for (const { list_id, song_id } of items) songs.get(list_id)?.add(song_id);
  return sortLists(
    lists.map(({ id, name }) => ({ id, name, songIds: [...(songs.get(id) ?? [])] })),
  );
}

/** Names offered for a new list, to tap in place of typing. */
const SUGGESTED_NAMES = ['Learning now', 'Want to learn', 'Band set'];

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export const suggestedNames = (lists: readonly NamedList[]) =>
  SUGGESTED_NAMES.filter((name) => !lists.some((list) => sameName(list.name, name)));

export const NAME_TAKEN_COPY = 'You already have a list with that name.';

/** What is wrong with the name, or null. `others`: the user's lists but this one. */
export function listNameProblem(name: string, others: readonly NamedList[]): string | null {
  const trimmed = name.trim();
  if (trimmed === '') return 'Give the list a name.';
  if (Array.from(trimmed).length > SONG_LIST_NAME_MAX_LENGTH) {
    return `Keep the name to ${SONG_LIST_NAME_MAX_LENGTH} characters or fewer.`;
  }
  return others.some((list) => sameName(list.name, trimmed)) ? NAME_TAKEN_COPY : null;
}

/**
 * Ticks changed since a form opened, by id: what differs from the saved state,
 * never a copy of it, so what another device adds meanwhile shows and is kept.
 */
export type Ticks = ReadonlyMap<string, boolean>;

export const isTicked = (saved: ReadonlySet<string>, ticks: Ticks, id: string) =>
  ticks.get(id) ?? saved.has(id);

/** `ids` ticked or not, on top of the ticks so far. */
export function withTicks(ticks: Ticks, ids: readonly string[], on: boolean): Ticks {
  const next = new Map(ticks);
  for (const id of ids) next.set(id, on);
  return next;
}

/**
 * What a save has to add and take out. `unsure`: ids a failed save had sent. It
 * may have got through with only its answer lost, and `saved` may not know, so
 * they are sent again however they are ticked now.
 */
export function tickChanges(
  saved: ReadonlySet<string>,
  ticks: Ticks,
  unsure: ReadonlySet<string> = new Set(),
) {
  const changed = [...ticks].filter(([id, on]) => on !== saved.has(id) || unsure.has(id));
  return {
    add: changed.filter(([, on]) => on).map(([id]) => id),
    remove: changed.filter(([, on]) => !on).map(([id]) => id),
  };
}

/** One press of Save on a list. `isNew`: its row isn't known to be there yet. */
export interface ListSave {
  id: string;
  isNew: boolean;
  /** Trimmed; null when it hasn't changed. */
  name: string | null;
  add: string[];
  remove: string[];
}

/** One press of Save on a song's lists. */
export interface SongListsSave {
  songId: string;
  add: string[];
  remove: string[];
}

const withSongs = (
  list: NamedList,
  add: readonly string[],
  remove: readonly string[],
): NamedList => ({
  ...list,
  songIds: [...new Set([...list.songIds, ...add])].filter((id) => !remove.includes(id)),
});

/** The cached lists once a save is in. */
export function applyListSave(lists: readonly NamedList[], save: ListSave): NamedList[] {
  const before = lists.find(({ id }) => id === save.id);
  // A rename of a list this cache lacks has no name to show: the read that follows has it.
  if (!before && save.name === null) return [...lists];
  const list = before ?? { id: save.id, name: '', songIds: [] };
  const saved = withSongs({ ...list, name: save.name ?? list.name }, save.add, save.remove);
  return sortLists([...lists.filter(({ id }) => id !== save.id), saved]);
}

export function applySongListsSave(
  lists: readonly NamedList[],
  { songId, add, remove }: SongListsSave,
): NamedList[] {
  return lists.map((list) => {
    if (add.includes(list.id)) return withSongs(list, [songId], []);
    return remove.includes(list.id) ? withSongs(list, [], [songId]) : list;
  });
}

export const songCountLabel = (count: number) => `${count} ${count === 1 ? 'song' : 'songs'}`;
