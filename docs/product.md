# Product thinking

Read this before designing a feature, writing a unit into `docs/plan.md`, or building one. The plan says what to build. This says what the app is for, who uses it, what it chooses when two good things pull apart, and how to tell a good design from a tidy one.

Where each claim here comes from (Shane's words, something seen in use, published research, or an agent's guess), what the app sits beside, and the bets not yet tested are in `docs/product-evidence.md`. A claim with no evidence there is a guess, and is marked as one.

## General purpose, built for Shane’s needs

Start each proposal with a real decision Shane makes while practising. Name the friction and what would get easier to play, hear or compare. Then describe a second musician making the same decision with different material, time or equipment. Include one observable check for each person in the plan. A hypothetical example tests flexibility. It does not count as evidence of demand.

For example, Shane needs to repeat a named exercise at a tempo he chooses. A player with three minutes and a pad should also be able to start a short exercise, leave the next one untimed and return to either without a chart, a coach or a calendar. Durations, dates, names, repertoire and cues belong to the player's material. Presets are shortcuts. Keep the simple path available to someone who has no plan.

If the benefit disappears when the repertoire changes, try putting the detail in the plan or an editable example. If a new setting only serves an imagined use, leave it out. The design should make the original problem easier to solve.

## The whole sitting

Judge the path from opening the app to choosing a prepared session, playing, pausing, returning and deciding what to repeat. With a month of work loaded, can the drummer see what to press and what to play from the kit? Compare the view before and after, including what the screen makes the drummer read, decide, type or scroll past. Passing each feature in isolation left that question open for Shane on 2027-01-01.

## What the app is for

**In one line:** the music stand that remembers. It holds the chart, gets the drummer playing in a few taps, keeps their place and their tempo, and shows that the practice is working.

It is a practice tool, and the test of anything in it is whether someone becomes a better drummer by using it. Shane, 2026-12-06: "it's a practice tool to keep practice fun and easy and streamlined", and, of a design: "Will it make users better drummers through enhancing practice?"

Nobody gets better from an app. They get better from practice, so a feature earns its place by what it does to practice. It does at least one of these four, and its unit says which:

- **Practice starts.** Nothing stands between sitting down and playing: few taps, no setup, where it was left. The sitting happens, and the dull parts (a warm-up, a slow loop) get done too.
- **Practice is deliberate.** The drummer knows what this sitting is for: this loop, this rudiment, this tempo, rather than noodling.
- **Practice is seen to work.** The player can compare like passages and decide what changed by ear. Tempo and time describe the work. Neither establishes improvement.
- **Practice is fun.** The real song under the tab, a band to play over. Time on the instrument is what counts, and people stay where it is enjoyable.

A feature that does none of them is decoration, whichever job below it claims.

Three questions go with that test, and a design answers each in writing:

- **What can't it do?** The app can't hear the drummer. It knows what ran and for how long, never how well it was played. A click that ran for ten minutes is not timing that improved. Say the limit in the unit, and let nothing on screen claim more.
- **What does it add?** Every phone has a metronome and a video player, and a tab site already slows and loops (What it sits beside, below). Say what this app's version gives that theirs doesn't (the time counts, it is where it was left, it follows the tab). If the answer is nothing, don't build it.
- **What would really train the skill?** When a feature only accompanies practice (a click, a backing), name the nearest thing that would train it (a click that drops out for two bars) and put it in the backlog as the next step, so the easy feature isn't mistaken for the useful one.

## Who it is for

Shane is the first drummer we design for. In his words, 2026-12-06: "an intermediate drummer trying to streamline practice and track their progress to increase motivation."

- They can already play. They are learning real songs, mostly from tabs, and working on technique between them
- They practise alone or rehearse with other musicians, 20 to 60 minutes at a time, several days a week rather than every day
- They are at a kit or a practice pad, sticks in hand, with a phone on a stand, a tablet on a music stand or a laptop nearby. They did not sit down to manage data
- They already use other things, and will keep using them: a tab site, YouTube, Spotify, a lesson platform

Shane's next test (2026-12-31) is to learn at least ten covers in a year to his own standard while becoming someone who can walk into a jam, find a part by ear and help shape a song. He wants to plan with an AI drum instructor outside the app, line up the material before sitting down and use what he actually practised to shape the next month. His repertoire, current technique, influences and calendar belong to him. Anyone can bring their own material and goals. A portable plan, timed steps and a private summary are proposals to test against that need (bets 13, 14 and 16).

What gets in their way is the four things above, turned round: setup before any sound, drifting to what they can already play, not knowing whether the work is working, and practice that feels like homework.

It is not designed for a first-month beginner who needs to be taught, a teacher following students, a band sharing a setlist, or someone who wants their playing scored. They may use it. Nothing is shaped for them, and a feature that only they need has to wait for evidence that they are here.

They are not all at the same point with every song:

- A song they heard yesterday and want to bash through today, badly, to find out what is in it
- A song they are learning, with two or three hard parts
- A song they have down and play to keep it
- A song with a good tab, a song with a bad tab, a song with no tab at all
- A song they only have as a link someone sent
- No song at all today: a rudiment, a lesson's exercise, a groove to sit in

## What it sits beside

The drummer is not choosing between this app and nothing. What each is good at was checked on 2026-12-06, from search summaries of the pages named in `docs/product-evidence.md`. The last column is a reading of the gap, and says where it was not checked: don't rest a design on an unchecked cell without checking it.

| They already have                                              | It is good at                                                                                                                                        | What it leaves, as far as we know                                                                                    |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| A tab player (Songsterr, Soundslice)                           | The tab itself, playback, slowing and looping. Soundslice climbs the tempo by itself, keeps a practice log and remembers a speed per piece           | Not checked for either: keeping each hard part as its own loop with its own tempo, and showing that tempo over weeks |
| A practice diary (Rodrum; others of the kind were not checked) | By its own listing: streaks, history, what to work on next                                                                                           | Seeing the practice: its sessions are logged by hand                                                                 |
| A lesson platform (Drumeo, Melodics)                           | Teaching. Drumeo counts the time spent in its own lessons by itself. Melodics listens through MIDI or a microphone and gives feedback on the playing | Not checked: whether either works on a tab or a loop the drummer brings                                              |
| A stem splitter (Moises)                                       | Taking the drums out of any recording                                                                                                                | Showing the part. Not checked: whether it keeps any record of practice                                               |
| The phone's metronome, YouTube, Spotify                        | Free, and already open                                                                                                                               | Counting the time, keeping the tempo, following a tab                                                                |

**Where this app stands:** it is a tab player and a practice diary in one, built round the drummer's own songs and the hard parts in them. Because the playing happens in it, the diary writes itself. Because it keeps the diary, the player opens where the work was left. It is not the only tool that joins playing to a record: Soundslice has a practice log beside its player, and Drumeo counts time in its own lessons. What this app is about is each hard part of the drummer's own songs, kept with its tempo and its history and a few taps away. Whether another tool does that too was not checked, so it is a focus to lean on when answering "what does it add", not a claim to be the only one.

It follows that the app doesn't try to be the others. It teaches nothing, scores nothing, transcribes nothing and processes no audio. It needs the tab from somewhere else (Songsterr's Guitar Pro export is a paid feature there), which is why the songs with no tab and the sittings with no song matter: they are the ways in that cost nothing.

## What they come to do

Name the job before the data model. The ones we know:

1. **Play the song now.** Any song, at any stage, in one or two taps from opening the app. With the drums in to hear the part, with the drums out to be the drummer.
2. **Find the hard parts.** Play along while still bad at it, notice where it falls apart, and keep that spot so it can be worked on.
3. **Work a hard part.** Loop it slowly, speed it up over days, see that it is getting faster.
4. **Read along.** See the part while hearing the song, synth or real.
5. **Keep a song.** Come back to a song they have down, without setup.
6. **Pick up where they left off**, on whichever device is nearest.
7. **Practise without a song.** Rudiments, a lesson's exercise, time, jamming over a groove: to a metronome or a backing, with what is being worked on named in a line so its tempo is remembered and its progress shows (Shane, 2026-12-06). Free practice is the one place for it, a zone that new kinds of practice with no song are added to, not a new page each.
8. **Play by ear with a band.** Join a cover the others know, hear the changes and recover from a missed cue. When someone brings just a riff, try different feels and give the verse and chorus their own shape. Practise both alone with a backing, then with other musicians (Shane, 2026-12-31).
9. **Run their own practice in blocks.** Bring a plan for the time available (Shane, 2026-12-31). Move from a warm-up to a loop, a whole song or a jam without setting each up again. The drummer can skip, repeat or stay with a block. A timer can guide the sitting. The usual practice rules decide what counts. Sessions can move. Refer to exercises by name and keep alternatives in the instructions.

A feature that serves none of these needs a reason written beside it.

## Principles

Each is a choice between two good things. That is what lets it settle an argument, and lose one: if nobody could sensibly choose the other side, it is a slogan and doesn't belong here. A unit names the principle that decided each of its trade-offs.

The first two win any collision. Among the rest, the cases already decided (under each, and in "When they collide") are the guide.

### 1. Honest over flattering

The app says what it saw happen, and counts less when in doubt, even where a bigger number or a kinder word would feel better. It can't hear the drummer, so it never scores, grades or praises the playing. "Mastered" is the drummer's own word, pressed by them.

- **Gives up:** generous numbers, automatic praise, and the feedback a listening app can give.
- **Already decided by it:** a session needs 30 seconds of sound; a day's speed is the one most of it was played at, not the fastest tried; and, as planned in Units 22 and 23, time added by hand is labelled as the drummer's word and counts toward nothing about tempo, and a click left running stops itself.

### 2. The drummer's plan over the app's

The drummer brings the music and decides what today is for. The app has no curriculum, no levels to unlock and no required order. It may suggest, and a suggestion is never the only door to anything. The player finds an even technique tempo and decides when to move it. A plan may suggest a first setting. The app never increases or decreases tempo on their behalf. A riff has its own tempo and a chart its own speed percentage. Neither takes a technique BPM.

- **Gives up:** a guided path, which really does help someone who doesn't know what to practise. Lesson platforms and "coach" features are for that.
- **Already decided by it:** playing along is never gated behind finished loops (the first draft of song links did that, and Shane threw it out); every piece of a song is optional; free practice never asks for a name ("Just practising", planned in Unit 24).

### 3. Playing over managing

Time with sound running is the product. Time in the interface is its cost. Between two designs, the one with fewer steps before sound wins, and nothing interrupts playing to tell the drummer something.

- **Gives up:** confirmation steps, settings, and a celebration at the moment something is achieved.
- **Already decided by it:** a loop's speed saves itself, with no "Save speed"; the Session complete sheet went (Shane, practising: "kind of buggy and annoying"); the score never moves at Play or Pause; the tab follows the video so nobody has to scroll with sticks in hand.

### 4. Seen over asked

The record is a by-product of playing. The app doesn't ask the drummer to log, rate, confirm or set a goal. An input is welcome when it changes what the app does next (a loop's bars, a practice's name, which decides the tempo that comes back). An input whose only use is the record is a chore.

- **Gives up:** completeness. Practice the app can't see (Spotify, another app, a rehearsal) goes unrecorded unless the drummer chooses to add it.
- **Already decided by it:** no "Played it through" button; a link that opens Spotify logs no time; sessions are counted from sound, not from a press. The one exception is "Add practice" for time outside the app: Shane asked for it, nothing ever prompts for it, and it falls under principle 2, which wins.

### 5. Calm at the kit over complete

A screen used with sticks in hand has one main action, shows only the controls that act on something now, and reads at arm's length. Everything else is one level away. Detail belongs on the screens read between sittings: a song's overview and Stats.

- **Gives up:** every control one tap away, and a shortcut on every row.
- **Already decided by it:** song rows carry no play buttons (Shane found the busier rows too cluttered); the controls fold away while playing; lists are plain rows, not cards; a new kind of practice joins a zone before it gets a page.

### 6. Evidence over encouragement

The app shows what changed, including a lower working tempo or a loop the player marked finished. Only the drummer judges the playing, including any self-scores and comparisons of takes at the same tempo. It doesn't nag, remind or shame. A streak is shown while it stands and is not mourned when it breaks. Game dress (a ring, a flame, a trophy, a badge) is welcome on any number that would be worth showing plain, and on nothing else.

- **Gives up:** notifications and reminders, which do bring people back, and praise.
- **Already decided by it:** nothing pops up at a pause, and the song's overview sums the sitting up afterwards; the streak's flame is hidden at zero; progress is said, not judged ("100 → 112 BPM"); every graphic on Stats gained its numbers or went (Shane: "remove things that are just there for fluff"). Shane also wants "the whole thing to feel like a gamified app": the dress is wanted, as long as there is a fact under it.

### 7. The unfinished first

When the app chooses what to put in front of the drummer (what a screen opens on, what a list puts first, what it suggests), it is where they left off, and among equals the part still below full speed or left alone longest. The comfortable thing is never further away because of it.

- **Gives up:** opening on whatever is most likely to be enjoyed.
- **Already decided by it:** Stats names the loops not practised lately; a session counts at the speed most of it was played at; and, as planned in Unit 24, a named click reopens where the drummer finished playing.
- **This one is a bet**, not yet tested in use (`docs/product-evidence.md`, bet 5). It rests on research into how good practisers practise and on an agent's reading of what an intermediate player avoids, not on anything Shane has said.

### When they collide

- **Honest beats playing.** Free practice's click, untouched for an hour, will pause itself (Unit 23), though that interrupts. A number nobody believes is worth nothing
- **The drummer's side beats counting less, once the guard has run.** That hour is logged whole, not trimmed to ten minutes after the last press (Shane, 2026-12-07: "obviously log the full hour, be user first"). It sounded, and nothing says it wasn't played. Counting less is for what the app has no sign of (a silent click, a sleeping laptop), never a discount on practice because nobody touched the screen
- **The drummer's plan beats seen over asked.** Shane asked to add outside practice by hand, so it exists, by choice and labelled
- **The drummer's plan beats the unfinished first.** A suggestion can be ignored in zero taps, and never stands between the drummer and a song
- **Calm beat fewer taps on the Songs list.** A recording is two taps from the list, not one, because a button on every row was clutter. It did not beat fewer taps on the way back to a loop, which is still an open gap (evidence doc, audit)
- **Evidence waits for playing.** The summary comes when the drummer goes back to the song, never at a pause

## Where motivation comes from

Shane's goal for the app includes "to increase motivation", so how it motivates is designed, not left to chance. Four sources, and one the app doesn't have:

- **Feeling it work.** A before and after for the thing just practised, in tempo and in time. The strongest of the four, and the one a diary or a tab player alone can't give. Principle 6
- **It being theirs.** Their songs, their order, their word for when a loop is mastered. Principle 2
- **Showing up.** Streaks by day and by week (Shane asked for both), shown while they stand. Research on streaks finds a standing one pulls people back and a broken one put in front of them pushes them away, less so when it can be repaired; so a break is never dwelt on, and the only repair is honest (time really practised elsewhere, added by choice)
- **Fun.** The real recording, a band to play over, the sound of the tab's own band
- **Not here: other people.** Nobody sees the drummer's streak, no teacher, no bandmate. It is a known gap, left open on purpose until there is evidence it is wanted

## How we know it is working

"A better drummer" can't be measured by an app that can't hear. What it can cause, and see, is practice that keeps happening.

- **The measure that matters:** practice days a week, held over months (the average of the last four weeks). It moves only when the drummer sits down, which is the point: the app can't move it directly, only earn it
- **What feeds it,** one per test above:
  - Starts: taps from opening the app to sound, written into every unit. Two for carrying on is the aim; it is three today
  - Deliberate: parts worked in a week (loops and named practices with a session)
  - Seen to work: at a Human check, can the drummer use the history to choose a part to revisit and explain what they hear when they try it again?
  - Fun: minutes a week on whole songs, recordings and grooves
- **What must never be traded for it:**
  - No recorded minute the drummer wouldn't recognise as practice. QA tries to fake one in every unit
  - Nothing the drummer must enter in a sitting before sound
  - No notification, reminder or message sent to bring them back

With one user these are read off the Stats page and asked of Shane at each unit's Human check, not tracked. The app has no analytics; adding any is Shane's decision. None of these is ever shown to the drummer as a target: a goal to set is a chore.

## Rules for a design

The principles say what to choose. These are the checks a draft is walked through, each with the principle it comes from.

On the screen:

- **No forced order.** People practise out of order: the full song before any loop, a loop for a song they will never finish, a finished song again from scratch. Never gate one way of practising behind finishing another. The app may suggest a next step; it never requires one, and a suggestion is never the only door to a feature. (Principle 2)
- **Every piece is optional.** A song may have no tab, no recording, no loops, no drum track; a sitting may have no song. Design each feature for the user who lacks the other pieces, and say what the screen shows then. "Needs a tab" is a limit to remove, not a starting assumption. (Principle 2)
- **Count the taps to sound.** From opening the app to hearing the thing, and from one thing to the next. Hands are holding sticks; the phone is at arm's length. Write the count into the unit. (Principle 3)
- **Typing is the slowest thing at a kit.** Wherever a tap will do, offer the tap: a suggestion, a recent choice, a sensible default. Typing stays possible and is never the only way. (Principle 3)
- **What a press will do is on the page before the press.** The choice that decides what plays, or what the time is counted under, is in sight, not behind a menu. A screen used at the kit fits one window without scrolling, with its main action in reach. (Principle 5)
- **A control is there only when it acts on something.** A switch that does nothing in this state, or whose only effect is silence that still counts as practice, is left off the screen until there is something for it to act on. (Principle 5)
- **Bring back the work.** A named click offers the final sounding setting from qualifying practice. An unplayed dial change or a plan suggestion never becomes history. Keep the most-played setting for Stats and the unnamed click. (Principles 1, 2 and 7)
- **The numbers have to be true.** Minutes, streaks and tempos motivate only while they are believed. Record what the app saw happen, guard against what didn't (a click left running, time with nothing sounding), and when in doubt count less. The doubt is whether anything sounded, not whether the drummer was really playing along: time a guard has let through is theirs, whole. Try to make the feature record practice that never happened before calling it done. (Principle 1)
- **Say progress, don't judge it.** "100 → 112 BPM" is a fact. Slower is sometimes the exercise, and a number that went down is written the same way as one that went up. (Principles 1 and 6)
- **Don't invent chores.** The app records what it can see happen. A button whose only purpose is to tell the app what the user just did (log this, rate that, confirm the other), a goal to set, a field to fill in before playing: each needs evidence that the user wants it. When in doubt leave it out and ask. (Principle 4)
- **A zone grows; pages don't multiply.** A new way to practise goes where its kind already lives (a tool on the Free practice page, a source on a song's play screen) before it gets a page or a nav item of its own. (Principle 5)

In the work:

- **Slice by what a user can do, not by layer.** The first slice of a feature must already be worth using on its own: not "store the links" now and "do something with them" later. If the valuable part is in phase 3, the phases are in the wrong order. A slice is also small enough for one Build session; a first draft that isn't gets split until each part is.
- **Design around a platform's limits in the open.** When a service can't do something (no speed control, no embedding for some videos, nothing offline), say so in the unit, decide what the user sees at that moment, and never let the limit pick the feature's shape by default.
- **Say what only a person can judge.** Agents can't hear a groove, feel a click's timing or read a score from a drum throne. Where a feature's worth turns on that, ship a small first set, make it the unit's Human check, and delete what fails it rather than tuning it blind.
- **Try to break your own draft before showing it.** For each draft ask: who is this wrong for? Walk it as the beginner on day one, the player with no tab, the player with twenty songs down, the player offline at the jam space. A design that only works for the user who follows the intended path is not done.
- **Say how you know.** A claim about what drummers do or want is one of four things: seen in use, said by Shane, found in research, or a guess. Write which. A guess that a design leans on is a bet: it goes in `docs/product-evidence.md` with how it would be shown wrong.
- **Decide, write it down, and let Shane overrule.** Shane is one user, and the one we can ask; he has also said "make your own decisions". So when a choice has a default that keeps practice fun, easy and streamlined, take it, build it, and list it in the unit under "Decided by the agent" with the other options. Ask first only where the answer turns on how he really practises and a wrong guess would be costly to undo, or where the step deletes data, touches the hosted project or is marked a Human check. Never settle a choice by what is easiest to build.

## What a unit's section says, beyond scope and acceptance

- **For whom and when:** which of the jobs above, and the moment in a sitting it happens.
- **What it does for a drummer, and what it can't:** which of the four (starts, deliberate, seen to work, fun), what it adds over what they already have (What it sits beside), and the limit said plainly.
- **The walk-through:** the steps and taps for the main case, and for at least two users it must not fail (one of them missing a piece: no tab, no link, no loops, no song, no connection).
- **The trade-offs, and the principle that decided each,** where the unit had to choose between two good things. A choice no principle covers is said to be one: it may be the next principle.
- **What we chose not to build, and why,** so a later agent doesn't add it back as an oversight.
- **Decided by the agent,** each choice with what was built, so Shane can overrule it; and **open questions for Shane,** only the ones that had to wait, each with a recommendation.
- **What it bets on,** when the design leans on a guess: the bet's line in `docs/product-evidence.md`, and what its Human check should look for.

## How this document changes

A principle changes on evidence: something Shane says, something seen in use, or a bet that was settled. The change is one PR that touches this file and `docs/product-evidence.md` together, so the reason is on record beside the rule. A principle that has decided nothing after a few units is a slogan: cut it. A collision that keeps coming up between two of them is a new line under "When they collide".
