/**
 * Writes the server hasn't confirmed yet, kept on this device so a reload, a
 * closed tab or a phone that drops the page doesn't lose them. The queued
 * mutations themselves (useLogSession, useUpdateLoop) are what send them:
 * each puts its entry here before it sends and lets go of it when the server
 * has answered, either way (`OutboxHold`). What is left at the next start was never
 * answered, and `useOutboxReplay` sends it again. Every queued write is safe
 * to send twice: a session is "insert, on conflict do nothing" on its own id,
 * and a loop edit sets fields to values.
 *
 * Best effort like the rest of the database: if it can't be written, the
 * mutation still sends; only the copy that would survive a reload is missing.
 *
 * Entries outlive a sign-out (offlineData.ts keeps this table): one the server
 * forces must not take practice that never reached it. They are read by user
 * id only, so they wait for their own user's next sign-in and are never sent
 * from another account. A hold taken before a sign-out is void after it: the
 * send it belongs to is answered as nobody's, which says nothing about the
 * write, so its row stays and the replay may take it.
 */
import { liveQuery } from 'dexie';
import { offlineGeneration, stillCurrent } from './offlineData';
import { offlineDb, type OutboxEntry } from './offlineDb';

/**
 * A send's claim on its entry, from the moment it is queued. While any send on
 * this page holds an id, its row stays and the replay leaves it alone.
 */
export interface OutboxHold {
  /** Settles once the row is written, or couldn't be (best effort, never rejects). */
  readonly stored: Promise<void>;
  /**
   * The send has its answer. The row goes once every send holding the id has
   * let go, so a send answered first never takes the copy of one of the same
   * id still on its way. Safe to call twice.
   */
  readonly release: () => Promise<void>;
}

/** An entry an earlier page left, held for the caller until it calls `release`. */
export interface LeftoverEntry {
  readonly entry: OutboxEntry;
  readonly release: () => Promise<void>;
}

/**
 * Ids this page is sending, which the replay leaves alone. `holds` counts the
 * sends that have no answer yet; `deleting` the row deletes on their way. An
 * id is forgotten only when both are zero and its last delete succeeded.
 * `signedInAt` is the sign-in the claims were made under (offlineData.ts's
 * generation): after a sign-out they claim nothing.
 */
interface Claims {
  holds: number;
  deleting: number;
  signedInAt: number;
}
const queuedHere = new Map<string, Claims>();

/** The id's claims made since the last sign-out, if a send or a replay on this page has any. */
function claimsHeldHere(id: string): Claims | undefined {
  const claims = queuedHere.get(id);
  return claims !== undefined && stillCurrent(claims.signedInAt) ? claims : undefined;
}

/** Claims the id for one send; what it returns lets that one claim go. */
function hold(id: string): () => Promise<void> {
  // The same object for as long as the id is claimed, so every hold of it counts together.
  // Claims from before a sign-out are left to the sends that made them.
  const claims = claimsHeldHere(id) ?? { holds: 0, deleting: 0, signedInAt: offlineGeneration() };
  queuedHere.set(id, claims);
  claims.holds += 1;
  let released = false;
  return async () => {
    if (released) return;
    released = true;
    claims.holds -= 1;
    // Signed out since this send began: its answer was the server's to nobody, so the row
    // stays for the user's next sign-in, and the id belongs to whoever claims it after.
    if (!stillCurrent(claims.signedInAt)) return;
    // Another send of this id has no answer yet: the row and the claim are its to drop.
    if (claims.holds > 0) return;
    // The id is forgotten only once its row is gone: forgotten first, a replay whose read
    // found the row before the delete landed would take the entry and send an answered
    // write again.
    claims.deleting += 1;
    try {
      await offlineDb.outbox.delete(id);
    } catch {
      // The row is left behind, so the id stays claimed and this page never replays it.
      // The next page to start sends it once more, which is harmless.
      claims.deleting -= 1;
      return;
    }
    claims.deleting -= 1;
    // Queued again meanwhile (its put came after this delete), a later delete still on its
    // way, or claimed afresh after a sign-out: not this one's to forget.
    if (claims.holds === 0 && claims.deleting === 0 && queuedHere.get(id) === claims) {
      queuedHere.delete(id);
    }
  };
}

/**
 * Queues an entry and gives back the send's hold on it, at once: a page going
 * away can keep the hold without waiting for the write.
 *
 * No generation check before the write (offlineData.ts): that guards work
 * which awaits something before it writes, and this writes at once.
 */
export function putOutboxEntry(entry: OutboxEntry): OutboxHold {
  const release = hold(entry.id);
  const stored = offlineDb.outbox.put(entry).then(
    () => {},
    // See the module comment.
    () => {},
  );
  return { stored, release };
}

/**
 * Writes an entry that nobody on this page claims and nothing here sends: for
 * a write that ends after its user has been signed out of this device (the
 * practice still in the tracker as a forced sign-out unmounts the song page).
 * A hold would be of no use to it: a send now could only go out as nobody, and
 * a claim would keep the replay off the row when the user signs in again on
 * this page. The entry carries its user's id, so only that user's replay
 * reads it. Best effort, never rejects.
 */
export function keepOutboxEntry(entry: OutboxEntry): Promise<void> {
  return offlineDb.outbox.put(entry).then(
    () => {},
    // See the module comment.
    () => {},
  );
}

/**
 * The user's entries left by earlier pages (or other tabs), oldest first, for
 * the replay to send. None that this page is sending already: what this
 * returns is held for the caller in the same step, so a second replay
 * started meanwhile (StrictMode, a remount) gets none of them. The caller
 * releases each once its send has settled.
 *
 * None at all if the device was signed out while the outbox was being read:
 * holds made now would be good ones, and a send under them could only fail as
 * nobody's and take its row with it. The entries wait for the next sign-in.
 */
export async function takeLeftoverOutboxEntries(userId: string): Promise<LeftoverEntry[]> {
  const signedInAt = offlineGeneration();
  const entries = await outboxEntries(userId);
  if (!stillCurrent(signedInAt)) return [];
  const leftover = entries.filter((entry) => !claimsHeldHere(entry.id));
  return leftover.map((entry) => ({ entry, release: hold(entry.id) }));
}

/** Every entry of the user's on this device, oldest first; none if the database can't be read. */
export async function outboxEntries(userId: string): Promise<OutboxEntry[]> {
  try {
    return await offlineDb.outbox.where('userId').equals(userId).sortBy('queuedAt');
  } catch {
    return [];
  }
}

/** Whether the user has any entry on this device, whichever tab queued it; false if it can't be read. */
export async function hasOutboxEntries(userId: string): Promise<boolean> {
  try {
    return (await offlineDb.outbox.where('userId').equals(userId).count()) > 0;
  } catch {
    return false;
  }
}

/**
 * Calls `onChange` with whether the user has outbox entries, now and after
 * every change, made by this tab or another (Dexie tells the others). Returns
 * the unsubscribe. An unreadable database reads as none.
 */
export function watchOutboxEntries(
  userId: string,
  onChange: (hasEntries: boolean) => void,
): () => void {
  const subscription = liveQuery(() => hasOutboxEntries(userId)).subscribe({
    next: onChange,
    error: () => onChange(false),
  });
  return () => subscription.unsubscribe();
}

/**
 * Calls `onChange` with the user's entries, now and after every change, any
 * tab's: for saying what is waiting ("Sign out anyway"). Null when the outbox
 * can't be read, which is not the same as empty. Returns the unsubscribe.
 */
export function watchOutbox(
  userId: string,
  onChange: (entries: OutboxEntry[] | null) => void,
): () => void {
  const subscription = liveQuery(() =>
    offlineDb.outbox.where('userId').equals(userId).toArray(),
  ).subscribe({
    next: onChange,
    error: () => onChange(null),
  });
  return () => subscription.unsubscribe();
}
