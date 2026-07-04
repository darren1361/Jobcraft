import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { refreshGoogleToken } from "@/lib/google";

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      authorization: {
        params: {
          scope:
            "openid email profile https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/drive.readonly",
          access_type: "offline",
          prompt: "consent",
        },
      },
    }),
  ],
  callbacks: {
    async jwt({ token, account }) {
      if (account) {
        token.access_token = account.access_token;
        token.refresh_token = account.refresh_token;
        token.expires_at = account.expires_at;
        delete token.error;
        return token;
      }

      const expiresAt = token.expires_at as number | undefined;
      const needsRefresh = expiresAt && Date.now() / 1000 > expiresAt - 60;
      if (needsRefresh && token.refresh_token) {
        const refreshed = await refreshGoogleToken(token.refresh_token as string);
        if (refreshed) {
          token.access_token = refreshed.access_token;
          token.expires_at = Math.floor(Date.now() / 1000) + refreshed.expires_in;
          delete token.error;
        } else {
          token.error = "RefreshTokenError";
        }
      }
      return token;
    },
    async session({ session, token }) {
      session.access_token = token.access_token as string;
      session.token_error = token.error as string | undefined;
      return session;
    },
  },
  pages: {
    signIn: "/signin",
  },
});

declare module "next-auth" {
  interface Session {
    access_token: string;
    token_error?: string;
  }
}
