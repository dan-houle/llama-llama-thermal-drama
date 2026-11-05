// Logging proxy between Claude Code and llama-server, and the only way to it
// from the agent. Forwards what gate.ts allows, adding the server's key,
// streams each response back as it arrives, and writes one JSON record per
// request to logs/gateway/<run>/, refused ones included. One rewrite:
// mid-conversation system messages become user messages (see fold-system.ts),
// and the record says so.
// Usage: docker compose up, or pnpm --filter ltd-gateway start without Docker
//   GATEWAY_HOST         address to listen on (default 127.0.0.1)
//   GATEWAY_PORT         port to listen on (default 9930)
//   UPSTREAM_HOST        llama-server's host (default 127.0.0.1)
//   UPSTREAM_PORT        llama-server's port (default 9931)
//   GATEWAY_FOLD_SYSTEM  set to 0 to forward system messages unchanged
//   GATEWAY_CLIENT_TOKEN the token clients must send (required)
//   GATEWAY_KEY_FILE     llama-server's key
//                        (default ~/.config/ltd/llama-api-key)
import { createServer, request as upstreamRequest } from "node:http";
import type {
  IncomingHttpHeaders,
  IncomingMessage,
  ServerResponse,
} from "node:http";
import { mkdirSync, readFileSync, writeFile } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { foldSystemMessages, isMessage } from "./fold-system.ts";
import { refusalFor, withServerKey } from "./gate.ts";

const listenHost = process.env.GATEWAY_HOST ?? "127.0.0.1";
const listenPort = Number(process.env.GATEWAY_PORT ?? 9930);
const upstreamHost = process.env.UPSTREAM_HOST ?? "127.0.0.1";
const upstreamPort = Number(process.env.UPSTREAM_PORT ?? 9931);
const foldEnabled = process.env.GATEWAY_FOLD_SYSTEM !== "0";
const clientToken = process.env.GATEWAY_CLIENT_TOKEN ?? "";
const keyFile =
  process.env.GATEWAY_KEY_FILE ?? join(homedir(), ".config/ltd/llama-api-key");

if (clientToken === "") {
  console.error("gateway: GATEWAY_CLIENT_TOKEN is not set");
  process.exit(1);
}
const serverKey = readServerKey();

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
// Created with the first record, so a gateway that served no requests leaves
// nothing behind.
const runDir = join(repoRoot, "logs", "gateway", timestamp(new Date()));

// Headers that may carry credentials. Their values never reach the logs.
const secretHeaders = new Set([
  "authorization",
  "x-api-key",
  "proxy-authorization",
  "cookie",
]);

type ExchangeRecord = {
  seq: number;
  started_at: string;
  timings_ms: { headers?: number; first_byte?: number; end?: number };
  request: {
    method: string;
    path: string;
    headers: IncomingHttpHeaders;
    body: unknown;
  };
  // Present only when the gate refused the request.
  refused?: boolean;
  // Present only when the fold rule changed the request.
  folded?: number[];
  forwarded_body?: unknown;
  response?: {
    status: number;
    headers: IncomingHttpHeaders;
    body: string;
  };
  error?: string;
};

let lastSeq = 0;

const server = createServer((req, res) => {
  const seq = ++lastSeq;
  const startedAt = new Date();
  const chunks: Buffer[] = [];
  req.on("data", (chunk: Buffer) => chunks.push(chunk));
  req.on("end", () => {
    try {
      forward(seq, startedAt, req, Buffer.concat(chunks), res);
    } catch (err) {
      // One bad request must not take the gateway down: every session's
      // requests go through this process.
      console.error(`gateway: request ${seq} failed: ${(err as Error).message}`);
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "application/json" });
      }
      res.end(
        JSON.stringify({ error: { type: "gateway_error", message: "gateway failed" } }),
      );
    }
  });
});

server.on("error", (err) => {
  console.error(`gateway: cannot listen on ${listenHost}:${listenPort}: ${err.message}`);
  process.exit(1);
});

server.listen(listenPort, listenHost, () => {
  console.log(
    `gateway: ${listenHost}:${listenPort} -> ${upstreamHost}:${upstreamPort}, ` +
      `fold ${foldEnabled ? "on" : "off"}, logging to ${runDir}`,
  );
});

function forward(
  seq: number,
  startedAt: Date,
  req: IncomingMessage,
  body: Buffer,
  res: ServerResponse,
): void {
  const t0 = performance.now();
  const elapsed = () => Math.round(performance.now() - t0);
  const record: ExchangeRecord = {
    seq,
    started_at: startedAt.toISOString(),
    timings_ms: {},
    request: {
      method: req.method ?? "GET",
      path: req.url ?? "/",
      headers: redact(req.headers),
      body: bodyForLog(body),
    },
  };

  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    record.timings_ms.end = elapsed();
    writeRecord(record);
  };

  const refusal = refusalFor(
    record.request.method,
    record.request.path,
    req.headers,
    clientToken,
  );
  if (refusal) {
    const answer = JSON.stringify({
      error: { type: "gateway_error", message: refusal.message },
    });
    res.writeHead(refusal.status, { "content-type": "application/json" });
    res.end(answer);
    record.refused = true;
    record.response = { status: refusal.status, headers: {}, body: answer };
    finish();
    return;
  }

  const forwardBody = foldRequest(record, body);

  // The body is forwarded as one buffer, so send its exact length rather than
  // whatever framing the client used.
  const headers = withServerKey(req.headers, serverKey);
  delete headers["transfer-encoding"];
  headers["content-length"] = String(forwardBody.length);

  const upstream = upstreamRequest(
    {
      host: upstreamHost,
      port: upstreamPort,
      method: record.request.method,
      path: record.request.path,
      headers,
    },
    (upRes) => {
      record.timings_ms.headers = elapsed();
      res.writeHead(upRes.statusCode ?? 502, upRes.headers);
      const responseChunks: Buffer[] = [];
      upRes.on("data", (chunk: Buffer) => {
        if (responseChunks.length === 0) record.timings_ms.first_byte = elapsed();
        responseChunks.push(chunk);
        res.write(chunk);
      });
      upRes.on("end", () => {
        res.end();
        record.response = {
          status: upRes.statusCode ?? 0,
          headers: upRes.headers,
          body: Buffer.concat(responseChunks).toString("utf8"),
        };
        finish();
      });
      upRes.on("error", (err) => {
        record.error = `upstream response: ${err.message}`;
        res.destroy();
        finish();
      });
    },
  );

  upstream.on("error", (err) => {
    record.error = `upstream request: ${err.message}`;
    if (!res.headersSent) {
      res.writeHead(502, { "content-type": "application/json" });
    }
    res.end(
      JSON.stringify({ error: { type: "gateway_error", message: err.message } }),
    );
    finish();
  });

  // If the client goes away mid-response (e.g. you interrupt Claude Code),
  // drop the upstream connection too, so llama-server stops generating.
  res.on("close", () => {
    if (!res.writableFinished) {
      record.error = "client closed the connection before the response ended";
      upstream.destroy();
      finish();
    }
  });

  upstream.end(forwardBody);
}

// Applies the fold rule to Messages API requests (including count_tokens,
// which renders the same template). Returns the body to forward: the
// original bytes unless something was folded. A body whose `messages` isn't
// an array of messages is forwarded as it is, for llama-server to reject.
function foldRequest(record: ExchangeRecord, body: Buffer): Buffer {
  if (
    !foldEnabled ||
    record.request.method !== "POST" ||
    !record.request.path.startsWith("/v1/messages")
  ) {
    return body;
  }
  const parsed = record.request.body;
  if (typeof parsed !== "object" || parsed === null) return body;
  const { messages } = parsed as { messages?: unknown };
  if (!Array.isArray(messages) || !messages.every(isMessage)) return body;
  const result = foldSystemMessages(messages);
  if (result.folded.length === 0) return body;
  const rewritten = { ...parsed, messages: result.messages };
  record.folded = result.folded;
  record.forwarded_body = rewritten;
  return Buffer.from(JSON.stringify(rewritten));
}

function redact(headers: IncomingHttpHeaders): IncomingHttpHeaders {
  const copy = { ...headers };
  for (const name of Object.keys(copy)) {
    if (secretHeaders.has(name)) copy[name] = "<redacted>";
  }
  return copy;
}

// Parsed JSON when the body is JSON, so the log stays readable; the raw text
// otherwise.
function bodyForLog(body: Buffer): unknown {
  if (body.length === 0) return null;
  const text = body.toString("utf8");
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function writeRecord(record: ExchangeRecord): void {
  // The class is a request header, so it's sanitized and cut short before it
  // becomes part of a file name.
  const requestClass = String(
    record.request.headers["x-claude-code-request-class"] ?? "none",
  )
    .replace(/[^a-z0-9-]/gi, "_")
    .slice(0, 40);
  const name = `${String(record.seq).padStart(4, "0")}-${requestClass}.json`;
  // The write runs in the background, so a large record doesn't hold up the
  // other slot's stream while it goes to disk. Serializing it still does.
  try {
    mkdirSync(runDir, { recursive: true });
    const text = JSON.stringify(record, null, 2) + "\n";
    writeFile(join(runDir, name), text, (err) => {
      if (err) console.error(`gateway: could not write ${name}: ${err.message}`);
    });
  } catch (err) {
    console.error(`gateway: could not write ${name}: ${(err as Error).message}`);
  }
  const seconds = ((record.timings_ms.end ?? 0) / 1000).toFixed(1);
  const status = record.response?.status ?? "---";
  const folds = record.folded ? ` folded=${record.folded.join(",")}` : "";
  const refused = record.refused ? " refused" : "";
  const error = record.error ? ` error: ${record.error}` : "";
  console.log(
    `${name.slice(0, 4)} ${requestClass} ${record.request.method} ` +
      `${record.request.path} ${status} ${seconds}s${refused}${folds}${error}`,
  );
}

// llama-server's key, read once at startup. It only ever goes in the headers
// of an upstream request, never in a record.
function readServerKey(): string {
  let key = "";
  try {
    key = readFileSync(keyFile, "utf8").trim();
  } catch (err) {
    console.error(`gateway: cannot read ${keyFile}: ${(err as Error).message}`);
    process.exit(1);
  }
  if (key === "") {
    console.error(`gateway: ${keyFile} is empty`);
    process.exit(1);
  }
  return key;
}

// UTC as YYYYMMDD-HHMMSS, matching the llama-server log dirs.
function timestamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-` +
    `${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`
  );
}
