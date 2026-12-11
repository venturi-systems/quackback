/**
 * Helpers for the board-access-matrix e2e suite.
 *
 * - `loginViaMagicLink` establishes a session for ANY email on a context
 *   (Better-auth's magic-link verify auto-creates the user if new), mirroring
 *   the admin global-setup flow. Lets a single public project drive multiple
 *   real identities (admin / authenticated user / segment member).
 * - `setupAccessFixtures` / `setWorkspaceAnon` / `setPortalAuthMethods` drive
 *   deterministic DB setup via CLI scripts (same pattern as db-helpers.ts).
 * - `flushMagicLinkRateLimit` clears the per-email rate-limit keys in Redis so
 *   repeated e2e runs don't hit the sign-in rate limiter.
 *
 * Every helper here shells out to a script under `../scripts`, and each script
 * that has to invalidate a Redis-cached read does it itself, through the
 * application's own client (`@/lib/server/redis`, pointed at REDIS_URL). None
 * of this reaches for `docker exec` against a named container: the compose
 * stack's `quackback-dragonfly` exists on a developer's machine and nowhere
 * else, and the CI lane runs Redis as a service container with no docker CLI
 * available to the job at all. REDIS_URL is the one address both environments
 * agree on.
 */
import { execFileSync } from 'child_process'
import { dirname, resolve } from 'path'
import { fileURLToPath } from 'url'
import { expect, type BrowserContext } from '@playwright/test'
import {
  getMagicLinkToken,
  ensureTestUserHasRole,
  E2E_SCRIPT_TIMEOUT_MS,
  E2E_SCRIPT_KILL_SIGNAL,
} from './db-helpers'

const __dirname = dirname(fileURLToPath(import.meta.url))

function runScript(scriptRelPath: string, args: string[], env?: Record<string, string>): string {
  const scriptPath = resolve(__dirname, scriptRelPath)
  // execFileSync (no shell) so test args can't be interpreted as shell syntax.
  return execFileSync('dotenv', ['-e', '../../.env', '--', 'bun', scriptPath, ...args], {
    encoding: 'utf-8',
    cwd: resolve(__dirname, '../..'), // apps/web
    // Extra variables are added to this worker's environment, not substituted for it.
    env: env ? { ...process.env, ...env } : undefined,
    // `seedIdentityProvider` reaches here from a serial-mode `beforeAll`, which
    // Playwright re-runs on every retry. This is the exact call that wedged
    // shard 6 of main run 34102576840 for 87.5 minutes on its third attempt.
    timeout: E2E_SCRIPT_TIMEOUT_MS,
    killSignal: E2E_SCRIPT_KILL_SIGNAL,
  }).trim()
}

export interface BoardFixture {
  slug: string
  postId: string
}

export interface CommentDisplayFixture extends BoardFixture {
  authorName: string
  comments: Array<{ id: string; content: string; createdAt: string }>
}

/** Two owned, visible root comments; the script proves CI isolation before connecting. */
export function setupPublicCommentFixtures(memberEmail: string): CommentDisplayFixture {
  return JSON.parse(
    runScript('../scripts/setup-comment-fixtures.ts', [memberEmail])
  ) as CommentDisplayFixture
}

export interface AccessFixtures {
  segmentId: string
  memberPrincipalId: string
  boards: {
    public: BoardFixture
    allanon: BoardFixture
    segview: BoardFixture
    mixedseg: BoardFixture
    private: BoardFixture
    mod: BoardFixture
  }
}

/**
 * Provision the e2e-* boards + segment and add `memberEmail` to the segment.
 * The member must already exist (sign them in once before calling this).
 */
export function setupAccessFixtures(memberEmail: string): AccessFixtures {
  return JSON.parse(
    runScript('../scripts/setup-access-fixtures.ts', [memberEmail])
  ) as AccessFixtures
}

/** Flip the workspace `features.allowAnonymous` master switch. */
export function setWorkspaceAnon(enabled: boolean): void {
  runScript('../scripts/set-workspace-anon.ts', [String(enabled)])
}

/**
 * Enable the help center with the widget held disabled (the db:seed default)
 * for a suite, or restore their exact prior settings.
 */
export function setHelpCenterEnabled(action: 'enable' | 'restore'): void {
  runScript('../scripts/set-help-center-enabled.ts', [action])
}

/**
 * Create the `e2e-hc-*` help-center categories and articles, or remove exactly
 * those rows. `db:seed` creates no help-center content.
 */
export function setHelpCenterContent(action: 'create' | 'remove'): void {
  runScript('../scripts/set-help-center-content.ts', [action])
}

/**
 * Flip sign-in methods and drop the tenant-settings cache (the script does
 * both). All actions write `settings.auth_config.oauth`, the one map the
 * request-time gate (`isAuthMethodAllowed`) and the sign-in dialog both read.
 *
 * `disable` is used by tests that need the team break-glass form to be the only
 * way in; always pair it with `setPortalAuthMethods('restore')` in a `finally`
 * block so subsequent tests/dev are not left with a broken portal.
 *
 * `enable-magic-link-temporarily` also snapshots the original settings; pair it
 * with `restore` after creating a temporary session. Permanent setup uses
 * `enableMagicLinkSignIn` instead.
 *
 * `restore` puts back the exact snapshot the temporary action took — NOT the shipped
 * defaults. DEFAULT_AUTH_CONFIG.oauth carries no `magicLink` key and
 * `isSignInMethodEnabled` reads a missing key as off, so a reset-to-defaults
 * would silently switch magic link back off and break every later
 * `loginViaMagicLink`. `restore` with no snapshot is a no-op, which also makes
 * it safe to call defensively at the start of a suite to clear a snapshot a
 * crashed run left behind.
 *
 * Workers share the one settings row, so the script records this worker's PID
 * as the owner of a temporary change. While this worker runs, another worker's
 * `restore` leaves the change in place and another worker's temporary action
 * waits for this worker's `restore` (see the script header).
 */
export function setPortalAuthMethods(
  action:
    | 'disable'
    | 'restore'
    | 'enable-magic-link'
    | 'enable-magic-link-temporarily'
    | 'enable-social-only-temporarily'
): void {
  runScript('../scripts/set-portal-auth-methods.ts', [action], {
    E2E_PORTAL_AUTH_OWNER_PID: String(process.pid),
  })
}

/**
 * Turn the magic-link sign-in method ON in `settings.auth_config.oauth` — the
 * map `isAuthMethodAllowed` gates on — and drop the tenant-settings cache.
 *
 * The suite authenticates through magic link, but magicLink is opt-in
 * (`isSignInMethodEnabled` requires a literal `true`), `DEFAULT_AUTH_CONFIG`
 * ships it off, and `bun run db:seed` leaves `settings.auth_config` NULL. So
 * the test infrastructure enables it for itself; the shipped default stays off.
 *
 * Permanent and idempotent — safe on every setup path and on every retry.
 * This action does not create or replace a temporary settings snapshot.
 */
export function enableMagicLinkSignIn(): void {
  setPortalAuthMethods('enable-magic-link')
}

/**
 * Flush the magic-link per-email rate-limit keys from Redis so that repeated
 * e2e runs on the same email addresses don't hit the sign-in limiter. No-op
 * when no keys exist; throws if Redis is unreachable.
 */
export function flushMagicLinkRateLimit(): void {
  runScript('../scripts/flush-signin-rate-limit.ts', [])
}

/** Built-in social buttons for the guarded CI entry fixture; pair seed with remove. */
export function setEntrySocialProviders(action: 'seed' | 'remove'): void {
  runScript('../scripts/set-entry-social-providers.ts', [action])
}

/** Config for {@link seedIdentityProvider} (mirrors the seed script's input). */
export interface SeedIdpConfig {
  registrationId: string
  label: string
  clientId: string
  discoveryUrl?: string
  enabled?: boolean
  showButton?: boolean
  clientSecret?: string
  domain?: { name: string; verified?: boolean; enforced?: boolean }
}

/**
 * Seed an identity_provider row (+ encrypted credential + optional verified
 * domain). The script busts the tenant-settings + configured-integration-types
 * caches itself, so the running dev server reflects the raw-SQL mutation on its
 * next request. Idempotent on `registrationId`. Pair with
 * {@link removeIdentityProvider} in an `afterAll`/`finally` so the workspace is
 * left clean.
 */
export function seedIdentityProvider(cfg: SeedIdpConfig): void {
  runScript('../scripts/seed-identity-provider.ts', ['seed', JSON.stringify(cfg)])
}

/** Remove a seeded identity provider (cascades its domains, drops its credential). */
export function removeIdentityProvider(registrationId: string): void {
  runScript('../scripts/seed-identity-provider.ts', ['remove', registrationId])
}

/**
 * Set the portal visibility. The script also drops the tenant-settings cache —
 * the portal-access decision is served from it — so the dev server evaluates
 * the new visibility on its next request.
 *
 * Always restore to 'public' in a `finally` block so subsequent tests and dev
 * sessions are not left behind a locked gate.
 */
export function setPortalVisibility(visibility: 'private' | 'authenticated' | 'public'): void {
  runScript('../scripts/set-portal-visibility.ts', [visibility])
}

/**
 * Sign `email` into `context` via the magic-link flow (auto-creates the user if
 * new). After this the context's cookies carry the session. Pass `role:'admin'`
 * to also promote the principal to admin (for team-identity tests).
 */
export async function loginViaMagicLink(
  context: BrowserContext,
  email: string,
  opts: { role?: 'admin' | 'member' | 'user' } = {}
): Promise<void> {
  const send = await context.request.post('/api/auth/sign-in/magic-link', {
    data: { email, callbackURL: '/' },
  })
  expect(send.ok(), `magic-link send for ${email}`).toBeTruthy()

  const token = getMagicLinkToken(email)
  expect(token.length).toBeGreaterThan(8)

  const verify = await context.request.get(
    `/api/auth/magic-link/verify?token=${encodeURIComponent(token)}&callbackURL=${encodeURIComponent('/')}`,
    { maxRedirects: 5 }
  )
  expect(verify.ok(), `magic-link verify for ${email}`).toBeTruthy()

  if (opts.role) ensureTestUserHasRole(email, opts.role)
}
