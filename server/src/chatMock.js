// The Mock chat agent (rule 31): a fully OFFLINE interpreter over this lab's own gateway. It reads
// the visitor's message, runs the SAME evaluateWeatherScope the /api/weather/tool route runs (with
// the same per-workspace policy), forwards allowed calls to the same mock third-party weather
// server, and performs the UC32 reconfigure through the same normalizePolicy the editor uses —
// an unrecognized state still narrows, never widens. No model is called; netguard stays at zero.
import { AGENT_LIMITS } from './chatAgent.js';

const HELP = [
  'I am the weather assistant this gateway scopes: ask me for the weather anywhere and the gateway\'s state-scope policy decides whether my call reaches the third-party weather server — a denied call never leaves the edge.',
  'Say: "Weather in Austin?" (in scope by default), "Weather in Miami?" (denied at the edge by default), "Allow any state and retry Miami" (the UC32 reconfigure, then the same ask), "What is the policy?" (the live scope), or "What can you do?".',
].join(' ');

// The city an ask names, in the visitor's words: 'Weather in Austin?' -> 'austin'.
export const cityFrom = (message) => {
  const m = String(message ?? '').match(/weather in ([a-z ,.-]{1,60})\??$/i) || String(message ?? '').match(/(?:for|in)\s+([a-z][a-z ,.-]{1,50})\??\s*$/i);
  return m ? m[1].trim().replace(/[?.!]+$/, '') : null;
};

const ALIASES = [
  { kind: 'policy', re: /what is the policy|current policy|which state|policy right now|show the policy/i },
  { kind: 'reconfigure', re: /allow any( state)?|retry miami|any state and retry|open (it )?up|widen the (policy|scope)|reconfigure/i },
  { kind: 'help', re: /^\s*(help|what can you do)\b/i },
  { kind: 'weather', re: /weather|temperature|forecast|conditions/i },
];

export function interpret(message) {
  const m = String(message ?? '');
  const hit = ALIASES.find((a) => a.re.test(m));
  if (!hit) return { kind: 'help' };
  if (hit.kind === 'weather') {
    const city = cityFrom(m);
    if (!city) return { kind: 'help' };
    return { kind: 'weather', city };
  }
  return { kind: hit.kind };
}

/**
 * One mock chat turn. deps: { ws, policy(), evaluate(policy, args), forward(tool, args),
 * geocode(city), setPolicy(raw), record(ws, run), cast, now } — the lab's own stores and gateway
 * functions, the same ones the /api/policy and /api/weather/tool routes use.
 * Returns { reply, ok, run } or { error: { status, code, message } }.
 * run: { tool, decision, reason, city } — the gateway's own answer, relayed.
 */
export function mockTurn({ message }, deps = {}) {
  if (typeof message !== 'string') return { error: { status: 400, code: 'bad_message', message: 'message must be text.' } };
  if (message.length > AGENT_LIMITS.messageChars) return { error: { status: 400, code: 'bad_message', message: `A message longer than ${AGENT_LIMITS.messageChars} characters is refused.` } };
  const trimmed = message.trim();
  if (!trimmed) return { error: { status: 400, code: 'bad_message', message: 'The message is empty.' } };
  if (typeof deps.evaluate !== 'function' || typeof deps.policy !== 'function') {
    return { error: { status: 500, code: 'internal_error', message: 'The chat is not wired to the lab\'s gateway.' } };
  }
  const record = (run) => { try { deps.record?.(deps.ws, { tool: run.tool, decision: run.decision, reason: run.reason, allowedState: deps.policy()?.allowedState }); } catch { /* a failing run row never changes an answer */ } };

  const plan = interpret(trimmed);
  if (plan.kind === 'help') return { reply: HELP, ok: false, run: null };

  // The live policy, quoted from the workspace's own state.
  if (plan.kind === 'policy') {
    const p = deps.policy() ?? {};
    return {
      ok: true,
      reply: `The gateway's scope right now: allowedState "${p.allowedState ?? '(default texas)'}"${Array.isArray(p.blockedCities) && p.blockedCities.length ? `, blocked cities: ${p.blockedCities.map((c) => c.label).join(', ')}` : ''}. A call outside the scope is refused at the edge — the third-party server never sees it.`,
      run: null,
    };
  }

  // The UC32 reconfigure: through the same normalizePolicy the editor route uses. An unrecognized
  // state narrows (fail closed); the route's unknown_city guard applies to blocked cities too.
  if (plan.kind === 'reconfigure') {
    deps.setPolicy({ allowedState: 'any', blockedCities: [], showcase: true });
    const p = deps.policy();
    return {
      ok: true,
      reply: `Reconfigured through the same policy editor the page uses: allowedState is now "${p.allowedState}". Every location passes the scope check now — ask me for Miami again and the call will be forwarded. (The normalization is the lab's own: an unrecognized state would have narrowed, never widened.)`,
      run: { tool: 'policy', decision: 'reconfigured', reason: 'allowedState=any', city: null },
    };
  }

  // A weather ask: the same evaluateWeatherScope the route runs, with the workspace policy.
  const city = plan.city ?? 'austin';
  const policy = deps.policy() ?? {};
  const args = { city_name: city };
  const result = deps.evaluate(policy, args);
  if (result.decision === 'denied') {
    record({ tool: 'get_current_conditions', decision: result.decision, reason: result.reason, city });
    return {
      ok: false,
      reply: `Refused at the edge: the gateway denied the call for ${city} — ${result.reason}. The third-party weather server never saw it. (That is the product: the scope is enforced where the call enters, not at the server.)`,
      run: { tool: 'get_current_conditions', decision: result.decision, reason: result.reason, city },
    };
  }
  const w = deps.forward('get_current_conditions', args);
  const text = w?.ok ? String(w.content?.[0]?.text ?? '') : null;
  record({ tool: 'get_current_conditions', decision: result.decision, reason: result.reason, city });
  return {
    ok: true,
    reply: `${text ? `${text} ` : ''}(The gateway forwarded the call for ${city}: ${result.reason}. The third-party server answered; the policy is blind to the content.)`,
    run: { tool: 'get_current_conditions', decision: result.decision, reason: result.reason, city },
  };
}
