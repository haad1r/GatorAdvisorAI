import { studentRecord } from "@/lib/server/academic";
import { estimatePrograms } from "@/lib/server/plan-estimate";
import { allow, createCache } from "@/lib/server/rate-limit";
import { fail, ok } from "@/lib/server/responses";
import { readJson, requireUser } from "@/lib/server/route";
import { timed, withTiming } from "@/lib/server/timing";
import type { PlanEstimate } from "@/lib/api/types";

export const runtime = "nodejs";

/** Each call runs the planner once per program (up to 6), so a student gets this many a minute, and the same answer is reused for a while. */
const PER_MINUTE = 30;
const CACHE_MS = 60_000;
const answers = createCache<PlanEstimate>(CACHE_MS, 500);

/** { programIds }: the credits each adds on top of the ones before it. Saves nothing. */
export async function POST(request: Request) {
  const user = await requireUser();
  if ("response" in user) return user.response;
  const body = (await readJson(request)) as { programIds?: unknown } | null;
  const ids = body?.programIds;
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string"))
    return fail("VALIDATION_ERROR", "Send the programs to count.", {
      programIds: ["Send the programs to count."],
    });
  if (!allow(`estimate:${user.userId}`, PER_MINUTE, 60_000))
    return fail(
      "QUOTA_EXCEEDED",
      "Too many requests. Wait a moment and try again.",
    );
  return withTiming(async () => {
    const student = await timed("record", () => studentRecord(user.userId));
    if ("response" in student) return student.response;
    // The answer depends on the record and the order of the programs; a changed record has a new version.
    const key = JSON.stringify([
      user.userId,
      student.record.recordVersion,
      ids,
    ]);
    const cached = answers.get(key);
    if (cached) return ok(cached);
    const estimate = estimatePrograms(student.record, ids as string[]);
    if (estimate instanceof Response) return estimate;
    answers.set(key, estimate);
    return ok(estimate);
  });
}
