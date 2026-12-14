import "server-only"
import { AsyncLocalStorage } from "node:async_hooks"

/*
 * Server-Timing for one request: how long each named step took and how often
 * it ran. Outside withTiming the helpers just run the work.
 */

type Marks = Map<string, { ms: number; count: number }>
const store = new AsyncLocalStorage<Marks>()

function add(name: string, ms: number) {
  const marks = store.getStore()
  if (!marks) return
  const m = marks.get(name) ?? { ms: 0, count: 0 }
  m.ms += ms
  m.count += 1
  marks.set(name, m)
}

export function timedSync<T>(name: string, work: () => T): T {
  const start = performance.now()
  try {
    return work()
  } finally {
    add(name, performance.now() - start)
  }
}

export async function timed<T>(name: string, work: () => Promise<T>): Promise<T> {
  const start = performance.now()
  try {
    return await work()
  } finally {
    add(name, performance.now() - start)
  }
}

/** `planner;dur=812.4;desc="6 runs"` per step, plus the whole request as `total`. */
export function serverTiming(marks: Marks, total: number) {
  return [...marks, ["total", { ms: total, count: 1 }] as const]
    .map(([name, m]) => `${name};dur=${m.ms.toFixed(1)}${m.count > 1 ? `;desc="${m.count} runs"` : ""}`)
    .join(", ")
}

export async function withTiming(handler: () => Promise<Response>): Promise<Response> {
  const marks: Marks = new Map()
  const start = performance.now()
  const response = await store.run(marks, handler)
  // The step names are for us while developing, not for every visitor.
  if (process.env.VERCEL_ENV === "production") return response
  try {
    response.headers.set("Server-Timing", serverTiming(marks, performance.now() - start))
  } catch {
    // A response with locked headers is sent without timings.
  }
  return response
}
