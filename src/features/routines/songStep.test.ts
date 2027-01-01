import { expect, it } from 'vitest';
import { loopLabel, songLabel } from './songStep';

it('leaves out a missing artist and keeps the title literal', () => {
  expect(songLabel({ title: 'North & South', artist: '' })).toBe('North & South');
  expect(songLabel({ title: 'North', artist: 'Duo' })).toBe('North · Duo');
});

it('describes a single bar or a range without baking the saved speed into the label', () => {
  expect(loopLabel({ name: 'Turn', start_bar: 3, end_bar: 3 })).toBe('Turn · Bar 3');
  expect(loopLabel({ name: 'Turn', start_bar: 3, end_bar: 7 })).toBe('Turn · Bars 3 to 7');
});
