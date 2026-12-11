import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const dependencies = vi.hoisted(() => ({
  connect: vi.fn(() => {
    throw new Error('Database construction must not occur after guard refusal')
  }),
  guard: vi.fn(() => {
    throw new Error('Fixture ownership refused')
  }),
}))
vi.mock('../apps/web/node_modules/postgres/src/index.js', () => ({
  default: dependencies.connect,
}))
vi.mock('../apps/web/e2e/utils/design-fixture-guard', () => ({
  assertDesignFixtureEnvironmentSync: dependencies.guard,
  assertDesignFixtureEnvironment: dependencies.guard,
}))

const originalArgv = process.argv
const originalExitCode = process.exitCode

beforeEach(() => {
  vi.clearAllMocks()
  vi.resetModules()
  vi.stubEnv('DATABASE_URL', 'postgresql://postgres:password@localhost:5432/quackback_test')
  process.argv = [originalArgv[0], 'fixture-entry', 'avery.stone@acme.example']
  process.exitCode = 0
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  process.argv = originalArgv
  process.exitCode = originalExitCode
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('REQ-08 / REQ-21 fixture entry isolation', () => {
  it('refuses direct access-fixture entry before constructing a database client', async () => {
    await expect(import('../apps/web/e2e/scripts/setup-access-fixtures')).rejects.toThrow(
      'Fixture ownership refused'
    )
    expect(dependencies.guard).toHaveBeenCalledOnce()
    expect(dependencies.connect).not.toHaveBeenCalled()
  })

  it('refuses direct comment-fixture entry before constructing a database client', async () => {
    await import('../apps/web/e2e/scripts/setup-comment-fixtures')
    expect(process.exitCode).toBe(1)
    expect(dependencies.guard).toHaveBeenCalledOnce()
    expect(dependencies.connect).not.toHaveBeenCalled()
    expect(console.error).toHaveBeenCalledWith('Isolated comment display fixture failed')
  })
})
