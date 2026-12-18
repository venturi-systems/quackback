import IORedis from 'ioredis'
import { config } from '@/lib/server/config'
import { logger } from '@/lib/server/logger'

const log = logger.child({ component: 'queue-redis' })

/**
 * Single shared IORedis connection for every BullMQ Queue + Worker in the
 * process. BullMQ duplicates this client internally for blocking commands,
 * but the base TCP socket is shared — so we get one connection per process
 * instead of one per queue/worker (we run 5+ queues, the difference matters
 * on small Redis plans).
 *
 * `maxRetriesPerRequest: null` is required by BullMQ workers per its docs;
 * queues are happy with the same setting.
 */
let _shared: IORedis | null = null

/**
 * Work to redo whenever the shared connection comes back after a drop.
 *
 * Production starts Dragonfly with no saved file (docker-compose.prod.yml), so
 * a Dragonfly restart comes back empty. The app process keeps running and
 * reconnects, but every BullMQ repeatable schedule it added at startup is
 * gone. Modules that add repeatable jobs register a hook here to add them
 * again on reconnect. Each hook must be safe to run more than once, because a
 * reconnect also happens after a network blip that lost nothing.
 */
type ReconnectHook = () => Promise<unknown> | unknown

const _reconnectHooks = new Map<string, ReconnectHook>()
let _hasBeenReady = false

export function onQueueRedisReconnect(name: string, hook: ReconnectHook): void {
  _reconnectHooks.set(name, hook)
}

/** Run every reconnect hook once. Exported for tests. */
export async function runQueueRedisReconnectHooks(): Promise<void> {
  await Promise.all(
    [..._reconnectHooks].map(async ([name, hook]) => {
      try {
        await hook()
      } catch (err) {
        log.error({ err, hook: name }, 'queue redis reconnect hook failed')
      }
    })
  )
}

export function getQueueRedis(): IORedis {
  if (!_shared) {
    const client = new IORedis(config.redisUrl, {
      maxRetriesPerRequest: null,
      connectTimeout: 5_000,
    })
    client.on('ready', () => {
      // The first ready is the initial connect; startup adds the schedules.
      if (!_hasBeenReady) {
        _hasBeenReady = true
        return
      }
      log.info({ hooks: _reconnectHooks.size }, 'queue redis reconnected, adding schedules again')
      void runQueueRedisReconnectHooks()
    })
    _shared = client
  }
  return _shared
}

/**
 * Convenience for `new Queue(name, getQueueConnection())` /
 * `new Worker(name, fn, getQueueConnection())`. Returns the shared
 * IORedis instance wrapped in BullMQ's connection option shape.
 */
export function getQueueConnection(): { connection: IORedis } {
  return { connection: getQueueRedis() }
}

/**
 * Close the shared Redis connection. Call from graceful shutdown after
 * all queues + workers have closed.
 */
export async function closeQueueRedis(): Promise<void> {
  _reconnectHooks.clear()
  _hasBeenReady = false
  if (!_shared) return
  const client = _shared
  _shared = null
  await client.quit().catch(() => {
    // .quit() can race with in-flight commands; force-disconnect on error.
    client.disconnect()
  })
}

/** Default timeout (ms) for Redis connection readiness checks. */
export const REDIS_READY_TIMEOUT_MS = 5_000
