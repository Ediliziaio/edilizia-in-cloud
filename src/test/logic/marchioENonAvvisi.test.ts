/**
 * Il colore dell'azienda e il colore degli avvisi non devono mai tornare la stessa cosa (25/12/2026).
 *
 * Con un marchio verde un avviso usciva verde, come una cosa riuscita: `orange-*` era insieme «il marchio» e
 * «attenzione». Ora le scale di Tailwind sono fisse e il marchio lo prendono solo gli elementi elencati in
 * `src/styles/marchio.css`. Un componente nuovo nasce giusto da sé; qui si controlla che la regola non si rompa.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import config from "../../../tailwind.config";

const SRC = join(__dirname, "../..");
const css = readFileSync(join(SRC, "styles/marchio.css"), "utf8");
const palette = config.theme.extend.colors as unknown as Record<string, Record<string, string>>;

function file(cartella: string, estensioni: RegExp, trovati: string[] = []): string[] {
  for (const nome of readdirSync(cartella)) {
    const p = join(cartella, nome);
    if (statSync(p).isDirectory()) { if (nome !== "test") file(p, estensioni, trovati); } else if (estensioni.test(nome)) trovati.push(p);
  }
  return trovati;
}

/** Il selettore della regola che dà (o toglie) il marchio, senza la radice. */
function selettore(valore: string): string {
  const senzaNote = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const m = new RegExp(`:root\\[data-marchio\\] :(?:where|is)\\(([^{}]*)\\) \\{\\s*--marca-arancio-50: ${valore}`).exec(senzaNote);
  if (!m) throw new Error("regola non trovata in marchio.css");
  return `:is(${m[1].replace(/:not\(#x\)/g, "").trim()})`;
}
const PRENDE = selettore("var\\(--brand-orange-50\\)");
const TOGLIE = selettore("initial");

function prendeIlMarchio(html: string): boolean {
  document.body.innerHTML = html;
  const el = document.querySelector("[data-prova]")!;
  return el.matches(PRENDE) && !el.matches(TOGLIE);
}

const TRIANGOLO = '<svg class="lucide lucide-triangle-alert"></svg>';
const MATITA = '<svg class="lucide lucide-pencil"></svg>';

describe("il marchio colora l'app, non gli avvisi", () => {
  it.each(["orange", "blue", "sky", "indigo"])("la scala «%s» è fissa: non legge mai direttamente il colore dell'azienda", (nome) => {
    for (const [n, v] of Object.entries(palette[nome])) {
      expect(v, `${nome}-${n}`).toContain("--marca-");
      expect(v, `${nome}-${n}`).not.toContain("--brand-");
    }
  });

  it("il passaggio dal marchio alle scale sta in un file solo", () => {
    const altrove = file(SRC, /\.(css|tsx?)$/).filter((f) => !f.endsWith("marchio.css") && /--marca-[a-z]+-\w+["']?\s*:/.test(readFileSync(f, "utf8")));
    expect(altrove).toEqual([]);
    expect(css).toMatch(/@property --marca-arancio-500 \{[^}]*inherits: false/);
  });

  it.each([
    ["una scritta d'avviso", '<p data-prova class="text-sm text-orange-700">Manca la squadra</p>'],
    ["un riquadro d'avviso", '<div data-prova class="rounded-md border border-orange-200 bg-orange-50 p-3">In ritardo</div>'],
    ["l'etichetta di uno stato", '<span data-prova data-ui="badge" class="rounded-full bg-orange-50 px-2 text-orange-700">Da completare</span>'],
    ["il triangolo", `<div>${TRIANGOLO.replace("<svg", "<svg data-prova")}</div>`],
    ["un avviso che si clicca", `<button data-prova class="text-orange-700">${TRIANGOLO} 4 da sistemare</button>`],
    ["un avviso segnato a mano", '<button data-prova class="segno-avviso text-orange-700">Da assegnare</button>'],
    ["una barra di avanzamento in ritardo", '<div data-prova class="h-full rounded-full bg-orange-500"></div>'],
    ["un avviso dentro una riga da cliccare", '<button><span data-prova class="text-orange-600">2 scoperti</span></button>'],
  ])("resta arancio: %s", (_nome, html) => expect(prendeIlMarchio(html)).toBe(false));

  it.each([
    ["un bottone", '<button data-prova class="bg-orange-500 text-white">Salva</button>'],
    ["un collegamento", '<a data-prova class="text-blue-700" href="/x">Apri</a>'],
    ["la scheda scelta", '<div data-prova role="tab" aria-selected="true" class="bg-orange-50 text-orange-700">Giorno</div>'],
    ["un'icona", `<div>${MATITA.replace("<svg", "<svg data-prova")}</div>`],
    ["la voce scelta del menu", '<a aria-current="page"><span data-prova class="text-blue-600">Commesse</span></a>'],
    ["un pezzo segnato a mano", '<span data-prova class="segno-marchio text-orange-600">Oggi</span>'],
  ])("prende il marchio: %s", (_nome, html) => expect(prendeIlMarchio(html)).toBe(true));

  it("un'icona d'avviso non si colora mai col marchio", () => {
    const sbagliati = file(join(SRC, "components"), /\.tsx$/).concat(file(join(SRC, "pages"), /\.tsx$/)).flatMap((f) =>
      [...readFileSync(f, "utf8").matchAll(/<(?:TriangleAlert|AlertTriangle|CircleAlert|AlertCircle|ShieldAlert)\b[^>]*(?:eic-orange|--brand-accent|segno-marchio)[^>]*>/g)].map((m) => `${f.slice(SRC.length)}: ${m[0]}`));
    expect(sbagliati).toEqual([]);
  });
});
