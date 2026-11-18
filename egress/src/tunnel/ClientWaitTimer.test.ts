import { test, type Mock, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { ClientWaitTimer } from './ClientWaitTimer.ts';

// Timers are mocked, so each test moves the clock itself.
function setUp(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const onTimeout = t.mock.fn<(error: Error) => void>();
  const clientWaitTimer = new ClientWaitTimer({
    handshakeTimeoutMs: 300,
    requestHeadTimeoutMs: 200,
    onTimeout,
  });
  return { clientWaitTimer, onTimeout };
}

function timeoutMessages(onTimeout: Mock<(error: Error) => void>): string[] {
  return onTimeout.mock.calls.map((call) => call.arguments[0].message);
}

test("doesn't wait until the handshake has started", (t) => {
  const { onTimeout } = setUp(t);
  t.mock.timers.tick(1000);
  assert.deepEqual(timeoutMessages(onTimeout), []);
});

test('reports a TLS handshake that takes too long', (t) => {
  const { clientWaitTimer, onTimeout } = setUp(t);
  clientWaitTimer.handshakeStarted();
  t.mock.timers.tick(299);
  assert.deepEqual(timeoutMessages(onTimeout), []);
  t.mock.timers.tick(1);
  assert.deepEqual(timeoutMessages(onTimeout), ['TLS handshake took over 0.3 s']);
});

test('waits for a request head once the handshake has ended, and not before', (t) => {
  const { clientWaitTimer, onTimeout } = setUp(t);
  clientWaitTimer.handshakeStarted();
  t.mock.timers.tick(250);
  clientWaitTimer.handshakeEnded();
  // Past the handshake limit, which no longer runs.
  t.mock.timers.tick(199);
  assert.deepEqual(timeoutMessages(onTimeout), []);
  t.mock.timers.tick(1);
  assert.deepEqual(timeoutMessages(onTimeout), ['no request head within 0.2 s']);
});

test('holds while either of two requests is in progress, then waits again', (t) => {
  const { clientWaitTimer, onTimeout } = setUp(t);
  clientWaitTimer.handshakeStarted();
  clientWaitTimer.handshakeEnded();
  clientWaitTimer.requestStarted();
  clientWaitTimer.requestStarted();
  clientWaitTimer.requestEnded();
  t.mock.timers.tick(1000);
  assert.deepEqual(timeoutMessages(onTimeout), []);

  clientWaitTimer.requestEnded();
  t.mock.timers.tick(200);
  assert.deepEqual(timeoutMessages(onTimeout), ['no request head within 0.2 s']);
});

test("doesn't wait again for a request that ends once it's stopped", (t) => {
  const { clientWaitTimer, onTimeout } = setUp(t);
  clientWaitTimer.handshakeStarted();
  clientWaitTimer.handshakeEnded();
  clientWaitTimer.requestStarted();
  clientWaitTimer.stop();
  clientWaitTimer.requestEnded();
  t.mock.timers.tick(1000);
  assert.deepEqual(timeoutMessages(onTimeout), []);
});

test("doesn't fire once stopped", (t) => {
  const { clientWaitTimer, onTimeout } = setUp(t);
  clientWaitTimer.handshakeStarted();
  clientWaitTimer.stop();
  t.mock.timers.tick(1000);
  assert.deepEqual(timeoutMessages(onTimeout), []);
});
