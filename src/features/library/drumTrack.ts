/**
 * Which of a score's tracks is the drum kit: the one the app draws, mutes and
 * lifts over the band. Import-free, so the seed script and node tests share it.
 */

export interface DrumTrackScore {
  tracks: readonly {
    percussionArticulations: readonly { outputMidiNumber: number }[];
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

/** General MIDI's kick and snare keys, and 34, alphaTab's own id for a plain snare hit. */
const KICK_AND_SNARE_KEYS: ReadonlySet<number> = new Set([34, 35, 36, 38, 40]);

type Track = DrumTrackScore['tracks'][number];

function kickAndSnareNotes(track: Track): number {
  let count = 0;
  for (const staff of track.staves) {
    if (!staff.isPercussion) continue;
    for (const bar of staff.bars) {
      for (const voice of bar.voices) {
        for (const beat of voice.beats) {
          for (const { percussionArticulation } of beat.notes) {
            // A note whose articulation the track doesn't list carries the key itself.
            const key =
              track.percussionArticulations[percussionArticulation]?.outputMidiNumber ??
              percussionArticulation;
            if (KICK_AND_SNARE_KEYS.has(key)) count += 1;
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
