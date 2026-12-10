const test = require('node:test');
const assert = require('node:assert/strict');
const {startPosthogPoll, readyToServe} = require('./posthog-poll');

test('a failed cold start retries, then returns to the normal interval after success', async () => {
  const pending = [];
  let rejectFirst, fail = true;
  const errors = [];
  let attempts = 0;
  const poll = startPosthogPoll(async () => {
    attempts++;
    if (attempts === 1) return new Promise((_resolve, reject) => { rejectFirst = reject; });
    if (fail) throw Error('offline');
  }, error => errors.push(error.message), (run, delay) => pending.push({run, delay}));

  assert.equal(pending.length, 0);
  assert.equal(poll.initialized, false);
  rejectFirst(Error('offline'));
  await new Promise(resolve => setImmediate(resolve));
  for (const delay of [30, 60, 120, 240, 480, 900, 900]) {
    assert.equal(pending.length, 1);
    assert.equal(pending[0].delay, delay * 1000);
    await pending.shift().run();
  }
  assert.equal(poll.initialized, false);
  fail = false;
  await pending.shift().run();
  assert.equal(poll.initialized, true);
  assert.equal(pending[0].delay, 15 * 60_000);
  fail = true;
  await pending.shift().run();
  assert.equal(pending[0].delay, 30_000);
  assert.equal(poll.initialized, true);
  assert.equal(errors.length, attempts - 1);
});

test('readiness waits for both initial collections with a deadline for independent feeds', () => {
  const polls = [{initialized: true}, {initialized: false}];
  assert.equal(readyToServe(polls, 119_999), false);
  assert.equal(readyToServe(polls, 120_000), true);
  polls[1].initialized = true;
  assert.equal(readyToServe(polls, 2_000), true);
});
