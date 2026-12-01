import { expect, it } from "vitest";
const middlewarePath = "../../../functions/_middleware.js";

const request = new Request("https://www.ediliziaincloud.com/downloads/2027/budget-cantieri-2027.csv", { headers: { "user-agent": "Googlebot/2.1" } });
async function csvResponse(next: () => Promise<Response>) {
  const { onRequest } = await import(/* @vite-ignore */ middlewarePath);
  return onRequest({ request, next });
}

it("il crawler riceve il CSV statico, non una pagina 404", async () => {
  const response = await csvResponse(async () => new Response("mese;incassi\nGennaio;20000", { headers: { "content-type": "text/csv" } }));
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("text/csv");
  expect(await response.text()).toContain("Gennaio;20000");
});

it("un CSV mancante non viene sostituito dal guscio HTML della SPA", async () => {
  const response = await csvResponse(async () => new Response("<html>SPA</html>", { headers: { "content-type": "text/html" } }));
  expect(response.status).toBe(404);
  expect(response.headers.get("cache-control")).toBe("no-store");
});
