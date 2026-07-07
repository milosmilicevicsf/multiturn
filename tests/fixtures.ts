import { test as base } from '@playwright/test';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';

/** A request the fixture server received, recorded for assertions. */
export interface RecordedRequest {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  /** Parsed JSON body if the payload was valid JSON, otherwise the raw string. */
  body: unknown;
}

/** One scripted response the fixture server should serve. */
export interface ScriptedResponse {
  /** HTTP status code. Default: 200. */
  status?: number;
  /** Extra response headers. `content-type: application/json` is set unless overridden. */
  headers?: Record<string, string>;
  /** Response body. Objects are JSON-stringified; strings are sent verbatim. Default: `{ reply: 'ok' }`. */
  body?: unknown;
  /** Delay before responding, in ms — for timeout tests. Default: 0. */
  delayMs?: number;
}

/**
 * A real `node:http` server on an ephemeral port, scripted per test.
 * Responses are served from a FIFO queue via `respond()`; when the
 * queue is empty it serves `200 { reply: 'ok' }`. Every request is
 * recorded on `requests` for assertions on request building.
 */
export class TestAgentServer {
  readonly requests: RecordedRequest[] = [];
  private readonly queue: ScriptedResponse[] = [];

  private constructor(
    private readonly server: http.Server,
    readonly baseUrl: string
  ) {}

  static async start(): Promise<TestAgentServer> {
    const server = http.createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const instance = new TestAgentServer(server, `http://127.0.0.1:${port}`);
    server.on('request', (req, res) => void instance.handle(req, res));
    return instance;
  }

  /** Queue one or more responses, served in order across subsequent requests. */
  respond(...responses: ScriptedResponse[]): void {
    this.queue.push(...responses);
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.server.close((err) => (err ? reject(err) : resolve()));
      // don't wait out keep-alive sockets left behind by aborted (timeout-test) requests
      this.server.closeAllConnections();
    });
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const rawBody = Buffer.concat(chunks).toString('utf8');
    let body: unknown = rawBody;
    try {
      body = rawBody.length > 0 ? JSON.parse(rawBody) : undefined;
    } catch {
      // keep the raw string when it isn't JSON
    }
    this.requests.push({
      method: req.method ?? '',
      url: req.url ?? '',
      headers: req.headers,
      body,
    });

    const scripted = this.queue.shift() ?? {};
    const { status = 200, headers = {}, body: responseBody = { reply: 'ok' }, delayMs = 0 } = scripted;
    if (delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    res.writeHead(status, { 'content-type': 'application/json', ...headers });
    res.end(typeof responseBody === 'string' ? responseBody : JSON.stringify(responseBody));
  }
}

/** Playwright test extended with a per-test `server` fixture. */
export const test = base.extend<{ server: TestAgentServer }>({
  // eslint-disable-next-line no-empty-pattern
  server: async ({}, use) => {
    const server = await TestAgentServer.start();
    await use(server);
    await server.stop();
  },
});

export { expect } from '@playwright/test';
