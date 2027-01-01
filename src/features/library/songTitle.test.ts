import { cleanSongTitle } from './songTitle';

describe('cleanSongTitle', () => {
  // The shapes real exports come in.
  it.each([
    ['BUDDY HOLLY - Standard Tuning', 'Weezer', 'Buddy Holly'],
    ["Say It Ain't So (consolidated)", 'Weezer', "Say It Ain't So"],
    ['Come Out And Play v2', 'The Offspring', 'Come Out And Play'],
    ['Californication .', 'Red Hot Chili Peppers', 'Californication'],
    ['Make It Wit Chu(Album Version)', 'Queens of the Stone Age', 'Make It Wit Chu'],
    ['Go With The Flow (E Standard)', 'Queens of the Stone Age', 'Go With The Flow'],
    ['Lithium™', 'Nirvana', 'Lithium'],
    ['Breed (Studio)', 'Nirvana', 'Breed'],
    ['Holiday [Green Day]', 'Green Day', 'Holiday'],
  ])('%s by %s is %s', (title, artist, expected) => {
    expect(cleanSongTitle(title, artist)).toBe(expected);
  });

  it.each([
    'Song (Drop D)',
    'Song [drop-D tuning]',
    'Song - Eb Standard Tuning',
    'Song (E Standard Tuning)',
    'Song (Tuned half step down)',
    'Song - Tuning: Eb',
    'Song (version 2)',
    'Song (ver. 1.2)',
    'Song (Corrected Tab)',
    'Song (Full Drum Tab)',
    'Song (Album Version) v2',
    'Song (Drop D) [Studio Version] -',
    'Song ()',
  ])('takes every note off the end of %s', (title) => {
    expect(cleanSongTitle(title, 'Band')).toBe('Song');
  });

  it('takes the artist off either end, however it is spelled', () => {
    expect(cleanSongTitle('Beyonce - Halo', 'Beyoncé')).toBe('Halo');
    expect(cleanSongTitle('Dammit - Blink-182', 'blink‐182')).toBe('Dammit');
    expect(cleanSongTitle('Metallica - Metallica', 'Metallica')).toBe('Metallica');
  });

  // What is part of the name, or a different recording to play along with.
  it.each([
    'Alive (Live)',
    'Layla (Acoustic)',
    'Another Brick In The Wall - Part 2',
    'Back In The U.S.S.R.',
    "What's My Age Again?",
    "You Think I Ain't Worth A Dollar, But I Feel Like A Millionaire",
    'Lo/Hi',
    'Exo-Politics',
    'Standard',
    'Drop Dead',
    'Studio',
    'Tab',
    '(Studio)',
    'Mr. Brightside - Remix',
    '99 Red Balloons',
    'Love Story (Taylor’s Version)',
    'YYZ',
    'HUMBLE.',
    'T.N.T. LIVE',
    '3 Am',
  ])('leaves %s alone', (title) => {
    expect(cleanSongTitle(title, 'Some Band')).toBe(title);
  });

  it('writes a title in capitals as a name, keeping initials and numerals', () => {
    expect(cleanSongTitle("DON'T STOP BELIEVIN'", 'Journey')).toBe("Don't Stop Believin'");
    expect(cleanSongTitle('BACK HOME (PART II)', '')).toBe('Back Home (Part II)');
    expect(cleanSongTitle('BORN DOWN IN THE U.S.A.', '')).toBe('Born Down In The U.S.A.');
  });

  it('never leaves a song with no name', () => {
    expect(cleanSongTitle('™', 'Band')).toBe('™');
    expect(cleanSongTitle('  ', 'Band')).toBe('');
  });

  it('is done once: a cleaned title is cleaned to itself', () => {
    const once = cleanSongTitle('BUDDY HOLLY (Drop D) - v2', 'Weezer');
    expect(cleanSongTitle(once, 'Weezer')).toBe(once);
  });

  it('answers at once for a long title of nothing but spaces, dashes and brackets', () => {
    const started = performance.now();
    for (const piece of [' - ', '(', ' (a', 'a ', ' .']) cleanSongTitle(piece.repeat(3000), 'B');
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
