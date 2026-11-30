// What the Help dialog says. Plain, and as hedged as the rest of the lab (rule 2): what was measured, what is simulated, what is UNVERIFIED.
export const HELP_SECTIONS = [
  {
    heading: "What this lab is",
    body: "A third-party weather MCP server scoped at an agent gateway: the gateway enforces a live, admin-editable state-scope policy entirely at the edge — the backend never sees the restriction and has no concept of it. It is the standalone mock of the AI-DEMO2 weather-mcp showcase (UC30/31/32 and the tx-weather-scope policy): same decision contract, no real gateway or tenant. Demo-tier."
  },
  {
    heading: "Measured vs simulated vs UNVERIFIED",
    body: [
      "Everything is simulated: a mock agent gateway, a mock policy store and a mock third-party weather MCP server in one process. Every host ends in .example, a netguard blocks outbound requests (tests prove it), and denial reasons are shown raw so you see exactly which policy line decided.",
      "The policy mechanics are real within the mock: the gateway checks the city NAME and the COORDINATES (the agent geocodes first), exactly, with no substring matching — 'Plano, IL' is not Plano, TX, and 'Miami, OH' is not Miami, FL.",
      "Real mode is RESERVED in this build: the toggle reports a configured env but no live-gateway data path is wired yet. Nothing here reflects what a production gateway would return beyond the shape of the decision."
    ]
  },
  {
    heading: "How to use the page",
    body: [
      "Three tabs in the header nav: Gateway scope (scenario walkthrough with a live policy editor and the tool-call panel showing the coordinate shape), Diagram (ReactFlow: movable boxes, Simulate, speed, Reset), and Talk track.",
      "The top menu carries the mode toggle, the vertical picker, Present (P) (Esc leaves), the Talk track entry that jumps to the Talk track tab, Help, the version and Reset. Reset restores your workspace's policy and runs to defaults (Texas).",
      "Scenarios are picked from the walkthrough; the same run's hops appear expanded in the Diagram tab. The page opens on a MOCK or REAL modal that states the simulation; Got it closes it for the browser session."
    ]
  },
  {
    heading: "Mode honesty",
    body: "Mock is the whole story in this build: fully offline, no tenant, no credentials. The modal reads SIMULATED or HOSTED SIMULATION in Mock and never claims a live gateway. The Real toggle follows the family rule-19 mechanics — unconfigured it is disabled with a how-to tooltip and the mode endpoint answers 409 — and even configured, this build wires no live data path."
  },
  {
    heading: "What this lab is not",
    body: "It is not the AI-DEMO2 gateway and issues no tokens: the mock gateway's decisions mirror the documented policy contract, not a product. Allowed-state changes take effect on every request (no restart), but that proves the mock's design, not any deployment behaviour."
  }
];
