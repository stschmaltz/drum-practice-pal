import {
  accented,
  bothLeads,
  drillBar,
  drillScoreTex,
  kitBeats,
  otherHand,
  rests,
  strokeBar,
  strokes,
  times,
} from './drillTex';
import { DRILL_SCORE_BPM } from './drill';

const TICKS = 960;

describe('strokes', () => {
  it('writes each stroke with its hand under it', () => {
    expect(strokes('16', 'R L')).toEqual({
      tex: 'SnareHit.16 {lyrics "R" beam up} SnareHit.16 {lyrics "L" beam up}',
      ticks: TICKS / 2,
    });
  });

  it('writes accents, rests, flams (one grace note), drags (two) and buzzes', () => {
    expect(strokes('8', '>R').tex).toBe('SnareHit {ac}.8 {lyrics "R" beam up}');
    expect(strokes('4', '-').tex).toBe('r.4');
    const grace = 'SnareHit.16 {gr bb dy pp beam up}';
    expect(strokes('4', 'fL').tex).toBe(`${grace} SnareHit.4 {dy f lyrics "L" beam up}`);
    expect(strokes('4', '>dR').tex).toBe(
      `${grace} ${grace} SnareHit {ac}.4 {dy f lyrics "R" beam up}`,
    );
    expect(strokes('8', 'zR').tex).toBe('SnareHit.8 {tp 3 lyrics "R" beam up}');
  });

  it('counts a grace note as no time at all', () => {
    expect(strokes('8t', 'fR L R').ticks).toBe(TICKS);
    expect(strokes('8t', 'dR L R').ticks).toBe(TICKS);
  });

  it.each([
    ['4', 1],
    ['8', 2],
    ['8t', 3],
    ['16', 4],
    ['16q', 5],
    ['16s', 6],
    ['16t', 6],
    ['32', 8],
  ] as const)('%s fits %i to a beat', (value, count) => {
    expect(strokes(value, times(count, 'R')).ticks).toBe(TICKS);
  });

  it.each(['r', 'RL', 'R>', 'xR', '>-', 'fd R'])('refuses "%s"', (pattern) => {
    expect(() => strokes('16', pattern)).toThrow('Not a stroke');
  });
});

describe('patterns', () => {
  it('otherHand swaps the hands and nothing else', () => {
    expect(otherHand('>fR L dR R - B zL')).toBe('>fL R dL L - B zR');
  });

  it('bothLeads writes the right-hand version, then the left', () => {
    expect(bothLeads((hand) => [hand('R L'), hand('R R')])).toEqual(['R L', 'R R', 'L R', 'L L']);
  });

  it('accented puts the accents at the same places in every group', () => {
    expect(accented('R L R L R L R L', 4, [2, 3])).toBe('R >L >R L R >L >R L');
    expect(accented('R L R L R L', 3, [1])).toBe('>R L R >L R L');
  });
});

describe('drillBar', () => {
  it('joins parts that fill the bar, tuplets included', () => {
    expect(drillBar(2, strokes('8t', 'R L R'), strokes('4', 'L'))).toBe(
      `${strokes('8t', 'R L R').tex} ${strokes('4', 'L').tex}`,
    );
    expect(() => drillBar(3, strokes('16q', 'R L R L R'), rests(2))).not.toThrow();
  });

  it('refuses a bar that is short or long', () => {
    expect(() => strokeBar(4, '16', times(15, 'R'))).toThrow('A bar of 4 beats has 3.75 beats');
    expect(() => strokeBar(2, '8t', times(7, 'R'))).toThrow('A bar of 2 beats');
  });
});

describe('kitBeats', () => {
  it('makes one chord of the marks on a step, each note lasting until the next', () => {
    const { tex, ticks } = kitBeats(4, { hat: 'x.x. x...', snare: '.... X...', kick: 'x..x ....' });
    expect(tex).toBe(
      [
        '(HiHatClosed KickHit).8 {beam up}',
        'HiHatClosed.16 {beam up}',
        'KickHit.16 {beam up}',
        '(HiHatClosed SnareHit {ac}).4 {beam up}',
      ].join(' '),
    );
    expect(ticks).toBe(2 * TICKS);
  });

  it('opens a beat nothing starts with a rest, and carries no note over a beat', () => {
    expect(kitBeats(4, { snare: '.x.. ....' }).tex).toBe('r.16 SnareHit.8 {d beam up} r.4');
    expect(kitBeats(3, { snare: 'x.x' }).tex).toBe(
      'SnareHit.4 {tu 3 beam up} SnareHit.8 {tu 3 beam up}',
    );
  });

  it('writes ghost notes, open hi-hats, side sticks and what plays each step', () => {
    expect(kitBeats(2, { snare: 'gs', hat: '.o' }, 'L.').tex).toBe(
      'SnareHit {g}.8 {lyrics "L" beam up} (SnareSideStick HiHatOpen).8 {beam up}',
    );
  });

  it('refuses lines that are not whole beats, not the same length, or not marks it knows', () => {
    expect(() => kitBeats(4, { hat: 'x.x' })).toThrow("isn't whole beats");
    expect(() => kitBeats(4, {})).toThrow("isn't whole beats");
    expect(() => kitBeats(2, { hat: 'xx xx', kick: 'x.' })).toThrow('The kick line has 2 steps');
    expect(() => kitBeats(2, { hat: 'xx' }, 'R')).toThrow('The sticking has 1 steps');
    expect(() => kitBeats(2, { kick: 'g.' })).toThrow('The kick line has no "g"');
  });
});

describe('drillScoreTex', () => {
  it('is the meter, the hidden tempo and the bars, each closed', () => {
    const tex = drillScoreTex({
      key: 'test',
      name: 'Test',
      group: 'hands',
      trains: 'Nothing.',
      how: 'Do not.',
      startBpm: 60,
      beatsPerBar: 3,
      bars: ['r.4 r.4 r.4', 'r.4 r.2'],
    });
    const lines = tex.split('\n');
    expect(lines).toContain(`\\tempo (${DRILL_SCORE_BPM} hide)`);
    expect(lines).toContain('\\ts (3 4)');
    expect(lines.slice(-2)).toEqual(['r.4 r.4 r.4 |', 'r.4 r.2 |']);
  });
});
