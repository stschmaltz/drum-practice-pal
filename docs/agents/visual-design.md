# Visual design

- The tokens in `src/index.css` are the only colours; Tailwind's palette is off. `tests/unit/designTokens.test.ts` fails on any other colour and checks contrast, so a new text or graphic colour pair goes in its lists. Use opacity modifiers on tokens before adding one.
- **What colours mean:** the brand is an area's main action and what is playing, nothing else (the practice-days heatmap is the one exception, Shane's call). Selected or on is `selected`. `success` is what is mastered. The loop's bars use `score-range`, apart from the orange cursor.
- Class strings are in `src/components/styles.ts`, and one that a second component needs moves there. Shared controls are in `src/components/`: `SegmentedControl` (a few fixed choices), `OverflowMenu` ("More", destructive items last), `LoadingLine`, `EmptyState`, `LoadErrorAlert`, `ErrorAlert`, `OfflineNote`, `ExpandButton`, `Icon`.
- Every target is at least 44 px (`min-h-touch`; `min-w-touch` too when its words are the user's). Every control is named in words: where a phone has no room they go `max-md:sr-only`. Icons are `aria-hidden`. A toggle shows on and off by shape, not only colour.
- User text that can be one long word takes `wrap-anywhere`, not `break-words`, in a flex or grid item. A line that must stay one line truncates and keeps the whole name in `title`.
- Breakpoints: bottom tabs and a horizontal score below 768 px (`md`), a sidebar and page layout above. `short` is a phone on its side.
- Motion is small, `motion-safe:`, colour only, and nothing waits for it to end. The reduced-motion rule leaves alphaTab's beat cursor alone, because its glide is how it keeps time.
- **Nothing already drawn moves when something arrives.** Size what comes later from the first render: a fixed track whose content may overflow, not a row that grows. Measure such rows at 320 px and with text at 125%.
- The controls bar folds while playing (`useControlsFold`). Folding only redraws, and focus on a control folded away goes to the fold toggle.
- The score's colours are `scoreTheme.ts` and the `.jam-score` rules. `NOTATION_SCALE`, a song's, stays 1: at 1.15 taps missed their bar in the phone's horizontal layout. An exercise, always in page layout, is scaled (`exerciseScale`).
- The icons come from `src/components/brandMark.ts` and the tokens: rerun `npm run icons` after a change to either.
- **e2e:** a new screen or state gets `expectWellDrawn` and `expectFocusRings` in `tests/e2e/design.spec.ts`.
- A menu that can be the last thing on a page, not in the loop sheet, takes `aboveTabBar`, or it opens behind a phone's tab bar.
