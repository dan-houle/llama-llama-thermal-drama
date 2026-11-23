import { mock, type Mock } from 'node:test';
import type { Logger } from 'ltd-logger/types/Logger';
import type { LogLevel } from 'ltd-logger/types/LogLevel';

// Stands in for Logger. Each level is a mock function that writes nothing, so a test checks the
// fields and message it was called with.
export function buildLoggerMock(): Logger & Record<LogLevel, Mock<Logger['info']>> {
  return {
    trace: mock.fn<Logger['info']>(),
    debug: mock.fn<Logger['info']>(),
    info: mock.fn<Logger['info']>(),
    warn: mock.fn<Logger['info']>(),
    error: mock.fn<Logger['info']>(),
    fatal: mock.fn<Logger['info']>(),
  };
}
