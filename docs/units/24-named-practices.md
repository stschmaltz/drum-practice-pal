# Unit 24 Named practices

## Build

### Walk-through

- Day one with a song, Songs and the chart still open directly. Free practice also opens with a usable unnamed click. A suggestion takes New and one press.
- Without a song, lesson or previous session, a drummer can start at the current tempo, name the exercise after starting or keep playing unnamed. No required setup.
- Offline, the device can select cached names and recall queued sessions. Creation, rename and deletion wait for a connection. Without a cached list the click still plays.

### What changed

- The additive migration, generated types, seed scripts and database tests add owner-only names, nullable session references, ending click settings and recency by latest start. Older clients can omit every new column. The other seed account exercises two names and a 100 BPM session ending at 104.
- Free practice's picker, history and data hooks share the session list with Stats. The tracker banks only sounding time. A named session keeps its most-played pair for history and its last sounding pair for the next start. A later dial adjustment has no effect on recall. No control raises the tempo by itself.
- Stats groups named time separately and plots daily working BPM without judging direction. It shows six recently practised names first. Sessions with no current name still count. The sign-out check includes practice edits.

### Decisions for Shane

- A tie within a session goes to the last played setting as before. A tie between daily BPM totals goes to the slower BPM, like loop history. Recency uses session start, including after replay.
- Naming with New while the unnamed click sounds carries the open session. Choosing an existing name directly switches targets. A practice with no history keeps the current controls.
- Keep editing online. The click works during a save. Long lists, forms and expanded history may scroll. The beat number and spacing leave room for the row on smaller screens.

### Async windows and inputs

- While reading names, sessions or the outbox, changing the tempo or meter or pressing Play pins both the setting and current choice. Choosing a name takes its setting in the same render. Unavailable schema falls back to the original session columns and unnamed click. Permission and network failures remain errors.
- During a write, lock the form and practice choices. Retry creation with the same ID. A unique conflict resolves the owner's matching name before assigning any time. Confirm deletion inline. Remove its session references from cache on success and refresh the list.
- Offline replay and keepalive use the same session ID. If the practice was deleted remotely, retry the same row unnamed. A late copy cannot count twice. History merges pending named rows by ID while Stats reports database rows.

### Verify

Run the scoped database tests for free practices and free sessions on a local stack with the migration. Run the named practice, design and Free practice layout specs on all projects. Automated checks cover the 8 minutes at 100, 1 minute at 130 and paused 140 case, a remote deletion while offline and a second signed-in device.

Human check for Shane remains open. Try two weeks of warm-ups. Check the order, suggestions, ease of returning to the last audible click and distinction between it and the working BPM. The app cannot hear whether the strokes were even.

## Test

Build covered creation, duplicate names, recall, switching and deletion. Six additional tests cover a delayed name conflict while the click runs, leaving and reopening during a save, a late list arriving after Play, the silent part of a switch through the idle guard, old-schema read and write through recovery, and replay after another device deletes a name. Each failed with the relevant guard removed or against the original defect.

### Bugs found and fixed

- Returning during a pending save exposed New again. The picker now checks this user's pending practice writes across visits. Playback remains usable.
- A remote deletion during replay saved the time under Free practice but left the old list marked fresh. Both ordinary and keepalive sends now refresh the list using the original practice reference and cache the session without that reference.

The named-practice Playwright flow passed on phone, tablet and desktop. Schema fallback in the page test uses simulated PostgREST errors. The database checks in Build used local Supabase.
