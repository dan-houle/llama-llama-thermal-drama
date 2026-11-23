import { mock, type Mock } from 'node:test';
import type { Logger } from './Logger.ts';
import type { LogLevel } from './types/LogLevel.ts';

// Stands in for Logger. Each level is a mock function that writes nothing, so a test checks the
// fields and message it was called with.
export function buildLoggerMock(): Logger & Record<LogLevel, Mock<Logger['info']>> {
  const levels: Record<LogLevel, Mock<Logger['info']>> = {
    trace: mock.fn<Logger['info']>(),
    debug: mock.fn<Logger['info']>(),
    info: mock.fn<Logger['info']>(),
    warn: mock.fn<Logger['info']>(),
    error: mock.fn<Logger['info']>(),
    fatal: mock.fn<Logger['info']>(),
  };
  // Logger's private fields keep any other object from passing as one, and the code under test
  // calls only its levels.
  return levels as unknown as Logger & typeof levels;
}
