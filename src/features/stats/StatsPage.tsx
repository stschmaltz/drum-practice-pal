import { useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { LoadErrorAlert } from '@/components/LoadErrorAlert';
import { PageHeader } from '@/components/PageHeader';
import { SegmentedControl } from '@/components/SegmentedControl';
import { EmptyState, LoadingLine } from '@/components/StatusMessages';
import { buttonClass, linkClass, sectionHeadingClass } from '@/components/styles';
import { useFreePractices } from '@/features/freePractice/useFreePractices';
import { usePracticeLoops } from '@/features/loops/useLoops';
import { AddedByYou } from '@/features/outside/AddedByYou';
import { AddPracticeButton, AddPracticeOutcome } from '@/features/outside/AddPracticeButton';
import { AddPracticeForm } from '@/features/outside/AddPracticeForm';
import { newAddPractice, type AddPracticeState } from '@/features/outside/outsideForm';
import { findAddPractice } from '@/features/outside/outsideFocus';
import { DAY_SPEED_NOTE } from '@/features/practice/sessions';
import { useAllSessions } from '@/features/practice/useSessions';
import { useWeekStart } from '@/features/settings/useWeekStart';
import { useSignedInUser } from '@/lib/auth';
import { failureCopy } from '@/lib/errorCopy';
import { waitsForNetwork } from '@/lib/network';
import { FREE_PRACTICE_PATH, SONGS_PATH } from '@/lib/routes';
import type { WeekStartDay } from '@/lib/schema';
import { useFocusWhenReady, type FocusWhenReady } from '@/lib/useFocusWhenReady';
import { badgeProgress } from './badges';
import { BadgeSection } from './BadgeSection';
import { DailyMinutesChart } from './DailyMinutesChart';
import { heatmapSpanLabel, practiceHeatmap } from './heatmap';
import { LoopProgressList } from './LoopProgressList';
import { NeglectedLoops } from './NeglectedLoops';
import { PeriodTotals, StreakLine } from './PeriodTotals';
import { PracticeHeatmap } from './PracticeHeatmap';
import { PracticeTempoList } from './PracticeTempoList';
import { hasRecords } from './records';
import { RecordsList } from './RecordsList';
import { PracticeReview } from './ReviewPanel';
import { isOutsidePractice } from './sessionDay';
import { SongTimeBars } from './SongTimeBars';
import type { StatsData } from './statsData';
import { StatsSection } from './StatsSection';
import { useToday } from './useToday';
import {
  dailyPractice,
  hasPracticeHistory,
  statsRangeFrom,
  STATS_RANGE_HEADINGS,
  STATS_RANGE_LABELS,
  STATS_RANGES,
  type StatsRange,
} from './totals';

/** The URL's parameter for the range on show, so Back and a reload keep it. */
const RANGE_PARAM = 'range';

/**
 * /stats (Units 16 and 17). Every number answers one of three questions: am I
 * showing up (totals against the period before, the streak, the last two
 * weeks, the practice days), is each loop getting faster (loop progress), and
 * what have I been neglecting (where the time went, not practised lately).
 * All worked out here from every session and loop the user has (nothing is
 * stored), read like any other list, so it shows offline from the cache.
 */
export function StatsPage() {
  const sessions = useAllSessions();
  const { id } = useSignedInUser();
  const [reviewFor, setReviewFor] = useState<string | null>(null);
  const reviewToggle = useRef<HTMLButtonElement>(null);
  const [range, setRange] = useStatsRange();
  const hasNamedTime = !!sessions.data?.some((s) => s.kind === 'free' && s.practice_id);
  const practices = useFreePractices(hasNamedTime);
  const period = (
    <SegmentedControl
      label="Period"
      options={STATS_RANGES.map((value) => ({ value, label: STATS_RANGE_LABELS[value] }))}
      value={range}
      onChange={setRange}
    />
  );
  const loops = usePracticeLoops();
  // Undefined while the settings are first read: the page waits, so no week is counted from
  // Monday and then counted again.
  const weekStartsOn = useWeekStart();
  const now = useToday();
  // "Add practice" (Unit 22) is kept here, above both the empty state and the full page, so
  // the first entry a new user adds keeps the form's hand-over as the page fills in, and a
  // form drawn anew by a switch between the two keeps what was typed and its entry's id.
  const [addForm, setAddForm] = useState<AddPracticeState | null>(null);
  const focusWhenReady = useFocusWhenReady();
  const adder: Adder = {
    form: addForm,
    open: () => setAddForm(newAddPractice(now)),
    change: (change) => setAddForm((current) => current && change(current)),
    done: () => {
      setAddForm(null);
      focusWhenReady(findAddPractice);
    },
    focusWhenReady,
  };
  const addPracticeForm = (practice: StatsData['sessions']) =>
    addForm && (
      <AddPracticeForm
        sessions={practice}
        now={now}
        state={addForm}
        onChange={adder.change}
        onDone={adder.done}
      />
    );

  const reviewing = reviewFor === id;
  const ready = sessions.data && loops.data && weekStartsOn !== undefined && !addForm;
  let body: ReactNode;
  if (waitsForNetwork(sessions) || waitsForNetwork(loops)) {
    body = (
      <EmptyState icon="offline">
        You're offline, and your stats haven't been opened on this device yet. They show once you're
        back online.
      </EmptyState>
    );
  } else if (sessions.isLoadingError || loops.isLoadingError) {
    body = (
      <LoadErrorAlert
        onRetry={() => {
          if (sessions.isLoadingError) void sessions.refetch();
          if (loops.isLoadingError) void loops.refetch();
        }}
      >
        {/* The reason of the read with nothing to show: the other may hold an error from a
            refetch that failed over rows it still has (17 Review). */}
        Couldn't load your stats.{' '}
        {failureCopy(sessions.isLoadingError ? sessions.error : loops.error)}
      </LoadErrorAlert>
    );
  } else if (!sessions.data || !loops.data || weekStartsOn === undefined) {
    body = <LoadingLine>Loading your stats…</LoadingLine>;
  } else if (reviewing) {
    body = (
      <section aria-label="Practice review" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={sectionHeadingClass}>Practice review</h2>
          {period}
        </div>
        {/* Under no form here, so an add left on its way is said in Review as on the page. */}
        <AddPracticeOutcome focusOnDismiss={() => reviewToggle.current?.focus()} />
        {range === 'all' ? (
          <p>Choose Week or Month to review your practice.</p>
        ) : (
          <PracticeReview
            key={id + range}
            userId={id}
            data={{ sessions: sessions.data, loops: loops.data }}
            names={practices.data ?? []}
            range={range}
            now={now}
            incomplete={
              sessions.isError ||
              loops.isError ||
              sessions.isFetching ||
              loops.isFetching ||
              (hasNamedTime && (!practices.data || practices.isError || practices.isFetching))
            }
          />
        )}
      </section>
    );
  } else if (!hasPracticeHistory(sessions.data, loops.data)) {
    // 16 QA issue 5: not four zeros, empty charts and ten locked badges. Practice added by
    // hand needs no song, so a new user's streak can start here (Unit 22).
    body = addForm ? (
      addPracticeForm(sessions.data)
    ) : (
      <EmptyState
        icon="chart"
        action={
          <div className="flex flex-col items-start gap-2">
            <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
              <AddPracticeButton onOpen={adder.open} />
              <Link to={SONGS_PATH} className={linkClass}>
                Go to Songs
              </Link>
              <Link to={FREE_PRACTICE_PATH} className={linkClass}>
                Free practice
              </Link>
            </div>
            <AddPracticeOutcome />
          </div>
        }
      >
        No practice yet. Your stats start with your first session: open a song and play it, practise
        a loop, play to the metronome in Free practice, or add practice you did away from the app.
      </EmptyState>
    );
  } else {
    body = (
      <Stats
        range={range}
        period={period}
        practices={practices}
        hasNamedTime={hasNamedTime}
        sessions={sessions.data}
        loops={loops.data}
        now={now}
        weekStartsOn={weekStartsOn}
        adder={adder}
        addPracticeForm={addPracticeForm(sessions.data)}
      />
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-center justify-between gap-2">
        <PageHeader title="Stats" />
        {ready && (
          <button
            ref={reviewToggle}
            type="button"
            className={buttonClass}
            aria-expanded={reviewing}
            onClick={() => setReviewFor(reviewing ? null : id)}
          >
            {reviewing ? 'Close review' : 'Review'}
          </button>
        )}
      </div>
      {body}
    </div>
  );
}

function useStatsRange(): [StatsRange, (range: StatsRange) => void] {
  const [params, setParams] = useSearchParams();
  const range = statsRangeFrom(params.get(RANGE_PARAM));
  const setRange = (next: StatsRange) =>
    setParams(
      (current) => {
        const updated = new URLSearchParams(current);
        // The default leaves the URL bare.
        if (next === 'week') updated.delete(RANGE_PARAM);
        else updated.set(RANGE_PARAM, next);
        return updated;
      },
      { replace: true },
    );
  return [range, setRange];
}

/** Two sections side by side from `lg`, one under the other below. */
const pairClass = 'grid gap-8 lg:grid-cols-2 lg:gap-x-12';

/** Beside the heading of a section that doesn't follow the Period choice (17 QA issue 5). */
const ALL_TIME = STATS_RANGE_HEADINGS.all;

/** "Add practice": its form while open, and the page's focus hand-over. */
interface Adder {
  form: AddPracticeState | null;
  open: () => void;
  change: (change: (current: AddPracticeState) => AddPracticeState) => void;
  /** Saved or cancelled: the form closes and "Add practice" takes focus. */
  done: () => void;
  focusWhenReady: FocusWhenReady;
}

/** The page once both lists are in and there is practice to show: its sections, top to bottom. */
function Stats({
  range,
  period,
  practices,
  hasNamedTime,
  sessions,
  loops,
  now,
  weekStartsOn,
  adder,
  addPracticeForm,
}: StatsData & {
  range: StatsRange;
  period: ReactNode;
  practices: ReturnType<typeof useFreePractices>;
  hasNamedTime: boolean;
  now: Date;
  weekStartsOn: WeekStartDay;
  adder: Adder;
  addPracticeForm: ReactNode;
}) {
  const heatmapWeeks = practiceHeatmap(sessions, now, weekStartsOn);

  const names = practices.data ?? [];

  return (
    <>
      <section aria-labelledby="totals-heading" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="totals-heading" className={sectionHeadingClass}>
            {STATS_RANGE_HEADINGS[range]}
          </h2>
          <div className="flex flex-wrap items-start gap-3">
            {period}
            {adder.form === null && <AddPracticeButton onOpen={adder.open} />}
          </div>
        </div>
        {adder.form ? addPracticeForm : <AddPracticeOutcome />}
        <PeriodTotals sessions={sessions} loops={loops} range={range} now={now} />
        <StreakLine sessions={sessions} now={now} weekStartsOn={weekStartsOn} />
        <AddedByYou
          entries={sessions.filter(isOutsidePractice)}
          now={now}
          focusWhenReady={adder.focusWhenReady}
        />
      </section>

      <div className={pairClass}>
        <StatsSection
          id="song-time-heading"
          title="Where the time went"
          aside={STATS_RANGE_HEADINGS[range]}
        >
          {hasNamedTime && practices.isLoadingError && (
            <LoadErrorAlert compact onRetry={() => void practices.refetch()}>
              Couldn't load practice names. Their time is included in Free practice.
            </LoadErrorAlert>
          )}
          {hasNamedTime && waitsForNetwork(practices) && (
            <p className="text-sm text-ink-muted">
              Practice names are unavailable offline. Their time is included in Free practice.
            </p>
          )}
          {hasNamedTime && practices.isLoading ? (
            <LoadingLine>Loading practice names…</LoadingLine>
          ) : (
            <SongTimeBars
              sessions={sessions}
              loops={loops}
              practices={names}
              range={range}
              now={now}
            />
          )}
        </StatsSection>
        <StatsSection id="daily-heading" title="Last two weeks">
          <DailyMinutesChart days={dailyPractice(sessions, now)} now={now} />
        </StatsSection>
      </div>

      <StatsSection id="progress-heading" title="Loop progress" aside={ALL_TIME}>
        <p className="max-w-prose text-sm text-ink-muted">{DAY_SPEED_NOTE}</p>
        <LoopProgressList sessions={sessions} loops={loops} now={now} />
        <NeglectedLoops sessions={sessions} loops={loops} now={now} />
      </StatsSection>

      <PracticeTempoList sessions={sessions} practices={names} now={now} />
      <div className={pairClass}>
        <StatsSection
          id="heatmap-heading"
          title="Practice days"
          aside={heatmapSpanLabel(heatmapWeeks.length)}
        >
          <PracticeHeatmap weeks={heatmapWeeks} now={now} />
        </StatsSection>
        {/* Not on day one, when every record would be that day's one session (17 QA issue 7). */}
        {hasRecords(sessions) && (
          <StatsSection id="records-heading" title="Records" aside={ALL_TIME}>
            <RecordsList sessions={sessions} loops={loops} now={now} weekStartsOn={weekStartsOn} />
          </StatsSection>
        )}
      </div>

      <StatsSection id="badges-heading" title="Badges" aside={ALL_TIME}>
        <BadgeSection badges={badgeProgress({ sessions, loops, weekStartsOn })} />
      </StatsSection>
    </>
  );
}
