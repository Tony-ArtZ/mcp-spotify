import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { oAuthDiscoveryMetadata } from "better-auth/plugins";
import { toNodeHandler } from "better-auth/node";
import { randomUUIDv7 } from "bun";
import express from "express";
import { z } from "zod";
import { auth } from "./auth";
import { SpotifyService } from "./spotify";

const server = new McpServer({
  name: "Spotify MCP Server",
  version: "1.0.0",
});

// Spotify Tools
server.registerTool(
  "getCurrentlyPlaying",
  {
    title: "Get Currently Playing",
    description:
      "Get information about the user's currently playing track on Spotify",
  },
  async () => {
    const session = (server as any)._currentSession;
    if (!session) {
      throw new Error("No authenticated session found");
    }

    const currentTrack = await SpotifyService.getCurrentlyPlaying(
      session.userId
    );

    if (!currentTrack || !currentTrack.item) {
      return {
        content: [
          {
            type: "text",
            text: "No track is currently playing",
          },
        ],
      };
    }

    return {
      content: [
        {
          type: "text",
          text: `Currently playing: ${currentTrack.item.name} by ${currentTrack.item.artists.map((a) => a.name).join(", ")}`,
        },
        {
          type: "text",
          text: `Album: ${currentTrack.item.album.name}`,
        },
        {
          type: "text",
          text: `Playing: ${currentTrack.is_playing ? "Yes" : "Paused"}`,
        },
        {
          type: "text",
          text: `Spotify URL: ${currentTrack.item.external_urls.spotify}`,
        },
      ],
    };
  }
);

server.registerTool(
  "pausePlayback",
  {
    title: "Pause Playback",
    description: "Pause the user's Spotify playback",
  },
  async () => {
    const session = (server as any)._currentSession;
    if (!session) {
      throw new Error("No authenticated session found");
    }

    await SpotifyService.pausePlayback(session.userId);
    return {
      content: [
        {
          type: "text",
          text: "Playback paused successfully",
        },
      ],
    };
  }
);

server.registerTool(
  "resumePlayback",
  {
    title: "Resume Playback",
    description: "Resume the user's Spotify playback",
  },
  async () => {
    const session = (server as any)._currentSession;
    if (!session) {
      throw new Error("No authenticated session found");
    }

    await SpotifyService.resumePlayback(session.userId);
    return {
      content: [
        {
          type: "text",
          text: "Playback resumed successfully",
        },
      ],
    };
  }
);

server.registerTool(
  "skipToNext",
  {
    title: "Skip to Next Track",
    description: "Skip to the next track in the user's Spotify queue",
  },
  async () => {
    const session = (server as any)._currentSession;
    if (!session) {
      throw new Error("No authenticated session found");
    }

    await SpotifyService.skipToNext(session.userId);
    return {
      content: [
        {
          type: "text",
          text: "Skipped to next track",
        },
      ],
    };
  }
);

server.registerTool(
  "skipToPrevious",
  {
    title: "Skip to Previous Track",
    description: "Skip to the previous track in the user's Spotify queue",
  },
  async () => {
    const session = (server as any)._currentSession;
    if (!session) {
      throw new Error("No authenticated session found");
    }

    await SpotifyService.skipToPrevious(session.userId);
    return {
      content: [
        {
          type: "text",
          text: "Skipped to previous track",
        },
      ],
    };
  }
);

server.registerTool(
  "setVolume",
  {
    title: "Set Volume",
    description: "Set the volume for the user's Spotify playback",
    inputSchema: {
      volume: z.number(),
    },
  },
  async ({ volume }) => {
    const session = (server as any)._currentSession;
    if (!session) {
      throw new Error("No authenticated session found");
    }

    // Validate volume range
    if (volume < 0 || volume > 100) {
      return {
        content: [
          {
            type: "text",
            text: "Volume must be between 0 and 100",
          },
        ],
      };
    }

    await SpotifyService.setVolume(session.userId, volume);
    return {
      content: [
        {
          type: "text",
          text: `Volume set to ${volume}%`,
        },
      ],
    };
  }
);

server.registerTool(
  "searchTracks",
  {
    title: "Search Tracks",
    description: "Search for tracks on Spotify",
    inputSchema: {
      query: z.string(),
      limit: z.number(),
    },
  },
  async ({ query, limit }) => {
    const session = (server as any)._currentSession;
    if (!session) {
      throw new Error("No authenticated session found");
    }

    // Validate limit range
    const validLimit = Math.max(1, Math.min(50, limit || 10));

    const tracks = await SpotifyService.searchTracks(
      session.userId,
      query,
      validLimit
    );

    return {
      content: [
        {
          type: "text",
          text: `Found ${tracks.length} tracks for "${query}":`,
        },
        ...tracks.map((track, index) => ({
          type: "text" as const,
          text: `${index + 1}. ${track.name} by ${track.artists.map((a) => a.name).join(", ")} (${track.album.name}) - URI: ${track.id}`,
        })),
      ],
    };
  }
);

server.registerTool(
  "playTrack",
  {
    title: "Play Track",
    description:
      "Play a specific track by name. Searches for the track and plays the first result.",
    inputSchema: {
      trackName: z.string(),
    },
  },
  async ({ trackName }) => {
    const session = (server as any)._currentSession;
    if (!session) {
      throw new Error("No authenticated session found");
    }

    // Search for the track
    const tracks = await SpotifyService.searchTracks(
      session.userId,
      trackName,
      1
    );
    if (!tracks || tracks.length === 0) {
      return {
        content: [
          {
            type: "text",
            text: `No track found for '${trackName}'.`,
          },
        ],
      };
    }

    // Play the first result
    const track = tracks[0];
    if (!track) {
      return {
        content: [
          {
            type: "text",
            text: "Unexpected error: No track found after search.",
          },
        ],
      };
    }
    await SpotifyService.playTrack(session.userId, track.id);
    return {
      content: [
        {
          type: "text",
          text: `Now playing: ${track.name} by ${track.artists.map((a: any) => a.name).join(", ")} (${track.album.name})`,
        },
        {
          type: "text",
          text: `Spotify URL: ${track.external_urls?.spotify || "N/A"}`,
        },
      ],
    };
  }
);

server.registerTool(
  "getUserProfile",
  {
    title: "Get User Profile",
    description: "Get the user's Spotify profile information",
  },
  async () => {
    const session = (server as any)._currentSession;
    if (!session) {
      throw new Error("No authenticated session found");
    }

    const profile = await SpotifyService.getUserProfile(session.userId);
    return {
      content: [
        {
          type: "text",
          text: `Spotify User: ${profile.display_name || "No display name"}`,
        },
        {
          type: "text",
          text: `Email: ${profile.email || "No email"}`,
        },
        {
          type: "text",
          text: `Spotify ID: ${profile.id}`,
        },
      ],
    };
  }
);

const app = express();

const transports: {
  [sessionId: string]: {
    transport: StreamableHTTPServerTransport;
    session: any;
  };
} = {};

app.get("/.well-known/oauth-authorization-server", async (req, res) => {
  const handler = oAuthDiscoveryMetadata(auth);
  const metadata = await handler(req as any);
  const json = await metadata.json();
  res.json(json);
});

app.get("/.well-known/oauth-protected-resource", (req, res) => {
  res.json({
    resource: "http://127.0.0.1:3000/mcp",
    authorization_servers: ["http://127.0.0.1:3000"],
  });
});

app.all("/api/auth/*slug", toNodeHandler(auth));

app.get("/sign-in", async (req, res) => {
  const test = await auth.api.signInSocial({
    body: {
      provider: "spotify",
      callbackURL: "http://127.0.0.1:3000/api/auth/callback/spotify",
    },
  });
  res.redirect(test.url || "/");
});

app.post("/mcp", express.json(), async (req, res) => {
  const sessionId = req.headers["mcp-session-id"] as string | undefined;
  let transport: StreamableHTTPServerTransport;
  if (sessionId && transports[sessionId]) {
    transport = transports[sessionId].transport;
  } else if (!sessionId && isInitializeRequest(req.body)) {
    const session = await auth.api.getMcpSession({
      headers: req.headers,
    });

    if (!session) {
      res
        .status(401)
        .header(
          "WWW-Authenticate",
          'Bearer realm="MCP Server", resource_metadata_url="http://127.0.0.1:3000/.well-known/oauth-protected-resource"'
        )
        .json({
          jsonrpc: "2.0",
          error: {
            code: -32001,
            message: "Unauthorized: No valid session found",
          },
          id: (req.body as any)?.id || null,
        });
      return;
    }

    transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUIDv7(),
      onsessioninitialized: (sessionId) => {
        transports[sessionId] = { transport, session };
      },
    });

    transport.onclose = () => {
      if (transport.sessionId) {
        delete transports[transport.sessionId];
      }
    };

    (server as any)._currentSession = session;
    await server.connect(transport);
  } else {
    res.status(400).json({
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message: "Bad Request: No valid session ID provided",
      },
      id: null,
    });
    return;
  }

  if (sessionId && transports[sessionId]) {
    (server as any)._currentSession = transports[sessionId].session;
  }

  await transport.handleRequest(req, res, req.body);
});

const handleSessionRequest = async (
  req: express.Request,
  res: express.Response
) => {
  const sessionId = req.headers["mcp-session-id"] as string | undefined;
  if (!sessionId || !transports[sessionId]) {
    res.status(400).send("Invalid or missing session ID");
    return;
  }

  const { transport, session } = transports[sessionId];
  (server as any)._currentSession = session;
  await transport.handleRequest(req, res);
};

app.get("/mcp", handleSessionRequest);

app.delete("/mcp", handleSessionRequest);

app.listen(3000, () => {
  console.log("Spotify MCP server is running on http://localhost:3000");
});
