/** What a search field finds, for every list that has one: each word typed, anywhere in the text. Pure. */

import { foldText } from './foldText';

/** The words of a query, as `hasEveryWord` takes them; none for a query of spaces. */
export function searchWords(query: string): string[] {
  return foldText(query).split(/\s+/).filter(Boolean);
}

/** A word without its plural: "doubles" and "double" are one to a drummer. Not for "swiss". */
export const singular = (word: string) => word.replace(/([^s]{2})s$/, '$1');

/**
 * `searchWords` for exercises and drills, which go by "doubles" and "double" alike. The
 * shorter word is part of both, so nothing found before is missed. Never for a song, whose
 * title is spelled one way.
 */
export const exerciseWords = (query: string) => searchWords(query).map(singular);

/** Whether a text has every one of `searchWords`' words in it, in any order, whole or part of a word. */
export function hasEveryWord(text: string, words: readonly string[]): boolean {
  const haystack = foldText(text);
  return words.every((word) => haystack.includes(word));
}
