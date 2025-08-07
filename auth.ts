import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { mcp } from "better-auth/plugins";
import db from "./db";
import * as schema from "./db/schema";

export const auth = betterAuth({
  baseURL: "http://127.0.0.1:3000",
  trustedOrigins: ["http://127.0.0.1:3000"],
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      ...schema,
    },
  }),
  session: {
    cookieCache: {
      enabled: true,
      maxAge: 5 * 60 * 1000, // 5 minutes
    },
  },
  socialProviders: {
    spotify: {
      redirectURI: "http://127.0.0.1:3000/api/auth/callback/spotify",
      clientId: process.env.SPOTIFY_CLIENT_ID!,
      clientSecret: process.env.SPOTIFY_CLIENT_SECRET!,
      scope: [
        "user-read-email",
        "user-read-private",
        "user-read-currently-playing",
        "user-modify-playback-state",
      ],
    },
  },
  plugins: [
    mcp({
      loginPage: "/sign-in",
    }),
  ],
});
