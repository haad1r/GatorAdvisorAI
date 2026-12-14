"use client"

import { useMemo } from "react"
import { useAuth } from "@clerk/nextjs"
import { getMockScenario, mockTransport } from "@/lib/mocks/transport"
import { cachedGets, clearCache, newCache } from "./cache"
import { createApiClient, type ApiClient } from "./client"
import { httpTransport } from "./transport"
import type { ApiRequest, ApiResult, PlanResponse, Transport } from "./types"

const USE_MOCKS = process.env.NEXT_PUBLIC_API_MOCKS === "true"
const LIVE = parseLive(process.env.NEXT_PUBLIC_API_LIVE)
// Shared by every component, since each useApi() call builds its own client.
const cache = newCache()
let owner: string | null | undefined

/** Someone else signing in on this tab never sees the last person's answers. */
function claimCache(userId: string | null | undefined) {
  if (owner === userId) return
  clearCache(cache)
  owner = userId
}

/** "/api/profile, /api/courses" -> those paths and everything under them. */
export function parseLive(value: string | undefined) {
  return (value ?? "").split(",").map((p) => p.trim().replace(/\/$/, "")).filter(Boolean)
}

/** With mocks on, endpoints listed in NEXT_PUBLIC_API_LIVE still go to the real backend. */
export function isLive(path: string, live: string[] = LIVE) {
  const pathname = path.split("?")[0]
  return live.some((p) => pathname === p || pathname.startsWith(`${p}/`))
}

const PLAN_WRITES = /^\/api\/(plan|plan\/add|plans(\/[^/?]+)?)$/

/** A plan write answers with the plan as GET /api/plan would, so the next page showing it needn't ask. */
export function planSeeds(request: ApiRequest, result: ApiResult<unknown>): [string, ApiResult<unknown>][] {
  if (!result.ok || !PLAN_WRITES.test(request.path.split("?")[0])) return []
  const data = result.data as Partial<PlanResponse> | null
  const id = data?.saved?.id
  if (!id || !data?.plans) return []
  const seeds: [string, ApiResult<unknown>][] = [[`/api/plan?id=${encodeURIComponent(id)}`, result]]
  if (data.plans.find((p) => p.id === id)?.primary) seeds.push(["/api/plan", result])
  return seeds
}

// A forced mock error must not be answered from memory; "slow" returns the same data, just later.
const mockScope = () => {
  const scenario = USE_MOCKS ? getMockScenario() : null
  return scenario && scenario !== "slow" ? scenario : ""
}

/** The only way components should reach the backend. */
export function useApi(): ApiClient {
  const { getToken, userId } = useAuth()
  return useMemo(() => {
    const http = httpTransport(() => getToken())
    const transport: Transport = (request) =>
      !USE_MOCKS || isLive(request.path) ? http(request) : mockTransport(request)
    const mine: Transport = (request) => {
      claimCache(userId)
      return cached(request)
    }
    const cached = cachedGets(transport, cache, { scope: mockScope, seed: planSeeds })
    return createApiClient(mine)
  }, [getToken, userId])
}
