// The chat route (rule 31): POST /api/chat + GET /api/chat/meta, mounted inside the api router
// behind withWorkspace (same Host/origin guards and JSON limit as every page route; no /api/api
// duplication). The persona is the lab's weather assistant. Mock answers from the lab's own
// offline interpreter (chatMock.js), which runs the SAME gateway calls the cards run — the
// tools/call with the visitor's city, and the UC32 reconfigure through the same normalizePolicy
// the editor uses (an unrecognized state still narrows — the fail-narrow rule is never touched).
// Real mode is reserved in this lab (no data path), so the chat is mock in every mode; a planted
// key value never leaves the env (test pinned).
import { mockTurn } from './chatMock.js';
import { AGENT_LIMITS } from './chatAgent.js';
import { evaluateWeatherScope, normalizePolicy, geocodeCity } from './gateway.js';
import { callWeatherTool } from './weatherServer.js';

const ENV_PREFIX = 'MGL';

export function mountChat(api, { withWorkspace, workspaces, castFor, now }) {
  api.get('/chat/meta', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
      mode: 'mock',
      agent: { configured: false, model: null, reason: `This lab is mock only (Real is reserved, no data path): ${ENV_PREFIX}_ANTHROPIC_API_KEY has no effect. Mock chat needs no key.` },
      limits: { messageChars: AGENT_LIMITS.messageChars },
    });
  });

  api.post('/chat', withWorkspace((ws, req, res) => {
    const out = mockTurn({ message: req.body?.message }, {
      ws,
      now,
      cast: castFor(req),
      policy: () => workspaces.state(ws).policy,
      record: (id, run) => workspaces.record(id, run),
      // The lab's own gateway decision, the exact code the /api/weather/tool route runs:
      evaluate: (policy, args) => evaluateWeatherScope({ policy, args }),
      forward: (tool, args) => callWeatherTool({ name: tool, arguments: args }),
      // The reconfigure goes through the same normalization the editor route uses:
      geocode: (c) => geocodeCity(typeof c === 'object' ? c.label : c),
      setPolicy: (raw) => workspaces.setPolicy(ws, normalizePolicy(raw)),
    });
    if (out.error) return res.status(out.error.status).json({ error: out.error.code, message: out.error.message });
    return res.json({ mode: 'mock', reply: out.reply, ok: out.ok, ...(out.run ? { run: out.run } : {}) });
  }));
}
