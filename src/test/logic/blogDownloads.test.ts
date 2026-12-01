import { expect, it } from "vitest";
import { onRequest } from "../../../functions/_middleware.js";

const request = new Request("https://www.ediliziaincloud.com/downloads/2027/budget-cantieri-2027.csv", { headers: { "user-agent": "Googlebot/2.1" } });

it("il crawler riceve il CSV statico, non una pagina 404", async () => {
  const response = await onRequest({ request, next: async () => new Response("mese;incassi\nGennaio;20000", { headers: { "content-type": "text/csv" } }) });
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("text/csv");
  expect(await response.text()).toContain("Gennaio;20000");
});

it("un CSV mancante non viene sostituito dal guscio HTML della SPA", async () => {
  const response = await onRequest({ request, next: async () => new Response("<html>SPA</html>", { headers: { "content-type": "text/html" } }) });
  expect(response.status).toBe(404);
  expect(response.headers.get("cache-control")).toBe("no-store");
});
