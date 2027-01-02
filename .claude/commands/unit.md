---
description: Run one unit from docs/plan.md through the stages its size needs
argument-hint: <unit number, e.g. 03>
---

Run Unit $ARGUMENTS from docs/plan.md through the pipeline. You are the orchestrator: delegate the work, don't do it yourself.

The PR steps here (8 on) are how every change on this project ships, unit or not: see "How every change ships" in AGENTS.md.

For Units 24–32 and any follow-up stacked on them, until Shane says to merge the stack, the [January stack](../../docs/plan.md#running-the-practice-roadmap) overrides the base, overlap and merge instructions. Use the immediate parent for the diff and for updates between stages. Include a “Decisions for Shane” section and unchecked kit tests in each PR. Leave it open after review and green CI. For every unit in this stack, delegate full QA at phone, tablet and desktop sizes, then a separate readability pass with no behaviour changes, then final Review. Request and confirm Copilot review on each PR, verify and address every comment, resolve the threads and check CI on the final head before advancing. Continue without waiting for kit checks. Never merge, deploy or change hosted data.

1. **Pick the size** (AGENTS.md, Stage workflow: Small, Standard or Full) and tell me in one line which and why. Check that no open branch or PR changes the same feature folders or tables; if one does, say so and stop.
2. `git fetch origin`, then create and switch to branch `unit-$ARGUMENTS` from `origin/main`. Before each later stage starts, fetch again and merge `origin/main` if it has moved.
3. **Brief every stage.** Its task names the area guides (`docs/agents/`) the unit touches, what the stage is for, and what earlier stages already proved that it is not to do again.
4. Use the `builder` subagent for Unit $ARGUMENTS: the build and the tests that prove each acceptance criterion. Commit: `unit $ARGUMENTS: build`.
5. **Full only:** use the `tester` subagent to attack the risky pieces. Commit: `unit $ARGUMENTS: tests`.
6. **Standard and Full:** use the `qa` subagent. Commit: `unit $ARGUMENTS: qa`. If QA reports blocker or major issues: use `builder` to fix exactly those (the failing test first), then `qa` again on those issues only, not a second whole pass. Repeat at most twice, then stop and report to me.
7. **Standard and Full:** use the `reviewer` subagent on the full branch diff. It works from `docs/review-checklist.md`: first an inventory of stateful pieces, then a behaviour pass (interleavings, gates, gestures, round trips, validated paths), then hygiene (ignored errors, pagination, partial-failure ordering, test teardown, leaks), then the clean-up that used to be the Readability stage. Commit: `unit $ARGUMENTS: review`. **Small:** review the diff yourself against the checklist.
   - If Review logs open issues it couldn't fix in scope, list them in the PR body and check each has a Carried forward line under the unit of docs/plan.md that should own it.
   - It also settles every Carried forward line, in any unit, that two later units have already passed over (fix, Accepted with its reason, Open human checks, or delete): nothing is carried a third time.
8. Push and open a PR with `gh pr create`, body summarizing the handoff note and listing Human check items. CI runs the whole e2e suite there: no stage runs it whole locally.
   - **Request a Copilot review:** `gh api -X POST repos/{owner}/{repo}/pulls/<number>/requested_reviewers -f 'reviewers[]=Copilot'` (`gh pr edit --add-reviewer` errors on this repo).
   - **Confirm it:** look for a `review_requested` event for `Copilot` in `gh api repos/{owner}/{repo}/issues/<number>/timeline`. If the REST call returned but no event appears, use GraphQL `requestReviewsByLogin` with `botLogins: ["copilot-pull-request-reviewer"]` on the PR's node id.
   - **When Copilot's comments arrive:**
     - Have `builder` verify and fix them (write the failing test first), then commit, push, reply on each thread and resolve it.
     - Treat every comment as a miss by the stages: for each one, ask which checklist row should have caught it. If no row covers its class, add one to `docs/review-checklist.md` (the general class, with this miss as its example) in the same commit.
9. Once merged, cut the unit's section from `docs/plan.md`: its note in `docs/units/` is the record. Keep only a choice Shane can still overrule (a line under Shipped), its Accepted items and its human checks, each in a line or two.
10. Report:
    - **Questions for me first:** every choice a stage made that I may not want (a default, a rename, a product call), each with the options and what was built. These are asked here, never parked as Carried forward lines (AGENTS.md, Stage workflow).
    - **Does it do its job:** QA's answer to the unit's "What it does for a drummer, and what it can't", and any way found to record practice that didn't happen.
    - What shipped, the size it ran at, test counts and the QA verdict.
    - Review findings, Human check items for me, and anything left open.
    - How many comments Copilot left, and which checklist rows were added because of them.

If a stage finds the unit is bigger than the size picked (it records something new, or reaches into shared machinery), pick the size again from the table and say so. Before carrying on, run every stage the new size needs that was skipped, even when its place in the order has passed: a unit found to be Full during QA goes back for Test. Stop and ask me before anything outside this unit's scope, and before any step the plan marks as a Human check.

If Shane gives an instruction along the way that changes the plan, the product rules or how agents work, write it into the docs as AGENTS.md says (When Shane's instructions change something) before carrying on, and tell him which files changed.
