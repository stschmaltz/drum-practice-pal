/**
 * PostgREST caps an unranged select at max_rows (1000 in supabase/config.toml),
 * silently. Lists that must hold every row read page by page with this.
 */

/** Keep at or below max_rows, or a full page looks short and the loop stops early. */
export const PAGE_SIZE = 500;

/**
 * Calls `fetchPage(from, to)` (inclusive, as `.range()` takes them) until a
 * page comes back short. Each call should throw on error.
 */
export async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => Promise<T[]>,
  pageSize = PAGE_SIZE,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const page = await fetchPage(from, from + pageSize - 1);
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

/**
 * Pages are read by offset, one request each. A row added between two of them
 * that sorts earlier (a session replayed from the outbox, an entry added for
 * an earlier day) moves every later row along by one, so the next page starts
 * with the last row of the page before: counted twice, it would double its
 * time on the Stats page. The first copy of each id is kept. The row that
 * slipped in is not in this read; whoever added it puts it in the cache and
 * invalidates, which reads again.
 */
export function uniqueById<T extends { id: string }>(rows: readonly T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => (seen.has(row.id) ? false : (seen.add(row.id), true)));
}
