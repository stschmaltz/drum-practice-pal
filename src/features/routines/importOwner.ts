// Kept separate from the lazy file parser so auth does not pull routines into startup.
export const IMPORT_KEY = 'practicepal.routine.import';

export function clearOtherImport(owner: string | null) {
  try {
    const raw = sessionStorage.getItem(IMPORT_KEY);
    if (!raw) return;
    if (owner) {
      try {
        const value: unknown = JSON.parse(raw);
        if (value && typeof value === 'object' && 'owner' in value && value.owner === owner) return;
      } catch {
        // Discard damaged storage just like a previous account's import.
      }
    }
    sessionStorage.removeItem(IMPORT_KEY);
  } catch {
    // Storage may be unavailable. No plan is readable then.
  }
}
