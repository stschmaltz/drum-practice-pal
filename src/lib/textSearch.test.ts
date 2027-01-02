import { exerciseWords, hasEveryWord, searchWords } from './textSearch';

describe('searchWords and hasEveryWord', () => {
  it.each([
    ['Beyoncé', 'beyonce', true],
    ['Single paradiddle', 'PARA single', true],
    ['Single paradiddle', 'paradiddle double', false],
    ['Anything', '   ', true],
  ])('"%s" for "%s": %s', (text, query, found) => {
    expect(hasEveryWord(text, searchWords(query))).toBe(found);
  });
});

describe('exerciseWords', () => {
  it.each(['double', 'single', 'flam', 'drag', 'paradiddle', 'roll', 'kick'])(
    'finds %s by its singular and its plural, in a name with either',
    (word) => {
      for (const name of [`Slow ${word} work`, `Slow ${word}s, then faster`])
        for (const query of [word, `${word}s`, `${word.toUpperCase()}S slow`])
          expect(hasEveryWord(name, exerciseWords(query)), `${query} in ${name}`).toBe(true);
    },
  );

  it('leaves alone a word that only ends like a plural', () => {
    expect(exerciseWords('Swiss as s')).toEqual(['swiss', 'as', 's']);
  });
});
