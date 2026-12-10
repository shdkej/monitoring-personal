const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const overview = require('../grafana/provisioning/dashboards/main.json');
const customer = require('../grafana/provisioning/dashboards/layer-customer.json');
const product = require('../grafana/provisioning/dashboards/layer-product.json');
const business = require('../grafana/provisioning/dashboards/layer-business.json');

const colors = {
  policycock: '#5794F2', Virtue: '#B39DDB', blog: '#73BF69', afzma: '#FF9830',
  Infinity: '#56C8C8', 'miniapp-image-tools': '#F2CC0C', korea: '#E0707A',
};
const scoped = {...colors, 'shdkej.com': colors.blog, '앱 미지정': '#9CA3AF'};
const pmf = {policycock: colors.policycock, virtue: colors.Virtue, korea: colors.korea};

function panel(board, id) {
  return board.panels.find(item => item.id === id);
}

function checkFields(board, ids, expected, suffix = '') {
  for (const id of ids) {
    const overrides = panel(board, id).fieldConfig.overrides;
    for (const [app, color] of Object.entries(expected)) {
      const field = app + suffix;
      const match = overrides.find(({matcher}) =>
        matcher.id === 'byName' ? matcher.options === field :
        matcher.id === 'byRegexp' && new RegExp(matcher.options.slice(1, -1)).test(field));
      assert.deepEqual(match?.properties.find(p => p.id === 'color')?.value,
        {mode: 'fixed', fixedColor: color}, board.uid + ' / ' + id + ' / ' + field);
    }
  }
}

function chart(id, series, selectedApps = '.*') {
  const context = {
    grafana: {replaceVariables: () => selectedApps},
    panel: {data: {series}, chart: {getHeight: () => 820}},
  };
  return vm.runInNewContext('(function(){' + panel(customer, id).options.getOption + '})()', {context});
}

test('app-scoped values and legends keep the same colors across Grafana dashboards', () => {
  checkFields(overview, [1], pmf);
  checkFields(overview, [2, 3], scoped);
  checkFields(customer, [1, 3, 4, 6, 7, 8], scoped);
  checkFields(product, [2, 3, 7, 8], scoped);
  for (const suffix of [' · LCP', ' · INP']) checkFields(product, [4], scoped, suffix);
  checkFields(product, [5, 6], {Virtue: colors.Virtue});
  checkFields(business, [1, 2], pmf);
  checkFields(business, [8], {policycock: colors.policycock, virtue: colors.Virtue});
  for (const id of [3, 4, 5, 7]) {
    const app = panel(business, id).fieldConfig.overrides.find(o => o.matcher.options === '앱');
    const mapping = app.properties.find(p => p.id === 'mappings').value[0].options;
    for (const [name, color] of Object.entries(pmf)) assert.equal(mapping[name].color, color);
  }
});

test('GA4 channel lines use app colors and retain independent channel marks', () => {
  const refs = {A: 'blog', B: 'afzma', J: 'policycock', K: 'Virtue', N: 'miniapp-image-tools', O: 'Infinity'};
  const frames = Object.keys(refs).map(refId => ({refId, fields: [
    {type: 'time', values: [1]},
    ...['Direct', 'Organic Search'].map(displayName => ({type: 'number', config: {displayName}, values: [1]})),
  ]}));
  const lines = chart(2, frames).baseOption.series;
  for (const app of Object.values(refs)) {
    const direct = lines.find(line => line.name === app + ' · Direct');
    const search = lines.find(line => line.name === app + ' · Organic Search');
    for (const line of [direct, search]) {
      assert.equal(line.lineStyle.color, colors[app]);
      assert.equal(line.itemStyle.color, colors[app]);
    }
    assert.notEqual(direct.lineStyle.type, search.lineStyle.type);
    assert.notEqual(direct.symbol, search.symbol);
  }
  for (const title of chart(5, []).baseOption.title) assert.equal(title.textStyle.color, colors[title.id]);
});

test('Overview exposes the same Korea first visits as Layer 2 and links to the selected app', () => {
  const summary = panel(overview, 2);
  const detail = panel(customer, 1);
  for (const [index, target] of detail.targets.entries()) {
    assert.equal(summary.targets[index].expr, target.expr.replace('scope=~"${app:regex}",', ''));
    assert.equal(summary.targets[index].instant, true);
  }
  const shortcut = overview.links.find(link => link.title === 'korea');
  assert.match(shortcut.url, /^\/d\/layer-customer\/[^?]+\?var-app=korea$/);
  const entry = summary.fieldConfig.overrides.find(o => o.matcher.options === 'korea');
  assert.equal(entry.properties.find(p => p.id === 'links').value[0].url, shortcut.url);
  for (const id of [3, 4, 5, 7]) {
    const table = panel(business, id);
    assert.equal(table.targets[0].columns.find(c => c.text === '앱').selector, 'service');
    const props = table.fieldConfig.overrides.find(o => o.matcher.options === '앱').properties;
    const mapping = props.find(p => p.id === 'mappings').value[0].options;
    assert.equal(mapping.korea.text, 'korea');
    assert.equal(mapping.policycock.text, '모두의정책');
    assert.equal(mapping.virtue.text, 'Virtue');
  }
});

test('Korea acquisition keeps observed zeros, missing samples and app filters distinct', () => {
  const fields = Object.entries({sharedActivated: 0, sharedPending: 0, otherActivated: 1, otherPending: 1})
    .map(([metric, value]) => ({type: 'number', labels: {scope: 'korea', metric}, values: [value]}));
  function koreaCards(selected, fields) {
    return chart(2, [{refId: 'P', fields}], selected).media.map(({option}) =>
      option.title.find(title => title.text === 'korea · PostHog'));
  }
  for (const selected of ['.*', 'korea', '(korea|Virtue)']) {
    for (const card of koreaCards(selected, fields)) {
      assert.equal(card.subtext, '첫 방문 2건\n공유 링크 0 · 그 외 2');
    }
  }
  assert.ok(koreaCards('Virtue', fields).every(card => !card));
  assert.ok(koreaCards('korea', fields.slice(1)).every(card => card.subtext.includes('집계 대기')));
});

test('narrow first-visit charts give each selected app its own row', () => {
  const option = chart(5, []);
  const compact = option.media.find(m => 390 <= m.query.maxWidth).option;
  assert.deepEqual(Array.from(compact.title, t => t.id), ['policycock', 'Virtue', 'korea']);
  assert.equal(new Set(compact.title.map(t => t.left)).size, 1);
  assert.equal(new Set(compact.title.map(t => t.top)).size, 3);
});
