import { useCallback, useEffect, useState } from "react";
import PolicyGate from "./components/PolicyGate";
import ChatPanel from "./chat-agent/ChatPanel";
import DiagramTab from "./components/DiagramTab";
import TalkTrack from "./components/TalkTrack";
import ShelfLink from "./components/ShelfLink";
import VerifyMark from "./components/VerifyMark.jsx";
import TopMenu from "./top-menu/TopMenu";
import ModeModal from "./mode-modal/ModeModal.jsx";
import HelpDialog from "./help-dialog/HelpDialog.jsx";
import { HELP_SECTIONS } from "./helpContent";
import ReturnLink from "./return-link/ReturnLink.jsx";
import { readReturnContext } from "./return-link/returnTargets.js";
import { scenarioFor, verticalFor } from "./handoffMap";
import { getJson, resetWorkspace, setMode } from "./api";
import { workspaceFetch } from "./workspace";

export const TABS = [
  { id: "gate", label: "Gateway scope" },
  { id: "diagram", label: "Diagram" },
  { id: "talk", label: "Talk track" },
];
// The Real-or-mock modal's MOCK line says SIMULATED or HOSTED SIMULATION, never claims "not hosted" before it knows. The modal shows
// nothing (mode null) until /api/info has answered, and stays off if that call fails, so it never states a mode the server has not confirmed.
const TAIL = "Nothing here calls a real gateway, identity provider or tenant.";
const BANNER_LOCAL = `SIMULATED: a mock agent gateway, a mock policy store and a mock third-party weather MCP server. ${TAIL}`;
const BANNER_HOSTED = `HOSTED SIMULATION: a mock agent gateway, a mock policy store and a mock third-party weather MCP server. ${TAIL}`;
// New wording: the old banner said SIMULATED in every mode. Real is configured but reserved in this build (config.js: MODE defaults to Real once MGLAB_REAL_* is set, yet no live-gateway data path exists), so a REAL badge must not read as a live gateway.
export const REAL_LINE = `Real is configured but reserved in this build: the live-gateway data path is not wired yet, so the gateway, policy store and weather server are still mocks. ${TAIL}`;

const hashParts = () => {
  const h = window.location.hash.replace("#", "");
  const m = /^scenario-([a-z0-9-]{1,40})$/.exec(h);
  if (m) return { tab: "gate", scenario: m[1] };
  return { tab: TABS.some((t) => t.id === h) ? h : "gate", scenario: null };
};

// The chat panel's session, shared by the chat-agent kit (rule 31). The persona is the lab's
// weather assistant (sweep §6 wave 4). Starters in the visitor's words; the note says what Mock
// does here (Real is reserved in this lab — the key is inert).
const CHAT_STARTERS = [
  "Weather in Austin?",
  "Weather in Miami?",
  "Allow any state and retry Miami",
  "What is the policy?",
];
const CHAT_NOTE = {
  mock: "SIMULATED weather assistant. No model is called: it reads your message and runs the same gateway scope check the cards run — a denied call never reaches the third-party server — then quotes the decision. The reconfigure goes through the same policy editor.",
  real: "SIMULATED assistant. Real is reserved in this lab (no data path), so the chat runs the same mock gateway whatever the toggle says.",
};
// The kit's onSend spreads its return into the agent message: adapt the API's { ok, body } to
// { text, run, error } — an error status renders as a chat error line, never a thrown promise.
async function chatSend(message) {
  const r = await workspaceFetch("/api/chat", { method: "POST", body: JSON.stringify({ message }) });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) return { error: true, text: body.message || body.error || `The chat failed (HTTP ${r.status}).` };
  const run = body.run
    ? { ...body.run, ok: body.run.decision === "forward" || body.run.decision === "reconfigured", headline: body.run.decision, detail: body.run.city ?? body.run.reason ?? null }
    : null;
  return { text: body.reply ?? "", run };
}

export default function App() {
  // Opened from Customer Agent LAB: preselect the matching scenario and vertical (handoffMap.js), once, on load.
  const [handoff] = useState(() => readReturnContext(window.location.search));
  const [vertical, setVertical] = useState(() => verticalFor(handoff) || "airlines");
  const [story, setStory] = useState(null);
  const [info, setInfo] = useState(undefined); // undefined = loading, null = failed
  const [error, setError] = useState(null);
  const [tab, setTab] = useState(hashParts().tab);
  const [requested, setRequested] = useState(() => hashParts().scenario || scenarioFor(handoff));
  const [lastRun, setLastRun] = useState(null); // the gate tab's last run; the diagram tab shows its hops in the expanded boxes
  const [presenter, setPresenter] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const [resetMsg, setResetMsg] = useState("");

  useEffect(() => { getJson("/api/info").then(setInfo, () => setInfo(null)); }, []);
  useEffect(() => { getJson(`/api/scenarios?vertical=${encodeURIComponent(vertical)}`).then((j) => { setStory(j); setError(null); }, (e) => setError(e.message)); }, [vertical]);
  useEffect(() => {
    const on = () => { const p = hashParts(); setTab(p.tab); setRequested(p.scenario); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const select = (id) => { setTab(id); setRequested(null); try { window.history.replaceState(null, "", `#${id}`); } catch { /* ignore */ } };
  const pickScenario = (sid) => { try { window.history.replaceState(null, "", `#scenario-${sid}`); } catch { /* ignore */ } };

  useEffect(() => {
    const on = (e) => {
      if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (e.key === "p" || e.key === "P") setPresenter((v) => !v);
      else if (e.key === "Escape") setPresenter(false);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const reset = useCallback(async () => {
    const ok = await resetWorkspace().catch(() => false);
    setResetSignal((n) => n + 1);
    setResetMsg(ok ? "Reset: your workspace's policy and runs are back to defaults (Texas)." : "Reset failed on the server; the view was reset.");
  }, []);

  const switchMode = useCallback(async (next) => {
    if (!info || next === info.mode) return;
    const res = await setMode(next).catch(() => ({ ok: false }));
    if (res.ok) { window.location.reload(); }
    else setResetMsg(res.body?.detail || "Could not switch mode.");
  }, [info]);

  const hosted = story ? !!story.hosted : info ? !!info.hosted : null;
  const banner = story ? story.banner : hosted ? BANNER_HOSTED : BANNER_LOCAL;
  // Held until something answered (or both calls failed). The mode itself comes from /api/info only: null (nothing shown) until it answers or if it fails.
  const settled = !!story || (info !== undefined && (info !== null || !!error));
  return (
    <div className={`app${presenter ? " app--presenter" : ""}`}>
      <header className="shell-bar">
        <span className="shell-brand">
          <span className="shell-logo" aria-hidden="true">MG</span>
          <h1>MCP Gateway Lab</h1>
          {info && info.mode === "real"
            ? <span className="shell-badge shell-badge--real" data-testid="mode-badge">Real</span>
            : <span className="shell-badge" data-testid="mode-badge">Mock</span>}
        </span>
        <nav className="shell-nav" aria-label="Lab sections">
          {TABS.map((t) => (
            <a key={t.id} href={`#${t.id}`} aria-current={tab === t.id ? "page" : undefined}
              onClick={(e) => { e.preventDefault(); select(t.id); }}>{t.label}</a>
          ))}
        </nav>
        <TopMenu
          postman={{ repo: "curtismu7/mcp-gateway-lab-LAB", slug: "mcp-gateway-lab" }}
          mode={{ value: info?.mode === "real" ? "real" : "mock", onChange: switchMode, realAvailable: info?.realAvailable ?? null, realHint: "Real is owner-run and RESERVED in this build: the toggle reports it, the live-gateway data path is not wired yet." }}
          vertical={{ value: vertical, onChange: setVertical, options: story ? story.verticals : ["airlines"] }}
          present={{ active: presenter, onToggle: () => setPresenter((v) => !v) }}
          talkTrack={{ active: tab === "talk", onToggle: () => select("talk") }}
          help={{ onClick: () => setHelpOpen(true), title: "What this lab is, and what is simulated" }}
          version={info?.version || null}
          onReset={reset}
        >
          <ReturnLink app="mcp-gateway-lab" variant="header" />
          <ShelfLink />
          <VerifyMark id="mcp-gateway-lab" />
        </TopMenu>
      </header>
      <main className="page">
        <ReturnLink app="mcp-gateway-lab" />
        {error && <p className="app-error" role="alert">Could not load the lab ({error}). Is the server running?</p>}
        <p className="sr-only" role="status" aria-live="polite">{resetMsg}</p>
        {!presenter && story && <div className="page-head"><p className="intro">{story.intro}</p></div>}
        <div id={`panel-${tab}`}>
          {error ? null : !story ? <p className="muted">Loading...</p> : (
            <>
              {presenter && tab !== "talk" && (
                <aside className="presenter-say" data-testid="presenter-say" aria-label="Talk track">
                  {story.talkTrack.filter((t) => (tab === "gate" ? ["say-first", "third-party", "scope", "deny", "reconfigure", "fail-narrow", "unverified"] : ["say-first"]).includes(t.id)).map((t) => <p key={t.id}><strong>{t.title}.</strong> {t.say}</p>)}
                </aside>
              )}
              {/* Rule 31: the chat is the lab's front door: the first thing on the agent (gate) tab, above
                  the scenario list. The Diagram and Talk track tabs are teaching views and carry no chat
                  (final UI standard: one primary action per view; teaching stays off the demo view). */}
              {tab === "gate" && <ChatPanel mode="mock" starters={CHAT_STARTERS} note={CHAT_NOTE} onSend={chatSend} />}
              {tab === "gate" && <PolicyGate key={vertical} story={story} resetSignal={resetSignal} requestedId={requested} onSelect={pickScenario} onRun={setLastRun} />}
              {tab === "diagram" && <DiagramTab vertical={vertical} resetSignal={resetSignal} run={lastRun} />}
              {tab === "talk" && <TalkTrack talk={story.talkTrack} />}
            </>
          )}
        </div>
      </main>
      <HelpDialog isOpen={helpOpen} onClose={() => setHelpOpen(false)} sections={HELP_SECTIONS} docsUrl="https://github.com/curtismu7/mcp-gateway-lab-LAB#readme" />
      <ModeModal mode={info ? (info.mode === "real" ? "real" : "mock") : null} lines={{ mock: banner, real: REAL_LINE }} suppress={!settled} storageKey="mgl-mode" />
    </div>
  );
}
