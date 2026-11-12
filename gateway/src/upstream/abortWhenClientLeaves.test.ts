import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { ServerResponse } from 'node:http';
import { abortWhenClientLeaves } from './abortWhenClientLeaves.ts';

// A response with only what abortWhenClientLeaves reads: its close event and writableFinished.
function fakeResponse(writableFinished: boolean): ServerResponse {
  return Object.assign(new EventEmitter(), { writableFinished }) as unknown as ServerResponse;
}

test('aborts when the response closes before it has finished', () => {
  const response = fakeResponse(false);
  const signal = abortWhenClientLeaves(response);
  assert.equal(signal.aborted, false);
  response.emit('close');
  assert.equal(signal.aborted, true);
});

test("doesn't abort when the response closes after it has finished", () => {
  const response = fakeResponse(true);
  const signal = abortWhenClientLeaves(response);
  response.emit('close');
  assert.equal(signal.aborted, false);
});
