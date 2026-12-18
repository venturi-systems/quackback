import { EventEmitter } from 'node:events'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const clients: FakeRedis[] = []

class FakeRedis extends EventEmitter {
  constructor() {
    super()
    clients.push(this)
  }
  quit = vi.fn(async () => 'OK')
  disconnect = vi.fn()
}

vi.mock('ioredis', () => ({ default: FakeRedis }))
vi.mock('@/lib/server/config', () => ({ config: { redisUrl: 'redis://test:6379' } }))
vi.mock('@/lib/server/logger', () => {
  const child = { info: vi.fn(), error: vi.fn(), debug: vi.fn(), warn: vi.fn() }
  return { logger: { child: () => child } }
})

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('queue redis reconnect hooks', () => {
  beforeEach(async () => {
    const { closeQueueRedis } = await import('../redis-config')
    await closeQueueRedis()
    clients.length = 0
  })

  it('does not run hooks on the first connect', async () => {
    const { getQueueRedis, onQueueRedisReconnect } = await import('../redis-config')
    const hook = vi.fn()
    getQueueRedis()
    onQueueRedisReconnect('schedule', hook)
    clients[0].emit('ready')
    await flush()
    expect(hook).not.toHaveBeenCalled()
  })

  it('runs every hook again after a reconnect', async () => {
    const { getQueueRedis, onQueueRedisReconnect } = await import('../redis-config')
    const first = vi.fn()
    const second = vi.fn(async () => {})
    getQueueRedis()
    onQueueRedisReconnect('first', first)
    onQueueRedisReconnect('second', second)
    clients[0].emit('ready')
    clients[0].emit('ready')
    await flush()
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('keeps one hook per name and keeps going when a hook fails', async () => {
    const { onQueueRedisReconnect, runQueueRedisReconnectHooks } = await import(
      '../redis-config'
    )
    const replaced = vi.fn()
    const current = vi.fn()
    const failing = vi.fn(async () => {
      throw new Error('cache down')
    })
    onQueueRedisReconnect('schedule', replaced)
    onQueueRedisReconnect('schedule', current)
    onQueueRedisReconnect('failing', failing)
    await expect(runQueueRedisReconnectHooks()).resolves.toBeUndefined()
    expect(replaced).not.toHaveBeenCalled()
    expect(current).toHaveBeenCalledTimes(1)
    expect(failing).toHaveBeenCalledTimes(1)
  })

  it('forgets hooks after the connection is closed', async () => {
    const { closeQueueRedis, getQueueRedis, onQueueRedisReconnect } = await import(
      '../redis-config'
    )
    const hook = vi.fn()
    getQueueRedis()
    onQueueRedisReconnect('schedule', hook)
    await closeQueueRedis()
    getQueueRedis()
    clients[1].emit('ready')
    clients[1].emit('ready')
    await flush()
    expect(hook).not.toHaveBeenCalled()
  })
})
