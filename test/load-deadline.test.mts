import assert from 'node:assert/strict';
import test from 'node:test';
import { beginFirstPaint, loadDeadline, shareLoadClock, trackResponse } from '../src/runtime/request.ts';

test('only bytes from the active load extend its deadline, up to three minutes', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const active = new AbortController();
  const renderer = new AbortController();
  const stalled = new AbortController();
  const cancelActive = loadDeadline(active.signal, () => active.abort());
  const cancelStalled = loadDeadline(stalled.signal, () => stalled.abort());
  shareLoadClock(renderer.signal, active.signal);
  let stream;
  const response = new Response(new ReadableStream({ start(controller) { stream = controller; } }));
  const reader = trackResponse(response, renderer.signal).body.getReader();
  try {
    for (let seconds = 10; seconds < 180; seconds += 10) {
      t.mock.timers.tick(10_000);
      stream.enqueue(new Uint8Array([1]));
      await reader.read();
      assert.equal(active.signal.aborted, false);
      assert.equal(stalled.signal.aborted, seconds >= 15);
    }
    t.mock.timers.tick(10_000);
    assert.equal(active.signal.aborted, true);
  } finally {
    cancelActive();
    cancelStalled();
    await reader.cancel();
  }
});

test('cold rendering gets one bounded paint phase without extending network requests', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const load = new AbortController(), renderer = new AbortController(), network = new AbortController();
  const cleanup = loadDeadline(load.signal, () => load.abort());
  const stalled = loadDeadline(network.signal, () => network.abort());
  try {
    shareLoadClock(renderer.signal, load.signal);
    t.mock.timers.tick(10_000);
    beginFirstPaint(renderer.signal);
    t.mock.timers.tick(18_000);
    assert.equal(load.signal.aborted, false);
    assert.equal(network.signal.aborted, true);
    beginFirstPaint(renderer.signal);
    t.mock.timers.tick(26_999);
    assert.equal(load.signal.aborted, false);
    t.mock.timers.tick(1);
    assert.equal(load.signal.aborted, true);
  } finally {
    cleanup();
    stalled();
  }
});
