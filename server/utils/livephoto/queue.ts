import { updateJob } from './store'

/** 全局并发上限（docker-compose 里用 RENDER_MAX_CONCURRENCY 控制，默认 3） */
const MAX_CONCURRENCY = Math.max(1, Number(process.env.RENDER_MAX_CONCURRENCY || 3))

export interface QueueContext {
  setProgress: (progress: number, status?: 'encoding' | 'packing') => void
}

interface Task {
  id: string
  run: (ctx: QueueContext) => Promise<void>
}

const pending: Task[] = []
let active = 0
const running = new Set<string>()

function drain(): void {
  while (active < MAX_CONCURRENCY && pending.length) {
    const task = pending.shift()!
    active++
    running.add(task.id)
    void (async () => {
      const ctx: QueueContext = {
        setProgress: (progress, status) => {
          updateJob(task.id, { progress: Math.max(0, Math.min(99, Math.round(progress))), ...(status ? { status } : {}) })
        }
      }
      try {
        await task.run(ctx)
        updateJob(task.id, { status: 'done', progress: 100 })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        updateJob(task.id, { status: 'failed', error: message })
      } finally {
        active--
        running.delete(task.id)
        drain()
      }
    })()
  }
}

/** 入队；返回当前排在第几位（1 = 直接开始或正在跑） */
export function enqueueLivePhoto(id: string, run: (ctx: QueueContext) => Promise<void>): number {
  const position = pending.length + active + 1
  pending.push({ id, run })
  updateJob(id, { status: 'queued', progress: 0 })
  drain()
  return Math.min(position, MAX_CONCURRENCY + pending.length)
}

export function queueSnapshot(): { active: number; pending: number; max: number } {
  return { active, pending: pending.length, max: MAX_CONCURRENCY }
}
