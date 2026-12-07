import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CAST, DEFAULT_VERTICAL, VERTICALS, fill, unfilled, verticalFrom, loadCast } from '../src/cast.js';
import { rawStory, buildStory, renderTalkTrackMarkdown } from '../src/story.js';
import { evaluateWeatherScope, normalizePolicy, STATES, geocodeCity } from '../src/gateway.js';
import { scanHosts } from '../src/safety.js';
import { rawDiagram, buildDiagram } from '../src/diagramData.js';
import { AIRLINE, RETIRED_AIRLINE_NAMES, findRetiredNames } from '../src/brand/airlineBrand.js';

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const airline = new RegExp(AIRLINE.name);
const airlineHost = new RegExp(`gateway\\.${AIRLINE.host.replace(/\./g, '\\.')}\\.example`);

const all = () => JSON.stringify([rawStory(), rawDiagram()]);

test('every {{token}} in the story and diagram data is defined by every vertical (fails on an undefined token)', () => {
  for (const [name, cast] of Object.entries(VERTICALS)) assert.deepEqual(unfilled(all(), cast), [], name);
  assert.deepEqual(Object.keys(VERTICALS).sort(), ['airlines', 'finance', 'health', 'retail']);
});

// Brands and ids a lab run for the airline default must never show (earlier airline brands, and the other packs' brands).
export const RETIRED = ['Meridian Air', 'Skyline Air', 'Northwind', 'Contoso', 'Fabrikam', 'Tessera Travel', 'Meridian Journeys', 'orders-agent', 'claims-agent', 'payments-agent'];

test('the default vertical is airlines, with its shared brand and host; a fresh load and an unknown id both land on it', () => {
  assert.equal(DEFAULT_VERTICAL, 'airlines');
  assert.equal(DEFAULT_CAST.castBrand, AIRLINE.name);
  assert.equal(DEFAULT_CAST.castHost, AIRLINE.host);
  assert.equal(verticalFrom(undefined), 'airlines');
  assert.equal(verticalFrom('airline-typo'), 'airlines');
  assert.equal(verticalFrom('__proto__'), 'airlines');
  assert.equal(loadCast(null).castBrand, AIRLINE.name);
});

test('the airline run (story, diagram, talk track) carries the shared brand and no retired or other-pack brand', () => {
  const text = JSON.stringify([buildStory(DEFAULT_CAST), buildDiagram(DEFAULT_CAST, 'gateway-scope-flow'), renderTalkTrackMarkdown(DEFAULT_CAST)]);
  assert.match(text, airline);
  assert.match(text, airlineHost);
  assert.equal(buildStory(DEFAULT_CAST).title, `Weather MCP: the ${AIRLINE.name} agent gateway scopes a third-party tool`);
  assert.deepEqual(findRetiredNames(text), []);
  for (const w of RETIRED) assert.ok(!text.toLowerCase().includes(w.toLowerCase()), `retired name in the airline run: ${w}`);
});

test('the three older packs still render their own brand', () => {
  for (const [id, brand] of [['retail', 'Northwind Retail'], ['health', 'Contoso Health'], ['finance', 'Fabrikam Bank']]) {
    const s = buildStory(loadCast(null, id));
    assert.equal(s.cast.castBrand, brand);
    assert.match(s.title, new RegExp(brand));
    assert.ok(!airline.test(JSON.stringify(s)), `${id} must not show the airline`);
  }
});

test('the page intro (the text shown above the tabs) names the airline by default, each older pack its own brand', () => {
  assert.match(buildStory(DEFAULT_CAST).intro, new RegExp(`^The ${escapeRegExp(AIRLINE.name)} agent calls an unmodified third-party weather MCP server`));
  for (const [id, brand] of [['retail', 'Northwind Retail'], ['health', 'Contoso Health'], ['finance', 'Fabrikam Bank']]) {
    const intro = buildStory(loadCast(null, id)).intro;
    assert.match(intro, new RegExp(`^The ${brand} agent calls an unmodified`), id);
    assert.doesNotMatch(intro, new RegExp(`${airline.source}|\\{\\{`), id);
  }
});

test("a colleague's own old-brand override still wins", async () => {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'mgl-brand-'));
  const file = join(dir, 'customer.config.json');
  writeFileSync(file, JSON.stringify({ cast: { brand: RETIRED_AIRLINE_NAMES[0] } }));
  try {
    assert.equal(loadCast(file).castBrand, RETIRED_AIRLINE_NAMES[0]);
    assert.equal(loadCast(null).castBrand, AIRLINE.name);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the check itself catches an undefined token and leaves it visible', () => {
  assert.deepEqual(unfilled('a {{castBrand}} {{nope}}', DEFAULT_CAST), ['nope']);
  assert.equal(fill('{{nope}}', DEFAULT_CAST), '{{nope}}');
  assert.equal(fill('{{__proto__}}', DEFAULT_CAST), '{{__proto__}}');
});

test('each scenario gives its expected decision in every vertical', () => {
  for (const cast of Object.values(VERTICALS)) {
    const s = buildStory(cast);
    for (const sc of s.scenarios) {
      const decision = evaluateWeatherScope({
        policy: normalizePolicy(sc.policy),
        args: sc.call.tool === 'check_service_status' ? {} : sc.call.arguments,
      }).decision;
      assert.equal(decision, sc.expected, sc.id);
    }
  }
});

test('the reconfigure scenario really carries allowedState any, and the permit/deny pair share Texas', () => {
  const s = buildStory(DEFAULT_CAST).scenarios;
  assert.equal(s.find((x) => x.id === 'live-reconfigure').policy.allowedState, 'any');
  assert.equal(s.find((x) => x.id === 'texas-permit').policy.allowedState, 'texas');
  assert.equal(s.find((x) => x.id === 'texas-deny').policy.allowedState, 'texas');
});

test('only .example hosts, no key-looking values', () => {
  assert.deepEqual(scanHosts(JSON.stringify([buildStory(DEFAULT_CAST)])), []);
  assert.deepEqual(scanHosts(all()), []);
});

test('the fail-narrow claim is labelled measured, and every fact carries a status', () => {
  const facts = rawStory().facts;
  assert.equal(facts.find((f) => f.id === 'fail-narrow').status, 'measured');
  assert.equal(facts.find((f) => f.id === 'scope-at-edge').status, 'measured');
  for (const f of facts) assert.ok(['measured', 'inferred', 'UNVERIFIED'].includes(f.status), f.id);
  assert.ok(!/\bdoors?\b/i.test(all()));
});

test('docs/talk-track.md is exactly what the talk-track data renders (no drift; run `npm run talk-track`)', async () => {
  const { readFileSync } = await import('node:fs');
  const path = await import('node:path');
  const md = readFileSync(path.resolve(import.meta.dirname, '../../docs/talk-track.md'), 'utf8');
  const { renderTalkTrackMarkdown } = await import('../src/story.js');
  assert.equal(md, renderTalkTrackMarkdown(DEFAULT_CAST));
});

test('the diagram is diagram-studio/1 data and every step walks a real edge', () => {
  const d = rawDiagram();
  assert.equal(d.schema, 'diagram-studio/1');
  assert.equal(d.steps.length, 5);
  for (const s of d.steps) for (const i of s.edges) assert.ok(d.edges[i], `${s.title} edge ${i}`);
});

test('the third-party weather server is policy-blind: it answers any city', async () => {
  const { callWeatherTool } = await import('../src/weatherServer.js');
  const miami = callWeatherTool({ name: 'get_current_conditions', arguments: { city_name: 'Miami' } });
  assert.equal(miami.ok, true, 'with no gateway, Miami works — the policy lives at the gateway, not the tool');
  const austin = callWeatherTool({ name: 'get_current_conditions', arguments: { city_name: 'Austin' } });
  assert.match(austin.content[0].text, /sunny/);
  assert.equal(callWeatherTool({ name: 'nope' }).ok, false);
  assert.equal(callWeatherTool({ name: 'get_current_conditions', arguments: {} }).ok, false);
});
