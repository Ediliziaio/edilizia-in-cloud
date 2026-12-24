// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { build } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { vitePezziStabili } from "../../../config/vitePezziStabili";
// @ts-expect-error script Node senza tipi
import { chiavi, conChiavi, paginaApp, pezziStabili } from "../../../scripts/pezzi-stabili.mjs";

/**
 * Dopo un aggiornamento si riscaricano solo i file cambiati davvero (24/12/2026).
 * Qui si compila per davvero un progetto minuscolo, due volte, con una riga diversa in mezzo.
 */
const SORGENTI: Record<string, string> = {
  "index.html": `<!doctype html><html><head><meta charset="UTF-8"></head><body><div id="root"></div><script type="module" src="/src/main.js"></script></body></html>`,
  "src/main.js": `import { saluto } from "./comune.js"; import { maiuscolo } from "./libreria.js";
    document.title = maiuscolo(saluto("avvio"));
    const pagine = { a: () => import("./pagine/a.js"), b: () => import("./pagine/b.js") };
    window.apri = (n) => pagine[n]();`,
  "src/libreria.js": `export const maiuscolo = (t) => t.toUpperCase(); export const minuscolo = (t) => t.toLowerCase();`,
  "src/comune.js": `export const saluto = (t) => "ciao " + t;`,
  "src/calcoli.js": `export const somma = (a, b) => a + b + Number("7");`,
  "src/pagine/a.js": `import "./a.css"; import { somma } from "../calcoli.js"; import { saluto } from "../comune.js"; export default () => saluto("a " + somma(1, 2));`,
  "src/pagine/a.css": `body{color:#123}`,
  "src/pagine/b.js": `import { somma } from "../calcoli.js"; import { minuscolo } from "../libreria.js"; export default () => minuscolo("B " + somma(3, 4));`,
};

const radice = realpathSync(mkdtempSync(join(tmpdir(), "eic-pezzi-")));
afterAll(() => rmSync(radice, { recursive: true, force: true }));

async function compila(nome: string, cambi: Record<string, string> = {}, sigle = false): Promise<string> {
  const progetto = join(radice, `${nome}-sorgenti`);
  mkdirSync(join(progetto, "src/pagine"), { recursive: true });
  for (const [file, testo] of Object.entries({ ...SORGENTI, ...cambi })) writeFileSync(join(progetto, file), testo);
  const dist = join(radice, nome);
  await build({
    root: progetto,
    configFile: false,
    logLevel: "silent",
    plugins: [vitePezziStabili(/^vendor-/)],
    build: {
      outDir: dist,
      assetsDir: "assets-cb3",
      rollupOptions: {
        output: {
          minifyInternalExports: sigle,
          manualChunks: (id) => (id.includes("libreria") ? "vendor-libreria" : id.includes("calcoli") ? "calcoli" : undefined),
        },
      },
    },
  });
  return dist;
}

const file = (dist: string) => readdirSync(join(dist, "assets-cb3"));
const leggi = (dist: string, nome: string) => readFileSync(join(dist, "assets-cb3", nome), "utf8");
const scriptMappa = (dist: string) => leggi(dist, file(dist).find((f) => f.startsWith("mappa-"))!);

/** Fa girare lo script della mappa in una pagina finta e dice cosa ha inserito. */
function avvia(script: string, supports: ((tipo: string) => boolean) | null = (t) => t === "importmap") {
  const messi: Array<Record<string, unknown>> = [];
  const ascolti: Array<(e: { message?: string }) => void> = [];
  const finestra: Record<string, unknown> = {
    HTMLScriptElement: supports ? { supports } : {},
    addEventListener: (_tipo: string, f: (e: { message?: string }) => void) => ascolti.push(f),
    document: { createElement: () => ({}), head: { appendChild: (e: Record<string, unknown>) => messi.push(e) } },
  };
  finestra.window = finestra;
  runInNewContext(script, finestra);
  return {
    messi,
    moduli: () => messi.filter((e) => e.type === "module").map((e) => String(e.src)),
    errore: (message: string) => ascolti.forEach((f) => f({ message })),
    mappa: () => (JSON.parse(String(messi.find((e) => e.type === "importmap")?.textContent)) as { imports: Record<string, string> }).imports,
    finestra,
  };
}

let prima: string;
let dopo: string;
/** I nomi della prima compilazione, prima che il passo aggiunga i suoi. */
let originali: string[];
let htmlDiPrima: string;

beforeAll(async () => {
  prima = await compila("prima");
  originali = file(prima);
  htmlDiPrima = readFileSync(join(prima, "index.html"), "utf8");
  dopo = await compila("dopo", { "src/calcoli.js": SORGENTI["src/calcoli.js"].replace("7", "8") });
  await pezziStabili(prima);
  await pezziStabili(dopo);
}, 60_000);

describe("nomi stabili dei file", () => {
  it("una riga cambiata rinomina solo il suo file", () => {
    const mappaPrima = avvia(scriptMappa(prima)).mappa();
    const mappaDopo = avvia(scriptMappa(dopo)).mappa();
    expect(Object.keys(mappaDopo)).toEqual(Object.keys(mappaPrima));
    const cambiati = Object.keys(mappaDopo).filter((k) => mappaDopo[k] !== mappaPrima[k]).map((k) => mappaDopo[k]);
    expect(cambiati).toHaveLength(1);
    expect(cambiati[0]).toMatch(/^\/assets-cb3\/calcoli-/);
    // Coi nomi della compilazione la stessa riga ne cambia quattro: calcoli, le due pagine, l'avvio.
    const nomi = (dist: string) => file(dist).filter((f) => /-[\w-]{8}\.js$/.test(f) && !leggi(dist, f).includes('"~'));
    const dallaPagina = (html: string) => html.match(/index-[\w-]{8}\.js/)![0];
    expect(dallaPagina(readFileSync(join(dopo, "index.html"), "utf8"))).not.toBe(dallaPagina(htmlDiPrima));
    expect(nomi(dopo).filter((f) => !nomi(prima).includes(f)).length).toBeGreaterThanOrEqual(4);
  });

  it("una funzione in più in un pezzo condiviso non rinomina chi non la usa", async () => {
    const cambi = {
      "src/calcoli.js": `export const sconto = (a) => a * Number("2"); ${SORGENTI["src/calcoli.js"]}`,
      "src/pagine/a.js": SORGENTI["src/pagine/a.js"].replace("{ somma }", "{ sconto, somma }").replace("somma(1, 2)", "sconto(somma(1, 2))"),
    };
    const rinominati = async (sigle: boolean) => {
      const [uno, due] = [await compila(`uno-${sigle}`, {}, sigle), await compila(`due-${sigle}`, cambi, sigle)];
      await pezziStabili(uno);
      await pezziStabili(due);
      const [a, b] = [uno, due].map((dist) => avvia(scriptMappa(dist)).mappa());
      return Object.keys(b).filter((k) => a[k] !== b[k]).map((k) => b[k].replace(/^.*\/|-[\w-]{8}\.js$/g, "")).sort();
    };
    expect(await rinominati(false)).toEqual(["a", "calcoli"]);
    // Con le sigle corte cambia anche la pagina «b», che nessuno ha toccato: vite.config.ts le tiene spente.
    expect(await rinominati(true)).toEqual(["a", "b", "calcoli"]);
    expect(readFileSync("vite.config.ts", "utf8")).toMatch(/^\s*minifyInternalExports: false,$/m);
  });

  it("i file di prima restano tutti, e ogni nome della mappa esiste", () => {
    expect(file(prima)).toEqual(expect.arrayContaining(originali));
    for (const via of Object.values(avvia(scriptMappa(prima)).mappa())) expect(existsSync(join(prima, via))).toBe(true);
    expect(existsSync(join(prima, "pezzi-stabili.json"))).toBe(false);
  });

  it("nei file nuovi non resta nessun nome con impronta, fogli di stile compresi", () => {
    const nuovi = file(prima).filter((f) => !originali.includes(f) && !f.startsWith("mappa-"));
    // L'avvio e le due pagine: gli altri non importano nessuno e tengono il file di prima.
    expect(nuovi).toHaveLength(3);
    for (const f of nuovi) for (const o of originali) expect(leggi(prima, f)).not.toContain(o);
    // Vite anticipa i file di una pagina passando dalla stessa tabella della mappa.
    expect(leggi(prima, nuovi.find((f) => f.startsWith("index-"))!)).toContain("__EIC_PEZZI__");
    expect(Object.values(avvia(scriptMappa(prima)).mappa()).filter((v) => v.endsWith(".css"))).toHaveLength(1);
  });

  it("i nomi fra un pezzo e l'altro sono quelli veri: le sigle scorrono a ogni funzione in più", () => {
    const configurazione = readFileSync("vite.config.ts", "utf8");
    expect(configurazione).toContain("minifyInternalExports: false");
    expect(leggi(prima, originali.find((f) => f.startsWith("vendor-libreria-"))!)).toMatch(/as maiuscolo.*as minuscolo/);
  });
});

describe("avvio della pagina", () => {
  it("dichiara la mappa e poi fa partire il modulo nuovo", () => {
    const { messi, moduli, finestra, mappa } = avvia(scriptMappa(prima));
    expect(messi.map((e) => e.type)).toEqual(["importmap", "module"]);
    expect(moduli()).toHaveLength(1);
    expect(Object.values(mappa())).toContain(moduli()[0]);
    expect(finestra.__EIC_PEZZI__).toEqual(mappa());
  });

  it.each([["non conosce le mappe", () => false], ["non sa dirlo", null]] as const)("un browser che %s parte coi file di prima", (_nome, supports) => {
    const pagina = avvia(scriptMappa(prima), supports);
    const diPrima = htmlDiPrima.match(/\/assets-cb3\/index-[\w-]+\.js/)![0];
    expect(pagina.messi.map((e) => e.type)).toEqual(["module"]);
    expect(pagina.moduli()).toEqual([diPrima]);
  });

  it("se la mappa viene ignorata riparte coi file di prima, una volta sola, con le parole di ogni browser", () => {
    const chiave = Object.keys(avvia(scriptMappa(prima)).mappa())[0];
    const diPrima = htmlDiPrima.match(/\/assets-cb3\/index-[\w-]+\.js/)![0];
    for (const messaggio of [
      `Uncaught TypeError: Failed to resolve module specifier "${chiave}". Relative references must start with either "/", "./", or "../".`,
      `TypeError: Module name, '${chiave}' does not resolve to a valid URL.`,
      `TypeError: The specifier “${chiave}” was a bare specifier, but was not remapped to anything.`,
    ]) {
      const pagina = avvia(scriptMappa(prima));
      pagina.errore(messaggio);
      pagina.errore(messaggio);
      expect(pagina.moduli()).toHaveLength(2);
      expect(pagina.moduli()[1]).toBe(diPrima);
    }
  });

  it("se l'errore arriva allo script e non alla finestra, o il primo file manca, riparte lo stesso e una volta sola", () => {
    const diPrima = htmlDiPrima.match(/\/assets-cb3\/index-[\w-]+\.js/)![0];
    const pagina = avvia(scriptMappa(prima));
    const primo = pagina.messi.find((e) => e.type === "module")!;
    (primo.onerror as () => void)();
    pagina.errore(`Module name, '${Object.keys(pagina.mappa())[0]}' does not resolve to a valid URL.`);
    expect(pagina.moduli()).toHaveLength(2);
    expect(pagina.moduli()[1]).toBe(diPrima);
    // Se non parte nemmeno il file di prima ci pensa il recupero della pagina (index.html), non un altro giro.
    expect(pagina.messi.at(-1)!.onerror).toBeUndefined();
  });

  it("non riparte per l'errore di un'estensione né quando l'app è già partita", () => {
    const estranea = avvia(scriptMappa(prima));
    estranea.errore('Failed to resolve module specifier "~altrui". Relative references must start with "/"');
    expect(estranea.moduli()).toHaveLength(1);
    const partita = avvia(scriptMappa(prima));
    const chiave = Object.keys(partita.mappa())[0];
    (partita.messi.find((e) => e.type === "module")!.onload as () => void)();
    partita.errore(`Failed to resolve module specifier "${chiave}"`);
    expect(partita.moduli()).toHaveLength(1);
  });

  it("la pagina porta il cartellino della versione, la mappa e i file da anticipare, senza moduli veri", () => {
    const html = readFileSync(join(prima, "index.html"), "utf8");
    const diPrima = htmlDiPrima.match(/\/assets-cb3\/index-[\w-]+\.js/)![0];
    expect(html).toContain(`<!-- versione: <script type="module" crossorigin src="${diPrima}"></script> -->`);
    const senzaCommenti = html.replace(/<!--[\s\S]*?-->/g, "");
    expect(senzaCommenti).not.toMatch(/type="module"|modulepreload/);
    expect(senzaCommenti).toMatch(/<script defer fetchpriority="high" src="\/assets-cb3\/mappa-[0-9a-z]{8}\.js"><\/script>/);
    const anticipati = [...senzaCommenti.matchAll(/rel="preload" as="script" crossorigin href="([^"]+)"/g)].map((m) => m[1]);
    expect(anticipati).toContain(avvia(scriptMappa(prima)).moduli()[0]);
    expect(anticipati.some((v) => v.includes("vendor-libreria-"))).toBe(true);
    for (const via of anticipati) expect(existsSync(join(prima, via))).toBe(true);
  });
});

describe("quando qualcosa non torna, la compilazione si ferma", () => {
  it("due pezzi con la stessa identità hanno chiavi diverse e sempre le stesse", () => {
    const a = chiavi({ "Uno-aaaaaaaa.js": "pagina:src/x.ts", "Due-bbbbbbbb.js": "pagina:src/x.ts", "Tre-cccccccc.js": "pagina:src/y.ts" });
    const b = chiavi({ "Due-dddddddd.js": "pagina:src/x.ts", "Tre-cccccccc.js": "pagina:src/y.ts", "Uno-eeeeeeee.js": "pagina:src/x.ts" });
    expect(new Set(a.values()).size).toBe(3);
    expect(a.get("Uno-aaaaaaaa.js")).toBe(b.get("Uno-eeeeeeee.js"));
    expect(a.get("Due-bbbbbbbb.js")).toBe(b.get("Due-dddddddd.js"));
  });

  it("un nome citato in un modo non previsto", () => {
    const nomi = new Map([["Pagina-aaaaaaaa.js", "~chiave"]]);
    expect(conChiavi('import"./Pagina-aaaaaaaa.js";const a=()=>import("./Pagina-aaaaaaaa.js");', nomi, "x.js")).toBe('import"~chiave";const a=()=>import("~chiave");');
    expect(() => conChiavi('const a="/assets-cb3/Pagina-aaaaaaaa.js"', nomi, "x.js")).toThrow(/modo non previsto/);
  });

  it("manca l'elenco, o Vite ha cambiato la funzione che anticipa i file", async () => {
    const dist = join(radice, "senza-elenco");
    mkdirSync(join(dist, "assets-cb3"), { recursive: true });
    await expect(pezziStabili(dist)).rejects.toThrow(/manca pezzi-stabili\.json/);
    writeFileSync(join(dist, "pezzi-stabili.json"), JSON.stringify({ agganciato: false, pezzi: {} }));
    await expect(pezziStabili(dist)).rejects.toThrow(/config\/vitePezziStabili\.ts/);
  });

  it("un altro modulo nella pagina farebbe ignorare la mappa", () => {
    const pagina = '<script type="module" crossorigin src="/assets-cb3/index-aaaaaaaa.js"></script>';
    expect(() => paginaApp(`${pagina}<script type="module">1</script>`, "mappa-1.js", [], new Map())).toThrow(/mappa verrebbe ignorata/);
    expect(paginaApp(pagina, "mappa-1.js", [], new Map([["index-aaaaaaaa.js", "index-nuovo123.js"]]))).toContain('href="/assets-cb3/index-nuovo123.js"');
  });
});
