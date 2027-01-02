import { useRef, type MouseEvent } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { Icon } from '@/components/icons';
import { PageHeader } from '@/components/PageHeader';
import { LoadingLine } from '@/components/StatusMessages';
import { linkClass, quietButtonClass, warningNoteClass } from '@/components/styles';
import { useOpeningOptions } from '@/features/freePractice/useOpeningOptions';
import { SongRoutine } from '@/features/routines/SongRoutine';
import { StepBackLink } from '@/features/routines/StepBackLink';
import { useStepBack } from '@/features/routines/useStepBack';
import { BackLink } from '@/features/song/SongGate';
import {
  cameFromDrills,
  DRILL_GROUP_PARAM,
  DRILL_SEARCH_PARAM,
  drillPath,
  drillsPath,
  DRILLS_PATH,
  type DrillsShown,
} from '@/lib/routes';
import { drillOf, drillsInGroup } from './catalogue';
import type { Drill } from './drill';
import { drillGroupFrom, neighboursOf } from './drillList';
import { DrillPanel } from './DrillPanel';
import { drillScoreBytes } from './drillScores';

/**
 * /practice/drills/:drillKey, one drill (Unit 33). Lazy-loaded with the
 * player. The way back and the way to the next drill of the group stay on the
 * page from drill to drill, so the button just pressed is still there, with
 * focus on it; the drill itself is keyed by its key, so each has a player of
 * its own and leaving one ends its session.
 *
 * On a routine's step (Unit 37c) the step is above it, the way back is the routine's, and
 * the group's drills are left out: two pairs of Previous and Next would be one too many.
 */
export function DrillPage() {
  return (
    <SongRoutine>
      <DrillScreen />
    </SongRoutine>
  );
}

function DrillScreen() {
  const { drillKey = '' } = useParams();
  const [params] = useSearchParams();
  // What the list was showing, for the way back to it.
  const list: DrillsShown = {
    group: drillGroupFrom(params.get(DRILL_GROUP_PARAM)),
    query: params.get(DRILL_SEARCH_PARAM) ?? '',
  };
  const goBackToList = useBackToList();
  const step = useStepBack();
  const settings = useOpeningOptions();
  const drill = drillOf(drillKey);
  const fileBytes = drill && drillScoreBytes(drill.key);

  if (!drill || !fileBytes) {
    return (
      <div className="flex flex-col gap-3">
        {step && <StepBackLink step={step} />}
        <PageHeader title="Drill not found">
          {step
            ? 'The app no longer has this drill. Replace it in the routine, or skip it.'
            : 'There is no drill at this address. It may be one the app no longer has.'}
        </PageHeader>
        {!step && (
          <Link to={DRILLS_PATH} className={`${linkClass} self-start`}>
            Go to Drills
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {step ? (
        <StepBackLink step={step} />
      ) : (
        <div className="flex items-center justify-between gap-4">
          <BackLink to={drillsPath(list)} onClick={goBackToList}>
            Drills
          </BackLink>
          <Neighbours drill={drill} list={list} />
        </div>
      )}
      {settings.waiting ? (
        <>
          <PageHeader title={drill.name} />
          <LoadingLine>Loading the drill…</LoadingLine>
        </>
      ) : (
        <>
          {settings.failed && (
            <p className={warningNoteClass}>
              <Icon name="alert" className="mt-0.5 size-4" />
              Couldn't load your settings, so the metronome is using the defaults.
            </p>
          )}
          <DrillPanel
            key={drill.key}
            drill={drill}
            fileBytes={fileBytes}
            initialOptions={settings.options}
          />
        </>
      )}
    </div>
  );
}

/**
 * The way back to the list as it was left, place and all: the browser's own
 * Back, when the list is what it goes to. Opened any other way (an address, a
 * new tab), or pressed to open elsewhere, the link is a link.
 */
function useBackToList() {
  const navigate = useNavigate();
  const fromList = cameFromDrills(useLocation().state);
  // Back is done a moment after it is asked for, and a second press then would go back twice.
  const going = useRef(false);
  return (event: MouseEvent<HTMLAnchorElement>) => {
    const elsewhere = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    if (!fromList || event.button !== 0 || elsewhere) return;
    event.preventDefault();
    if (going.current) return;
    going.current = true;
    void navigate(-1);
  };
}

/**
 * The drills either side in the group, round from the last to the first. The
 * address is replaced, so the browser's Back still goes to the list.
 */
function Neighbours({ drill, list }: { drill: Drill; list: DrillsShown }) {
  // Kept from drill to drill, since each takes the last one's place in the browser's history.
  const { state } = useLocation() as { state: unknown };
  const drills = drillsInGroup(drill.group);
  const { previous, next, position } = neighboursOf(drills, drill.key);
  if (!previous || !next) return null;
  return (
    <nav aria-label="Drills in this group" className="flex items-center gap-1">
      <Link
        to={drillPath(previous.key, list)}
        state={state}
        replace
        className={`${quietButtonClass} min-w-touch`}
        aria-label={`Previous drill: ${previous.name}`}
        title={previous.name}
      >
        <Icon name="previous" />
      </Link>
      <span className="text-sm whitespace-nowrap text-ink-muted tabular-nums">
        {position} of {drills.length}
      </span>
      <Link
        to={drillPath(next.key, list)}
        state={state}
        replace
        className={`${quietButtonClass} min-w-touch`}
        aria-label={`Next drill: ${next.name}`}
        title={next.name}
      >
        <Icon name="next" />
      </Link>
    </nav>
  );
}
