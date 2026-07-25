import NextAuth, { NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import CredentialsProvider from "next-auth/providers/credentials";

export const authOptions: NextAuthOptions = {
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID || "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
    }),
    // สำรองไว้เผื่อใช้แบบพิมพ์ชื่อ (Guest) โดยไม่ต้องล็อกอิน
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
      }
    })
  ],
  session: {
    strategy: "jwt",
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as any).id = token.id as string;
      }
      return session;
    },
  },
  secret: process.env.NEXTAUTH_SECRET || "default_secret_for_development_only",
};

export default NextAuth(authOptions);
