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
- A pending copy blocks another press for the same preview. Reopening, switching range, changing text or changing account unmounts its feedback and selection. An already requested system write cannot be recalled. Denial with the same text selects it for manual copying. No automatic retry.
- Navigation to a practice gives the player an initial preference only. A missing target cannot assign a session to an unrelated practice. Settings edits, Play or manual selection claim the setup as usual.

### Manual verification

Compare Week and Month across a local month boundary with Stats, including outside time. Open All time, choose Month, visit a loop and return. Inspect aliases, enable names and compare the copied lines. Disable clipboard access and check selection. Go offline with cached history, then replay a save and confirm the totals refresh once. Repeat with an empty account. The human check remains whether the review changes next month's choice.
