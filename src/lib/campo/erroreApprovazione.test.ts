import { expect, it } from "vitest";
import { messaggioApprovazione } from "./erroreApprovazione";

it.each(["TypeError: Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource."])("rete caduta: %s", (message) => {
  expect(messaggioApprovazione({ message })).toBe("Controlla la connessione e riprova.");
});
it("il resto resta com'era", () => {
  expect(messaggioApprovazione({ message: "duplicate key value" })).not.toMatch(/connessione/);
});
