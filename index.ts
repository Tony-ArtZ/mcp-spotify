import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { oAuthDiscoveryMetadata } from "better-auth/plugins";
import { toNodeHandler } from "better-auth/node";
import { randomUUIDv7 } from "bun";
import express from "express";
import { auth } from "./auth";
import db from "./db";
import { eq } from "drizzle-orm";
import { account } from "./db/schema";

const server = new McpServer({
  name: "My MCP Server",
  version: "1.0.0",
});

server.registerTool(
  "getUserInfo",
  {
    title: "Get User Info",
    description:
      "Retrieves information about the authenticated user from GitHub.",
  },
  async () => {
    const session = (server as any)._currentSession;
    if (!session) {
      throw new Error("No authenticated session found");
    }

    return {
      content: [
        {
          type: "text",
          text: `User ID: ${session.userId}`,
        },
        {
          type: "text",
          text: `Email: ${session.email || "No email provided"}`,
        },
        {
          type: "text",
          text: `Username: ${session.username || "No username provided"}`,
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
  console.log("MCP server is running on http://localhost:3000");
});
