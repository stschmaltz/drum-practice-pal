import { useEffect, useState, type DragEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ErrorAlert } from '@/components/ErrorAlert';
import { OfflineNote } from '@/components/OfflineNote';
import { Icon } from '@/components/icons';
import {
  buttonClass,
  ghostButtonAtEdgeClass,
  focusRing,
  linkClass,
  primaryButtonClass,
  primaryLabelOffClass,
} from '@/components/styles';
import { useOnline } from '@/lib/network';
import { songPath } from '@/lib/routes';
import { GUITAR_PRO_EXTENSIONS } from './songFile';
import { NO_DRUM_TRACK_NOTE } from './songMetadata';
import type { UploadStep } from './songsApi';
import { UPLOAD_PICKER_ATTRIBUTES, UPLOAD_SECTION_ATTRIBUTES } from './uploadPicker';
import {
  NOT_TRIED_BECAUSE,
  runAnnouncement,
  type FileState,
  type PickedFile,
  type RunFile,
} from './uploadRun';
import { UploadRunReport } from './UploadRunReport';
import { STEP_LABELS } from './uploadSteps';
import { useFocusKeptInRun } from './useFocusKeptInRun';
import { useUploadRun } from './useUploadRun';

/**
 * Picker and drop zone for Guitar Pro files, one or many: several go up one
 * after another (uploadRun.ts). The picker has no `accept` filter: iOS greys
 * out extensions it has no type for, such as .gp, so each file's content is
 * checked instead (songFile.ts). Leaving the page doesn't cancel: the upload
 * carries on, the songs show up in the list, and how it is going, or went, is
 * here on the way back.
 * More can be picked or dropped while some go up: they join the end.
 * Offline the picker is off, and a drop is only listed as not uploaded: an
 * upload can't wait for the connection (the duplicate check needs the server).
 *
 * `compact` unless the library is known to be empty (12 UX pass; while the
 * songs load too, 20 batch 8): the big drop box gives way to an "Upload"
 * button, and a file can be dropped anywhere over the library (`children`:
 * the list, or what stands for it while it loads), which outlines itself
 * while a file is dragged over it. The upload is the same either way.
 */
export function UploadPanel({
  compact = false,
  children,
}: {
  compact?: boolean;
  /** What the panel wraps: in compact mode the whole of it takes a dropped file. */
  children?: ReactNode;
}) {
  const { run, add, cancel, retry, dismiss } = useUploadRun();
  const { root, ...focusWatch } = useFocusKeptInRun(run);
  const online = useOnline();
  /** How many files are being dragged over the zone. */
  const [dragging, setDragging] = useState(0);
  useIgnoreStrayFileDrops();

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(0);
    add(droppedFiles(event));
  };

  const onDragOver = (event: DragEvent) => {
    // Without preventDefault the browser opens the dropped file instead.
    event.preventDefault();
    // Only for files: a song card's link or selected text dragged across the list is no upload.
    if (online && carriesFiles(event)) setDragging(draggedCount(event));
  };

  // One file has its own lines, as it always had; several share a report.
  const single = run?.files.length === 1 ? run.files[0] : undefined;
  const dropHandlers = {
    onDragOver,
    onDragLeave: (event: DragEvent<HTMLElement>) => {
      // Moving over the button or text inside the zone also fires dragleave.
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(0);
    },
    onDrop,
  };
  // In the same place of either layout, so it stays one input as the first song of a run
  // changes the layout: replaced under an open file dialog, it would never say what was picked.
  const picker = <FilePicker compact={compact} disabled={!online} onPick={add} />;

  return (
    <div
      className="relative flex flex-col gap-6"
      {...(compact && { 'data-testid': 'drop-zone', ...dropHandlers })}
    >
      <section
        aria-labelledby="upload-heading"
        {...UPLOAD_SECTION_ATTRIBUTES}
        className={`flex flex-col gap-3 rounded-card ${focusRing}`}
      >
        <h2 id="upload-heading" className="sr-only">
          Add a song
        </h2>
        {compact ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {picker}
            <p className="text-sm text-ink-muted">or drop Guitar Pro files anywhere here.</p>
          </div>
        ) : (
          <div
            data-testid="drop-zone"
            {...dropHandlers}
            className={`flex flex-col items-start gap-3 rounded-card border-2 border-dashed p-5 transition-colors duration-150 sm:flex-row sm:items-center ${
              dragging > 0 ? 'border-brand bg-brand-soft' : 'border-line-strong bg-surface'
            }`}
          >
            {picker}
            <p className="text-sm text-ink-muted">
              or drop one here. Several at once is fine: {GUITAR_PRO_EXTENSIONS.join(', ')} files,
              such as Songsterr's Guitar Pro export.
            </p>
          </div>
        )}

        {!online && (
          <OfflineNote>You're offline. Songs can be uploaded once you're back online.</OfflineNote>
        )}
        <div ref={root} {...focusWatch} className="contents">
          <div aria-live="polite" className="flex flex-col gap-2">
            {single && <SingleUpload file={single} onCancel={cancel} />}
          </div>
          {run && !single && (
            <UploadRunReport
              run={run}
              online={online}
              onCancel={cancel}
              onRetry={retry}
              onDismiss={dismiss}
            />
          )}
        </div>
        {/* Mounted, empty, from the start: only a change of its words is read. */}
        <p role="status" className="sr-only" data-testid="upload-announcement">
          {runAnnouncement(run)}
        </p>
      </section>
      {children}
      {compact && dragging > 0 && (
        // Over the whole library while a file is dragged across it; never in the drop's way.
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-2 flex items-start justify-center rounded-card border-2 border-dashed border-brand bg-canvas/85 pt-24 text-lg font-semibold text-ink"
        >
          <span className="flex items-center gap-2">
            <Icon name="upload" />
            {dragging > 1 ? 'Drop the files to upload them' : 'Drop the file to upload it'}
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * The file picker: a label styled as the primary button over a visually
 * hidden file input (the label shows the input's focus ring). Its name is
 * "Upload a Guitar Pro file" either way; compact, it reads "Upload".
 */
function FilePicker({
  compact,
  disabled,
  onPick,
}: {
  compact: boolean;
  disabled: boolean;
  onPick: (picked: PickedFile[]) => void;
}) {
  return (
    <label
      // Compact once there are songs (Unit 16): a quiet action, the songs being what the page is for.
      className={`${compact ? `${ghostButtonAtEdgeClass} has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50` : `${primaryButtonClass} ${primaryLabelOffClass}`} shrink-0 cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus`}
    >
      <Icon name="upload" />
      {compact ? (
        <>
          Upload<span className="sr-only"> a Guitar Pro file</span>
        </>
      ) : (
        'Upload a Guitar Pro file'
      )}
      <input
        type="file"
        multiple
        {...UPLOAD_PICKER_ATTRIBUTES}
        className="sr-only"
        disabled={disabled}
        onChange={(event) => {
          // Taken out first: clearing the input empties its list of files.
          const files = Array.from(event.target.files ?? []);
          // Cleared so picking the same files again still fires a change.
          event.target.value = '';
          onPick(files.map((file) => ({ file, folder: false })));
        }}
      />
    </label>
  );
}

/** Whether a drag holds files. The files themselves can only be read on the drop. */
function carriesFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files');
}

/** How many files a drag holds, where the browser says before the drop; otherwise one. */
function draggedCount(event: DragEvent): number {
  const items = Array.from(event.dataTransfer.items ?? []);
  return Math.max(items.filter((item) => item.kind === 'file').length, 1);
}

/**
 * The files of a drop, a folder among them marked as one: it comes as a file
 * whose bytes can't be read. By name, which nothing else in the same drop has:
 * what is dragged together lies together.
 */
function droppedFiles(event: DragEvent): PickedFile[] {
  const folders = new Set(
    Array.from(event.dataTransfer.items ?? []).flatMap((item) => {
      const entry = item.webkitGetAsEntry?.();
      return entry?.isDirectory ? [entry.name] : [];
    }),
  );
  return Array.from(event.dataTransfer.files).map((file) => ({
    file,
    folder: folders.has(file.name),
  }));
}

/**
 * A file dropped just outside the zone would otherwise replace the app with
 * the browser's view of that file.
 */
function useIgnoreStrayFileDrops() {
  useEffect(() => {
    const ignore = (event: Event) => event.preventDefault();
    window.addEventListener('dragover', ignore);
    window.addEventListener('drop', ignore);
    return () => {
      window.removeEventListener('dragover', ignore);
      window.removeEventListener('drop', ignore);
    };
  }, []);
}

/** One file picked or dropped by itself: its step, then how it ended. */
function SingleUpload({ file, onCancel }: { file: RunFile; onCancel: () => void }) {
  const { name } = file.file;
  const { state } = file;
  switch (state.kind) {
    case 'queued':
    case 'uploading':
      return (
        <UploadProgress
          step={state.kind === 'uploading' ? state.step : 'reading'}
          fileName={name}
          onCancel={onCancel}
        />
      );
    case 'added':
    case 'duplicate':
      return <UploadOutcome outcome={state} />;
    case 'cancelled':
      return (
        <p role="status" className="text-ink-soft">
          Upload cancelled. Nothing was saved.
        </p>
      );
    case 'failed':
      return (
        <ErrorAlert>
          Couldn't {state.why === 'file' ? 'add' : 'upload'} {name}. {state.copy}
        </ErrorAlert>
      );
    case 'notTried':
      return (
        <ErrorAlert>
          Couldn't upload {name}: {NOT_TRIED_BECAUSE[state.reason]}
        </ErrorAlert>
      );
  }
}

function UploadProgress({
  step,
  fileName,
  onCancel,
}: {
  step: UploadStep;
  fileName: string;
  onCancel: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p role="status" className="text-ink-soft">
        {STEP_LABELS[step]} {fileName}…
      </p>
      {/* The insert can't be cancelled safely, so the button goes once it starts. */}
      {step !== 'saving' && (
        <button type="button" className={buttonClass} onClick={onCancel} data-run-focus="single">
          Cancel
        </button>
      )}
    </div>
  );
}

function UploadOutcome({
  outcome,
}: {
  outcome: Extract<FileState, { kind: 'added' | 'duplicate' }>;
}) {
  const { song } = outcome;
  if (outcome.kind === 'duplicate') {
    return (
      <div role="status" className="flex flex-col items-start gap-1">
        <p className="text-warning">
          You've already uploaded this file as “{song.title}”. Nothing new was added.
        </p>
        <Link to={songPath(song.id)} className={linkClass}>
          Open “{song.title}”
        </Link>
      </div>
    );
  }
  return (
    <div role="status" className="flex flex-col items-start gap-1">
      <p className="text-ink">Added “{song.title}”.</p>
      {song.drum_track_index === null && <p className="text-warning">{NO_DRUM_TRACK_NOTE}</p>}
      <Link to={songPath(song.id)} className={linkClass}>
        Open “{song.title}”
      </Link>
    </div>
  );
}
