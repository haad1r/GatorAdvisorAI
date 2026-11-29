/**
 * A stand-in for the Supabase client in route tests. Every chain
 * (`db().from("profiles").select(...).eq(...)`) is recorded as one Query, and
 * awaiting it returns whatever the test's `respond` gives back for it.
 */

export type Query = {
  schema: string
  table: string | null
  rpc: { name: string; args: unknown } | null
  /** Every chained call in order, e.g. ["select", ["*"]], ["eq", ["user_id", "u1"]]. */
  calls: [string, unknown[]][]
}

export type Result = { data?: unknown; error?: { code?: string; message?: string } | null; count?: number | null }

/** `queries` collects every query; pass a shared array when the code under test calls db() more than once. */
export function fakeDb(respond: (q: Query) => Result = () => ({ data: null }), queries: Query[] = []) {
  function chain(q: Query): unknown {
    return new Proxy(
      {},
      {
        get(_, prop: string) {
          if (prop === "then") {
            const r = respond(q)
            const value = { data: r.data ?? null, error: r.error ?? null, count: r.count ?? null }
            return (resolve: (v: unknown) => void) => resolve(value)
          }
          return (...args: unknown[]) => {
            q.calls.push([prop, args])
            return chain(q)
          }
        },
      }
    )
  }

  function start(schema: string, table: string | null, rpc: Query["rpc"]) {
    const q: Query = { schema, table, rpc, calls: [] }
    queries.push(q)
    return chain(q)
  }

  const client = {
    from: (table: string) => start("public", table, null),
    rpc: (name: string, args: unknown) => start("public", null, { name, args }),
    schema: (schema: string) => ({
      from: (table: string) => start(schema, table, null),
      rpc: (name: string, args: unknown) => start(schema, null, { name, args }),
    }),
  }

  return { client, queries }
}

/** The arguments of the first call named `method` in a query, e.g. argsOf(q, "eq") → ["user_id", "u1"]. */
export function argsOf(q: Query, method: string) {
  return q.calls.find(([m]) => m === method)?.[1]
}

export function has(q: Query, method: string, ...args: unknown[]) {
  return q.calls.some(([m, a]) => m === method && JSON.stringify(a) === JSON.stringify(args))
}
