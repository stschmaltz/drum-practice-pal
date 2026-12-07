/**
 * The click score's bytes (clickScore.ts), as the player loads them. The file
 * is built by `npm run click-score` and committed; it is inlined into this
 * module's chunk (a data URL), so it is there whenever the page is, offline
 * included, with no request to wait for or to fail.
 *
 * A Guitar Pro file like a song's, so it goes through the player's one way in
 * (`loadScore`, Guitar Pro importers only): no second entry point for alphaTex.
 */
import clickScoreDataUrl from './click.gp?url&inline';

let bytes: Uint8Array | null = null;

/** Decoded once and kept: the same array for every mount of the page. */
export function clickScoreBytes(): Uint8Array {
  bytes ??= decodeDataUrl(clickScoreDataUrl);
  return bytes;
}

/** The bytes of a base64 data URL. */
export function decodeDataUrl(dataUrl: string): Uint8Array {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const binary = atob(base64);
  const decoded = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) decoded[index] = binary.charCodeAt(index);
  return decoded;
}
