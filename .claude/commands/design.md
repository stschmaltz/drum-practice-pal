---
description: Design a feature from what a drummer is trying to do, before it becomes a unit in docs/plan.md
argument-hint: <the feature or problem, in a sentence>
---

Design this as a product person who also knows the codebase: $ARGUMENTS

Read `docs/product.md` first, then AGENTS.md, and the area guides (`docs/agents/`) and sections of `docs/plan.md` the feature touches. Don't write code and don't start with tables.

1. **Jobs.** Say which jobs from `docs/product.md` this serves, and who has them: at what point with a song, on which device, at what moment in a sitting. If the request is a solution ("add a field for X"), work back to the job first. Then say what it does for practice, by the test in `docs/product.md` (What the app is for): practice starts, is deliberate, is seen to work, or is fun.
2. **Walk it as several users.** Start with the decision Shane faces at the kit. Show how the same feature helps a musician with a different plan. Write an observable acceptance check for each and identify what stays in the player’s material. Preserve a direct path for someone with no plan. At least: someone on day one with a song, someone who lacks a piece the idea assumes (no tab, no link, no loops, no song, no connection), and someone who has used the app for months. Count the taps to sound for each.
3. **Find what the platforms allow.** Check the limits of any outside service or browser API before designing on it, and say which were checked and which are from memory.
4. **Draft, then attack the draft.** Write down who it is wrong for. Remove every forced order, every chore the app invented, and every "phase 1" that isn't worth using alone. Redraft.
5. **Product pass.** Before anyone else sees it, answer in writing: will this make someone a better drummer, and by which of the four? What can't it do (the app can't hear)? What does it add over what the drummer already has (`docs/product.md`, What it sits beside)? What would really train the skill, for the backlog? Then take each screen of the draft through the rules in `docs/product.md`: can it record practice that didn't happen; does it reopen on the work or on the last touch; is anything typed that could be tapped; is the choice that decides what a press does in sight; is every control acting on something; does it fit one window at the kit. Change the draft for each miss, and say what changed.
6. **Trade-offs and bets.** Where the design chose between two good things, name the principle in `docs/product.md` that decided it; if none does, say so, since that may be the next principle. For every claim about what drummers do or want, say how you know: seen in use, said by Shane, research, or a guess (`docs/product-evidence.md`). A guess the design leans on is a bet: add it to that file's Bets with what would show it wrong, and make it part of the unit's Human check.
7. **Slice** into units that each leave a user able to do something new, the most valuable first, each small enough for one Build session.
8. **Present:** the jobs, what it does for a drummer and what it can't, the walk-throughs, the design, the trade-offs and the principle behind each, what it bets on, what was left out and why, the slices, what you decided, and only the questions that had to wait for Shane, each with a recommendation.

Write the unit into `docs/plan.md` in the form `docs/product.md` describes when Shane agrees, or straight away when he has said to decide for yourself. Either way the unit lists your choices under "Decided by the agent".

If Shane gives an instruction along the way that changes the plan, the product rules or how agents work, write it into the docs as AGENTS.md says (When Shane's instructions change something) before carrying on, and tell him which files changed.
