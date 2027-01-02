# Free practice

`/practice`, practice with no song. Each tool is a panel of its own on the page (`src/features/freePractice/`), and the metronome is the first.

## The click

- alphaTab writes a metronome only into a score's MIDI, so the page plays a hidden score of rests with a section per meter, looping the chosen one. A change of meter is a change of range, never a load. `npm run click-score` rebuilds `click.gp` from `clickScore.ts`.
- **A BPM here is clicks a minute**, one click per beat of the meter (an eighth in 6/8). It is the one BPM the app stores. Use `ratioOfBpm`, never `bpmAtSpeed(barTempo, …)`.
- The hidden score still needs a real width, or alphaTab waits for ever.
- Play is start and stop: the next one begins on beat one.
- The page opens at the last session's BPM and meter, and a read that lands late never moves a setting the user has touched.
- Play time is banked by whole BPM and meter, not by percent: 105 and 106 BPM are both 88% of the score.

## What it must not record

Time here counts with the page hidden, so the clock alone can't be trusted:

- **Proof of sound.** A stretch counts only while the synth reports samples played, and a silence over `SOUND_PROOF_GAP_MS` is a gap. A position marked `seek` is a move, not proof. Every other reader that means "this is sounding" leaves `seek` out too.
- **Silence.** At volume 0 nothing counts, and the page says so.
- **Left running.** An hour with no press pauses it (`useIdleStop`), and a press made after the hour is up gives nothing back. The hour itself is logged whole (Shane: "be user first").

The proof rests on alphaTab posting positions from its audio worklet, never from a timer. Read that again after an upgrade, and run `free-practice.spec.ts`.

## Backing grooves

- Grooves live in `grooves/catalogue.ts` under keys that never change, after the click's sections in the same score. Run `npm run click-score` after any edit, and play no groove in the click's hidden part of it.
- A home tempo is in clicks a minute too: a slow blues in 12/8 is 180, not 60. `limitTempo` holds every way of setting a BPM to the groove's range and to 30 to 240.
- `practiceIsSilent` decides silence from everything that sounds: a muted click under a band counts, and a band at 0 with no click doesn't.
- A session stores the groove most of it was played to. A key the app no longer has falls back to the click.

## Named practices

- A session may name what was worked on (`practice_id`). "New" names the unnamed session already playing, in place; any other change of practice ends one session and opens the next.
- A name reopens at its last sounding click. History and Stats show the click most of a day was played at, and History adds where the day ended when that differs.
- `practiceRows` puts sessions still waiting to be sent beside the server's, so the latest choice survives offline. Deleting a practice keeps its sessions: a refused foreign key is sent again under the same id with `practice_id` cleared.
- Only a missing table or column means "not there yet". Never read refused access as absence.

## Layout

- The page is one window with nothing to scroll (`fillsWindow`): spare height above the beat, the controls at the window's foot, Play and the BPM in reach. Accepted exceptions: it may scroll in windows smaller than `freeLayout.ts` lists, where Play and the BPM come first, and offline where the banner finds no spare height.
- Every line it can say has its row from the first render. What opens (the metronome's sounds) is last in the column and grows downward.
- A phone's browser with its bars showing is about 390 x 664; measure there as well as at 390 x 844.

## Tests

- Time in a component test passes through `engine.runFor(ms)`, which reports sound as the synth does. Moving the clock alone means the machine slept.
- e2e steps and instruments are in `tests/e2e/freePracticePage.ts`. Nothing can really hide a page in Playwright, so a background tab is a check by hand.
