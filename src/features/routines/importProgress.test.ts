import { afterEach, expect, it } from 'vitest';
import { prepareImport } from './planImport';
import { clearOtherImport } from './importOwner';
import { rememberImport, readImport } from './importProgress';

const writes = prepareImport(
  ['A', 'B'].map((name) => ({
    name,
    steps: [{ kind: 'click', label: 'Pulse', beatsPerBar: 6, beatUnit: 8 }],
  })),
  new Map(),
);
afterEach(() => sessionStorage.clear());
it('keeps the confirmed prefix and exact remaining IDs through a reload for that owner only', () => {
  const batch = { writes, completed: 1 };
  expect(rememberImport('one', batch)).toBe(true);
  expect(readImport('two')).toBeNull();
  clearOtherImport('one');
  expect(readImport('one')).toEqual(batch);
  clearOtherImport('two');
  expect(readImport('one')).toBeNull();
  rememberImport('two', batch);
  clearOtherImport(null);
  expect(readImport('two')).toBeNull();
});
it('will never turn an interrupted new import into an edit', () => {
  rememberImport('one', { writes: writes.map((w) => ({ ...w, revision: 1 })), completed: 0 });
  expect(readImport('one')).toBeNull();
});
