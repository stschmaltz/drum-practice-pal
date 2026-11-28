import { createTurnWatch, TURN_REDRAW_WAIT_MS } from './turnWatch';

describe('createTurnWatch', () => {
  it('a change of width is a turn, across 768 px or not; the same width again is not', () => {
    const watch = createTurnWatch(390);
    expect(watch.resized(844, 0)).toBe(true);
    expect(watch.resized(844, 10)).toBe(false);
    expect(watch.resized(390, 20)).toBe(true);
    // A 320 px phone on its side: 640 px, the same layout as upright.
    const small = createTurnWatch(320);
    expect(small.resized(640, 0)).toBe(true);
    expect(small.resized(320, 500)).toBe(true);
    expect(small.resized(640, 1000)).toBe(true);
  });

  it('a change of height alone (a toolbar sliding away) is never a turn, and no redraw after it is one’s', () => {
    const watch = createTurnWatch(390);
    for (let now = 0; now < 5; now += 1) expect(watch.resized(390, now)).toBe(false);
    expect(watch.rendered(10)).toBe(false);
  });

  it('the first redraw after a turn is that turn’s, once', () => {
    const watch = createTurnWatch(390);
    watch.resized(844, 0);
    expect(watch.rendered(300)).toBe(true);
    expect(watch.rendered(400)).toBe(false);
    expect(watch.rendered(5000)).toBe(false);
  });

  it('a redraw with no turn before it (a loop’s bars drawn, the song loaded) is not a turn’s', () => {
    const watch = createTurnWatch(390);
    expect(watch.rendered(0)).toBe(false);
    expect(watch.rendered(100)).toBe(false);
  });

  it('a redraw long after a turn is something else’s, and the turn is not waited for any more', () => {
    const watch = createTurnWatch(390);
    watch.resized(844, 0);
    expect(watch.rendered(TURN_REDRAW_WAIT_MS + 1)).toBe(false);
    expect(watch.rendered(TURN_REDRAW_WAIT_MS + 2)).toBe(false);
  });

  it('a redraw exactly at the limit still counts', () => {
    const watch = createTurnWatch(390);
    watch.resized(844, 100);
    expect(watch.rendered(100 + TURN_REDRAW_WAIT_MS)).toBe(true);
  });

  it('turned twice before the score is drawn: one redraw answers the last turn, timed from it', () => {
    const watch = createTurnWatch(320);
    watch.resized(640, 0);
    watch.resized(320, TURN_REDRAW_WAIT_MS - 100);
    expect(watch.rendered(TURN_REDRAW_WAIT_MS + 500)).toBe(true);
    expect(watch.rendered(TURN_REDRAW_WAIT_MS + 600)).toBe(false);
  });

  it('a turn, its redraw, then a resize of height: nothing more', () => {
    const watch = createTurnWatch(390);
    watch.resized(844, 0);
    expect(watch.rendered(200)).toBe(true);
    expect(watch.resized(844, 300)).toBe(false);
    expect(watch.rendered(400)).toBe(false);
  });
});
