const fs = require('node:fs');
const groups = require('./market-trends-keywords.json');
const DAY = 86400000;
const MAX_GROUPS_PER_REQUEST = 5;

function completedWeeks(now) {
  const kst = new Date(now + 9 * 3600000);
  const today = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate());
  const end = today - ((kst.getUTCDay() + 6) % 7 + 1) * DAY;
  const date = value => new Date(value).toISOString().slice(0, 10);
  return {startDate: date(end - 363 * DAY), endDate: date(end)};
}

function toSnapshot(raw, now, requestedGroups = groups) {
  const period = completedWeeks(now);
  const invalid = () => {throw Error('Invalid Naver search trend response');};
  if (raw?.startDate !== period.startDate || raw.endDate !== period.endDate ||
      raw.timeUnit !== 'week' || !Array.isArray(raw.results) || raw.results.length !== requestedGroups.length) invalid();
  const names = requestedGroups.map(group => group.groupName);
  const rows = Array.from({length: 52}, (_, index) => ({
    time: new Date(Date.parse(period.startDate) + index * 7 * DAY).toISOString().slice(0, 10) + 'T00:00:00+09:00',
    ...Object.fromEntries(names.map(name => [name, null])),
  }));
  const byDate = new Map(rows.map(row => [row.time.slice(0, 10), row]));
  const seenGroups = new Set();
  for (const result of raw.results) {
    if (!names.includes(result.title) || seenGroups.has(result.title) || !Array.isArray(result.data)) invalid();
    seenGroups.add(result.title);
    const seenDates = new Set();
    for (const point of result.data) {
      if (!byDate.has(point.period) || seenDates.has(point.period) ||
          typeof point.ratio !== 'number' || !Number.isFinite(point.ratio) || point.ratio < 0 || point.ratio > 100) invalid();
      seenDates.add(point.period);
      byDate.get(point.period)[result.title] = point.ratio;
    }
  }
  return {source: 'Naver DataLab', sourceUrl: 'https://datalab.naver.com/keyword/trendSearch.naver',
    observedAt: new Date(now).toISOString(), ...period, timeUnit: 'week',
    normalization: 'Shared maximum across requested keywords and period = 100', groups: requestedGroups, rows};
}

// Including the previous maximum in the next request puts that response on the
// combined scale. Its value in the same week gives the factor for all earlier rows.
async function fetchSnapshot(now, fetchImpl, id, secret) {
  async function fetchGroups(requestedGroups) {
    const response = await fetchImpl('https://openapi.naver.com/v1/datalab/search', {
      method: 'POST', signal: AbortSignal.timeout(20000),
      headers: {'Content-Type': 'application/json', 'X-Naver-Client-Id': id, 'X-Naver-Client-Secret': secret},
      body: JSON.stringify({...completedWeeks(now), timeUnit: 'week', keywordGroups: requestedGroups}),
    });
    if (!response.ok) throw Error('Naver search trend request failed');
    return toSnapshot(await response.json(), now, requestedGroups);
  }

  const snapshot = await fetchGroups(groups.slice(0, MAX_GROUPS_PER_REQUEST));
  while (snapshot.groups.length < groups.length) {
    let peak = 0, peakWeek = 0, reference = snapshot.groups[0];
    for (const [week, row] of snapshot.rows.entries()) {
      for (const group of snapshot.groups) {
        if (row[group.groupName] > peak) {
          peak = row[group.groupName];
          peakWeek = week;
          reference = group;
        }
      }
    }
    const extra = groups.slice(snapshot.groups.length, snapshot.groups.length + MAX_GROUPS_PER_REQUEST - 1);
    // Without positive observations in the previous batch, only the extra
    // groups can set the new maximum. Previous nulls and zeros stay as reported.
    const batch = await fetchGroups(peak > 0 ? [reference, ...extra] : extra);
    const referenceValue = batch.rows[peakWeek][reference.groupName];
    if (peak > 0 && !(referenceValue > 0)) throw Error('Missing common Naver search trend observation');
    const scale = peak > 0 ? referenceValue / peak : 1;
    for (const [week, row] of snapshot.rows.entries()) {
      for (const {groupName} of snapshot.groups) {
        if (row[groupName] !== null) row[groupName] *= scale;
      }
      for (const {groupName} of extra) row[groupName] = batch.rows[week][groupName];
    }
    snapshot.groups.push(...extra);
  }
  return snapshot;
}

function readCredentials() {
  return {
    id: fs.readFileSync('/etc/market-trends/client-id', 'utf8').trim(),
    secret: fs.readFileSync('/etc/market-trends/client-secret', 'utf8').trim(),
  };
}

function createMarketTrends({clock = Date.now, fetchImpl = fetch, readCredentials: credentials = readCredentials} = {}) {
  let snapshot = null, lastSuccessAt = 0, lastAttemptAt = null, failed = false;
  return {
    get current() {return snapshot && clock() - lastSuccessAt <= 3 * DAY ? snapshot : null;},
    get lastSuccessAt() {return lastSuccessAt;},
    get failed() {return failed;},
    async refresh() {
      const now = clock();
      if (lastAttemptAt !== null && now - lastAttemptAt < (failed ? DAY / 4 : DAY)) return !failed;
      lastAttemptAt = now;
      try {
        const {id, secret} = credentials();
        if (!id || !secret) throw Error('Missing Naver credentials');
        snapshot = await fetchSnapshot(now, fetchImpl, id, secret);
        lastSuccessAt = now;
        failed = false;
        return true;
      } catch {
        // Never log response bodies, credentials or request headers.
        failed = true;
        return false;
      }
    },
  };
}

module.exports = {completedWeeks, toSnapshot, createMarketTrends};
