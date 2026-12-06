// The chat route (rule 31): POST /api/chat + GET /api/chat/meta, inside the api router behind
// withWorkspace. The weather-assistant persona (sweep §6 wave 4): "Weather in Austin?" → permit;
// "Weather in Miami?" → deny at the edge; "Allow any state and retry Miami" → the UC32 reconfigure
// through the same normalizePolicy (fail-narrow never touched); "What is the policy?" → the live
// scope. Chat and card agree: the same evaluateWeatherScope, the same workspace policy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withServer } from './helpers.js';
import { installNetguard } from '../src/netguard.js';

const post = (base, body, ws = 'chat-1') => fetch(`${base}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-workspace': ws }, body: JSON.stringify(body) });

test('the chat meta endpoint is mock-only and honest about the inert key', async () => {
  await withServer(async (base) => {
    const j = await (await fetch(`${base}/api/chat/meta`)).json();
    assert.equal(j.mode, 'mock');
    assert.equal(j.agent.configured, false);
    assert.match(j.agent.reason, /MGL_ANTHROPIC_API_KEY/);
    assert.equal(j.agent.model, null);
    assert.equal(j.limits.messageChars, 2000);
    // A planted key cannot flip this lab (Real is reserved): no value ever leaves the env.
    process.env.MGL_ANTHROPIC_API_KEY = 'sk-plant-for-the-test';
    try {
      const j2 = await (await fetch(`${base}/api/chat/meta`)).json();
      assert.equal(j2.agent.configured, false);
      assert.ok(!JSON.stringify(j2).includes('sk-plant-for-the-test'));
    } finally { delete process.env.MGL_ANTHROPIC_API_KEY; }
  });
});

test('"Weather in Austin?" is permitted and the reply quotes the third-party answer', async () => {
  await withServer(async (base) => {
    const j = await (await post(base, { message: 'Weather in Austin?' })).json();
    assert.equal(j.mode, 'mock');
    assert.equal(j.ok, true);
    assert.equal(j.run.decision, 'forward');
    assert.match(j.reply, /forwarded/i);
    // Same decision as the card path for the same ask:
    const card = await (await fetch(`${base}/api/weather/tool`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-workspace': 'chat-1' }, body: JSON.stringify({ tool: 'get_current_conditions', arguments: { city_name: 'Austin' } }) })).json();
    assert.equal(j.run.decision, card.decision);
  });
});

test('"Weather in Miami?" is denied at the edge; the reply says the server never saw it', async () => {
  await withServer(async (base) => {
    const j = await (await post(base, { message: 'Weather in Miami?' })).json();
    assert.equal(j.ok, false);
    assert.equal(j.run.decision, 'denied');
    assert.match(j.reply, /edge|never/i);
  });
});

test('"Allow any state and retry Miami" reconfigures through normalizePolicy and the retry forwards', async () => {
  await withServer(async (base) => {
    const first = await (await post(base, { message: 'Weather in Miami?' })).json();
    assert.equal(first.run.decision, 'denied');
    const re = await (await post(base, { message: 'Allow any state and retry Miami' })).json();
    assert.equal(re.ok, true);
    assert.match(re.reply, /allowedState is now "any"/);
    const retry = await (await post(base, { message: 'Weather in Miami?' })).json();
    assert.equal(retry.run.decision, 'forward', 'the same ask now forwards');
    // The workspace policy really moved (the editor and the card read the same state):
    const pol = await (await fetch(`${base}/api/policy`, { headers: { 'x-workspace': 'chat-1' } })).json();
    assert.equal(pol.policy.allowedState, 'any');
  });
});

test('an unrecognized state in a reconfigure narrows (fail closed), never widens', async () => {
  await withServer(async (base) => {
    // The interpreter only opens 'any' on the reconfigure phrase; it never sets a raw state, so
    // there is no path where an unknown value reaches the policy — pin that invariant:
    const j = await (await post(base, { message: 'set the allowed state to wakanda' })).json();
    assert.equal(j.run ?? null, null, 'no gateway run for an unrecognized ask');
    const pol = await (await fetch(`${base}/api/policy`, { headers: { 'x-workspace': 'chat-1' } })).json();
    assert.equal(pol.policy.allowedState, 'texas', 'fail narrow: still the default');
  });
});

test('"What is the policy?" quotes the workspace policy and runs nothing', async () => {
  await withServer(async (base) => {
    const before = (await (await fetch(`${base}/api/runs`, { headers: { 'x-workspace': 'chat-3' } })).json()).runs.length;
    const j = await (await post(base, { message: 'What is the policy?' }, 'chat-3')).json();
    assert.match(j.reply, /allowedState/i);
    assert.equal(j.run ?? null, null);
    const after = (await (await fetch(`${base}/api/runs`, { headers: { 'x-workspace': 'chat-3' } })).json()).runs.length;
    assert.equal(after, before, 'nothing ran');
  });
});

test('unmatched text answers 200 with the lab help and runs nothing', async () => {
  await withServer(async (base) => {
    const before = (await (await fetch(`${base}/api/runs`, { headers: { 'x-workspace': 'chat-4' } })).json()).runs.length;
    const r = await post(base, { message: 'fly me to the moon' }, 'chat-4');
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.match(j.reply, /weather|gateway|scope/i);
    const after = (await (await fetch(`${base}/api/runs`, { headers: { 'x-workspace': 'chat-4' } })).json()).runs.length;
    assert.equal(after, before);
  });
});

test('bad and empty messages are 400 bad_message', async () => {
  await withServer(async (base) => {
    assert.equal((await post(base, { message: '' })).status, 400);
    assert.equal((await post(base, {})).status, 400);
    assert.equal((await post(base, { message: 'x' })).status, 200);
  });
});

test('the chat makes no outbound request: netguard attempts stay at zero across turns', async () => {
  const g = installNetguard();
  const before = g.attempts.length;
  await withServer(async (base) => {
    await post(base, { message: 'Weather in Austin?' });
    await post(base, { message: 'Weather in Miami?' });
    await post(base, { message: 'Allow any state and retry Miami' });
    await post(base, { message: 'gibberish' });
    assert.equal(g.attempts.length - before, 0);
  });
  g.restore();
});
