// How long a tunnel waits for its client: for the TLS handshake, then for a request's head whenever
// no request is in progress, so a client can't hold the tunnel by sending a head a byte at a time.
// A TLS socket made by hand has no handshake limit of its own, and Node limits a request's head
// only on a server that listens.
export class ClientWaitTimer {
  private readonly handshakeTimeoutMs: number;
  private readonly requestHeadTimeoutMs: number;
  private readonly onTimeout: (error: Error) => void;
  private requestsInProgress = 0;
  private stopped = false;
  private timer: NodeJS.Timeout | undefined;

  constructor({
    handshakeTimeoutMs,
    requestHeadTimeoutMs,
    onTimeout,
  }: {
    handshakeTimeoutMs: number;
    requestHeadTimeoutMs: number;
    onTimeout: (error: Error) => void;
  }) {
    this.handshakeTimeoutMs = handshakeTimeoutMs;
    this.requestHeadTimeoutMs = requestHeadTimeoutMs;
    this.onTimeout = onTimeout;
  }

  handshakeStarted(): void {
    this.waitFor(
      this.handshakeTimeoutMs,
      `TLS handshake took over ${this.handshakeTimeoutMs / 1000} s`,
    );
  }

  handshakeEnded(): void {
    this.waitForRequestHead();
  }

  requestStarted(): void {
    this.requestsInProgress += 1;
    clearTimeout(this.timer);
  }

  // A request can end after the tunnel has closed and stopped the timer.
  requestEnded(): void {
    this.requestsInProgress -= 1;
    if (this.requestsInProgress === 0 && !this.stopped) {
      this.waitForRequestHead();
    }
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  private waitForRequestHead(): void {
    this.waitFor(
      this.requestHeadTimeoutMs,
      `no request head within ${this.requestHeadTimeoutMs / 1000} s`,
    );
  }

  private waitFor(timeoutMs: number, message: string): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.onTimeout(new Error(message));
    }, timeoutMs);
  }
}
