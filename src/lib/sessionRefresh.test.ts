import {
  AuthApiError,
  AuthRetryableFetchError,
  AuthSessionMissingError,
  AuthUnknownError,
} from '@supabase/supabase-js';
import { sessionIsOver } from './sessionRefresh';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);

const answered = (status: number, code?: string) =>
  new AuthApiError('raw server text', status, code);

// Checklist, "what counts as a refusal": the answers that mean "over" are listed, and
// every other one, known or not, leaves the user signed in.
describe('sessionIsOver', () => {
  it.each([
    // What GoTrue answers a refresh token it doesn't know, has revoked or has seen used.
    ['400, the refresh token is not known', answered(400, 'refresh_token_not_found')],
    ['400, the refresh token was already used', answered(400, 'refresh_token_already_used')],
    ['400, with no code', answered(400)],
    ['401', answered(401, 'bad_jwt')],
    ['403, the user is banned', answered(403, 'user_banned')],
    ['no session left to refresh', new AuthSessionMissingError()],
  ])('is over for %s', (_case, error) => {
    expect(sessionIsOver(error)).toBe(true);
  });

  it.each([
    // Copilot review on #43: the request timed out; the session was never looked at.
    ['408, the request timed out', answered(408, 'request_timeout')],
    ['409, refreshes of this session collided', answered(409, 'conflict')],
    ['425, too early', answered(425)],
    ['429, a rate limit', answered(429, 'over_request_rate_limit')],
    ['404, not an answer about a session', answered(404)],
    ['422', answered(422)],
    ['a 4xx nobody has listed', answered(418)],
    ['500, which auth-js gives an answer with no status', answered(500)],
    ['505, a 5xx auth-js does not count as a dropped connection', answered(505)],
    ['a page that is not JSON', new AuthUnknownError('Unexpected token <', new Error('x'))],
    ['a dropped connection', new AuthRetryableFetchError('Failed to fetch', 0)],
    ['a throw that is no answer', new Error('lock timed out')],
    ['nothing', undefined],
  ])('is not over for %s', (_case, error) => {
    expect(sessionIsOver(error)).toBe(false);
  });
});
