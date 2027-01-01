/**
 * A song's name out of a tab file's title. Tab files carry notes about the
 * transcription in the title ("BUDDY HOLLY - Standard Tuning", "Come Out And
 * Play v2", "Holiday [Green Day]"), which say nothing about the song and get in
 * the way of a list of them. Used once, as a file is read: a title the user
 * types is theirs and is never touched.
 *
 * Takes out only what it knows to be a note. What makes a different recording
 * to play along with ("(Live)", "(Acoustic)", "Part 2") stays.
 */
import { foldText } from '@/lib/foldText';

const TUNING_NOTE = '[a-g](?:[#b♯♭]|\\s?(?:sharp|flat))?';
/** Each is the whole of a bracket, or of what follows a dash, never a part of one. */
const NOTES = [
  // Tunings: "standard tuning", "E standard", "drop D", "tuned half step down", "tuning: Eb".
  `(?:${TUNING_NOTE}\\s+)?standard(?:\\s+${TUNING_NOTE})?(?:\\s+tuning)?`,
  `drop(?:ped)?[\\s-]?${TUNING_NOTE}(?:\\s+tuning)?`,
  `${TUNING_NOTE}\\s+tuning`,
  `tun(?:ing|ed)(?:\\s+(?:to|in))?:?\\s+${TUNING_NOTE}(?:\\s+standard)?`,
  '(?:tuned\\s+)?(?:(?:a|1|one)\\s+)?(?:half|whole|full|1/2|½)[\\s-]?step\\s+down',
  // Which transcription it is.
  'v(?:er(?:sion)?)?\\.?\\s*\\d+(?:\\.\\d+)*',
  '(?:consolidated|corrected|fixed|revised|updated|accurate)(?:\\s+(?:tab|version))?',
  '(?:(?:full|complete|official|drum|drums|guitar pro)\\s+)+(?:tab|tabs|transcription)',
  '(?:tab|tabs|transcription)',
  // The recording everyone means by the song's name.
  '(?:album|studio|original)\\s+version',
  'studio',
].join('|');

const WHOLE_NOTE = new RegExp(`^(?:${NOTES})$`, 'i');
const LAST_BRACKET = /^(.*\S)\s*(?:\(([^()]*)\)|\[([^[\]]*)\])$/;
const LAST_DASH = /^(.*\S)\s+[-–—]\s+(\S.*)$/;
const BARE_VERSION = /^(.*\S)\s+v\d+(?:\.\d+)*$/i;
/** Punctuation left standing on its own at the end: "Californication ." */
const STRAY_END = /\s+[.,;:_–—-]+$/;

export function cleanSongTitle(title: string, artist: string): string {
  let cleaned = title.replace(/[™®©]/g, '').replace(/\s+/g, ' ').trim();
  cleaned = withoutLeadingArtist(cleaned, artist);
  // One note at a time, from the end: "Song (Album Version) v2".
  for (;;) {
    const shorter = withoutLastNote(cleaned, artist);
    if (shorter === cleaned) break;
    cleaned = shorter;
  }
  return withoutCapitals(cleaned) || title.trim();
}

function withoutLastNote(title: string, artist: string): string {
  const bracket = LAST_BRACKET.exec(title);
  if (bracket && isNote(bracket[2] ?? bracket[3] ?? '', artist)) return bracket[1] ?? title;
  const dash = LAST_DASH.exec(title);
  if (dash && isNote(dash[2] ?? '', artist)) return dash[1] ?? title;
  return BARE_VERSION.exec(title)?.[1] ?? title.replace(STRAY_END, '');
}

function isNote(text: string, artist: string): boolean {
  const note = text.trim();
  return note === '' || WHOLE_NOTE.test(note) || isArtist(note, artist);
}

const isArtist = (text: string, artist: string) =>
  artist.trim() !== '' && foldText(text).trim() === foldText(artist).trim();

/** "Green Day - Holiday", by Green Day. */
function withoutLeadingArtist(title: string, artist: string): string {
  const dash = /^(\S.*?)\s+[-–—]\s+(\S.*)$/.exec(title);
  return dash && isArtist(dash[1] ?? '', artist) ? (dash[2] ?? title) : title;
}

/**
 * "BUDDY HOLLY" as "Buddy Holly". Only a title with no small letter in it and
 * two words of four letters or more: "YYZ", "TNT" and "HUMBLE." are names as
 * they stand. Initials ("U.S.S.R.") and roman numerals keep their capitals.
 */
function withoutCapitals(title: string): string {
  if (/\p{Ll}/u.test(title)) return title;
  if ((title.match(/\p{Lu}{4,}/gu) ?? []).length < 2) return title;
  return title.replace(/[\p{L}\p{M}\d.'’]+/gu, (word) => {
    if (/\p{L}\.\p{L}/u.test(word) || /^(?:II|III|IV|VI|VII|VIII|IX)$/.test(word)) return word;
    return word.charAt(0) + word.slice(1).toLowerCase();
  });
}
