/** A drill named by the key on a session (Unit 33). */
import { drillOf } from './catalogue';

/** A session's key outlives the catalogue: a drill can be taken out, and an older build meets a newer one's. */
export const GONE_DRILL_NAME = 'A drill no longer in the app';

export const drillName = (key: string) => drillOf(key)?.name ?? GONE_DRILL_NAME;
