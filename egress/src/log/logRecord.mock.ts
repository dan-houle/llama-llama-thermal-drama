import type { LogRecord } from './types/LogRecord.ts';

// A refused request's record, with the given fields changed.
export function sampleRecord(changes: Partial<LogRecord> = {}): LogRecord {
  return {
    time: '2026-11-07T12:00:00.000Z',
    decision: 'deny',
    reason: "Host doesn't match the tunnel",
    method: 'GET',
    connect: 'registry.npmjs.org:443',
    sni: 'registry.npmjs.org',
    host: 'discord.com',
    path: '/x',
    status: 403,
    bytes: null,
    address: null,
    headers: [],
    body: null,
    ...changes,
  };
}
