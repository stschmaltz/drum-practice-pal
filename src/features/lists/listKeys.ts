/** Query keys for song lists. No imports, like loopKeys.ts, so the unsent-writes count can name them. */
export const listKeys = {
  all: ['song-lists'] as const,
  /** Every list of the user with its songs' ids: one query, since a screen shows them all. */
  forUser: (userId: string) => [...listKeys.all, userId] as const,
  /** Every save and delete: the mutations, not a query. */
  writes: (userId: string) => [...listKeys.forUser(userId), 'write'] as const,
};
