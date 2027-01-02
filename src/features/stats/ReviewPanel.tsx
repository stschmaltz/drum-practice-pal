import { useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '@/components/icons';
import { Link } from 'react-router';
import {
  buttonClass,
  cardClass,
  focusRing,
  inputClass,
  linkClass,
  sectionHeadingClass,
  warningNoteClass,
} from '@/components/styles';
import { useHasUnsentWrites } from '@/features/offline/unsentWrites';
import { useOnline } from '@/lib/network';
import { FREE_PRACTICE_PATH } from '@/lib/routes';
import type { PracticeName } from './practiceDays';
import {
  SETUP_TIME_NOTE,
  canShareName,
  practiceReview,
  summaryText,
  type Review,
} from './practiceReview';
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
      <p className="text-sm text-ink-soft tabular-nums">{review.dates}</p>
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
            <h3 className="text-xl font-bold tracking-tight tabular-nums">{review.total}</h3>
            <ul className="mt-3 grid gap-x-6 gap-y-1 text-sm text-ink-soft tabular-nums lg:grid-cols-2">
              {review.sources.map((source) => (
                <li key={source}>{source}</li>
              ))}
            </ul>
          </div>
          <PlayedTargets review={review} />
          <div>
            <h3 className={sectionHeadingClass}>For you to consider privately</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-ink-soft">
              <li>Which change could I now play cold?</li>
              <li>Which part fell apart?</li>
              <li>What should I keep practising?</li>
            </ul>
            <Link
              className={buttonClass + ' mt-4'}
              to={FREE_PRACTICE_PATH}
              state={{ openRoutines: true }}
            >
              <Icon name="calendar" className="size-5 text-brand" />
              Choose a routine
            </Link>
          </div>
          <Preview review={review} notice={notice} />
        </>
      )}
    </>
  );
}

function PlayedTargets({ review }: { review: Review }) {
  if (review.rows.length === 0) return null;
  return (
    <div>
      <h3 className={sectionHeadingClass}>What you played</h3>
      <p className="text-sm text-ink-muted">
        {review.hasSpeeds &&
          'Speeds show the first and last practice days for each setup. ' + SETUP_TIME_NOTE + ' '}
        Song time can include part of a song.
      </p>

      <ul className={cardClass + ' mt-3 divide-y divide-line px-4'}>
        {review.rows.map(({ key, alias, name, details, to, practiceId }) => {
          const label = (
            <span className="min-w-0 flex-1 wrap-anywhere">
              <span className="block font-semibold">{name || alias}</span>
              <span className="block text-sm text-ink-soft tabular-nums">
                {name && alias + ' · '}
                {details}
              </span>
            </span>
          );
          return (
            <li key={key}>
              {to ? (
                <Link
                  className={
                    focusRing + ' flex min-h-touch items-center gap-3 py-3 hover:text-brand'
                  }
                  aria-label={[name, alias, details].filter(Boolean).join(' · ')}
                  to={to}
                  state={practiceId ? { reviewPractice: practiceId, reviewSetup: key } : undefined}
                >
                  {label}
                  <Icon name="chevronDown" className="size-5 -rotate-90 text-brand" />
                </Link>
              ) : (
                <div className="flex py-3">{label}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Preview({ review, notice }: { review: Review; notice?: string }) {
  const [includeNames, setIncludeNames] = useState(false);
  // Names were allowed for these dates only. Reset in place at midnight: a new key would
  // take the control in use, and keyboard focus with it, off the page.
  const [dates, setDates] = useState(review.dates);
  if (dates !== review.dates) {
    setDates(review.dates);
    setIncludeNames(false);
  }
  const text = summaryText(review, includeNames, notice);
  return (
    <div className={cardClass + ' flex flex-col items-start gap-2 p-4'}>
      <h3 className={sectionHeadingClass}>Summary preview</h3>
      {review.rows.some((row) => canShareName(row.name)) && (
        <label className="flex min-h-touch items-center gap-2">
          <input
            className="size-5"
            type="checkbox"
            checked={includeNames}
            onChange={(e) => setIncludeNames(e.target.checked)}
          />
          Include names and titles
        </label>
      )}
      <CopySummary text={text} />
    </div>
  );
}

// A changed preview gets its own feedback. A late rejection must never select
// another account's text, or even a newer preview with different permissions.
function CopySummary({ text }: { text: string }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [status, setStatus] = useState<'ready' | 'copying' | 'copied' | 'failed'>('ready');
  const pending = useRef<AbortController | null>(null);
  const [previous, setPrevious] = useState(text);
  if (previous !== text) {
    setPrevious(text);
    setStatus('ready');
  }
  // Invalidate even if a refetch changes the text and changes it back.
  useLayoutEffect(
    () => () => {
      pending.current?.abort();
      pending.current = null;
    },
    [text],
  );
  async function copy() {
    if (status === 'copying') return;
    const request = new AbortController();
    pending.current = request;
    const focused = document.activeElement;
    let moved = false;
    focused?.addEventListener(
      'blur',
      () => {
        moved = true;
      },
      { once: true, signal: request.signal },
    );
    setStatus('copying');
    try {
      await navigator.clipboard.writeText(text);
      if (!request.signal.aborted) setStatus('copied');
    } catch {
      if (request.signal.aborted || !field.current) return;
      if (!moved && focused === document.activeElement) {
        field.current.focus();
        field.current.select();
      }
      setStatus('failed');
    } finally {
      request.abort();
      if (pending.current === request) pending.current = null;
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
        aria-disabled={status === 'copying'}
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
