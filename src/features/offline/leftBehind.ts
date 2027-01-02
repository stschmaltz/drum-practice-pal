/**
 * The copy of an outbox entry that survives the page going away in the same moment. An
 * IndexedDB write is asked for and then made: a page reloaded, closed or navigated off
 * before it is made loses it (Chromium drops it every time on a reload, 37b QA), and a
 * session ends exactly then. localStorage is written before the call returns. So an entry
 * is put here first, and goes once its row is written. What an earlier page left is moved
 * into the outbox at the next start (`takeLeftoverOutboxEntries`).
 *
 * Best effort, as the outbox is: with no storage the entry is only as safe as it was.
 */
import type { OutboxEntry } from './offlineDb';

const PREFIX = 'practicepal.outbox.';

export function leaveBehind(entry: OutboxEntry): void {
  try {
    localStorage.setItem(PREFIX + entry.id, JSON.stringify(entry));
  } catch {
    // Full or forbidden: see above.
  }
}

export function notLeftBehind(id: string): void {
  try {
    localStorage.removeItem(PREFIX + id);
  } catch {
    // As above.
  }
}

/** Every entry an earlier page left here, whoever's it is. */
export function leftBehind(): OutboxEntry[] {
  try {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(PREFIX))
      .flatMap((key) => {
        const entry = parsed(localStorage.getItem(key));
        return entry && PREFIX + entry.id === key ? [entry] : [];
      });
  } catch {
    return [];
  }
}

function parsed(raw: string | null): OutboxEntry | null {
  try {
    const entry = JSON.parse(raw ?? 'null') as Partial<OutboxEntry> | null;
    return typeof entry?.id === 'string' && typeof entry.userId === 'string'
      ? (entry as OutboxEntry)
      : null;
  } catch {
    return null;
  }
}
