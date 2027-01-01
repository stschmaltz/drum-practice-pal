# Recordings

Links on a song (Original, Drumless, others). A YouTube link saved as the Original or Drumless plays inside the app. Every other link, a YouTube one among the others included, opens outside it and is never timed.

## Links

- Every link opened or embedded comes out of `parseSongLink` (`songLinks.ts`), saved rows included. Never build an `href` or a frame's `src` from a row's `url`. What it returns is always https: it also reads `spotify:track:` and an address pasted without its scheme (among other words, only YouTube's or Spotify's own), and refuses `http:`, sign-in parts and look-alike hosts. A new provider is an enum value, a branch there and rows in its test table.
- Every way out draws `LinkOut`, and every opening asks `canOpenRecording()`.
- `songs.last_played_at` is a queued write, and the database keeps the later time. Prefer that kind of rule to ordering writes on the client.

## The video

- `RecordingBox` is the only place a frame is made and `youTubePlayer.ts` the only module that talks to YouTube. Nothing of YouTube's is asked for until a recording is opened (`tests/unit/thirdPartyRequests.test.ts`).
- YouTube's terms: the frame is at least 200 x 200 px at every width, and keeps its `referrerpolicy` (without a Referer it shows error 153). The first Play is a tap on the video itself.
- A video that has loaded is never taken away when the connection drops, and no new frame is made offline (`showsVideoFrame`).
- The tab's player is set aside under a recording: paused, its cursor hidden, its controls not drawn. Never leave a control on screen that acts on nothing.
- The app has no Content-Security-Policy. One added later needs `frame-src https://www.youtube-nocookie.com` and `script-src https://www.youtube.com`.

## The tab follows the video

- New features go into the `RecordingPlayer` interface first, then into the YouTube player and the fake. YouTube has no time event, so its clock is polled, paused too: a seek on its own bar fires nothing. Never put that clock in React state (`useRecordingValue`).
- `videoSync.ts` places a second of the video in the tab, in play order, so repeats and tempo changes are exact. The video's rate is not in the maths.
- The line-up (`bar_one_seconds`) belongs to one video: its save filters on the link's `url`, so it can't land on a link that now points elsewhere.
- Follow turns the page a line early and otherwise leaves the reader's scroll alone. A scroll aimed under a sticky element measures where the element will stick. While a recording is on, alphaTab's own scrolling is off (`setCursorScroll(false)`).
- The line-up's rows have fixed heights, so no message moves the score.

## Tests

- `FakeRecordingPlayer`, `src/test/linkTable.ts`, and for e2e `tests/e2e/recordingsPage.ts`, whose `stubServices` answers for YouTube and Spotify. A stub says no more than the real service does: check it against the real one.
