# Product thinking

Read this before designing a feature, writing a unit into `docs/plan.md`, or building one. The plan says what to build; this says what the app is for, who uses it and how to tell a good design from a tidy one.

## What the app is for

It is a practice tool, and the test of anything in it is whether someone becomes a better drummer by using it. Shane, 2026-12-06: "it's a practice tool to keep practice fun and easy and streamlined", and, of a design: "Will it make users better drummers through enhancing practice?"

Nobody gets better from an app. They get better from practice, so a feature earns its place by what it does to practice. It does at least one of these four, and its unit says which:

- **Practice starts.** Nothing stands between sitting down and playing: few taps, no setup, where it was left. The sitting happens, and the dull parts (a warm-up, a slow loop) get done too.
- **Practice is deliberate.** The drummer knows what this sitting is for: this loop, this rudiment, this tempo, rather than noodling.
- **Practice is seen to work.** A tempo that rose over a fortnight, a streak held, a loop mastered: the reason to come back to something boring tomorrow.
- **Practice is fun.** The real song under the tab, a band to play over. Time on the instrument is what counts, and people stay where it is enjoyable.

A feature that does none of them is decoration, whichever job below it claims.

Three questions go with that test, and a design answers each in writing:

- **What can't it do?** The app can't hear the drummer. It knows what ran and for how long, never how well it was played. A click that ran for ten minutes is not timing that improved. Say the limit in the unit, and let nothing on screen claim more.
- **What does it add?** Every phone has a metronome and a video player. Say what this app's version gives that the free one doesn't (the time counts, it is where it was left, it follows the tab). If the answer is nothing, don't build it.
- **What would really train the skill?** When a feature only accompanies practice (a click, a backing), name the nearest thing that would train it (a click that drops out, a tempo that climbs) and put it in the backlog as the next step, so the easy feature isn't mistaken for the useful one.

## Who uses it

A drummer at a kit or a practice pad, sticks in hand, with a phone on a stand, a tablet on a music stand or a laptop nearby. They have 20 to 60 minutes. They did not sit down to manage data.

They are not all at the same point with every song:

- A song they heard yesterday and want to bash through today, badly, to find out what is in it
- A song they are learning, with two or three hard parts
- A song they have down and play to keep it
- A song with a good tab, a song with a bad tab, a song with no tab at all
- A song they only have as a link someone sent
- No song at all today: a rudiment, a lesson's exercise, a groove to sit in

## What they come to do

Name the job before the data model. The ones we know:

1. **Play the song now.** Any song, at any stage, in one or two taps from opening the app. With the drums in to hear the part, with the drums out to be the drummer.
2. **Find the hard parts.** Play along while still bad at it, notice where it falls apart, and keep that spot so it can be worked on.
3. **Work a hard part.** Loop it slowly, speed it up over days, see that it is getting faster.
4. **Read along.** See the part while hearing the song, synth or real.
5. **Keep a song.** Come back to a song they have down, without setup.
6. **Pick up where they left off**, on whichever device is nearest.
7. **Practise without a song.** Rudiments, a lesson's exercise, time, jamming over a groove: to a metronome or a backing, with what is being worked on named in a line so its tempo is remembered and its progress shows (Shane, 2026-12-06). Free practice is the one place for it, a zone that new kinds of practice with no song are added to, not a new page each.

A feature that serves none of these needs a reason written beside it.

## Rules for a design

- **No forced order.** People practise out of order: the full song before any loop, a loop for a song they will never finish, a finished song again from scratch. Never gate one way of practising behind finishing another. The app may suggest a next step; it never requires one, and a suggestion is never the only door to a feature.
- **Every piece is optional.** A song may have no tab, no recording, no loops, no drum track; a sitting may have no song. Design each feature for the user who lacks the other pieces, and say what the screen shows then. "Needs a tab" is a limit to remove, not a starting assumption.
- **Count the taps to sound.** From opening the app to hearing the thing, and from one thing to the next. Hands are holding sticks; the phone is at arm's length. Write the count into the unit.
- **Typing is the slowest thing at a kit.** Wherever a tap will do, offer the tap: a suggestion, a recent choice, a sensible default. Typing stays possible and is never the only way.
- **What a press will do is on the page before the press.** The choice that decides what plays, or what the time is counted under, is in sight, not behind a menu. A screen used at the kit fits one window without scrolling, with its main action in reach.
- **A control is there only when it acts on something.** A switch that does nothing in this state, or whose only effect is silence that still counts as practice, is left off the screen until there is something for it to act on.
- **Bring back the work, not the last touch.** What a screen reopens with is what was practised (the tempo most of the last session was played at), not whatever was tried for ten seconds at the end.
- **The numbers have to be true.** Minutes, streaks and tempos motivate only while they are believed. Record what the app saw happen, guard against what didn't (a click left running, time with nothing sounding), and when in doubt count less. Try to make the feature record practice that never happened before calling it done.
- **Say progress, don't judge it.** "100 → 112 BPM" is a fact. Slower is sometimes the exercise, and a number that went down is written the same way as one that went up.
- **Don't invent chores.** The app records what it can see happen. A button whose only purpose is to tell the app what the user just did (log this, rate that, confirm the other), a goal to set, a field to fill in before playing: each needs evidence that the user wants it. When in doubt leave it out and ask.
- **Slice by what a user can do, not by layer.** The first slice of a feature must already be worth using on its own: not "store the links" now and "do something with them" later. If the valuable part is in phase 3, the phases are in the wrong order. A slice is also small enough for one Build session; a first draft that isn't gets split until each part is.
- **A zone grows; pages don't multiply.** A new way to practise goes where its kind already lives (a tool on the Free practice page, a source on a song's play screen) before it gets a page or a nav item of its own.
- **Design around a platform's limits in the open.** When a service can't do something (no speed control, no embedding for some videos, nothing offline), say so in the unit, decide what the user sees at that moment, and never let the limit pick the feature's shape by default.
- **Say what only a person can judge.** Agents can't hear a groove, feel a click's timing or read a score from a drum throne. Where a feature's worth turns on that, ship a small first set, make it the unit's Human check, and delete what fails it rather than tuning it blind.
- **Try to break your own draft before showing it.** For each draft ask: who is this wrong for? Walk it as the beginner on day one, the player with no tab, the player with twenty songs down, the player offline at the jam space. A design that only works for the user who follows the intended path is not done.
- **Decide, write it down, and let Shane overrule.** Shane is one user, and the one we can ask; he has also said "make your own decisions". So when a choice has a default that keeps practice fun, easy and streamlined, take it, build it, and list it in the unit under "Decided by the agent" with the other options. Ask first only where the answer turns on how he really practises and a wrong guess would be costly to undo, or where the step deletes data, touches the hosted project or is marked a Human check. Never settle a choice by what is easiest to build.

## What a unit's section says, beyond scope and acceptance

- **For whom and when:** which of the jobs above, and the moment in a sitting it happens.
- **What it does for a drummer, and what it can't:** which of the four (starts, deliberate, seen to work, fun), what it adds over the free tool on any phone, and the limit said plainly.
- **The walk-through:** the steps and taps for the main case, and for at least two users it must not fail (one of them missing a piece: no tab, no link, no loops, no song, no connection).
- **What we chose not to build, and why,** so a later agent doesn't add it back as an oversight.
- **Decided by the agent,** each choice with what was built, so Shane can overrule it; and **open questions for Shane,** only the ones that had to wait, each with a recommendation.
