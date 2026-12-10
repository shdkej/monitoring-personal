const NORMAL_INTERVAL = 15 * 60_000;
const FIRST_RETRY = 30_000;
const WARMUP_LIMIT = 2 * 60_000;

function startPosthogPoll(refresh, reportError, schedule = setTimeout) {
  let initialized = false;
  let retryDelay = FIRST_RETRY;

  async function run() {
    let delay = NORMAL_INTERVAL;
    try {
      await refresh();
      initialized = true;
      retryDelay = FIRST_RETRY;
    } catch (error) {
      reportError(error);
      delay = retryDelay;
      retryDelay = Math.min(2 * retryDelay, NORMAL_INTERVAL);
    }
    schedule(run, delay);
  }

  void run();
  return {get initialized() { return initialized; }};
}

function readyToServe(polls, elapsed) {
  // A prolonged PostHog outage must not take other sources off the shared Service.
  return polls.every(poll => poll.initialized) || elapsed >= WARMUP_LIMIT;
}

module.exports = {startPosthogPoll, readyToServe};
