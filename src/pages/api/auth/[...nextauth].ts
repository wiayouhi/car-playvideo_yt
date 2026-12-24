import NextAuth, { NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import CredentialsProvider from "next-auth/providers/credentials";

export const authOptions: NextAuthOptions = {
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID || "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
      authorization: {
        params: {
          scope: "openid email profile https://www.googleapis.com/auth/youtube.readonly",
          prompt: "consent",
          access_type: "offline",
          response_type: "code",
        },
      },
    }),
    CredentialsProvider({
      name: "Guest",
      credentials: {
        username: { label: "Nickname", type: "text", placeholder: "Guest123" },
      },
      async authorize(credentials) {
        if (!credentials?.username) return null;
        return {
          id: `guest_${Date.now()}`,
          name: credentials.username,
        };
      },
    }),
  ],
  session: {
    strategy: "jwt",
    maxAge: 60 * 60 * 24 * 90,
  },
  callbacks: {
    async jwt({ token, user, account }) {
      if (user) {
        token.id = user.id;
      }
      if (account && account.provider === "google") {
        token.accessToken = account.access_token;
        token.refreshToken = account.refresh_token;
        token.accessTokenExpires = account.expires_at ? account.expires_at * 1000 : 0;
        token.provider = "google";
      }
      // ต่ออายุ token ของ Google เอง ไม่ต้องล็อกอินใหม่
      if (token.refreshToken && Date.now() > Number(token.accessTokenExpires) - 60000) {
        try {
          const r = await fetch("https://oauth2.googleapis.com/token", {
            method: "POST",
            body: new URLSearchParams({
              client_id: process.env.GOOGLE_CLIENT_ID || "", client_secret: process.env.GOOGLE_CLIENT_SECRET || "",
              grant_type: "refresh_token", refresh_token: String(token.refreshToken),
            }),
          });
          const data = await r.json();
          if (r.ok) {
            token.accessToken = data.access_token;
            token.accessTokenExpires = Date.now() + data.expires_in * 1000;
          }
        } catch {}
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as { id?: string; provider?: string }).id = token.id as string;
        (session.user as { id?: string; provider?: string }).provider = token.provider as string;
      }
      (session as { accessToken?: string; provider?: string }).accessToken = token.accessToken as string | undefined;
      (session as { accessToken?: string; provider?: string }).provider = token.provider as string | undefined;
      return session;
    },
  },
  secret: process.env.NEXTAUTH_SECRET || "default_secret_for_development_only",
};

export default NextAuth(authOptions);
