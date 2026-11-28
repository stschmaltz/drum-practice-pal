import { useState, type ReactNode, type Ref } from 'react';
import { OfflineNote } from '@/components/OfflineNote';
import { LoadingLine } from '@/components/StatusMessages';
import { lockableLinkClass } from '@/components/styles';
import { isOnline, useOnline } from '@/lib/network';
import { LinkOut } from './LinkOut';
import { refuseUnlessCanOpen, showsVideoFrame } from './recordingGate';
import type { RecordingPlayer } from './recordingPlayer';
import { RECORDING_NOTE, SONG_LINK_KIND_LABELS, type VideoSource } from './songLinks';
import { useRecordingStatus } from './useRecordingPlayer';

/** The frame's permissions: what YouTube's player uses, and no more (no autoplay, no clipboard). */
const FRAME_ALLOW = 'accelerometer; encrypted-media; picture-in-picture; fullscreen';

/**
 * The box round the player, its border outside the frame. On a phone as wide
 * as the page, up to the width whose 16:9 frame is a third of the window's
 * height; a fixed width from 1024 px, and beside its note in a short window.
 * The 2 px are the border's, so the frame inside keeps the width meant for it.
 */
const frameBoxClass =
  'mx-auto w-full max-w-[calc(max(33dvh,200px)*16/9+2px)] shrink-0 overflow-hidden rounded-card border border-line bg-surface lg:mx-0 lg:w-[358px] lg:max-w-none sideways:mx-0';

/**
 * The player itself: 16:9 where the width allows, and never under 200 px
 * either way, which YouTube's terms ask of an embedded player. The minimum is
 * on the frame element, so on a phone narrower than 356 px the box is taller
 * than 16:9 rather than the player too small (14 QA issue 1).
 */
const frameShapeClass = 'block aspect-video min-h-[200px] w-full min-w-[200px]';

/** The way out and the line-up (and from 1024 px the note): under the video, or beside it where there is room. */
const besideVideoClass =
  'flex min-w-0 flex-col items-center lg:items-start sideways:flex-1 sideways:items-start';

/**
 * A song's recording on its play screen: YouTube's own player in a frame,
 * with YouTube's controls (play, seek, speed), and "Open in YouTube" always
 * beside it, since a video that refuses to be embedded only says so inside
 * the frame, where the app can't see it. Nothing of YouTube's loads until
 * this is drawn, and no frame is made while offline, when it would hold the
 * browser's error page and the way out would open one. A frame whose video
 * had loaded before the connection went stays (`showsVideoFrame`); the
 * line-up under it says it may run out (in its own fixed room, so nothing on
 * the page moves when the connection goes), and the way out is locked all
 * the same.
 *
 * `video` null: the song's links are still being read for the source the
 * page was opened on.
 *
 * `frameRef` is handed the frame while it is on the page, for the player that
 * reads the video's clock (Unit 19, `useRecordingPlayer`), and `player` is
 * that player, null while there is no frame; `children` is what
 * the page puts with the video's note and way out (the line-up).
 */
export function RecordingBox({
  songTitle,
  video,
  frameRef,
  player = null,
  children,
}: {
  songTitle: string;
  video: VideoSource | null;
  frameRef?: Ref<HTMLIFrameElement>;
  player?: RecordingPlayer | null;
  children?: ReactNode;
}) {
  const online = useOnline();
  const { status } = useRecordingStatus(player);
  // The address of the frame on the page, once its document has arrived.
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const framed =
    video !== null && showsVideoFrame({ online, loaded: loadedUrl === video.embedUrl, status });
  // "Loaded" is said of one frame and goes with it (another video, the frame taken away):
  // the same video chosen again is a new frame, which offline is not made.
  if (loadedUrl !== null && !(framed && loadedUrl === video.embedUrl)) setLoadedUrl(null);
  if (!video) {
    return (
      <>
        <div className={frameBoxClass}>
          <div className={`${frameShapeClass} grid place-items-center`}>
            <LoadingLine small>Loading the recording…</LoadingLine>
          </div>
        </div>
        <div className={besideVideoClass}>{children}</div>
      </>
    );
  }
  const label = SONG_LINK_KIND_LABELS[video.source];
  return (
    <>
      <div className={frameBoxClass}>
        {framed ? (
          <iframe
            // A new frame per video: switching from Original to Drumless must stop the first.
            key={video.embedUrl}
            ref={frameRef}
            data-testid="recording-frame"
            className={frameShapeClass}
            src={video.embedUrl}
            title={`${label} recording of ${songTitle} (YouTube video player)`}
            allow={FRAME_ALLOW}
            allowFullScreen
            // YouTube refuses to play (error 153) when the frame sends no referrer at all.
            referrerPolicy="strict-origin-when-cross-origin"
            // Asked at the event, not of the render: a load heard as the connection goes is
            // as likely the browser's error page.
            onLoad={() => {
              if (isOnline()) setLoadedUrl(video.embedUrl);
            }}
          />
        ) : (
          <div className={`${frameShapeClass} grid place-items-center p-3`}>
            <OfflineNote>You're offline. The video needs a connection.</OfflineNote>
          </div>
        )}
      </div>
      <div className={besideVideoClass}>
        {/* Here from 1024 px; on a narrower window the page draws it under the bar (RecordingBar). */}
        <p className="hidden text-sm text-ink-muted lg:block">{RECORDING_NOTE}</p>
        <LinkOut
          link={video.link}
          className={`${lockableLinkClass} gap-1.5 text-sm`}
          // Locked, not taken away, offline: the note in the box says why, or the line-up's
          // under a video that stayed. The press is asked of the gate too, like every way of
          // opening a recording: it would open an error page.
          off={!online}
          onClick={refuseUnlessCanOpen}
        >
          Open in YouTube
        </LinkOut>
        {children}
      </div>
    </>
  );
}
