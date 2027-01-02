# Player

## Boundaries

- Every screen that plays a song uses `usePlayer` and `PlayerControls`. `PlayerService` owns playback and talks to alphaTab only through `PlayerEngine`; `alphaTabEngine.ts` is the only player module that imports alphaTab, loaded with `import()`. A new alphaTab feature goes into the engine interface first, then the service.
- `usePlayer` reads its inputs once, so key the component by song id.
- Live changes (speed, volume, mutes, range, looping, layout) set engine properties only. They never stop, play or reload.
- **Call `play()` straight from the tap, with nothing awaited first**: iOS starts audio only inside the gesture. Anything that sounds later (a count-in) is unlocked inside that tap.
- Controls take their gates from `controlGates.ts`. Play goes by `canPlay`, not by the bar count: the score loads before the sounds.
- Failures are a `PlayerError` code mapped to fixed copy. alphaTab methods that return false report refusal that way, with no event: check them.

## Bars, tempo and seeking

- Bars are 1-based outside the engine. alphaTab's ticks are in play order, so a repeated bar has several: use `barTicks.ts`.
- Displayed BPM is `bpmAtSpeed(tempoAtBar, ratio)`. `bpmToRatio` keeps the exact ratio, never a whole percent. Compare ratios, not percents.
- Seek only through `seekToBar`, which refuses a bar outside the range; alphaTab misbehaves if sent a tick outside it. `showBar` brings a bar on screen and keeps the request until the song and its drawing are ready; drop a kept request whose reason has gone.
- After a seek the service drops positions posted before it. With a range set it drops those outside it.
- With looping counted in before every repeat, the service turns alphaTab's own looping off. Read `snapshot.looping`, not the engine's.

## Sound

- **Tracks:** drums sit above the file's level (`DRUM_TRACK_GAIN`), and cymbals have a channel of their own (`CYMBAL_GAIN`) because they are far quieter than the snare in the kit. Both are tuned by ear. Channel volumes are forgotten with each new MIDI, and alphaTab resets them just after `playerReady`, so they are sent again after both.
- **Two or more percussion tracks** (a third of real exports) share one channel in alphaTab, so `splitPercussion` gives each its own, with its own cymbals. They are muted by volume in `applyTrackVolumes`, never by alphaTab's mute, which reaches a whole channel. Mute drums mutes the kit's track alone. Test a change to the drums with `percussion-first.gp` as well as a song with one drum track.
- Mute drums and Drums only exclude each other: turning one on turns the other off. Mute all lies over them and the mixer without changing any. Send a mute only through `applyTrackMute`. Song volume is every channel but the metronome's, never `api.masterVolume`.
- **Metronome:** alphaTab's own is one fixed note, so the app writes its own notes into the MIDI on a free channel (`writeMetronome`). Changing its sound rebuilds the MIDI and carries on playing, hiding that stop from the service. A new sound is an enum value, a key and a label.
- A MIDI made again carries playback on only if `isSounding()` says so, never by alphaTab's own `playerState`: after a stop that says "playing" until the worker answers, and a sound or a backing chosen then would start it again.
- **Count-in:** `countIn.ts` is the timing, `countInRunner.ts` plays it on its own AudioContext clock. Timers only wake it; never time audio off `setTimeout`. `PLAY_START_LEAD_SECONDS` is tuned by ear.
- A pause or stop must win over events already on their way from alphaTab's worker. Every `engine.play()` goes through `startEngine()`, and code that starts playback from an engine event checks `haltRequested`.
- Two soundfonts load in order: Sonivox, then MuseScore's drum kit over it (`npm run drum-kit` rebuilds that). After an alphaTab upgrade run `alphaTabEngine.metronome.test.ts`, `alphaTabEngine.cymbals.test.ts` and `alphaTabEngine.percussion.test.ts`, which render real audio.

## The score on screen

- **The score never moves under the drummer's eyes.** `useStaysOnScreen` makes up for anything that changes the page around it: the folding controls, the loop sheet, the offline banner, a notice. Something new that comes and goes above a score goes under it instead, or into that hook's `layout` string, in the same render. The browser's own scroll anchoring is off there.
- An instant scroll ends a smooth one still running, and a smooth one's last step can land a frame later. After an unfold the hook therefore sets the place again in the next frame.
- After a turn of the device while playing, the score comes back on screen. A scroll by the user is otherwise left alone.
- A score box needs the `jam-score` class, or alphaTab's cursor is invisible. What the engine adds to the page goes in `destroy()`.

## Tests

- Use `FakePlayerEngine` and `FakeClickOutput` (`src/test/fakePlayerEngine.ts`), and `setupCountIn` (`src/test/countInPlayer.ts`) for anything with a count-in.
- `window.__drumPalPlayer` is the mounted service in dev and e2e builds only. Debug hooks are gated on an allow-list of build modes.
- e2e: `tests/e2e/playerPage.ts` has the locators and steps. Open a song with `openFixture`, and wait for the score to settle before measuring a point on it. Prove a recorder heard something before reading silence from it.

## First listen

- `firstListenPath(songId)` opens the tab with nothing given away. Until Reveal, every way to notation, bar numbers, seeking, loops and recordings stays shut, through a reload and a turn of the phone too. `first-listen.spec.ts` checks each frame.
- `listenGate` needs a kit to hide and a band to hear, from the track metadata read before the cymbals and the click are moved. Every percussion track is muted, not just the kit.
- "Replay with drums" starts two bars before the bar revealed or chosen since.
