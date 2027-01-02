/**
 * The error codes the app acts on, as PostgREST passes them on in `error.code`.
 * `tests/db/helpers.ts` has its own `PG` with the codes the database tests assert.
 */
export const PG = {
  UNIQUE_VIOLATION: '23505',
  /** For an insert: the row it names (a session's loop) doesn't exist any more. */
  FOREIGN_KEY_VIOLATION: '23503',
  /** A value the schema doesn't allow, or doesn't allow yet. */
  CHECK_VIOLATION: '23514',
  /** PostgREST, not Postgres: `.single()` found no row. */
  NO_ROWS: 'PGRST116',
} as const;

/** The schema lacks a column this build names: its migration hasn't landed yet. */
export function isMissingColumn(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error.code === '42703' || error.code === 'PGRST204')
  );
}

/** The schema lacks a table this build names, for the same reason. */
export function isMissingTable(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error.code === '42P01' || error.code === 'PGRST205')
  );
}
