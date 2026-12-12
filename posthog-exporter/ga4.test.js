const test = require('node:test');
const assert = require('node:assert/strict');
const {Registry} = require('prom-client');
const {registerGA4} = require('./ga4');

test('GA4 counts come from the API cache, keep observed zero, and expire old observations', async () => {
  let now = Date.parse('2026-11-26T02:00:00Z');
  const registry = new Registry();
  const observed = Date.parse('2026-11-26T01:00:00Z');
  const sample = {scope: 'app', observedAt: '2026-11-26T01:00:00Z', observed, status: 'ok', values: {newUsers: 0, sessions: 3}};
  registerGA4(registry, {clock: () => now,
    api: {ga4: new Map([['app', sample], ['other', {scope: 'other', observed, status: 'unavailable'}]])}});
  const data = () => registry.getSingleMetric('ga4_app_rolling7d_count').get().then(metric => metric.values);
  assert.deepEqual((await data()).map(row => [row.labels.scope, row.labels.metric, row.value]),
    [['app', 'newUsers', 0], ['app', 'sessions', 3]]);
  now += 30 * 3600 * 1000;
  assert.deepEqual(await data(), []);
});

test('channel totals are independently verified, finite, and expire with the private observation', async () => {
  let now = Date.parse('2026-11-26T02:00:00Z');
  const measured = {scope: 'app', observedAt: '2026-11-26T01:00:00Z', sessions: 5,
    status: 'unavailable', channelSessions: {Direct: 3, Referral: 2}};
  const report = {schemaVersion: 1, rows: [measured, {...measured, scope: 'mismatch', sessions: 3},
    {...measured, scope: 'invalid', channelSessions: {Direct: 5.5, Referral: -0.5}},
    {...measured, scope: 'no-events', sessions: 0, status: 'no_sessions', channelSessions: {}}]};
  const registry = new Registry();
  registerGA4(registry, {clock: () => now, readEngagement: () => JSON.stringify(report)});
  const get = () => registry.getSingleMetric('ga4_app_channel_sessions').get().then(m => m.values);
  assert.deepEqual((await get()).map(r => [r.labels.scope, r.labels.channel, r.value]),
    [['app', 'Direct', 3], ['app', 'Referral', 2]]);
  now += 31 * 3600 * 1000;
  assert.deepEqual(await get(), []);
});

test('Instagram handling preserves observed zero, separates app/handle and drops missing or stale data', async () => {
  const at = '2026-11-26T00:00:00Z';
  let now = Date.parse(at);
  const registry = new Registry();
  const apps = {schemaVersion: 1, rows:[{scope: 'policycock', observedAt: at, instagramAcquisition: {sessions: 0, newUsers: 1}}]};
  const accounts = {schemaVersion: 1, source: 'instagram', rows: [
    {scope: 'minimal_collector', status: 'ok', observedAt: at, values: {views: 0, viewers: 3}},
    {scope: 'every.policy', status: 'unavailable', observedAt: at, values: {views: 12}},
    {scope: 'anyone', status: 'ok', observedAt: at, values: {views: 12}},
  ]};
  registerGA4(registry, {clock: () => now, readEngagement: () => JSON.stringify(apps), readInstagram: () => JSON.stringify(accounts)});
  const samples = async name => (await registry.getSingleMetric(name).get()).values
    .map(v => [v.labels.account || v.labels.scope, v.labels.metric, v.value]);
  assert.deepEqual(await samples('instagram_account_discovery'), [
    ['minimal_collector', 'views', 0], ['minimal_collector', 'viewers', 3],
  ]);
  assert.deepEqual(await samples('ga4_app_instagram_acquisition'), [['policycock', 'sessions', 0], ['policycock', 'newUsers', 1]]);
  now += 31 * 3600 * 1000;
  assert.deepEqual(await samples('instagram_account_discovery'), []);
  assert.deepEqual(await samples('ga4_app_instagram_acquisition'), []);
});

test('browser-only Instagram account stays available alongside the API-owned account', async () => {
  const now = Date.now(), observedAt = new Date(now).toISOString();
  const row = (scope, values) => ({scope, observedAt, observed: now, status: 'ok', values});
  const registry = new Registry();
  registerGA4(registry, {clock: () => now,
    api: {instagram: new Map([['minimal_collector', row('minimal_collector', {reach: 3})]])},
    readInstagram: () => JSON.stringify({schemaVersion: 1, source: 'instagram', rows: [
      row('minimal_collector', {views: 10}), row('every.policy', {views: 8, viewers: 5})
    ]})});
  const result = await registry.getSingleMetric('instagram_account_discovery').get();
  assert.deepEqual(result.values.map(r => [r.labels.account, r.labels.metric, r.value]),
    [['minimal_collector', 'reach', 3], ['every.policy', 'views', 8], ['every.policy', 'viewers', 5]]);
});
