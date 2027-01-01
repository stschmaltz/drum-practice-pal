import {
  applyListSave,
  applySongListsSave,
  isTicked,
  joinLists,
  listNameProblem,
  suggestedNames,
  tickChanges,
  withTicks,
  type ListSave,
  type NamedList,
} from './listForm';

const list = (id: string, name: string, songIds: string[] = []): NamedList => ({
  id,
  name,
  songIds,
});

describe('joinLists', () => {
  it('puts each song under its lists, by name, each once', () => {
    const joined = joinLists(
      [
        { id: 'w', name: 'want to learn' },
        { id: 'b', name: 'Band set' },
        { id: '10', name: 'Set 10' },
        { id: '2', name: 'Set 2' },
      ],
      [
        { list_id: 'b', song_id: 's1' },
        { list_id: 'w', song_id: 's1' },
        // A row another page read repeated, and one whose list the other read missed.
        { list_id: 'b', song_id: 's1' },
        { list_id: 'gone', song_id: 's2' },
      ],
    );
    expect(joined).toEqual([
      list('b', 'Band set', ['s1']),
      list('2', 'Set 2'),
      list('10', 'Set 10'),
      list('w', 'want to learn', ['s1']),
    ]);
  });
});

describe('listNameProblem', () => {
  const others = [list('b', 'Band set')];
  it.each([
    ['', 'Give the list a name.'],
    ['   ', 'Give the list a name.'],
    ['x'.repeat(61), 'Keep the name to 60 characters or fewer.'],
    [' band SET ', 'You already have a list with that name.'],
    ['x'.repeat(60), null],
    // Counted as the database counts: by character, not by half of one.
    ['🥁'.repeat(60), null],
    ['Funk', null],
  ])('%j: %s', (name, problem) => {
    expect(listNameProblem(name, others)).toBe(problem);
  });
});

it('offers no name already in use, in any case', () => {
  expect(suggestedNames([])).toEqual(['Learning now', 'Want to learn', 'Band set']);
  expect(suggestedNames([list('b', 'band set')])).toEqual(['Learning now', 'Want to learn']);
});

describe('ticks', () => {
  const saved = new Set(['a', 'b']);

  it('sends only what differs from the saved list', () => {
    const ticks = withTicks(withTicks(new Map(), ['b', 'c', 'd'], true), ['a', 'd'], false);
    expect(tickChanges(saved, ticks)).toEqual({ add: ['c'], remove: ['a'] });
    expect(tickChanges(saved, new Map())).toEqual({ add: [], remove: [] });
  });

  it('sends again what a failed save may have done, whatever the cache says', () => {
    const ticks = withTicks(withTicks(new Map(), ['a', 'c'], true), ['b'], true);
    expect(tickChanges(saved, ticks, new Set(['a']))).toEqual({ add: ['a', 'c'], remove: [] });
  });

  it('shows what another device did since to a song not touched here', () => {
    const ticks = withTicks(new Map(), ['c'], true);
    const savedNow = new Set(['b', 'e']);
    expect(['a', 'b', 'c', 'e'].filter((id) => isTicked(savedNow, ticks, id))).toEqual([
      'b',
      'c',
      'e',
    ]);
    expect(tickChanges(savedNow, ticks)).toEqual({ add: ['c'], remove: [] });
  });
});

describe('the cache after a save', () => {
  const lists = [list('b', 'Band set', ['1', '2']), list('f', 'Funk', ['1'])];
  const save = (changes: Partial<ListSave>): ListSave => ({
    id: 'b',
    isNew: false,
    name: null,
    add: [],
    remove: [],
    ...changes,
  });

  it('has the list as saved, in its place by name', () => {
    expect(applyListSave(lists, save({ name: 'Wedding', add: ['3', '2'], remove: ['1'] }))).toEqual(
      [list('f', 'Funk', ['1']), list('b', 'Wedding', ['2', '3'])],
    );
    expect(applyListSave(lists, save({ id: 'n', isNew: true, name: 'A', add: ['9'] }))[0]).toEqual(
      list('n', 'A', ['9']),
    );
  });

  it('adds nothing nameless for a list it no longer has', () => {
    expect(applyListSave(lists, save({ id: 'gone', add: ['1'] }))).toEqual(lists);
  });

  it('moves one song in and out of its lists, the others left alone', () => {
    const after = applySongListsSave(lists, { songId: '2', add: ['f'], remove: ['b'] });
    expect(after).toEqual([list('b', 'Band set', ['1']), list('f', 'Funk', ['1', '2'])]);
  });
});
