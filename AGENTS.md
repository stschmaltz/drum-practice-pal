# AGENTS.md

The contract for every agent on this repo. It loads into every session, so it holds only what applies everywhere; each part of the app has a guide (Area guides, below).

## Project

Drum Practice Pal: a tab-first drum practice PWA. Users upload Guitar Pro files, save bar-range loops and track practice over time on phone, tablet and laptop. Playback is alphaTab's synth plus a metronome; the app holds no original audio.

**The test for every feature is whether someone becomes a better drummer by using it**: practice starts, is deliberate, is seen to work or is fun, with numbers that are true. Read `docs/product.md` before designing or building anything a user touches.

Read these when the task needs them, not as background:

- `docs/plan.md`: what is still to build, and the data model. Find your unit with `grep -n "^##" docs/plan.md` and read that section. Before logging an issue, grep its Accepted section: what is there is known and stays
- `docs/product-evidence.md`: what the product's claims rest on, and the bets
- `docs/review-checklist.md`: the defect classes reviews keep finding
- `docs/release.md`: releasing, hosted database and auth
- `docs/units/`, `docs/loose-ends.md`: records of finished work

## When Shane's instructions change something

Write it into the repo in the same turn, and remove what it replaces. Chat is not where it lives: the next agent starts cold.

- A unit's scope, order or acceptance: its section of `docs/plan.md`
- Who the app is for, or how a design is judged: `docs/product.md`, with what he said, dated, in `docs/product-evidence.md`
- A pattern, or how a stage works: this file when it holds everywhere, otherwise the area's guide, agent or command
- A mistake an agent made: the rule that would have prevented it

Say which files you changed. If an instruction contradicts a doc and it isn't clear which wins, ask.

**Keep these files lean.** Every line must change what a future agent does. Write the rule and, if it isn't obvious, its reason, in a line or two. Leave out how it was found, what the code already shows, and anything about work that is finished.

## Stack

Vite, React 19, TypeScript (strict), React Router 7, Tailwind CSS 4, TanStack Query 5 for all server state, alphaTab 1.9 for parsing, drawing and playing, Supabase (Postgres, auth, storage), Dexie and vite-plugin-pwa for offline, Vitest, Testing Library and Playwright.

Hosted on Cloudflare Workers static assets (`wrangler.jsonc`) at `https://practicepal.app`, with a preview URL per branch. `main` is protected: changes land through a PR with green checks. CI runs everything on PRs, and only migrations on the merge.

## Commands

- `npm run dev`: dev server, on the LAN too
- `npm run check`: typecheck, lint, format, unit tests. Green at the end of every stage
- `npm run e2e`: Playwright at phone, tablet and desktop sizes. Needs `npm run db:start`. It reuses whatever server holds the port, another worktree's included: set `E2E_PORT` to a free one, and rebuild first (`npm run build -- --mode development`) if an old server is up
- `npm run test:db`: RLS and constraint tests against the local stack
- `npm run db:start` / `db:reset` / `db:seed` / `db:types`: the local stack. It is shared between worktrees, so read `docs/agents/supabase.md` before a reset or a seed
- `npm run format`, and `fixtures`, `click-score`, `drum-kit`, `drills`, `icons` to rebuild generated files

A new worktree needs `npm ci` first.

## Folder structure

- `src/features/<feature>/`: components, hooks, logic and tests together
- `src/components/`: UI used by two or more features. `src/lib/`: shared glue and helpers. `src/test/`: test helpers
- `tests/e2e/`, `tests/db/`, `tests/unit/` (node tests not tied to a feature), `tests/fixtures/` (`real/` is gitignored: never commit from it)
- `supabase/migrations/`, `scripts/` (run with tsx), `docs/`

## Conventions

- Named exports only, except where a tool needs a default. `@/` across features, relative imports inside one. Tests sit beside the code they cover.
- Pure logic lives in plain `.ts` modules with no React or alphaTab. Components stay thin, and every query and mutation goes through a TanStack Query hook.
- Speeds are stored as a ratio (`speed_ratio`, 1.0 = original) and BPM is derived from the tempo at the bar. Free practice has no song, so it alone stores `bpm`.
- Bars are 1-based in data and UI, 0-based in alphaTab. Convert at the boundary and name variables `barNumber` or `barIndex`.
- Check every `error` that supabase-js returns, in scripts and tests too. List APIs return one page: loop until done where every item is needed. In multi-step work, stop at the first failed step.
- Never show text from a URL or an error's own `message`: map known codes to fixed copy (`failureCopy`).
- Load alphaTab only from lazy routes, always with `core.fontDirectory: '/font/'`, or production builds draw nothing. In alphaTex, put metadata arguments in parentheses (`\ts (3 4)`).
- Comments say why, not what.
- To check that a test fails without its code, break the code and put it back by reversing the edit, never with `git checkout` of a folder, which takes other uncommitted work with it.
- A test that says nothing happened first proves the thing it waited for did.

## Area guides

Before changing an area, read its guide. Most changes need one or two. An older mention of an AGENTS.md section that isn't here ("AGENTS.md, Supabase") means the guide for that area.

- [`docs/agents/supabase.md`](docs/agents/supabase.md): migrations, RLS and grants, keys, scripts that touch data
- [`docs/agents/app-and-auth.md`](docs/agents/app-and-auth.md): routes, the data hook pattern, how failures are worded, sign-in and sign-out
- [`docs/agents/library.md`](docs/agents/library.md): lists, uploads and files
- [`docs/agents/player.md`](docs/agents/player.md): alphaTab, tempo, sound, the metronome, the count-in, keeping the score still
- [`docs/agents/loops.md`](docs/agents/loops.md): loops, picking bars, the loop sheet
- [`docs/agents/practice.md`](docs/agents/practice.md): what is recorded as practice, and how it is sent
- [`docs/agents/free-practice.md`](docs/agents/free-practice.md): the metronome page and what it must not record
- [`docs/agents/drills.md`](docs/agents/drills.md): the drills and rudiments, and the exercise player they use
- [`docs/agents/routines.md`](docs/agents/routines.md): timed, saved and imported routines
- [`docs/agents/songs-and-stats.md`](docs/agents/songs-and-stats.md): the Songs list, the overview, the practice screen, Stats, dates and copy
- [`docs/agents/recordings.md`](docs/agents/recordings.md): song links, the YouTube player, the tab following the video
- [`docs/agents/keyboard.md`](docs/agents/keyboard.md): shortcuts, pedals, dialogs, focus
- [`docs/agents/offline.md`](docs/agents/offline.md): the service worker, queued writes, the outbox, slow connections
- [`docs/agents/visual-design.md`](docs/agents/visual-design.md): tokens, shared controls, layout, motion

## How every change ships

Everything ships this way, unit or not. It is finished when it is merged and GitHub shows the result, and none of these steps is a question for Shane:

1. A branch from a freshly fetched `origin/main`, in a worktree if the checkout holds other work.
2. The change alone, with `npm run check` green, plus `npm run build` for a dependency or config change and the e2e specs for what behaves differently.
3. A review of the whole `git diff origin/main...HEAD` against `docs/review-checklist.md`.
4. Push, `gh pr create`, and request Copilot's review (`.claude/commands/unit.md`, step 8, has the command and its fallback).
5. Verify each comment, fix it with a failing test first, reply and resolve. Add a checklist row for a class no row covers.
6. Merge once CI is green, and confirm it on GitHub.

**Practice stack exception (Shane, 2026-12-31).** For the January roadmap revision, Units 24–32 and any follow-up stacked on them, [the stack instructions](docs/plan.md#running-the-practice-roadmap) replace the base, overlap and merge steps above: compare each branch with its immediate parent, and leave every PR open. No agent merges, deploys, runs a hosted migration or changes live data. It ends when Shane says to merge the stack; whoever merges the last of it removes this paragraph and the matching lines in `.claude/`.

Never publish a personal practice plan, its wording or its screenshots. The repo is public.

Never push a commit you didn't make without saying so first.

## Stage workflow

A change runs only the stages its size needs. Pick the size first and say why in one line; `.claude/commands/unit.md` has the steps.

| Size     | When                                                                                                                                                                                                                  | Stages                                                               |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Small    | A fix, copy, one screen's layout, a dependency, a docs or agent change. No migration, nothing newly recorded, no shared machinery                                                                                     | `builder` (the change and its tests), then the diff reviewed by hand |
| Standard | A feature or unit that is neither of the other rows. The default                                                                                                                                                      | `builder`, `qa`, `reviewer`                                          |
| Full     | It adds a table or a migration, records something new about practice (time, a tempo, a streak), or changes shared machinery: the player service or engine, the session tracker, queued writes and the outbox, sign-in | `builder`, `tester`, `qa`, `reviewer`                                |

Between two sizes take the smaller. If a stage finds the change is bigger, pick again and run the stages that were skipped.

- **Build** makes the change and the tests that prove each acceptance criterion. **Test** attacks the risky pieces. **QA** runs the app, tries to break it and judges it by `docs/product.md`. **Review** reads the whole diff against the checklist and tidies.
- Read what the change touches: this file, its area guides, its section of the plan, its handoff note.
- Run the e2e specs for what changed, and let CI run the whole suite.
- A fix round fixes exactly what QA found, and QA looks again only at that. At most twice, then report to Shane.
- One unit to an area at a time, with `origin/main` merged at the start of each stage.
- Stay in scope. If the unit forces an order on the user, assumes a piece a song may lack, adds a chore, or would record practice that didn't happen, stop and raise it.
- Each stage adds about a page to `docs/units/NN-name.md`: what changed, what was decided, what is open, how to verify.

- Judge a practice feature with two cases: the real need Shane described, and a second player with other material, time or equipment. Then open the finished app as a new user with nothing saved and walk the whole path in and back, by hand, at each size. For plans, use a made-up month of 16 sessions.

**Carried forward lists** in `docs/plan.md` stay short. A question for Shane is asked with a recommendation, never parked there. A line says what the user sees, how to reach it and the unit it came from. One that two later units have passed over is fixed, accepted with its reason, moved to Open human checks or deleted. A unit that changes a screen corrects the lines about that screen.
