/**
 * Where focus goes as the lists' editor and delete question close: back to the
 * list they were about, or what opened them (`useFocusWhenReady`).
 */
/** `all`: the whole library. `new`: "New list". `more`: the menu of the list on show. Otherwise a list's id. */
export const listButtonAttributes = (list: string) => ({ 'data-list-button': list });

export const findListButton = (list: string) =>
  document.querySelector<HTMLElement>(`[data-list-button="${list}"]`);
