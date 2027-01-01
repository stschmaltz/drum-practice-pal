# AGENTS.md

Read this first. It's the contract every agent working on this repo follows. What holds for one part of the app is in that part's guide (Area guides, below).

## Project

Drum Practice Pal: a tab-first drum practice PWA. Users upload Guitar Pro files, save bar-range loops, and track practice speed over time across phone, tablet and laptop. No original audio; playback is alphaTab's synth plus a metronome.

- Plan and unit list: `docs/plan.md`. It is long: find your unit with `grep -n "^##" docs/plan.md` and read that section, with Key decisions and Data model when they matter, not the whole file
- What the app is for, who uses it and how to judge a design: `docs/product.md`. Read it before designing or building anything a user touches. Its test for every feature is whether someone becomes a better drummer by using it: practice starts, is deliberate, is seen to work or is fun, with numbers that are true. Its seven principles are choices between two good things (honest over flattering, the drummer's plan over the app's, playing over managing, seen over asked, calm at the kit over complete, evidence over encouragement, the unfinished first); a unit names the one that decided each of its trade-offs
- What those claims rest on, what the app sits beside, and the bets not yet tested: `docs/product-evidence.md`. A claim about what drummers do or want says how it is known (seen, said, research or a guess), and a guess a design leans on is added there as a bet
- Handoff notes, one per unit: `docs/units/NN-name.md`. They are the record of finished work, as are `docs/loose-ends.md` (Unit 20's triage) and the `*-shots/` folders: open one when something points you to it, not as background

## When Shane's instructions change something

An instruction from Shane that changes what is built, for whom, or how agents work is written into the repo in the same turn, before or with the work it changes. Chat is not where it lives: the next agent starts cold from these files.

- A change to a unit's scope, order or acceptance: that unit's section of `docs/plan.md` (and the unit table, Key decisions or Data model if they now say otherwise)
- A change to who the app is for or how a design is judged: `docs/product.md`, with what he said, dated, in the table of `docs/product-evidence.md`, and any bet it settles moved out of that file's Bets
- A change to a convention, pattern or how a stage works: this file when it holds everywhere, the area's guide in `docs/agents/` when it doesn't, and the agent or command it concerns in `.claude/agents/` or `.claude/commands/`
- A correction to a mistake an agent made: the rule that would have prevented it, in whichever of the above owns it, not only the fix

Remove or rewrite what the instruction replaces, so no file is left saying the old thing. Say in your reply which files you changed. If an instruction contradicts a doc and it isn't clear which should win, ask.

## Stack

- Vite + React 19 + TypeScript (strict, `noUncheckedIndexedAccess`)
- React Router 7 (library mode, `react-router` package)
- Tailwind CSS 4 via `@tailwindcss/vite`
- TanStack Query 5 for all server state
- alphaTab (`@coderline/alphatab` 1.9) for parsing, rendering and playback, with its Vite plugin from the separate `@coderline/alphatab-vite` package (the old `@coderline/alphatab/vite` entry is deprecated). The plugin copies fonts and the soundfont into `public/font` and `public/soundfont` on every dev and build run; those folders are gitignored
- Supabase (Postgres, auth, storage) from Unit 02
- Vitest + Testing Library; Playwright for e2e
- Hosting: Cloudflare Workers static assets via Workers Builds (`wrangler.jsonc`). Production is `https://practicepal.app` (a custom domain in `routes`). Every branch and PR gets a preview URL on `workers.dev`. SPA routing is handled by `not_found_handling`, so don't add `_redirects`
- CI (`.github/workflows/ci.yml`): the repo is public, so GitHub-hosted runners cost nothing. `check`, e2e and `db` run on PRs (a newer push cancels the PR's running run) and on "Run workflow", not on the merge to `main`, which runs only `migrate`. `main` is protected: changes land through a PR whose checks passed, never a direct push

## Commands

| Command               | Use                                                                                                                                                                                                                                                                                                                          |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`         | Dev server, exposed on the LAN for device testing                                                                                                                                                                                                                                                                            |
| `npm run check`       | Typecheck, lint, format check, unit tests. Must pass at the end of every stage                                                                                                                                                                                                                                               |
| `npm run e2e`         | Playwright against a build at phone, tablet, desktop; needs `npm run db:start`. `E2E_PORT` picks another port when 4173 is taken (a second worktree); any port works, since local auth accepts a magic-link redirect to any localhost or 127.0.0.1 port (checked on GoTrue 2.198), whatever `additional_redirect_urls` lists |
| `npm run fixtures`    | Regenerate `tests/fixtures/gp/*.gp` from `tests/fixtures/sources.ts`                                                                                                                                                                                                                                                         |
| `npm run click-score` | Rebuild the click score Free practice plays over (`src/features/freePractice/click.gp`) from `clickScore.ts`                                                                                                                                                                                                                 |
| `npm run icons`       | Redraw the app icons in `public/` (`scripts/generate-icons.ts`)                                                                                                                                                                                                                                                              |
| `npm run format`      | Prettier write                                                                                                                                                                                                                                                                                                               |
| `npm run db:start`    | Start local Supabase in Docker (`db:stop`, `db:status` likewise)                                                                                                                                                                                                                                                             |
| `npm run db:reset`    | Recreate the local database from migrations, then seed                                                                                                                                                                                                                                                                       |
| `npm run db:seed`     | Re-seed demo users, songs (files in Storage), loops, sessions                                                                                                                                                                                                                                                                |
| `npm run db:sweep`    | List files in `gp-files` that no songs row points at; a dry run unless `--delete` (see below, and docs/release.md section 7)                                                                                                                                                                                                 |
| `npm run db:types`    | Regenerate `src/lib/database.types.ts`; run after every migration                                                                                                                                                                                                                                                            |
| `npm run test:db`     | RLS and constraint tests in `tests/db/` against the running local stack                                                                                                                                                                                                                                                      |

## Folder structure

```
src/
  features/<feature>/   # one folder per feature: components, hooks, logic, tests together
  components/           # shared UI used by 2+ features
  lib/                  # framework glue: query client, supabase client, shared helpers
  test/                 # test setup and shared test helpers (fake Supabase, render)
supabase/               # config.toml and migrations/ (seed lives in scripts/seed.ts)
tests/
  e2e/                  # Playwright specs
  unit/                 # node-environment tests not tied to one feature
  db/                   # tests against local Supabase (npm run test:db, not in check)
  fixtures/
    sources.ts          # alphaTex fixture definitions + expected metadata
    gp/                 # generated .gp files (committed)
    real/               # real Songsterr exports (gitignored, local only)
scripts/                # node scripts run with tsx
docs/
```

## Conventions

- Named exports only, except where a tool requires a default export.
- Import from `src` with the `@/` alias across features; relative imports inside a feature.
- Colocate tests as `*.test.ts(x)` next to the code they cover.
- Pure logic (tempo math, count-in scheduling, speed conversion) lives in plain `.ts` modules with no React or alphaTab imports, so it is unit-testable without mocks.
- Components stay thin: data via hooks, logic via pure modules.
- Every query and mutation goes through TanStack Query hooks; no ad hoc fetches in components.
- Speeds are stored as a ratio (`speed_ratio`, 1.0 = original). BPM is always derived from the tempo at the relevant bar; never store BPM. The one exception is free practice (Unit 23), which has no song: there the BPM is the setting itself and is stored on its sessions as `bpm`, and the player still gets it as a ratio over its click score's tempo.
- Bar numbers in the data model and UI are 1-based. alphaTab indexes are 0-based; convert at the boundary and name variables `barIndex` vs `barNumber` accordingly.
- Comments explain why, not what.
- Check every `error` that supabase-js (and any `{ data, error }` API) returns, and throw or handle it; never destructure only `data`. This holds in scripts and test helpers too, where a swallowed error leaves users, rows or files behind.
- Never render text taken from a URL (query, fragment, `error_description`) or an error's own `message` as a message; map known codes to fixed copy (`failureCopy`, `docs/agents/app-and-auth.md`). Strip the fragment from any `?next=`-style return path before using it as a redirect target.
- List APIs return one page (`auth.admin.listUsers`, `storage.list` default 100, unranged `.select()`). Loop until exhausted wherever the code needs every item. In multi-step cleanup, stop at the first failed step.
- Never commit files from `tests/fixtures/real/`.
- alphaTex: wrap metadata arguments in parentheses (`\tuning (E4 B3 G3 D3 A2 E2)`, `\ts (3 4)`). Unwrapped arguments can swallow a following `( ... )` chord. `npm run fixtures` fails on any alphaTex warning.
- alphaTab settings: always pass `core.fontDirectory: '/font/'`. Without it, production builds look for the music font next to the lazy JS chunk (`/assets/font/`) and nothing renders; dev works, so it's easy to miss. `player.soundFont` has no default, so pass an absolute path such as `/soundfont/sonivox.sf2` (or load bytes with `api.loadSoundFont`). Load alphaTab only from lazily imported routes so it stays out of the main bundle.
- Tests that read .gp files use the helpers in `tests/unit/score-helpers.ts` (`loadScoreFile`, `tempoAtBar`, `drumTrackIndex`, `playedBars`). Tests over `tests/fixtures/real/` must skip cleanly when the folder is empty (see `tests/unit/real-fixtures.test.ts`).
- Playwright specs that use DOM types inside `evaluate` start with `/// <reference lib="dom" />` (the node tsconfig has no DOM lib). alphaTab lazy-renders the score as it scrolls into view, so scroll the score container into view before asserting on notation (see `openFixture` in `tests/e2e/playerPage.ts`).

## Area guides

The rules and patterns for each part of the app. Before changing an area, read its guide; most changes need one or two. A mention of an AGENTS.md section that is no longer in this file ("AGENTS.md, Supabase", "see Slow connections below") means the section of that name in a guide.

- [`docs/agents/supabase.md`](docs/agents/supabase.md): migrations, RLS and grants, Storage, the seed, the orphan-file sweep, tests in `tests/db`. Sections: Supabase
- [`docs/agents/app-and-auth.md`](docs/agents/app-and-auth.md): routes, the data hook pattern, shared UI, component and e2e test setup, tokens, sign-in and sign-out, how failures are worded, releasing. Sections: App shell, auth and data hooks; Sign-in and sign-out (from Unit 20, batch 6); Polish and release (from Unit 13)
- [`docs/agents/library.md`](docs/agents/library.md): lists and paging, upload and parsing, client ids, inline deletes. Sections: Lists, files and ids (from Unit 04)
- [`docs/agents/player.md`](docs/agents/player.md): alphaTab, `PlayerService`, tempo, the metronome, the count-in, drum levels and soundfonts, keeping the score still. Sections: Player (from Unit 05); Metronome sounds; Count-in (from Unit 07); Speed, target and sound (after Unit 13); The score stays put (from Unit 20, batch 3)
- [`docs/agents/loops.md`](docs/agents/loops.md): the loops feature, bar picking, the highlight, the loop sheet. Sections: Loops (from Unit 08)
- [`docs/agents/practice.md`](docs/agents/practice.md): the session tracker, loop history, whole-song time, practice added by hand. Sections: Practice sessions and progress (from Unit 09); Whole-song practice (from Unit 21); Practice outside the app (from Unit 22)
- [`docs/agents/free-practice.md`](docs/agents/free-practice.md): the `/practice` page, the click score, proof of sound, the one-window layout. Sections: Free practice (from Unit 23)
- [`docs/agents/songs-and-stats.md`](docs/agents/songs-and-stats.md): the Songs list, the overview, a loop's practice screen, streaks, charts, dates and locale. Sections: Songs first, practice screen and stats (from Unit 16)
- [`docs/agents/recordings.md`](docs/agents/recordings.md): song links, the YouTube frame, the tab following the video, the line-up. Sections: Songs with recordings (from Unit 14); The tab follows the video (from Unit 19)
- [`docs/agents/keyboard.md`](docs/agents/keyboard.md): shortcuts, dialogs, where focus goes when a control leaves. Sections: Keyboard shortcuts and focus (from Unit 10)
- [`docs/agents/offline.md`](docs/agents/offline.md): the service worker, IndexedDB, queued writes and the outbox, waits and retries. Sections: PWA and offline (from Unit 11); Slow connections (from Unit 20, batch 1)
- [`docs/agents/visual-design.md`](docs/agents/visual-design.md): tokens, class strings, shared controls, the folding controls bar, design e2e. Sections: Visual design (from Unit 12)

## How every change ships

Every change to this repo ships the way `/unit` (`.claude/commands/unit.md`) ships a unit, whether or not it is a unit: a fix, a dependency upgrade, a Dependabot or code-scanning alert, a docs or agent change. The work is finished when it is merged and GitHub shows the result, not when it passes locally, and none of these steps is a question for Shane:

1. A branch from `origin/main`, fetched first (a worktree when the checkout holds other work), never the branch that happens to be checked out.
2. The change, with `npm run check` green (and `npm run build` for a dependency or config change, the e2e specs for what changed when behaviour changes; CI runs the whole suite on the PR). Commit only that change.
3. A review of the whole `git diff origin/main...HEAD` (after a fetch; local `main` may be stale) against `docs/review-checklist.md` (the `reviewer` subagent, or the same pass by hand for a Small change, Stage workflow below); fix what it confirms.
4. Push, `gh pr create`, request Copilot's review and confirm it (unit.md, step 8).
5. Copilot's comments: verify each, fix it with a failing test first, reply on the thread and resolve it, and add a checklist row for any class no row covers. CI green.
6. Merge, then confirm the outcome on GitHub (alerts closed, the check green on `main`).

Never push a commit you didn't make without saying so first.

## Stage workflow

A change runs only the stages its size needs (Shane, 2026-12-07, after Unit 23 took nine agent sessions: "You can't be spending this many hours on every feature"). The orchestrator picks the size before it starts and says which and why in one line; `.claude/commands/unit.md` has the steps.

| Size     | When                                                                                                                                                                                                                  | Stages                                                               |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Small    | A fix, copy, one screen's layout, a dependency, a docs or agent change. No migration, nothing newly recorded, no shared machinery                                                                                     | `builder` (the change and its tests), then the diff reviewed by hand |
| Standard | A feature or unit that is neither of the other rows. The default                                                                                                                                                      | `builder`, `qa`, `reviewer`                                          |
| Full     | It adds a table or a migration, records something new about practice (time, a tempo, a streak), or changes shared machinery: the player service or engine, the session tracker, queued writes and the outbox, sign-in | `builder`, `tester`, `qa`, `reviewer`                                |

Between two sizes take the smaller. A stage that finds the change is bigger than its size (it records something, or reaches into shared machinery) says so. The orchestrator then picks the size again from the table and runs every stage the new size needs that was skipped before carrying on: a unit found to be Full during QA goes back for Test.

**What each stage is for**, so none does another's work again:

- **Build** builds the change and writes the tests that prove each acceptance criterion, the failing test first. At Small and Standard these are the unit's tests.
- **Test** (Full only) doesn't prove the criteria again. It attacks the risky pieces: interleavings, gates, and every way the unit could record what didn't happen or lose what did.
- **QA** runs the app, tries to break it and judges it as a product (`docs/product.md`).
- **Review** reads the whole branch diff against the checklist, and does the clean-up that used to be a Readability stage of its own: naming, file placement, copies made into one helper, dead code out, with no change in behaviour. The `readability` agent is for a refactor Shane asks for, or one Review hands off as too large to do in passing.

**Keeping a cycle short:**

- **Read what the unit touches.** The orchestrator's task names the area guides the unit needs. A stage reads this file and those, then its unit's section of `docs/plan.md`, the unit's handoff note and `docs/review-checklist.md`; `docs/product.md` when a user touches the change. Not every guide, and not other units' notes unless the task names one.
- **Run what the unit touches.** Every stage ends with `npm run check` green and the e2e specs for the screens and flows it changed, at the three sizes. The whole e2e suite runs in CI on the PR; run it whole locally only to reproduce a failure CI found.
- **A fix round is narrow.** After a QA blocker or major, Build fixes exactly those with the failing test first, and QA checks those issues again, not the unit. At most twice, then stop and report to Shane.
- **One unit to an area at a time.** Don't start a unit while an open branch changes the same feature folders or tables, and fetch and merge `origin/main` at the start of each stage, never saved for the end (Units 22 and 23 each added a kind of session to Stats at once: 31 conflicts).
- **Keep the record short.** A stage's section of the handoff note is about a page: what changed, what was decided, what is open, how to verify. Measurements go in only when a later stage or Shane needs them. A rule added to a guide or to this file is the rule, in a line or two; how it was found stays in the handoff note. QA saves one screenshot of each new or changed screen at each size and one per issue it reports, not one per state.
- **Break checks where they count.** A new test is checked to fail without its code when it covers a rule that records, gates or orders something; not every test.

Each stage:

1. Reads what the unit touches (above). The checklist is the defect classes outside reviewers keep finding (interleavings, gates, gestures, round trips, validated paths): Build designs against it and tests its rows, Test (at Full size) attacks them, Review walks every row.
2. Stays inside its unit's scope, and holds the unit to `docs/product.md`: if the unit as written forces an order on the user, assumes a piece a song may lack (a tab, a link, loops), or adds a chore, stop and raise it rather than build it. The same when it fails that doc's own test: the unit does none of the four things for practice its section claims, it would record practice that didn't happen, or a screen says more than the app can know.
3. Ends with `npm run check` green and the e2e specs for what it changed.
4. Appends its section to `docs/units/NN-name.md`.
5. Updates the area's guide in `docs/agents/` when it sets a pattern later units should copy, or this file when the pattern holds everywhere. This file loads into every session, so `tests/unit/agentDocs.test.ts` caps its size.
6. Adds a line to the owning unit's **Carried forward** list in `docs/plan.md` for each open issue it hands to a later unit, and deletes the lines its own unit dealt with.

**Carried forward lists are kept short** (Shane, 2026-11-28, after the lists had grown to about 60 items across 17 units, a third of them about screens that no longer existed):

- **A question is asked, not parked.** An item that turns on Shane's choice ("decide whether…", a product call, a default he may not want) is not a Carried forward line. The stage that raises it writes the options and its recommendation into its note, and the unit's final report puts it to Shane; the orchestrator builds the recommendation as the default and says so. Only his answer, or "asked on <date>, default built", goes in the plan.
- **Every line carries the unit it was raised in**, and **nothing is carried a third time.** A line that two later units have passed over is settled by the next unit's Review, whatever that unit is about: fixed, moved to the plan's Accepted list with one sentence on why and what would change that, moved to Open human checks if only a real device can settle it, or deleted because it is no longer true. "Still open" is not an outcome.
- **A unit that changes a screen walks the lists for that screen.** Build greps every Carried forward list for the screens, controls and files it replaces and deletes or rewrites the lines they made untrue, in the same commit.
- **An edge case is logged only with what the user sees and how to reach it.** A stage that can't say both leaves it out of the plan and in its own note.
