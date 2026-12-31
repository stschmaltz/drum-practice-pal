import { Link, useParams, useSearchParams } from 'react-router';
import { Icon } from '@/components/icons';
import { PageHeader } from '@/components/PageHeader';
import { LoadingLine } from '@/components/StatusMessages';
import { linkClass, quietButtonClass, warningNoteClass } from '@/components/styles';
import { useOpeningOptions } from '@/features/freePractice/useOpeningOptions';
import { BackLink } from '@/features/song/SongGate';
import { DRILL_GROUP_PARAM, drillGroupPath, drillPath, DRILLS_PATH } from '@/lib/routes';
import { drillOf, drillsInGroup } from './catalogue';
import type { Drill } from './drill';
import { drillGroupFrom, neighboursOf } from './drillList';
import { DrillPanel } from './DrillPanel';
import { drillScoreBytes } from './drillScores';

/**
 * /practice/drills/:drillKey, one drill (Unit 26). Lazy-loaded with the
 * player. The way back and the way to the next drill of the group stay on the
 * page from drill to drill, so the button just pressed is still there, with
 * focus on it; the drill itself is keyed by its key, so each has a player of
 * its own and leaving one ends its session.
 */
export function DrillPage() {
  const { drillKey = '' } = useParams();
  const [params] = useSearchParams();
  // The filter the list was showing, for the way back to it.
  const group = drillGroupFrom(params.get(DRILL_GROUP_PARAM));
  const settings = useOpeningOptions();
  const drill = drillOf(drillKey);
  const fileBytes = drill && drillScoreBytes(drill.key);

  if (!drill || !fileBytes) {
    return (
      <div className="flex flex-col gap-3">
        <PageHeader title="Drill not found">
          There is no drill at this address. It may be one the app no longer has.
        </PageHeader>
        <Link to={DRILLS_PATH} className={`${linkClass} self-start`}>
          Go to Drills
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-4">
        <BackLink to={drillGroupPath(group)}>Drills</BackLink>
        <Neighbours drill={drill} group={group} />
      </div>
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
 * The drills either side in the group, round from the last to the first. The
 * address is replaced, so the browser's Back still goes to the list.
 */
function Neighbours({ drill, group }: { drill: Drill; group: string | null }) {
  const drills = drillsInGroup(drill.group);
  const { previous, next, position } = neighboursOf(drills, drill.key);
  if (!previous || !next) return null;
  return (
    <nav aria-label="Drills in this group" className="flex items-center gap-1">
      <Link
        to={drillPath(previous.key, group)}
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
        to={drillPath(next.key, group)}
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
