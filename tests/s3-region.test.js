const test = require('node:test');
const assert = require('node:assert/strict');
const dashboard = require('../grafana/provisioning/dashboards/layer-system.json');
const summary = dashboard.panels.find(panel => panel.id === 7);
const details = dashboard.panels.find(panel => panel.id === 10).panels;

test('S3 inventory and history select Seoul even when other regions still have samples', () => {
  const bucketTable = details.find(panel => panel.id === 11);
  const storageTrend = details.find(panel => panel.id === 12);
  for (const [panel, count] of [[summary, 3], [bucketTable, 2], [storageTrend, 1]]) {
    assert.equal(panel.targets.length, count, panel.title);
    for (const {expr} of panel.targets) {
      assert.match(expr, /aws_s3_\w+\{[^}]*\bregion="ap-northeast-2"/, expr);
    }
  }
});

test('S3 panels show bucket usage without a stale estimate of the account bill', () => {
  for (const panel of [summary, ...details]) {
    assert.doesNotMatch(panel.title, /요금/);
    for (const {expr} of panel.targets || []) {
      assert.doesNotMatch(expr, /aws_billing_estimated_charges/);
    }
  }
});
