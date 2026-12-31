import { useId, useState } from 'react';
import { Link } from 'react-router';
import { ExpandButton } from '@/components/ExpandButton';
import { ProgressBar } from '@/components/ProgressMarks';
import {
  buttonClass,
  cardClass,
  focusRing,
  ghostButtonAtEdgeClass,
  ghostButtonClass,
  linkClass,
} from '@/components/styles';
import { songPath } from '@/lib/routes';
import { STEP_LABELS } from './uploadSteps';
import {
  canCancel,
  drumlessNote,
  isRunning,
  leftOutText,
  notAdded,
  progressOf,
  retryCount,
  summaryText,
  uploadsLeftOut,
  whyNotAdded,
  type RunFile,
  type UploadRun,
} from './uploadRun';

/** Files listed before "Show all". */
const LISTED = 5;

/**
 * A run of several files: where it has got to, then one report in its place.
 * Neither is a live region: names and steps go by several times a second, and
 * UploadPanel says the start, every tenth file and the ending on its own.
 * Its `data-run-focus` controls are where useFocusKeptInRun.ts hands focus.
 */
export function UploadRunReport({
  run,
  online,
  onCancel,
  onRetry,
  onDismiss,
}: {
  run: UploadRun;
  online: boolean;
  onCancel: () => void;
  onRetry: () => void;
  onDismiss: () => void;
}) {
  if (isRunning(run)) return <RunProgressCard run={run} onCancel={onCancel} />;
  return (
    <RunOutcomeCard
      // Another go's report opens folded.
      key={run.go}
      run={run}
      online={online}
      onRetry={onRetry}
      onDismiss={onDismiss}
    />
  );
}

/** One line each, whatever the file's name, so the songs under it don't move as the files go by. */
function RunProgressCard({ run, onCancel }: { run: UploadRun; onCancel: () => void }) {
  const { position, total, done, fileName, step } = progressOf(run);
  const stopping = run.stopped !== null;
  const leftOut = uploadsLeftOut(run);
  const current = `${STEP_LABELS[step]} ${fileName}…`;
  return (
    <div data-testid="upload-progress" className={`${cardClass} flex flex-col gap-2 p-4`}>
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold text-ink tabular-nums">
          Uploading {position} of {total}
        </p>
        {/* Locked, not gone, while there is nothing left to cancel: it may have focus. */}
        <button
          type="button"
          className={buttonClass}
          aria-disabled={!canCancel(run) || undefined}
          onClick={onCancel}
          data-run-focus="progress"
        >
          {stopping ? 'Stopping…' : 'Cancel'}
        </button>
      </div>
      <p className="truncate text-sm text-ink-soft" title={fileName}>
        {current}
      </p>
      <ProgressBar fraction={done / total} />
      <p className="text-sm text-ink-muted">
        {leftOut > 0
          ? leftOutText(leftOut)
          : 'You can use the rest of the app meanwhile. Closing it stops the upload.'}
      </p>
    </div>
  );
}

function RunOutcomeCard({
  run,
  online,
  onRetry,
  onDismiss,
}: {
  run: UploadRun;
  online: boolean;
  onRetry: () => void;
  onDismiss: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const headingId = useId();
  const listId = useId();
  const left = notAdded(run);
  const shown = expanded ? left : left.slice(0, LISTED);
  const again = retryCount(run);
  const drumless = drumlessNote(run);
  return (
    <div
      role="group"
      aria-labelledby={headingId}
      tabIndex={-1}
      data-run-focus="report"
      data-testid="upload-report"
      className={`${cardClass} ${focusRing} flex flex-col gap-3 p-4`}
    >
      <p id={headingId} className="font-semibold text-ink">
        {summaryText(run)}
      </p>
      {drumless && <p className="text-sm wrap-anywhere text-warning">{drumless}</p>}
      {left.length > 0 && (
        <ul id={listId} aria-label="Files not added" className="flex flex-col gap-2">
          {shown.map((file) => (
            <NotAddedFile key={file.id} file={file} />
          ))}
        </ul>
      )}
      {left.length > LISTED && (
        <ExpandButton
          expanded={expanded}
          controls={listId}
          onToggle={() => setExpanded((open) => !open)}
        >
          {expanded ? 'Show fewer files' : `Show all ${left.length} files`}
        </ExpandButton>
      )}
      <div className="flex flex-wrap gap-2">
        {again > 0 && (
          <button type="button" className={buttonClass} disabled={!online} onClick={onRetry}>
            Try again ({again === 1 ? '1 file' : `${again} files`})
          </button>
        )}
        <button
          type="button"
          // Alone in its row it starts it, so its words line up with the report's.
          className={again > 0 ? ghostButtonClass : ghostButtonAtEdgeClass}
          onClick={onDismiss}
        >
          Dismiss<span className="sr-only"> the upload report</span>
        </button>
      </div>
    </div>
  );
}

function NotAddedFile({ file }: { file: RunFile }) {
  const { state } = file;
  return (
    <li className="flex flex-col text-sm">
      <span className="font-medium wrap-anywhere text-ink">{file.file.name}</span>
      <span
        className={`wrap-anywhere ${state.kind === 'failed' ? 'text-danger' : 'text-ink-muted'}`}
      >
        {whyNotAdded(file)}
      </span>
      {state.kind === 'duplicate' && (
        <Link to={songPath(state.song.id)} className={`${linkClass} self-start wrap-anywhere`}>
          Open “{state.song.title}”
        </Link>
      )}
    </li>
  );
}
