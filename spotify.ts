import db from "./db";
import { account } from "./db/schema";
import { eq, and } from "drizzle-orm";

interface SpotifyTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: Date;
}

interface SpotifyUser {
  id: string;
  display_name: string;
  email: string;
  images: Array<{ url: string }>;
}

interface SpotifyTrack {
  id: string;
  name: string;
  artists: Array<{ name: string }>;
  album: { name: string };
  external_urls: { spotify: string };
}

interface SpotifyCurrentlyPlaying {
  is_playing: boolean;
  item: SpotifyTrack | null;
  progress_ms: number;
}

interface SpotifyTokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
}

export class SpotifyService {
  private static async getSpotifyTokens(
    userId: string
  ): Promise<SpotifyTokens | null> {
    const accountRecord = await db
      .select()
      .from(account)
      .where(and(eq(account.userId, userId), eq(account.providerId, "spotify")))
      .limit(1);

    if (!accountRecord.length) {
      return null;
    }

    const acc = accountRecord[0];
    if (!acc || !acc.accessToken) {
      return null;
    }

    return {
      accessToken: acc.accessToken,
      refreshToken: acc.refreshToken || undefined,
      expiresAt: acc.accessTokenExpiresAt || undefined,
    };
  }

  private static async refreshSpotifyToken(
    userId: string,
    refreshToken: string
  ): Promise<string | null> {
    try {
      const response = await fetch("https://accounts.spotify.com/api/token", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization: `Basic ${Buffer.from(
            `${process.env.SPOTIFY_CLIENT_ID}:${process.env.SPOTIFY_CLIENT_SECRET}`
          ).toString("base64")}`,
        },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: refreshToken,
        }),
      });

      if (!response.ok) {
        console.error("Failed to refresh Spotify token:", response.statusText);
        return null;
      }

      const data = (await response.json()) as SpotifyTokenResponse;
      const expiresAt = new Date(Date.now() + data.expires_in * 1000);

      // Update the token in the database
      await db
        .update(account)
        .set({
          accessToken: data.access_token,
          accessTokenExpiresAt: expiresAt,
          updatedAt: new Date(),
        })
        .where(
          and(eq(account.userId, userId), eq(account.providerId, "spotify"))
        );

      return data.access_token;
    } catch (error) {
      console.error("Error refreshing Spotify token:", error);
      return null;
    }
  }

  private static async getValidAccessToken(
    userId: string
  ): Promise<string | null> {
    const tokens = await this.getSpotifyTokens(userId);
    if (!tokens) {
      return null;
    }

    // Check if token is expired (with 5 minute buffer)
    const now = new Date();
    const bufferTime = 5 * 60 * 1000; // 5 minutes in milliseconds

    if (
      tokens.expiresAt &&
      tokens.expiresAt.getTime() - bufferTime <= now.getTime()
    ) {
      // Token is expired or about to expire, try to refresh
      if (tokens.refreshToken) {
        return await this.refreshSpotifyToken(userId, tokens.refreshToken);
      }
      return null;
    }

    return tokens.accessToken;
  }

  private static async makeSpotifyRequest(
    userId: string,
    endpoint: string,
    options: RequestInit = {}
  ): Promise<any> {
    const accessToken = await this.getValidAccessToken(userId);
    if (!accessToken) {
      throw new Error("No valid Spotify access token available");
    }

    const response = await fetch(`https://api.spotify.com/v1${endpoint}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        ...options.headers,
      },
    });

    if (!response.ok) {
      throw new Error(
        `Spotify API error: ${response.status} ${response.statusText}`
      );
    }

    return response.json();
  }

  static async getUserProfile(userId: string): Promise<SpotifyUser> {
    return await this.makeSpotifyRequest(userId, "/me");
  }

  static async getCurrentlyPlaying(
    userId: string
  ): Promise<SpotifyCurrentlyPlaying | null> {
    try {
      return await this.makeSpotifyRequest(
        userId,
        "/me/player/currently-playing"
      );
    } catch (error) {
      // Spotify returns 204 when nothing is playing
      if (error instanceof Error && error.message.includes("204")) {
        return null;
      }
      throw error;
    }
  }

  static async pausePlayback(userId: string): Promise<void> {
    await this.makeSpotifyRequest(userId, "/me/player/pause", {
      method: "PUT",
    });
  }

  static async resumePlayback(userId: string): Promise<void> {
    await this.makeSpotifyRequest(userId, "/me/player/play", {
      method: "PUT",
    });
  }

  static async skipToNext(userId: string): Promise<void> {
    await this.makeSpotifyRequest(userId, "/me/player/next", {
      method: "POST",
    });
  }

  static async skipToPrevious(userId: string): Promise<void> {
    await this.makeSpotifyRequest(userId, "/me/player/previous", {
      method: "POST",
    });
  }

  static async setVolume(userId: string, volumePercent: number): Promise<void> {
    if (volumePercent < 0 || volumePercent > 100) {
      throw new Error("Volume must be between 0 and 100");
    }

    await this.makeSpotifyRequest(
      userId,
      `/me/player/volume?volume_percent=${volumePercent}`,
      {
        method: "PUT",
      }
    );
  }

  static async searchTracks(
    userId: string,
    query: string,
    limit: number = 20
  ): Promise<SpotifyTrack[]> {
    const params = new URLSearchParams({
      q: query,
      type: "track",
      limit: limit.toString(),
    });

    const result = await this.makeSpotifyRequest(userId, `/search?${params}`);
    return result.tracks.items;
  }

  static async playTrack(userId: string, trackId: string): Promise<void> {
    const trackUri = trackId.startsWith("spotify:track:")
      ? trackId
      : `spotify:track:${trackId}`;

    try {
      await this.makeSpotifyRequest(userId, "/me/player/play", {
        method: "PUT",
        body: JSON.stringify({
          uris: [trackUri],
        }),
      });
    } catch (error) {
      console.error("Error playing track:", error);
      throw error;
    }
  }
}
