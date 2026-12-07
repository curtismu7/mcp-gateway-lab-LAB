import { describe, expect, it, beforeEach, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App, { REAL_LINE } from "./App";
import { labelOffsets } from "./components/PatternDiagram";
import { setJsonView } from "./components/JsonPane";
import { AIRLINE, findRetiredNames } from "../../server/src/brand/airlineBrand.js";

const STORY = {
  title: `Weather MCP: the ${AIRLINE.name} agent gateway`, intro: `The ${AIRLINE.name} agent calls an unmodified third-party weather MCP server`, banner: "SIMULATED: mock gateway", tokenLabel: "MOCK gateway decisions", hosted: false, verticals: ["airlines", "retail", "health"],
  rule: { name: "Third-party weather scope (mock gateway policy)", appliesTo: "Agent gateway", note: "n", defaults: { showcase: true, allowedState: "texas", blockedCities: [], blockRadiusDeg: 0.2 } },
  tools: [
    { name: "get_current_conditions", tier: "weather", sampleLocation: "Austin", lesson: "l" },
    { name: "check_service_status", tier: "weather", sampleLocation: null, lesson: "l" },
  ],
  scenarios: [
    { id: "texas-permit", title: "PERMIT: Austin under the Texas policy", policy: { showcase: true, allowedState: "texas", blockedCities: [] }, call: { tool: "get_current_conditions", arguments: { city_name: "Austin" } }, expected: "forward", lesson: "Forwarded." },
    { id: "texas-deny", title: "DENY: Miami under the Texas policy", policy: { showcase: true, allowedState: "texas", blockedCities: [] }, call: { tool: "get_current_conditions", arguments: { city_name: "Miami" } }, expected: "denied", lesson: "Refused at the edge." },
  ],
  facts: [
    { id: "scope-at-edge", status: "measured", text: "The scope check runs before the call is forwarded.", source: "tx-weather-scope" },
    { id: "fail-narrow", status: "measured", text: "The scope policy fails narrow.", source: "flag defaults" },
  ],
  talkTrack: [
    { id: "say-first", title: "Say first", say: "Everything is simulated." },
    { id: "third-party", title: "The third-party tool", say: "The weather server is unmodified and policy-blind." },
  ],
  cast: { castHost: AIRLINE.host, castBrand: AIRLINE.name },
};
const DIAGRAM = {
  title: "Weather MCP", intro: "diagram intro",
  nodes: [{ id: "agent", label: "AI agent", kind: "actor", x: 0, y: 0 }, { id: "gateway", label: "Agent gateway: scope check", kind: "gateway", x: 300, y: 0 }],
  steps: [{ from: "agent", to: "gateway", label: "tools/call", say: "The agent calls the gateway." }, { from: "gateway", to: "agent", label: "Decision", say: "The gateway answers." }],
};
const hop = (n) => ({ n, from: "agent", to: "gateway", label: `hop ${n}`, traceparent: `00-${"a".repeat(32)}-${String(n).repeat(16)}-01`, request: `traceparent: 00-${"a".repeat(32)}-${String(n).repeat(16)}-01${n === 1 ? '\n\n{"jsonrpc":"2.0","method":"tools/call","params":{"name":"get_current_conditions"}}' : ""}`, response: "HTTP/1.1 200 OK" });

const DEFAULT_POLICY = { showcase: true, allowedState: "texas", blockedCities: [], blockRadiusDeg: 0.2 };
let calls;
let override = {};
function mockFetch() {
  calls = [];
  globalThis.fetch = vi.fn(async (url, opts = {}) => {
    calls.push({ url, opts });
    const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
    if (url.startsWith("/api/scenarios")) return override.scenarios ? override.scenarios() : json(STORY);
    if (url === "/api/info") return override.info ? override.info() : json({ mode: "mock", simulated: true, hosted: false });
    if (url.startsWith("/api/diagram")) return json(DIAGRAM);
    if (url === "/api/policy" && (!opts.method || opts.method === "GET")) {
      return json({ policy: override.policy || DEFAULT_POLICY, tools: STORY.tools, workspace: "t" });
    }
    if (url === "/api/policy" && opts.method === "POST") {
      const b = JSON.parse(opts.body || "{}");
      if (b.policy === "junk" || b.policy === null) return json({ error: "bad_policy", detail: "must be an object" }, 400);
      override.policy = { ...DEFAULT_POLICY, ...(b.policy || b), blockedCities: (b.policy || b).blockedCities || [] };
      return json({ policy: override.policy, workspace: "t" });
    }
    if (url === "/api/weather/tool") {
      const b = JSON.parse(opts.body);
      const policy = override.policy || DEFAULT_POLICY;
      const city = String(b.arguments?.city_name || "").toLowerCase();
      const miami = city.startsWith("miami") && city !== "miami, oh";
      let decision = "forward"; let status = 200; let reason = "in scope"; let weather = JSON.stringify({ city, provider: "third-party weather (mock)", temp_f: 82 });
      if (policy.showcase === false) { decision = "denied"; status = 403; reason = "weather capability disabled"; weather = undefined; }
      else if (policy.allowedState === "texas" && miami) { decision = "denied"; status = 403; reason = "weather scope restricted to Texas (demo policy) — city not recognized as Texas"; weather = undefined; }
      else if (policy.allowedState === "michigan" && city === "austin") { decision = "denied"; status = 403; reason = "weather scope restricted to Michigan"; weather = undefined; }
      return json({ decision, reason, tool: b.tool, arguments: b.arguments, policy: { allowedState: policy.allowedState, showcase: policy.showcase, blockedCities: policy.blockedCities || [] }, ...(weather ? { weather } : {}), traceId: "a".repeat(32), hops: [hop(1), hop(2), hop(3), hop(4), hop(5)], trace: gwTrace({ b, decision, reason, weather, status }) }, status);
    }
    if (url === "/api/shelf") return json({ shelfUrl: override.shelf ?? null });
    if (url === "/api/runs") return json({ workspace: "t", runs: [] });
    if (url === "/api/reset") { override = {}; return json({ reset: "ok" }); }
    return json({}, 404);
  });
}
beforeEach(() => { override = {}; mockFetch(); window.location.hash = ""; setJsonView("form"); });

// What the server's mock trace looks like (server/src/weatherGatewayTrace.js), enough for the panel to draw.
const gwTrace = ({ b, decision, reason, weather, status }) => ({
  source: "mock",
  request: { method: "POST", url: `https://gateway.${AIRLINE.host}.example/weather`, headers: { authorization: "Bearer <MOCK token>", "content-type": "application/json" }, body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: b.tool, arguments: b.arguments } } },
  response: { status, headers: { "content-type": "application/json" }, body: { decision, reason, ...(weather ? { weather } : {}) } },
  decisions: [
    { id: "capability", label: "Weather capability enabled (showcase flag)", outcome: "pass", basis: "checked", evidence: "the showcase flag is on" },
    { id: "scope", label: "Scope check against the policy (texas)", outcome: decision === "forward" ? "pass" : "fail", basis: "checked", evidence: reason },
    { id: "forward", label: "Forward to the third-party weather server", outcome: decision === "forward" ? "pass" : "skipped", basis: "checked", evidence: "forwarding" },
  ],
  record: "GET /api/runs lists this decision",
});

const ready = async () => { render(<App />); await screen.findByText("PERMIT: Austin under the Texas policy"); await screen.findByTestId("verdict"); };

describe("shell", () => {
  it("renders the default airline in the story intro", async () => {
    await ready();
    expect(document.querySelector(".page-head .intro")).toHaveTextContent(`The ${AIRLINE.name} agent`);
    expect(findRetiredNames(document.body.innerHTML)).toEqual([]);
  });
  it("shows the Shelf button when /api/shelf has a URL, and nothing when it does not", async () => {
    override.shelf = "https://shelf.example:8443";
    await ready();
    expect(await screen.findByRole("link", { name: "Shelf" })).toHaveAttribute("href", "https://shelf.example:8443");
  });
  it("renders no Shelf button without a shelf URL", async () => {
    await ready();
    expect(screen.queryByRole("link", { name: "Shelf" })).toBeNull();
  });

  it("opens on a MOCK modal with the simulated line (no banner element), shows the mode, and sends X-Workspace on API calls", async () => {
    await ready();
    const modal = await screen.findByTestId("mode-modal");
    expect(modal).toHaveAttribute("data-mode", "mock");
    expect(modal).toHaveTextContent("MOCK");
    expect(modal).toHaveTextContent(/SIMULATED: mock gateway/);
    expect(screen.queryByTestId("banner")).toBeNull();
    expect(document.querySelector("main > .banner")).toBeNull();
    expect(screen.getByTestId("mode-select")).toHaveValue("mock");
    const ev = calls.find((c) => c.url === "/api/weather/tool");
    expect(ev.opts.headers["x-workspace"]).toMatch(/^[a-z0-9-]{1,40}$/);
  });
  it("Reset calls /api/reset", async () => {
    await ready();
    await userEvent.click(screen.getByTestId("reset"));
    await waitFor(() => expect(calls.some((c) => c.url === "/api/reset" && c.opts.method === "POST")).toBe(true));
  });
});

describe("gateway scope tab", () => {
  it("permits the texas-permit scenario and shows the weather, hops and facts", async () => {
    await ready();
    expect(screen.getByTestId("verdict")).toHaveTextContent("FORWARDED");
    expect(screen.getByTestId("weather")).toHaveTextContent("third-party weather");
    expect(screen.getByTestId("hops")).toHaveTextContent(/traceparent: 00-a{32}-1{16}-01/);
    expect(screen.getByTestId("facts")).toHaveTextContent("measured");
  });
  it("draws What the gateway did under the result, as a mock trace with checked decisions and the exact request and response", async () => {
    await ready();
    const panel = await screen.findByTestId("gateway-trace");
    expect(within(panel).getByRole("heading", { level: 2, name: "What the gateway did" })).toBeInTheDocument();
    expect(panel).toHaveAttribute("aria-label", "What the gateway did");
    expect(within(panel).queryByText("What Privilege did")).toBeNull();
    expect(within(panel).getByTestId("gateway-trace-basis")).toHaveTextContent(/Real mode is reserved/);
    expect(within(panel).queryByText(/Real mode shows the actual gateway/)).toBeNull();
    expect(within(panel).getByTestId("trace-1")).toHaveTextContent("HTTP 200");
    expect(within(panel).getByTestId("trace-1-decisions")).toHaveTextContent("Scope check against the policy (texas)");
    expect(within(panel).getByTestId("trace-1-request-box")).toHaveTextContent("tools/call");
    expect(within(panel).getByTestId("trace-1-response-box")).toHaveTextContent("third-party weather");
    await userEvent.click(screen.getByText("DENY: Miami under the Texas policy"));
    await waitFor(() => expect(screen.getByTestId("trace-1")).toHaveTextContent("HTTP 403"));
    expect(screen.getByTestId("trace-1-decisions")).toHaveTextContent("NOT REACHED");
  });
  it("shows the weather answer as a Form first and as the exact JSON text after the JSON button (rule 24)", async () => {
    await ready();
    const box = within(screen.getByTestId("weather"));
    expect(box.getByRole("button", { name: "Form" })).toHaveAttribute("aria-pressed", "true");
    expect(box.getByRole("group", { name: "Weather answer" })).toHaveTextContent("82");
    await userEvent.click(box.getByRole("button", { name: "JSON" }));
    expect(box.getByRole("button", { name: "JSON" })).toHaveAttribute("aria-pressed", "true");
    expect(box.getByLabelText("Weather answer")).toHaveTextContent('"temp_f":82');
  });
  it("splits a hop's HTTP transcript: headers stay text, the JSON-RPC body gets its own Form | JSON pane", async () => {
    await ready();
    expect(screen.getByLabelText("Request of hop 1 headers")).toHaveTextContent(/^traceparent: 00-a{32}-1{16}-01$/);
    expect(screen.getByRole("group", { name: "Request of hop 1 body" })).toHaveTextContent("tools/call");
    expect(screen.queryByLabelText("Request of hop 2 body")).toBeNull();
    expect(screen.queryByLabelText("Request of hop 2 headers")).toBeNull();
  });
  it("routes texas-deny to DENIED with the scope reason and no weather answer", async () => {
    await ready();
    await userEvent.click(screen.getByRole("button", { name: /DENY: Miami/ }));
    await waitFor(() => expect(screen.getByTestId("verdict")).toHaveTextContent("DENIED"));
    expect(screen.getByTestId("verdict")).toHaveTextContent("the backend never ran");
    expect(screen.queryByTestId("weather")).toBeNull();
    expect(screen.getByTestId("lesson")).toHaveTextContent("Refused at the edge.");
  });
  it("the policy editor switches the allowed state live and the same call flips (UC32)", async () => {
    await ready();
    await userEvent.selectOptions(screen.getByTestId("policy-state"), "any");
    await waitFor(() => expect(calls.some((c) => c.url === "/api/policy" && c.opts.method === "POST")).toBe(true));
    await userEvent.click(screen.getByTestId("call-run"));
    await waitFor(() => expect(screen.getByTestId("verdict")).toHaveTextContent("FORWARDED"));
    await userEvent.selectOptions(screen.getByTestId("policy-state"), "michigan");
    await waitFor(() => expect(screen.getByTestId("verdict").textContent).toContain("DENIED"));
  }, 15000);
  it("the capability kill switch denies everything", async () => {
    await ready();
    await userEvent.click(screen.getByTestId("policy-showcase"));
    await waitFor(() => expect(screen.getByTestId("verdict").textContent).toContain("DENIED"), { timeout: 15000 });
  }, 20000);
  it("calling with resolved coordinates sends lat/lon", async () => {
    await ready();
    await userEvent.click(screen.getByTestId("as-coords"));
    await userEvent.click(screen.getByTestId("call-run"));
    await waitFor(() => expect(calls.some((c) => c.url === "/api/weather/tool" && JSON.parse(c.opts.body).arguments?.latitude === "25.7617")).toBe(true));
  });
});

describe("diagram tab", () => {
  it("draws the boxes from /api/diagram and Simulate highlights a step; Reset clears it", async () => {
    await ready();
    await userEvent.click(screen.getByRole("link", { name: "Diagram" }));
    expect(await screen.findByText("Agent gateway: scope check")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Diagram" })).toHaveAttribute("aria-current", "page"); // shell-bar pill nav marks the current page
    expect(screen.getByRole("link", { name: "Gateway scope" })).not.toHaveAttribute("aria-current");
    expect(calls.some((c) => c.url.startsWith("/api/diagram?vertical=airlines"))).toBe(true);
    expect(screen.getByLabelText(/Step time/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /simulate/i }));
    expect(await screen.findByTestId("pattern-now")).toHaveTextContent("Step 1: tools/call");
    await userEvent.click(screen.getByTestId("reset"));
    await waitFor(() => expect(screen.queryByTestId("pattern-now")).toBeNull());
  });
});

describe("talk track and presenter mode", () => {
  it("lists the talk track; presenter mode shows the say-text and leaves the modal alone; Esc leaves", async () => {
    await ready();
    await userEvent.click(screen.getByRole("link", { name: "Talk track" }));
    expect(screen.getByTestId("talk-track")).toHaveTextContent("Everything is simulated.");
    await userEvent.click(screen.getByRole("link", { name: "Gateway scope" }));
    // While the modal is open it owns the keyboard, so presenter keys are pressed after "Got it".
    await userEvent.click(screen.getByTestId("mode-modal-ok"));
    await userEvent.keyboard("p");
    expect(await screen.findByTestId("presenter-say")).toHaveTextContent("The weather server is unmodified and policy-blind.");
    expect(screen.queryByTestId("banner")).toBeNull();
    expect(screen.queryByTestId("mode-modal")).toBeNull(); // presenter mode does not bring the dismissed modal back
    expect(document.querySelector(".app--presenter")).not.toBeNull();
    await userEvent.keyboard("{Escape}");
    expect(document.querySelector(".app--presenter")).toBeNull();
  });
  it("the hosted build says HOSTED SIMULATION in the MOCK modal", async () => {
    const orig = STORY.banner;
    STORY.banner = "HOSTED SIMULATION: x"; STORY.hosted = true;
    try { render(<App />); await waitFor(() => expect(screen.getByTestId("mode-modal")).toHaveTextContent(/HOSTED SIMULATION: x/)); expect(screen.getByTestId("mode-modal")).toHaveAttribute("data-mode", "mock"); expect(screen.getByTestId("mode-select")).toHaveValue("mock"); }
    finally { STORY.banner = orig; STORY.hosted = false; }
  });
});

describe("the chat lives on the agent tab", () => {
  it("shows the chat on Gateway scope, and not on Diagram or Talk track (teaching tabs keep one primary action each)", async () => {
    await ready();
    expect(screen.getByTestId("chat-log")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Diagram" }));
    await screen.findByText("Agent gateway: scope check");
    expect(screen.queryByTestId("chat-log")).toBeNull();
    await userEvent.click(screen.getByRole("link", { name: "Talk track" }));
    await screen.findByTestId("talk-track");
    expect(screen.queryByTestId("chat-log")).toBeNull();
    await userEvent.click(screen.getByRole("link", { name: "Gateway scope" }));
    expect(await screen.findByTestId("chat-log")).toBeInTheDocument();
  });
});

describe("diagram edge labels", () => {
  it("nudges the two labels of a back-and-forth pair in opposite directions and leaves the rest alone", () => {
    const steps = [{ from: "a", to: "b" }, { from: "b", to: "a" }, { from: "a", to: "c" }];
    expect(labelOffsets(steps)).toEqual([-16, 16, 0]);
    expect(labelOffsets([])).toEqual([]);
  });
});

describe("the Real-or-mock modal on every state the old banner had", () => {
  it("Got it closes it, it stays closed across tabs and presenter mode, and a re-render in the same session does not show it again", async () => {
    const { unmount } = render(<App />);
    await userEvent.click(await screen.findByTestId("mode-modal-ok"));
    expect(screen.queryByTestId("mode-modal")).toBeNull();
    await userEvent.click(screen.getByRole("link", { name: "Talk track" }));
    await userEvent.keyboard("p");
    expect(screen.queryByTestId("mode-modal")).toBeNull();
    unmount();
    window.location.hash = "";
    await ready();
    expect(screen.queryByTestId("mode-modal")).toBeNull();
    expect(screen.queryByTestId("banner")).toBeNull();
  });
  it("hosted: says HOSTED SIMULATION from /api/info even before /api/scenarios answers, never plain SIMULATED", async () => {
    override.info = async () => ({ ok: true, status: 200, json: async () => ({ mode: "mock", simulated: true, hosted: true }) });
    override.scenarios = () => new Promise(() => {});
    render(<App />);
    const modal = await screen.findByTestId("mode-modal");
    expect(modal).toHaveAttribute("data-mode", "mock");
    expect(modal).toHaveTextContent(/HOSTED SIMULATION: a mock agent gateway/);
    expect(modal).not.toHaveTextContent(/(^|\s)SIMULATED:/);
  });
  it("while nothing has answered the modal waits; when /api/info fails it stays off (the mode is not known)", async () => {
    const never = () => new Promise(() => {});
    override.info = never; override.scenarios = never;
    const first = render(<App />);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("mode-modal")).toBeNull();
    first.unmount();
    override.info = async () => json404();
    override.scenarios = async () => json404();
    function json404() { return { ok: false, status: 404, json: async () => ({}) }; }
    render(<App />);
    await screen.findByRole("alert");
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("mode-modal")).toBeNull();
  });
  it("the scenarios answering is not enough: with /api/info still pending there is no modal, so a Real build never flashes MOCK", async () => {
    override.info = () => new Promise(() => {});
    render(<App />);
    await screen.findByTestId("verdict");
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("mode-modal")).toBeNull();
  });
  it("Real (reserved in this build): a REAL modal that says the gateway, policy store and weather server are still mocks", async () => {
    override.info = async () => ({ ok: true, status: 200, json: async () => ({ mode: "real", simulated: true, hosted: false, realAvailable: true }) });
    render(<App />);
    const modal = await screen.findByTestId("mode-modal");
    expect(modal).toHaveAttribute("data-mode", "real");
    expect(modal).toHaveTextContent("REAL");
    expect(modal).toHaveTextContent(REAL_LINE);
    expect(modal).toHaveTextContent(/still mocks/);
    expect(modal).toHaveTextContent(/Nothing here calls a real gateway, identity provider or tenant/);
  });
});
