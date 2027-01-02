import { hasEveryWord, searchWords } from './textSearch';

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
