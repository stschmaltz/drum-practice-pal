import { Icon } from '@/components/icons';

/**
 * Where the click is in its bar (Unit 23): the beat's number, large enough to
 * read from the throne, over a mark per beat of the bar with the current one
 * filled. Beat one's mark is a diamond and the others are circles, so it is
 * told apart by shape and not by colour alone (WCAG 1.4.1).
 *
 * It changes on the beat and never animates, so reduced motion needs nothing.
 * Hidden from screen readers: it changes several times a second, and a live
 * region of it would be noise over the click. Play/Pause says whether it runs.
 *
 * Its box is the same size whether a beat shows or not (the number's line is
 * kept while it is empty), so starting and stopping move nothing on the page.
 */
export function BeatDisplay({
  beatsPerBar,
  beat,
}: {
  beatsPerBar: number;
  /** The 1-based beat sounding now; null while the click doesn't sound. */
  beat: number | null;
}) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none flex flex-col items-center gap-3 short:gap-2"
      data-testid="beat-display"
      data-beat={beat ?? ''}
    >
      <p
        className={`relative text-beat font-extrabold tabular-nums ${beat === 1 ? 'text-brand' : 'text-ink'}`}
        data-testid="beat-number"
      >
        {/* A no-break space keeps the line's height while nothing sounds. */}
        {beat ?? ' '}
        {beat === null && (
          <Icon
            name="metronome"
            className="absolute top-1/2 left-1/2 size-[1em] max-h-20 max-w-20 -translate-1/2 text-field-line"
          />
        )}
      </p>
      <ol className="flex items-center justify-center gap-3">
        {Array.from({ length: beatsPerBar }, (_, index) => {
          const number = index + 1;
          const on = number === beat;
          return (
            <li
              key={number}
              data-testid="beat-mark"
              data-on={on ? 'true' : 'false'}
              className={`size-5 border-2 ${
                // Beat one: a square on its corner. The others: circles.
                number === 1 ? 'rotate-45 rounded-[3px]' : 'rounded-full'
              } ${on ? 'border-brand bg-brand' : 'border-field-line'}`}
            />
          );
        })}
      </ol>
    </div>
  );
}
