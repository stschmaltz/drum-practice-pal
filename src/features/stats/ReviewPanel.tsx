import { useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  buttonClass,
  cardClass,
  inputClass,
  linkClass,
  sectionHeadingClass,
  warningNoteClass,
} from '@/components/styles';
import { useHasUnsentWrites } from '@/features/offline/unsentWrites';
import { useOnline } from '@/lib/network';
import { FREE_PRACTICE_PATH } from '@/lib/routes';
import type { PracticeName } from './practiceDays';
import { canShareName, practiceReview, summaryText, type Review } from './practiceReview';
import type { StatsData } from './statsData';
import type { ComparedRange } from './totals';

export function PracticeReview({
  data,
  names,
  range,
  now,
  incomplete,
  userId,
}: {
  data: StatsData;
  names: readonly PracticeName[];
  range: ComparedRange;
  now: Date;
  incomplete: boolean;
  userId: string;
}) {
  const online = useOnline();
  const unsent = useHasUnsentWrites(userId);
  const review = practiceReview(data, names, range, now);
  const notice = !online
    ? 'Offline. Saved history may be incomplete.'
    : incomplete || unsent || review.missingTarget
      ? 'History may be incomplete while changes sync or data is unavailable.'
      : undefined;

  return (
    <>
      <p>{review.dates}</p>
      {notice && (
        <p role="status" className={warningNoteClass}>
          {notice}
        </p>
      )}
      {review.empty ? (
        <div>
          <p>
            {notice
              ? 'No practice in the available history for these dates.'
              : 'No practice recorded for these dates.'}
          </p>
          <Link className={linkClass} to={FREE_PRACTICE_PATH}>
            Start Free practice
          </Link>
        </div>
      ) : (
        <>
          <div className={cardClass + ' p-4'}>
            <h3 className={sectionHeadingClass}>{review.total}</h3>
            <ul className="mt-2 text-ink-soft tabular-nums">
              {review.sources.map((source) => (
                <li key={source}>{source}</li>
              ))}
            </ul>
          </div>
          {review.rows.length > 0 && (
            <div>
              <h3 className={sectionHeadingClass}>What you played</h3>
              <p className="text-sm text-ink-muted">
                {review.hasSpeeds &&
                  'Speeds show the tempo used longest on the first and last practice days for each setup. '}
                Song time can include part of a song.
              </p>
              <ul className="divide-y divide-line">
                {review.rows.map(({ alias, name, details, to, practiceId }) => (
                  <li key={alias + details} className="py-2 wrap-anywhere">
                    {to ? (
                      <Link
                        className={linkClass}
                        to={to}
                        state={practiceId ? { reviewPractice: practiceId } : undefined}
                      >
                        {name || alias}
                      </Link>
                    ) : (
                      alias
                    )}
                    <p className="text-sm text-ink-soft tabular-nums">
                      {alias} · {details}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <h3 className={sectionHeadingClass}>For you to consider privately</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-ink-soft">
              <li>Which change could I now play cold?</li>
              <li>Which part fell apart?</li>
              <li>What should stay in next month's plan?</li>
            </ul>
          </div>
          <Preview key={review.dates} review={review} notice={notice} />
        </>
      )}
    </>
  );
}

function Preview({ review, notice }: { review: Review; notice?: string }) {
  const [names, setNames] = useState(false);
  const text = summaryText(review, names, notice);
  return (
    <div className={cardClass + ' flex flex-col items-start gap-2 p-4'}>
      <h3 className={sectionHeadingClass}>Summary preview</h3>
      {review.rows.some((row) => canShareName(row.name)) && (
        <label className="flex min-h-touch items-center gap-2">
          <input
            className="size-5"
            type="checkbox"
            checked={names}
            onChange={(e) => setNames(e.target.checked)}
          />
          Include names and titles
        </label>
      )}
      <CopySummary key={text} text={text} />
    </div>
  );
}

// A changed preview gets its own feedback. A late rejection must never select
// another account's text, or even a newer preview with different permissions.
function CopySummary({ text }: { text: string }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [status, setStatus] = useState<'ready' | 'copying' | 'copied' | 'failed'>('ready');
  async function copy() {
    if (status === 'copying') return;
    setStatus('copying');
    try {
      await navigator.clipboard.writeText(text);
      if (field.current) setStatus('copied');
    } catch {
      if (!field.current) return;
      field.current.focus();
      field.current.select();
      setStatus('failed');
    }
  }
  return (
    <>
      <textarea
        ref={field}
        className={inputClass + ' w-full'}
        rows={8}
        aria-label="Summary to copy"
        readOnly
        value={text}
      />
      <button
        type="button"
        className={buttonClass}
        disabled={status === 'copying'}
        onClick={() => void copy()}
      >
        Copy summary
      </button>
      <p role="status" className="text-sm text-ink-soft">
        {status === 'failed'
          ? 'Couldn’t copy. Select the summary and copy it manually.'
          : status === 'copied'
            ? 'Summary copied.'
            : ''}
      </p>
    </>
  );
}
