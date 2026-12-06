/**
 * Mutation keys for practice added by hand (Unit 22). In its own module, with
 * no imports, like loopKeys.ts, so the unsent-writes count can name them. The
 * entries themselves are read with every session, under `sessionKeys.every`.
 */
export const outsideKeys = {
  all: ['outside-practice'] as const,
  forUser: (userId: string) => [...outsideKeys.all, userId] as const,
  /** Every add and delete: the mutations, not a query. */
  writes: (userId: string) => [...outsideKeys.forUser(userId), 'write'] as const,
};
