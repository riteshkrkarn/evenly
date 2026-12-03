import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { authConfig } from "@/auth.config";
import { db } from "@/db";
import { migrate } from "@/db/ensure-migrated";
import { users } from "@/db/schema";
import { createHash } from "crypto";
import { checkRateLimit } from "@/lib/security";

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        await migrate();
        const email = String(credentials?.email ?? "")
          .trim()
          .toLowerCase();
        const password = String(credentials?.password ?? "");
        if (!email || !password) return null;

        // Enforce limits here so direct Auth.js callbacks cannot bypass them.
        const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
          || request.headers.get("x-real-ip") || "unknown";
        const account = createHash("sha256").update(email).digest("hex");
        const [ipRate, accountRate] = await Promise.all([
          checkRateLimit(`credentials:ip:${ip}`, 20),
          checkRateLimit(`credentials:account:${account}`, 20),
        ]);
        if (!ipRate.ok || !accountRate.ok) return null;

        const user = await db
          .select()
          .from(users)
          .where(eq(users.email, email))
          .get();
        if (!user) return null;

        const ok = await bcrypt.compare(password, user.passwordHash);
        if (!ok) return null;

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          avatarId: user.avatarId,
        };
      },
    }),
  ],
});
