# Write a coaching plan for PracticePal

A version 1 plan is one UTF-8 JSON file. A coach can prepare it without signing in or knowing any account details. Start with the [example hour and 20-minute alternative](../tests/fixtures/plans/coaching-plan.json). For a plan with repeated named exercises, open Free practice and choose New to name each one before importing. Prepare any charts and loops you want to match. You can leave a match open. The imported instruction is still available.

**Write a few routines to repeat, not one a day.** A routine can be played for a week, until it is solid, and Routines puts the one played last on top with Play again and the days it has been played. A month is about four of them, not 16 to do once.

To try a plan without a library, save the following as `pulse.json`.

```json
{
  "version": 1,
  "routines": [
    {
      "name": "Hear the pulse",
      "steps": [
        {
          "kind": "click",
          "label": "Six eighths",
          "beatsPerBar": 6,
          "beatUnit": 8,
          "minutes": 5,
          "cue": "Accent the first and fourth clicks."
        },
        {
          "kind": "groove",
          "label": "Shuffle",
          "grooveKey": "shuffle",
          "cue": "Play through the turnaround. Where does the next one land?"
        }
      ]
    }
  ]
}
```

## Match the music before playing

Open **Songs → Routines → Import** or **Free practice → Routines → Import**, pick the file, then check the order, timings and cues. Select the routines you want. Match the materials to your own library. With a long plan, expand individual sessions to see their steps and jump to materials to match repeated items once. Check the source and bars when two titles are alike. Save makes new copies. You can leave a slot unmatched and replace or skip it later. A preview can be cancelled without saving.

Reuse a `targetKey` such as `paradiddles` wherever an exercise comes back. Each step may have a different label, cue and duration. Match that key once for the whole file. Each repeated step still has its own place in the routine. A cue like “No band? Use the spare chart” stays text. To match an item in the preview, give it a step.

**A baseline and its retest need a key of their own.** A matched click opens at the last tempo played under that practice, so a retest that shares the everyday key opens at the newest tempo and the baseline's is gone from the step. Make the baseline a short step of its own with a key such as `paradiddles-baseline`, use that key again only for the retest, and match it to its own named practice. Ask for at least 30 seconds of play, since a shorter go is not kept, and for no tempo change during that step.

Use the same key only within one row of this table.

| Material       | Kinds allowed together | What a match chooses                                                    |
| -------------- | ---------------------- | ----------------------------------------------------------------------- |
| Named practice | `click`, `groove`      | A practice name. The step keeps its own meter or backing.               |
| Song           | `tab`, `first`         | A whole chart or the same chart for First listen.                       |
| Saved loop     | `loop`                 | An existing loop. Any bar hints for that key must agree.                |
| Recording      | `recording`            | An existing in-app recording. Any source hints for that key must agree. |

Omit `targetKey` for a standalone click or public backing. A `drill` never has one: the drills are in the app, so there is nothing to match. An unkeyed song, loop or recording gets an independent match each time. Keys are case-sensitive, start with an ASCII letter and contain up to 64 letters, digits, hyphens or underscores.

## Version 1 fields

The root has exactly `version` (the number 1) and `routines` (an ordered array of 1–100 routines). Each routine has exactly `name` (1–120 characters, trimmed) and `steps` (an ordered array of 1–100 steps). Duplicate names and repeated steps are allowed. Omit unused optional fields. Unknown fields, nulls and numeric strings are invalid.

Every step needs a `kind` and a nonblank `label` of up to 1,024 characters. Optional fields shared by all steps are `cue` (up to 500 characters of plain instructions), `minutes` (1–180 whole minutes, omitted for untimed) and `targetKey`. Only the following extra fields apply.

| Kind        | Required extras                                                                                                                           | Optional extras                                                                                                                                           |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `click`     | `beatsPerBar` and `beatUnit` as numbers. Supported pairs are 2/4, 3/4, 4/4, 5/4, 6/8 and 7/8.                                             | `suggestedBpm` from 30 through 240 in whole clicks per minute.                                                                                            |
| `groove`    | `grooveKey` uses the same spelling rules as a target key. Choose `rock`, `funk`, `shuffle`, `blues`, `pop`, `reggae`, `bossa` or `swing`. | None. A retired key stays unavailable.                                                                                                                    |
| `drill`     | `drillKey`, one of the keys under Drill keys.                                                                                             | `suggestedBpm` from 30 through 240, in quarter notes a minute, for a drill the drummer hasn't played.                                                     |
| `tab`       | None                                                                                                                                      | None                                                                                                                                                      |
| `first`     | None                                                                                                                                      | None                                                                                                                                                      |
| `loop`      | None                                                                                                                                      | `startBar` and `endBar` together. Both are whole numbers from 1 through 1,000,000 inclusive, end at or after start. Hints help identify an existing loop. |
| `recording` | None                                                                                                                                      | `source` of `original` or `drumless`.                                                                                                                     |

Leave the suggestion out when the drummer will find an even tempo by ear. For a returning named click, the drummer's last played tempo wins over any suggestion. A drill does the same, and without a suggestion a new one opens at its own starting tempo. Each step keeps its explicit click meter. A backing uses its catalogue meter. The player owns song and loop speeds. A timer reaching zero leaves the drummer free to carry on.

## Keep the file portable

Import and export each allow at most 512 KiB (524,288 bytes), including whitespace. Text lengths count UTF-16 code units. Use ordinary Unicode text with no control characters other than tabs or line breaks. Keep account information, credentials, identifiers from a database, links, media and practice logs out of the file. The parser rejects extra fields and common link, token and UUID patterns. All text is displayed literally. Review your own wording before sharing because a name or cue can still identify someone.

Use **Export** to download selected saved routines, including cached routines offline. Each export creates fresh file-local keys from the materials currently matched. An unresolved slot gets its own key. A drill is written with its `drillKey`, and one the app no longer has becomes a slot to match or replace. Another account makes its own matches. Bar hints assist the initial match and do not change the loop. The exported file includes any explicit click suggestion. It leaves out the actual tempo history, the position where you stopped and the account's IDs.

A connection is needed to save. If saving stops partway, check the result and retry the remaining copies within that import. Starting a fresh import creates new copies. Errors for individual steps use positions starting at 1. A `drillKey` the app doesn't know is one of them, and nothing is saved. The [conflicting key](../tests/fixtures/plans/conflicting-key.json) and [unsupported version](../tests/fixtures/plans/unsupported-version.json) examples should both be refused before saving.

## Drill keys

A `drill` step opens that exercise on its own screen, with its notation and its sticking. Use it for a rudiment or a written exercise in this list, and a `click` with a `cue` for anything else. A key is also the last part of the drill's address in the app.

- **Hand builders:** `three-on-a-hand`, `four-on-a-hand`, `eight-on-a-hand`, `twelve-on-a-hand`, `sixteen-on-a-hand`, `sixteen-on-a-hand-accents`, `hands-in-unison`, `hand-to-hand-fours`, `eight-eight-sixteen`
- **Singles and bursts:** `burst-one-beat`, `burst-two-beats`, `burst-three-beats`, `five-note-bursts`, `herta`, `triplet-singles`, `sixteenths-to-sextuplets`, `singles-doubling-up`
- **Doubles and diddle grids:** `doubles-in-sixteenths`, `one-diddle`, `two-diddles-together`, `two-diddles-apart`, `three-diddles`, `all-fifteen-diddles`, `doubles-doubling-up`, `doubles-second-stroke`, `paradiddle-inversions`, `six-stroke-triplets`, `paradiddle-diddle-chain`
- **Accents and taps:** `one-accent-moved`, `two-accents-moved`, `triplet-accents-moved`, `accent-tap`, `one-hand-triplets`, `paradiddle-accents-moved`
- **Timing:** `subdivision-ladder`, `fours-fives-sixes`, `on-and-off-the-beat`, `one-sixteenth-at-a-time`, `one-sixteenth-missing`, `two-bars-in-two-bars-out`, `three-over-two`, `four-over-three`
- **Around the kit:** `linear-three`, `linear-five`, `paradiddle-beat`, `hi-hat-foot`, `kick-on-every-sixteenth`, `rock-beat`, `triple-kicks-eighths`, `triple-kicks-sixteenths`, `funk-beat`, `shuffle`, `half-time-shuffle`, `bossa-nova`, `train-beat`, `fill-sixteenths-round-the-kit`, `fill-hands-and-kick`, `six-stroke-round-the-kit`
- **Roll rudiments:** `single-stroke-roll`, `single-stroke-four`, `single-stroke-seven`, `multiple-bounce-roll`, `triple-stroke-roll`, `double-stroke-open-roll`, `five-stroke-roll`, `six-stroke-roll`, `seven-stroke-roll`, `nine-stroke-roll`, `ten-stroke-roll`, `eleven-stroke-roll`, `thirteen-stroke-roll`, `fifteen-stroke-roll`, `seventeen-stroke-roll`
- **Diddle rudiments:** `single-paradiddle`, `double-paradiddle`, `triple-paradiddle`, `single-paradiddle-diddle`
- **Flam rudiments:** `flam`, `flam-accent`, `flam-tap`, `flamacue`, `flam-paradiddle`, `single-flammed-mill`, `flam-paradiddle-diddle`, `pataflafla`, `swiss-army-triplet`, `inverted-flam-tap`, `flam-drag`
- **Drag rudiments:** `drag`, `single-drag-tap`, `double-drag-tap`, `lesson-25`, `single-dragadiddle`, `drag-paradiddle-1`, `drag-paradiddle-2`, `single-ratamacue`, `double-ratamacue`, `triple-ratamacue`
