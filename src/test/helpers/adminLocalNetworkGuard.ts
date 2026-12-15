import { afterEach, beforeEach, expect } from "vitest";

const attempted: string[] = [];
const describeUrl = (value: string) => {
  try { const url = new URL(value, "http://localhost"); return url.origin + url.pathname; }
  catch { return "invalid URL"; }
};
const deny = (url: string): never => {
  const description = describeUrl(url);
  attempted.push(description);
  throw new Error(`Local admin audit forbids network access: ${description}`);
};

// Every actual transport is blocked. Tests may replace these with in-memory
// mocks, but cannot accidentally contact a company or external service.
globalThis.fetch = (async (input: RequestInfo | URL) => deny(
  input instanceof Request ? input.url : String(input),
)) as typeof fetch;
class NoNetworkWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  constructor(url: string | URL) { deny(String(url)); }
}
Object.defineProperty(globalThis, "WebSocket", { value: NoNetworkWebSocket, configurable: true, writable: true });
if (typeof XMLHttpRequest !== "undefined") {
  XMLHttpRequest.prototype.open = function (_method: string, url: string | URL) { deny(String(url)); };
}
beforeEach(() => { attempted.length = 0; });
afterEach(() => { expect(attempted, "Every server boundary must be simulated").toEqual([]); });
