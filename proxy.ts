import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse, type NextRequest } from "next/server";
import { NOT_UFL_MESSAGE, UFL_CHECK_FAILED_MESSAGE } from "@/lib/auth/ufl";
import { fail } from "@/lib/server/responses";
import { uflAccess } from "@/lib/server/ufl-access";

const PUBLIC_PAGES = ["/sign-in", "/sign-up", "/preview", "/account-deleted", "/ufl-only"];

function under(req: NextRequest, prefix: string) {
  const path = req.nextUrl.pathname;
  return path === prefix || path.startsWith(`${prefix}/`);
}

/* With every endpoint mocked there is no real data behind the pages, and the e2e suite browses signed out. */
const allMocked = process.env.NEXT_PUBLIC_API_MOCKS === "true" && !process.env.NEXT_PUBLIC_API_LIVE?.trim();

/* This deployment's own *.vercel.app addresses. Vercel gives them as bare hosts. */
const vercelOrigins = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL]
  .filter(Boolean)
  .map((host) => `https://${host}`);

/*
 * On the live site, accept only sessions made for it: the domain is shared with
 * other sites, whose cookies could otherwise be replayed here. "Live" means a
 * production deployment with a live Clerk key; without one the custom domain is
 * not set up yet, and previews and local runs have their own addresses.
 */
const options =
  process.env.VERCEL_ENV === "production" && process.env.CLERK_SECRET_KEY?.startsWith("sk_live_")
    ? { authorizedParties: [...new Set(["https://gatoradvisorai.haadirattansi.dev", ...vercelOrigins])] }
    : {};

/*
 * A first gate only, and deny by default: any page not listed above needs a
 * session with a verified @ufl.edu primary email. Each API route still checks the user itself, because data is only
 * reachable through the API and Next.js doesn't treat proxy as authorization.
 */
export default clerkMiddleware(async (auth, req) => {
  if (under(req, "/api")) {
    const { userId, sessionClaims } = await auth();
    if (!userId) return fail("UNAUTHENTICATED", "Sign in to continue.");
    // Deleting your own account is the one thing a blocked account may still do.
    if (req.method === "DELETE" && req.nextUrl.pathname === "/api/account") return;
    const access = await uflAccess(userId, sessionClaims);
    if (access === "blocked") return fail("FORBIDDEN", NOT_UFL_MESSAGE);
    if (access === "unknown") return fail("SERVER", UFL_CHECK_FAILED_MESSAGE);
    return;
  }
  if (PUBLIC_PAGES.some((p) => under(req, p)) || allMocked) return;
  await auth.protect();
  const { userId, sessionClaims } = await auth();
  // A failed lookup lets the page through: pages hold no data, and the API refuses until it succeeds.
  if (userId && (await uflAccess(userId, sessionClaims)) === "blocked") {
    return NextResponse.redirect(new URL("/ufl-only", req.url));
  }
}, options);

export const config = {
    matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
    "/__clerk/(.*)"
    ],
};
