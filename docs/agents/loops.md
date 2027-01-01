# Loops

- Feature folder `src/features/loops/`, on the data hook pattern. Two caches hold loops, a song's list and the list of every loop with its song: write both through `setCachedLoops` / `setCachedLoop`.
- Every loop aims at full speed (`TARGET_SPEED_RATIO`). There is no per-loop target and no "Save speed": `useSaveLoopSpeed` saves a change of speed on the same loop as it is played, never one that came from choosing a loop or from a refetch.
- `useLoopPractice` is the one owner of a loop on a page: the active loop, the form's bars, the player's range. Don't call `setRange`, `setLooping` or `setHighlight` for a loop anywhere else.
- **A tap on the score does one thing at a time.** While the loop form is open taps pick bars, and otherwise they seek (`seekOnTap`). A new use of `barTapped` makes the same choice. Touch scrolls and never drags; a mouse drag reports `barsDragged`.
- Finishing and reopening go through `useSetLoopStatus` or `LoopStatusButton`. One loop has several status controls, so pending and failed are read from the mutation cache. A refusal is said where the loop is listed, and put away when that screen is left (`useLoopStatusRefusals`).
- "Mark finished?" asks at 100% as shown, and only if the speed has moved (`shouldAskToFinish`). It never finishes a loop by itself.
- **After a save the user chooses what is next** (`LoopSavedChoice`): practise it, make another, or go back. Shane makes several loops, then practises them.
- The loop sheet on `/songs/:id/play` lies over the score and starts closed. Starting playback closes it so the count-in shows, except for a repeat's count-in or while the form is open. `playLoop` returns false when it refused; act on that answer.
- Tests: `src/test/loopTable.ts` answers as PostgREST would (`holdNext`, `failNext`, `loseNext`), and `src/test/loopPlayer.ts` is a real service over the fake engine. e2e steps are in `tests/e2e/loopsPage.ts`.
