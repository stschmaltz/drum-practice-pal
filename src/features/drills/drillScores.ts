/**
 * Each drill's Guitar Pro file, as the player loads it. The files are built by
 * `npm run drills` and committed; they are inlined into this module's chunk
 * (data URLs), so a drill opens offline with no request to wait for or to fail,
 * as the click score does (freePractice/clickScoreFile.ts). They are most of
 * half a megabyte, so only a lazily loaded screen imports this module.
 */
import { decodeDataUrl } from '../freePractice/clickScoreFile';

const dataUrls = import.meta.glob<string>('./scores/*.gp', {
  query: '?url&inline',
  import: 'default',
  eager: true,
});

const decoded = new Map<string, Uint8Array>();

/**
 * The file of the drill with this key, or null when there is none. Decoded the
 * first time it is asked for and kept: the same array every time after.
 */
export function drillScoreBytes(key: string): Uint8Array | null {
  const kept = decoded.get(key);
  if (kept) return kept;
  const dataUrl = dataUrls[`./scores/${key}.gp`];
  if (dataUrl === undefined) return null;
  const bytes = decodeDataUrl(dataUrl);
  decoded.set(key, bytes);
  return bytes;
}
