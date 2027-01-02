# Unit 32 · Practice review

## Build

### Walk-through before coding

- A first song needs no loop or recording. Stats → Review shows any tab time, which could be a fragment. A drummer without sessions can open Free practice.
- Missing a named exercise or song? Outside time stands on its own. A deleted practice leaves its minutes without a tempo comparison. No routine, answer or sharing step is required.
- Offline with history, review the saved period with a warning carried into the preview. Without cached Stats, keep its existing explanation. None of these paths needs a new write or a prescribed order.

### Changes and decisions

- `StatsPage`, `ReviewPanel`, `practiceReview` and `totals` share the local Week and Month periods and session rows. All time prompts for a period. Principle 1, honest over flattering, keeps comparisons within each named practice, meter and backing. The first and last daily working speeds use existing Stats rules. Loop percentages stay percentages. Song time says nothing about completion.
- `FreePracticePage` and `MetronomePanel` accept a review selection through navigation state. The signed-in practice list resolves it, and the existing local selection takes precedence once the drummer acts. Loops and songs use their existing routes.
- Principle 6, evidence over encouragement, keeps the three private questions outside the preview. Only a press copies the displayed text. Alias labels persist across rows. Names start off, and `lib/portableText` shares the portable plan filter with `routines/portablePlan`. User labels may still contain personal details in ordinary words. Inspect the preview before sharing names.
- Tests in `practiceReview.test.ts`, `StatsPage.test.tsx` and `tests/e2e/practice-review.spec.ts` cover working tempos, boundaries, exact source and song lines, opt-in, clipboard denial and opening an earlier exercise. AGENTS.md records the privacy convention.

### Async windows and inputs

- Session, loop and practice reads may finish after a range, account, day or connectivity change. Stats owns the queries. Derive from current rows on each render. While fetching, syncing, missing targets or offline, warn before and inside the copy. Empty partial history avoids a zero claim. A late replay updates the same list. No queued time is added separately.
- A pending copy blocks another press for the same preview. Reopening, switching range or changing account resets the preview. A text change clears only copy feedback and keeps the controls mounted. An already requested system write cannot be recalled. Denial with the same text selects it for manual copying only if focus stayed put. No automatic retry.
- Navigation to a practice gives the player an initial preference only. A missing target cannot assign a session to an unrelated practice. Settings edits, Play or manual selection claim the setup as usual.

### Manual verification

Compare Week and Month across a local month boundary with Stats, including outside time. Open All time, choose Month, visit a loop and return. Inspect aliases, enable names and compare the copied lines. Disable clipboard access and check selection. Go offline with cached history, then replay a save and confirm the totals refresh once. Repeat with an empty account. The human check remains whether the review changes next month's choice.

## Test

- `StatsPage.test.tsx` switches accounts during a pending copy, tries a second press, and rejects the first write after opening an identical preview. It also simulates late replay by changing the server response on reconnect, reads it twice and checks the resulting minutes against Stats.
- `practiceReview.test.ts` separates two backings for the same exercise and meter. `practice-review.spec.ts` captures clipboard requests inside the browser, compares the anonymous and named text to the displayed preview and checks consent after switching from Month to Week. The real local account still has two sessions after opening the linked exercise.
- Each new test failed with the corresponding safeguard absent or the clipboard payload changed. The browser flow passed on phone, tablet and desktop. `npm run check` passed with 8,702 tests passing and two skipped.

### Bugs found

- A Week review left open across New Year updated the dates, minutes and speeds but kept names enabled. `ReviewPanel.tsx` now keys the preview by the displayed dates so the next rolling period starts private.

## QA

Playwright with throwaway local Supabase accounts passed at 390×844, 820×1180 and 1440×900. Nine review and named practice cases plus twelve exploratory runs covered all three sizes. [Screenshots](32-shots/) show full and sparse offline months.

1. **PASS — time and boundaries.** Month from 3 December 2026 through 1 January 2027 matched Stats at five days and 30 minutes. The sources were six outside, seven loop, twelve click, three song and two backing minutes. The 43 minutes just before the window stayed out. A deleted practice retained its minute without a name or tempo. Week matched at 19 minutes. Reopening, copying, following a loop and leaving a muted click hidden past a shortened idle stop added no sessions. A queued offline click appeared once after reconnect and reload. A cached outside-only month showed twelve minutes without a tempo and warned about incomplete history in both review and preview.
2. **PASS — comparisons.** Eight minutes at 100 BPM beat ten seconds at 170. The move to 90 BPM carried no judgement. Meter and backing changes stayed separate. Single observations stood alone, loop speeds stayed at 60% to 80%, and a song fragment gained no BPM or completion claim.
3. **PASS — privacy.** Captured clipboard writes matched the visible anonymous and opted-in text exactly and required a press. Denial selected the full preview. A delayed name read, deleted practice, email-like label, outside note and link yielded no private details in the anonymous preview. Changing ranges and signing into a second account cleared consent. The next account showed only its own practice. The component test covers an open review rolling across midnight.

### Does it do its job?

From Songs, Stats and Review take two taps. An existing loop or exercise opens paused on the intended item and Play makes four taps to sound. An empty account takes the same four through Free practice, even without a tab, recording or loop. An invalid range recovers. All time offers a period choice. The three optional questions keep judgement with the drummer. Compared with a phone timer, the review shows which exercise occupied the time and what speed held, then takes the drummer back to it. That makes practice visible and the next choice deliberate. The figures matched the recorded activity. They cannot establish mastery.

No issues found. Shane's human check for Bet 16 is to use the review to choose one exercise to keep next month. Did it change the choice?

## Readability

- Separated grouping by practice, meter and backing from formatting exercise rows. The same name lookup now serves those rows and the missing-target check. Song aliases stay shared across source and loop rows.
- Extracted the list of played targets in `ReviewPanel`. Named the preview opt-in `includeNames` so consent stays distinct from the underlying practice list. The account, period and clipboard boundaries are unchanged.
- Verify with `npm run check` and the practice review and named practice browser specs at all three sizes.

## Review

- **Inventory.** StatsPage owns the account-specific toggle, range, name query and loading states. PracticeReview reads connectivity and pending writes. PlayedTargets passes navigation state to FreePracticePage and MetronomePanel for the initial selection. Preview holds date-specific consent. CopySummary owns the clipboard promise, selection and feedback. The review calculation, range type and shared portable text filter are pure. The browser fixture adds two sessions for its temporary account and intercepts the clipboard.
- **Input during a pending write and keyboard focus.** At `ReviewPanel.tsx:175`, disabling Copy summary moved focus away after Enter. With a delayed clipboard response, the desktop browser test failed on focus after success. The button now uses `aria-disabled` with its existing handler guard. `practice-review.spec.ts:61` presses Enter twice while the first write is held, verifies focus during and after the wait and compares the clipboard to the preview. `StatsPage.test.tsx:197` checks the lock and late rejection after switching accounts.
- **Other checks.** Stats and review share the same session reads and period calculations. The preview only exports the displayed summary, with labels filtered after opt-in. No new persistence, audio, subscription, migration or server API. The browser fixture checks both insert errors and uses the shared account teardown. No overdue carried items.
- **Verification.** Typecheck, lint and formatting passed. Vitest passed 8,702 tests with two skipped. All nine practice review and named practice browser cases passed across phone, tablet and desktop.

## Build (fixes)

- PR #79. Week and Month share the next local midnight as their exclusive end across totals, song time and review. A replay with no joined song keeps the title and link from another session in the same period. Setup rows and the copied preview explain the limits of saved session durations.
- Stable keys keep target links focused across time and tempo updates. Link names include the alias and details to distinguish identical titles, sources and meters. Keys stay out of the summary.
- **Async windows and inputs.** A sync or edit that changes preview text invalidates pending feedback even if the original text comes back. It keeps the field and button mounted. A late denial still announces failure for the current request, but moving focus cancels automatic selection. The system clipboard write itself can finish after navigation.
- **Verify.** Focus a link during replay. Check its details in the screen reader links list. Copy by keyboard, toggle offline, then reconnect with the textarea focused. Deny a copy after tabbing away. Check tomorrow's entries are absent until midnight and compare the saved-duration note in the screen and clipboard.

## Return to an exercise from Review · #80

Each named exercise row now opens the meter and backing the drummer chose. The player looks up the latest actual tempo for that setup, including a session’s audible ending click. A retired backing falls back to a click. Opening the page stays silent. A newer 4/4 session used to displace a chosen 3/4 or swing row. Component regressions reproduced both cases. The Playwright case in practice-review.spec.ts starts from a 3/4 row at 88 BPM with a newer 4/4 session at 115 BPM. The final reflection asks what to keep practising for any review period.

## Review after #79

- A review link chose its exercise again on every reload and on Back, over whatever had been practised since, because the browser keeps navigation state. `FreePracticePage.tsx` now clears it once read. Covered by `FreePracticePage.test.tsx` ("uses a review link once…") and the reload at the end of `practice-review.spec.ts`.
- Totals, sources, per-setup times and first and last speeds were worked out again with separate arithmetic over 1,500 generated reviews in five time zones (midnight, 1 January, clock changes, ties, deleted loops and practices). All agreed.
- Copilot after the merge of `main`. At midnight the summary field and Copy button keep focus: `Preview` resets its name consent in place when its dates change, with no `key`. An "Add practice" save left on its way is now said in Review too, and Dismiss there hands focus to "Close review".
