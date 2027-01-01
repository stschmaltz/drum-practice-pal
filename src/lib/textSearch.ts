/** What a search field finds, for every list that has one: each word typed, anywhere in the text. Pure. */

/** Case- and accent-insensitive, so "beyonce" finds "Beyoncé". */
function searchable(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase();
}

/** The words of a query, as `hasEveryWord` takes them; none for a query of spaces. */
export function searchWords(query: string): string[] {
  return searchable(query).split(/\s+/).filter(Boolean);
}

/** Whether a text has every one of `searchWords`' words in it, in any order, whole or part of a word. */
export function hasEveryWord(text: string, words: readonly string[]): boolean {
  const haystack = searchable(text);
  return words.every((word) => haystack.includes(word));
}
