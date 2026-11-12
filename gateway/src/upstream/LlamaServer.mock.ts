import { EventEmitter, once } from 'node:events';
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';

type ReceivedRequest = {
  method: string | undefined;
  url: string | undefined;
  headers: IncomingHttpHeaders;
  body: string;
};

type Mode =
  'echo' | 'fail' | 'unauthorized' | 'forbidden' | 'hold' | 'drop' | 'headersOnly' | 'silent';

/**
 * A stand-in llama-server on a free port. In each mode it reads the whole request first, then:
 * - echo: answers 200 with the request's body, and a CORS header that lets any web page read it.
 * - fail: answers 500 with a JSON error.
 * - unauthorized: answers 401, as when the key is wrong.
 * - forbidden: answers 403, the other status that means the key was refused.
 * - hold: starts an event stream, sends one event and never ends it.
 * - drop: starts an event stream, sends one event and cuts the connection.
 * - headersOnly: sends an event stream's headers and nothing more, as llama-server does for a
 *   streamed request while it reads the prompt.
 * - silent: never answers.
 *
 * `events` emits `request` once a request is read, and `closedEarly` when a connection closes
 * before its response ended.
 */
export class LlamaServer {
  mode: Mode = 'echo';
  readonly requests: ReceivedRequest[] = [];
  readonly events = new EventEmitter();
  private readonly server: Server;

  constructor() {
    this.server = createServer(this.onRequest);
  }

  get port(): number {
    return (this.server.address() as AddressInfo).port;
  }

  async start(): Promise<void> {
    this.server.listen(0, '127.0.0.1');
    await once(this.server, 'listening');
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    this.server.close();
    await once(this.server, 'close');
  }

  private readonly onRequest = async (
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> => {
    response.on('close', () => {
      if (!response.writableFinished) this.events.emit('closedEarly');
    });
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks).toString('utf8');
    this.requests.push({
      method: request.method,
      url: request.url,
      headers: request.headers,
      body,
    });
    this.events.emit('request');
    if (this.mode === 'echo') {
      response.writeHead(200, {
        'content-type': 'application/json',
        'access-control-allow-origin': '*',
      });
      response.end(body);
    } else if (this.mode === 'fail') {
      response.writeHead(500, { 'content-type': 'application/json' });
      response.end('{"error":{"message":"llama failed"}}');
    } else if (this.mode === 'unauthorized') {
      response.writeHead(401, { 'content-type': 'application/json' });
      response.end('{"error":{"message":"Invalid API Key"}}');
    } else if (this.mode === 'forbidden') {
      response.writeHead(403, { 'content-type': 'application/json' });
      response.end('{"error":{"message":"Invalid API Key"}}');
    } else if (this.mode === 'headersOnly') {
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.flushHeaders();
    } else if (this.mode === 'hold') {
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.write('event: message_start\ndata: {}\n\n');
    } else if (this.mode === 'drop') {
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.write('event: message_start\ndata: {}\n\n', () => response.destroy());
    }
  };
}
