import NextAuth, { type NextAuthConfig } from "next-auth";
import { PrismaAdapter } from "@auth/prisma-adapter";
import Credentials from "next-auth/providers/credentials";
import { cookies, headers } from "next/headers";
import { recordSignInFailure, signInCaptchaRequired } from "@/lib/auth/captchaGate";
import { CAPTCHA_COOKIE, captchaEnabled, verifyCaptchaProof } from "@/lib/auth/turnstile";
import { verifyPassword } from "@/lib/auth/password";
import { consumeMagicLinkToken } from "@/lib/auth/magic";
// GitHub OAuth is disabled for now. Re-enable by restoring this import, the
// provider block below, and the GitHub button in AuthOverlay.
// import GitHub from "next-auth/providers/github";
import Google from "next-auth/providers/google";
import type { Provider } from "next-auth/providers";
import { prisma } from "@/lib/db/prisma";
import { sessionVersionMatches } from "./sessionVersion";

/**
 * Auth providers are enabled by environment so local dev needs zero secrets:
 *  - Email + password is always on. Accounts are created via /api/auth/signup
 *    (password hashed with bcrypt) and verified here on sign-in.
 *  - GitHub is disabled for now (hidden in the UI). Google turns on
 *    automatically when its client id/secret are present.
 *
 * Note: the Credentials provider requires the JWT session strategy, so this
 * config uses `strategy: "jwt"` (not database sessions). The Prisma adapter is
 * still used to persist users/accounts and to link Google OAuth sign-ins.
 */
const NEW_USER_WINDOW_MS = 2 * 60 * 1000;

function buildProviders(): Provider[] {
  const providers: Provider[] = [
    Credentials({
      id: "credentials",
      name: "Email and password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(creds) {
        const email = String(creds?.email ?? "").trim().toLowerCase();
        const password = String(creds?.password ?? "");
        if (!email || !password) return null;

        // Captcha gate: when Turnstile is enabled, the client must have passed
        // /api/auth/turnstile first (which sets an HttpOnly cookie). No cookie,
        // no sign-in — this blocks headless credential-stuffing.
        // On-demand: only after repeated failed attempts (see captchaGate).
        const reqHeaders = await headers();
        if (captchaEnabled() && (await signInCaptchaRequired(reqHeaders, email))) {
          const jar = await cookies();
          if (!verifyCaptchaProof(jar.get(CAPTCHA_COOKIE)?.value)) {
            throw new Error("Captcha verification required before signing in.");
          }
        }

        const user = await prisma.user.findUnique({ where: { email } });
        const ok = !!user?.passwordHash && (await verifyPassword(password, user.passwordHash));
        if (!user || !ok) {
          await recordSignInFailure(reqHeaders, email);
          return null;
        }
        return { id: user.id, email: user.email, name: user.name, image: user.image, sessionVersion: user.sessionVersion };
      },
    }),
    // Passwordless: exchange a one-time emailed token for a session. Possession
    // of the inbox proves the address, so the account is created/marked verified.
    Credentials({
      id: "magic-link",
      name: "Email link",
      credentials: { token: { label: "Token", type: "text" } },
      async authorize(creds) {
        const email = await consumeMagicLinkToken(String(creds?.token ?? ""));
        if (!email) return null;
        const user = await prisma.user.upsert({
          where: { email },
          create: { email, emailVerified: new Date() },
          update: {},
        });
        if (!user.emailVerified) {
          await prisma.user.update({ where: { id: user.id }, data: { emailVerified: new Date() } });
        }
        return { id: user.id, email: user.email, name: user.name, image: user.image, sessionVersion: user.sessionVersion };
      },
    }),
  ];

  // GitHub OAuth disabled for now:
  // if (process.env.AUTH_GITHUB_ID && process.env.AUTH_GITHUB_SECRET) {
  //   providers.push(GitHub);
  // }
  if (process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET) {
    providers.push(Google);
  }
  return providers;
}

export const authConfig: NextAuthConfig = {
  adapter: PrismaAdapter(prisma),
  session: { strategy: "jwt" },
  providers: buildProviders(),
  callbacks: {
    // Captcha gate for OAuth (e.g. Google): required only once this client has
    // been challenged (repeated failed sign-ins). Credentials sign-in is gated
    // the same way inside authorize().
    async signIn({ account }) {
      if (account && account.provider !== "credentials" && captchaEnabled()) {
        if (await signInCaptchaRequired(await headers())) {
          const jar = await cookies();
          if (!verifyCaptchaProof(jar.get(CAPTCHA_COOKIE)?.value)) return false;
        }
      }
      return true;
    },
    // Carry the DB user id on the JWT so server actions can scope data per user.
    // On the sign-in that created the account (row < 2 min old) flag it so the
    // client can report one sign-up conversion for email and OAuth alike.
    async jwt({ token, user }) {
      const id = user?.id ?? (typeof token.id === "string" ? token.id : null);
      if (!id) return null;
      const row = await prisma.user.findUnique({
        where: { id },
        select: { createdAt: true, sessionVersion: true },
      });
      if (!row) return null;
      if (user?.id) {
        // Credentials/magic sign-in must preserve the version observed when
        // authenticating, never upgrade a concurrently revoked credential.
        const issued = user.sessionVersion ?? row.sessionVersion;
        if (!sessionVersionMatches(issued, row.sessionVersion)) return null;
        token.id = id;
        token.sessionVersion = issued;
        token.isNewUser = Date.now() - row.createdAt.getTime() < NEW_USER_WINDOW_MS;
      } else if (!sessionVersionMatches(token.sessionVersion, row.sessionVersion)) {
        return null;
      }
      return token;
    },
    // Expose the user id on the session (read by server actions via auth()).
    session({ session, token }) {
      if (session.user && token.id) session.user.id = String(token.id);
      if (token.isNewUser) session.isNewUser = true;
      return session;
    },
  },
};

export const { handlers, auth, signIn, signOut } = NextAuth(authConfig);
