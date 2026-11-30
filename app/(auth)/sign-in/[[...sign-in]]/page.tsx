import { SignIn } from "@clerk/nextjs";

/*
 * Sign-in only. Accounts are made on /sign-up (the @ufl.edu form), so neither
 * the combined sign-in-or-up flow nor a social sign-in may create one here.
 */
export default function SignInPage() {
  return <SignIn withSignUp={false} transferable={false} signUpUrl="/sign-up" />
}
