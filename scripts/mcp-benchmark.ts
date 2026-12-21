import { TOOLS, toolToMcp } from "./mcp-registro.ts";
for (
  const elenco of [
    TOOLS.filter((t) => !t.scope?.startsWith("platform:")),
    TOOLS,
  ]
) {
  const campioni: number[] = [];
  let bytes = 0;
  for (let i = 0; i < 105; i++) {
    const inizio = performance.now();
    bytes = new TextEncoder().encode(JSON.stringify(elenco.map((t) =>
      toolToMcp(t)
    ))).length;
    if (i >= 5) campioni.push(performance.now() - inizio);
  }
  campioni.sort((a, b) => a - b);
  console.log({
    strumenti: elenco.length,
    bytes,
    n: campioni.length,
    mediana_ms: campioni[49],
    p95_ms: campioni[94],
  });
}
