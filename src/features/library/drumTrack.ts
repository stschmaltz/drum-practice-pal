/**
 * Which of a score's tracks is the drum kit: the one the app draws, mutes and
 * lifts over the band. Import-free, so the seed script and node tests share it.
 */

export interface DrumTrackScore {
  tracks: readonly {
    percussionArticulations: readonly { elementType: string; outputMidiNumber: number }[];
    staves: readonly {
      isPercussion: boolean;
      bars: readonly {
        voices: readonly {
          beats: readonly { notes: readonly { percussionArticulation: number }[] }[];
        }[];
      }[];
    }[];
  }[];
}

/** alphaTab's element for a click, which sounds as a side stick and a snare. */
const CLICK_ELEMENT = 'Metronome';

/** General MIDI's kicks (35, 36) and snares (37 the side stick, 38, 40). */
const KICK_AND_SNARE_KEYS: ReadonlySet<number> = new Set([35, 36, 37, 38, 40]);

/**
 * The same for a note whose articulation the track doesn't list: it carries
 * alphaTab's own id (its PercussionMapper's table), which is mostly the key but
 * not for sticks (31, sounding as 40) and a rim shot (91, sounding as 38).
 */
const KICK_AND_SNARE_IDS: ReadonlySet<number> = new Set([...KICK_AND_SNARE_KEYS, 31, 91]);

type Track = DrumTrackScore['tracks'][number];

function kickAndSnareNotes(track: Track): number {
  let count = 0;
  for (const staff of track.staves) {
    if (!staff.isPercussion) continue;
    for (const bar of staff.bars) {
      for (const voice of bar.voices) {
        for (const beat of voice.beats) {
          for (const { percussionArticulation } of beat.notes) {
            const listed = track.percussionArticulations[percussionArticulation];
            const counts = listed
              ? listed.elementType !== CLICK_ELEMENT &&
                KICK_AND_SNARE_KEYS.has(listed.outputMidiNumber)
              : KICK_AND_SNARE_IDS.has(percussionArticulation);
            if (counts) count += 1;
          }
        }
      }
    }
  }
  return count;
}

/**
 * 0-based index of the percussion track with the most kick and snare notes,
 * the first of equals, or null when no track is percussion. A full-band export
 * often lists a tambourine, claps or bongos before the kit, and one of them can
 * have more notes than it, so neither the first track nor the busiest will do.
 */
export function drumTrackIndexOf(score: DrumTrackScore): number | null {
  let best: { index: number; notes: number } | null = null;
  for (const [index, track] of score.tracks.entries()) {
    if (!track.staves.some((staff) => staff.isPercussion)) continue;
    const notes = kickAndSnareNotes(track);
    if (best === null || notes > best.notes) best = { index, notes };
  }
  return best?.index ?? null;
}
