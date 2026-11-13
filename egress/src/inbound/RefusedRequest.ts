// A request that may not go out: answered 403, and logged with a sample of
// the body it tried to send.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { MAX_REQUEST_BODY } from '../limits.ts';
import { BodySample } from '../log/BodySample.ts';
import { denial } from '../log/logRecord.ts';
import type { Arrival } from '../log/types/Arrival.ts';
import type { LogSink } from '../log/types/LogSink.ts';
import { sendText } from './sendText.ts';

export class RefusedRequest {
  private readonly req: IncomingMessage;
  private readonly res: ServerResponse;
  private readonly arrival: Arrival;
  private readonly reason: string;
  private readonly log: LogSink;
  private readonly body = new BodySample();
  private answered = false;

  constructor(
    req: IncomingMessage,
    res: ServerResponse,
    arrival: Arrival,
    reason: string,
    log: LogSink,
  ) {
    this.req = req;
    this.res = res;
    this.arrival = arrival;
    this.reason = reason;
    this.log = log;
  }

  // Answers once the body has arrived, or as soon as it passes the limit,
  // closing the connection.
  answerAfterBody(): void {
    this.req.on('data', this.onBody);
    this.req.on('end', this.answer);
    this.req.on('error', this.answer);
  }

  // Answers at once and closes the connection, leaving the body unread.
  answerNow(): void {
    this.answerAndClose();
  }

  private readonly onBody = (chunk: Buffer): void => {
    if (this.answered) return;
    this.body.add(chunk);
    if (this.body.size > MAX_REQUEST_BODY) this.answerAndClose();
  };

  private answerAndClose(): void {
    this.res.once('finish', this.destroyRequest);
    this.answer();
  }

  private readonly answer = (): void => {
    if (this.answered) return;
    this.answered = true;
    this.log.write({
      ...this.arrival,
      ...denial(this.reason, 403, this.body.forLog()),
    });
    sendText(this.res, 403, this.reason);
  };

  private readonly destroyRequest = (): void => {
    this.req.destroy();
  };
}
