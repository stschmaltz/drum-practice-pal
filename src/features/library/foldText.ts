/**
 * Text as it is compared, never shown: no case, no accents, and one kind of
 * hyphen and apostrophe. Tab files spell names with typographic ones
 * ("blink‐182" with U+2010), which a keyboard's "blink-182" has to find.
 */
export function foldText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[\u2018\u2019\u02bc\u00b4`]/g, "'")
    .toLowerCase();
}
