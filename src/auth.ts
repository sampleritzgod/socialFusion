import "server-only";
import { cookies } from "next/headers";
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import type { Provider } from "next-auth/providers";
import { getGoogleOAuthCredentials } from "@/config/env";
import { getDb } from "@/lib/db";
import { loginSchema } from "@/schemas/auth";
import {
  GOOGLE_LINK_COOKIE,
  resolveGoogleSignIn,
  verifyGoogleLinkToken,
} from "@/services/auth/google-account";
import { burnPasswordCheck, verifyPassword } from "@/services/auth/password";

function buildProviders(): Provider[] {
  const providers: Provider[] = [
    Credentials({
      credentials: { email: {}, password: {} },
      async authorize(raw) {
        const parsed = loginSchema.safeParse(raw);
        if (!parsed.success) return null;

        const user = await getDb().user.findUnique({ where: { email: parsed.data.email } });
        if (!user?.passwordHash) {
          await burnPasswordCheck(parsed.data.password);
          return null;
        }

        const ok = await verifyPassword(parsed.data.password, user.passwordHash);
        if (!ok) return null;

        return { id: user.id, email: user.email, name: user.name, image: user.image };
      },
    }),
  ];

  const google = getGoogleOAuthCredentials();
  if (google) {
    providers.push(
      Google({
        clientId: google.clientId,
        clientSecret: google.clientSecret,
        checks: ["pkce", "state"],
      }),
    );
  }

  return providers;
}

/**
 * Auth.js v5 with Credentials (email/password) and optional Google OAuth.
 * Credentials auth requires JWT sessions (httpOnly, signed cookie).
 * Every provider resolves strictly to a persistent PostgreSQL `User.id` — never
 * an external provider subject ID. Organization membership is NOT stored in the
 * token; it is re-read from the database on every authorized request.
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: "jwt", maxAge: 60 * 60 * 24 * 7 },
  pages: { signIn: "/login", error: "/login" },
  providers: buildProviders(),
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider === "credentials") {
        return Boolean(user?.id);
      }

      if (account?.provider === "google") {
        const providerAccountId = account.providerAccountId;
        const email = typeof profile?.email === "string" ? profile.email : user.email;
        const emailVerified = profile?.email_verified === true;

        if (!providerAccountId || !email) {
          return "/login?error=OAuthCallbackError";
        }

        const cookieStore = await cookies();
        const rawLinkToken = cookieStore.get(GOOGLE_LINK_COOKIE)?.value;
        if (rawLinkToken) {
          cookieStore.delete(GOOGLE_LINK_COOKIE);
        }
        const linkToUserId = verifyGoogleLinkToken(rawLinkToken);

        const resolution = await resolveGoogleSignIn(getDb(), {
          providerAccountId,
          email,
          emailVerified,
          name: typeof profile?.name === "string" ? profile.name : user.name,
          image: typeof profile?.picture === "string" ? profile.picture : user.image,
          linkToUserId,
        });

        switch (resolution.status) {
          case "ok":
            // Crucial: ensure `user.id` carries our persistent DB User.id into jwt().
            user.id = resolution.userId;
            return true;
          case "unverified_email":
            return "/login?error=GoogleEmailUnverified";
          case "account_not_linked":
            return "/login?error=OAuthAccountNotLinked";
          case "already_linked_elsewhere":
          case "provider_already_linked":
            return "/dashboard?error=GoogleAlreadyLinked";
          case "user_missing":
            return "/login?error=OAuthCallbackError";
        }
      }

      return false;
    },
    jwt({ token, user }) {
      if (user?.id) {
        token.sub = user.id;
      }
      return token;
    },
    session({ session, token }) {
      if (token.sub) {
        session.user.id = token.sub;
      }
      return session;
    },
  },
});
