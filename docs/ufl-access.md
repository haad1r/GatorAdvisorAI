# UF-only access

Only an account whose **primary email is verified and ends in `@ufl.edu`** (any letter case) can use the app. Subdomains (`@cise.ufl.edu`), lookalikes (`@ufl.edu.evil.com`), unverified addresses and a UF address that is only secondary are all refused. None of this needs a paid Clerk feature.

## How it works

| Where | What it does |
| --- | --- |
| `/sign-up` (`components/auth/sign-up-form.tsx`) | Our own form, then an email code. A non-UF address gets an inline error and is never sent to Clerk. A courtesy only: Clerk's API can be called without this form. |
| `/sign-in` | Clerk's `<SignIn />` with the combined sign-in-or-up flow and sign-up transfer turned off. |
| `proxy.ts` | The lock. A blocked account's pages redirect to `/ufl-only` and its API calls get 403 `FORBIDDEN`. |
| `requireUser()` (`lib/server/route.ts`) | The same check again in every API route. A new route must use it; a test fails if one calls `auth()` itself. |
| `/ufl-only` | Public. Explains why, and offers sign out, try again, and account deletion. |

`DELETE /api/account` is the one request a blocked account may make.

**Where the email comes from** (`lib/server/ufl-access.ts`): the session token's `email` and `email_verified` claims when both are there. Otherwise the server asks Clerk's backend and remembers the answer for 60 seconds (5 seconds for a refusal), so nobody is locked out just because the claims aren't set up. If that lookup fails, API calls get 500 `SERVER` ("We couldn't confirm your UF email just now"); pages still load, but hold no data.

A change to the account takes up to about a minute to take effect, either way.

With every endpoint mocked (`NEXT_PUBLIC_API_MOCKS=true`, `NEXT_PUBLIC_API_LIVE` empty) pages stay open as before. The real API routes still check.

## Clerk dashboard steps

Do these on every instance the app runs against. Menu names can move; none of these steps has been checked against our dashboard yet.

1. **Session token claims** (Sessions, Customize session token). Add:

   ```json
   {
     "email": "{{user.primary_email_address}}",
     "email_verified": "{{user.email_verified}}"
   }
   ```

   Without this the app still works, but asks Clerk's backend about each active student about once a minute per server instance, which counts against the backend rate limit.
2. **Email, password and verification** (User & authentication): email address required, verified at sign-up with an **email verification code**, password enabled, **minimum password length 8** (the sign-up form asks for 8; Clerk enforces its own number). Don't *require* username, name, phone or legal consent: the sign-up form doesn't collect them, so sign-up couldn't finish.
3. **Turn off social logins** (SSO connections: Google, Apple and so on). An existing account that only ever used one will need "Forgot password" or an email code to get in.
4. **Stop email changes**, if the dashboard offers a setting that prevents users adding or changing email addresses. If it doesn't, the server still blocks an account whose primary address stops being a verified `@ufl.edu` one.
5. **Block email subaddresses** (Restrictions), if available. This refuses `+` addresses at sign-up. The signed-in e2e user is a `+clerk_test` address, created through the backend API; we have not confirmed the block leaves that alone, so run `npm run test:e2e:signed-in` right after turning it on and turn it off again if user creation or sign-in fails.
6. **Bot sign-up protection** can stay on: the form has the `clerk-captcha` element it needs.

## Test mode caveat

A Clerk **development** instance has test mode on: anyone can sign up as `anything+clerk_test@ufl.edu` and verify it with the fixed code `424242`, without owning any UF mailbox. The server can't tell that apart from a real verified address. So:

- Anything real students use must run on a **production** instance (`pk_live_`, `sk_live_`) with test mode off.
- A publicly reachable deployment on development keys is not actually UF-only. Blocking subaddresses (step 5) should close this particular hole; confirm it by trying such a sign-up.

The signed-in e2e tests need a development key, and only ever delete the user they created (`gatoradvisor-e2e-<id>+clerk_test@ufl.edu`).

## Accounts that already exist

Every existing account without a verified `@ufl.edu` primary email is locked out as soon as this deploys, team and demo accounts included. Their data stays until they delete the account.

## Not covered by automated tests

The real Clerk flow: creating an account, receiving and entering the code, resend, CAPTCHA, signing in, the dashboard claims, and the redirect to `/ufl-only` for a real blocked session. Walk through these by hand on a real instance before relying on them.
