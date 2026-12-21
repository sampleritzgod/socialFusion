import "server-only";
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { getDb } from "@/lib/db";
import { loginSchema } from "@/schemas/auth";
import { burnPasswordCheck, verifyPassword } from "@/services/auth/password";

/**
 * Auth.js v5 with the Credentials provider. Credentials auth requires JWT
 * sessions (httpOnly, signed cookie). Organization membership is NOT stored in
 * the token — it is re-read from the database on each authorized request.
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: "jwt", maxAge: 60 * 60 * 24 * 7 },
  pages: { signIn: "/login" },
  providers: [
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
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user?.id) token.sub = user.id;
      return token;
    },
    session({ session, token }) {
      if (token.sub) session.user.id = token.sub;
      return session;
    },
  },
});
