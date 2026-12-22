import { describe, expect, it } from "vitest";
import {
  contenutiGenerali, corsoDuplicato, corsoNuovo, corsoVisibile, cosaManca, eEsempio, filtraCorsi, gruppoPersona, mettiContenuto, perSalvataggio, puntoIscrizione, siApre, spostaContenuto, spostaModulo, tipoVero, togliModulo,
  type Contenuto, type Corso,
} from "@/lib/formazione/corsi";
import { MODELLI_CORSO } from "@/lib/formazione/modelliCorso";
import { fileRifiutato, indirizzo, pesoFile, tipoDaFile, tipoDaLink } from "@/lib/formazione/fileCorso";

const testo = (id: string, extra: Partial<Contenuto> = {}): Contenuto => ({ id, title: `Contenuto ${id}`, type: "testo", duration: "", content: "Ciao", ...extra });
const corso = (extra: Partial<Corso> = {}): Corso => ({ ...corsoNuovo({ title: "Uso del ponteggio", area: "sicurezza", audience: "operai" }), ...extra });

describe("quando un corso si può pubblicare", () => {
  it("un corso senza contenuti non si pubblica, anche con due moduli (prima passava)", () => {
    const c = corso();
    expect(cosaManca({ ...c, modules: [...c.modules, { ...c.modules[0], id: "m2" }] })).toEqual([{ cosa: "contenuti" }]);
  });
  it("un solo modulo con un testo basta", () => {
    expect(cosaManca(corso({ assets: [testo("a")] }))).toEqual([]);
  });
  it("conta i contenuti che nessuno può aprire: senza niente dentro o rimasti sul computer di chi li ha scelti", () => {
    const vuoto = testo("b", { content: "  " });
    const locale = testo("c", { type: "pdf", content: undefined, source: "locale/manuale.pdf" });
    expect(cosaManca(corso({ title: " ", assets: [testo("a"), vuoto, locale] }))).toEqual([{ cosa: "titolo" }, { cosa: "non_si_aprono", quanti: 2 }]);
  });
  it("un testo si apre qualunque sia il suo tipo: procedure e domande per il dipendente erano righe spente", () => {
    for (const type of ["procedura", "quiz", "pdf", "video"] as const) expect(siApre(testo("a", { type }))).toBe(true);
  });
  it("i modelli si aprono tutti e si pubblicano solo dopo aver riempito i punti «[completa: …]»", () => {
    expect(MODELLI_CORSO).toHaveLength(5);
    for (const modello of MODELLI_CORSO) {
      const c = corsoNuovo({ title: modello.title, area: modello.area, audience: modello.audience, modello });
      expect(contenutiGenerali(c), modello.id).toEqual([]);
      expect(cosaManca(c).filter((m) => m.cosa !== "da_completare"), modello.id).toEqual([]);
      const pronto = { ...c, assets: c.assets.map((a) => ({ ...a, content: a.content?.replace(/\[completa:[^\]]*\]/g, "Anna") })) };
      expect(cosaManca(pronto), modello.id).toEqual([]);
    }
    const benvenuto = corsoNuovo({ title: "x", area: "onboarding", audience: "tutti", modello: MODELLI_CORSO[0] });
    expect(cosaManca(benvenuto)).toContainEqual({ cosa: "da_completare", quanti: 5 });
  });
});

describe("scrivere un corso", () => {
  it("un corso nuovo è una bozza dell'azienda con un modulo pronto", () => {
    const c = corso();
    expect(c).toMatchObject({ status: "bozza", sourceType: "own", title: "Uso del ponteggio" });
    expect(c.modules).toHaveLength(1);
  });
  it("la copia ha codici nuovi, resta coerente ed è dell'azienda anche se l'originale non lo era", () => {
    const base = corso({ sourceType: "platform", ownerCompanyId: "piattaforma", status: "pubblicato" });
    const con = { ...base, assets: [testo("a", { moduleId: base.modules[0].id }), testo("b")] };
    const c = corsoDuplicato(con, "az");
    expect(c).toMatchObject({ sourceType: "own", ownerCompanyId: "az", status: "bozza", title: "Uso del ponteggio (copia)" });
    expect(c.id).not.toBe(con.id);
    expect(c.modules[0].id).not.toBe(con.modules[0].id);
    expect(c.assets[0].moduleId).toBe(c.modules[0].id);
    expect(c.assets[1].moduleId).toBeUndefined();
  });
  it("togliere un modulo tiene i contenuti; un modulo che non c'è più non li nasconde", () => {
    const c = corso();
    const con = { ...c, assets: [testo("a", { moduleId: c.modules[0].id }), testo("b", { moduleId: "sparito" })] };
    expect(contenutiGenerali(con).map((x) => x.id)).toEqual(["b"]);
    const senza = togliModulo(con, c.modules[0].id);
    expect(senza.modules).toEqual([]);
    expect(contenutiGenerali(senza).map((x) => x.id)).toEqual(["a", "b"]);
  });
  it("sposta i moduli senza uscire dai bordi", () => {
    const c = corso({ modules: ["a", "b"].map((id) => ({ id, title: id, description: "", lessons: 0, duration: "", completedRate: 0 })) });
    expect(spostaModulo(c, "a", 1).modules.map((m) => m.id)).toEqual(["b", "a"]);
    expect(spostaModulo(c, "a", -1)).toBe(c);
    expect(spostaModulo(c, "b", 1)).toBe(c);
  });
  it("modificare un contenuto lo lascia al suo posto, uno nuovo va in fondo", () => {
    const c = corso({ assets: [testo("a"), testo("b")] });
    expect(mettiContenuto(c, testo("a", { title: "Nuovo" })).assets.map((x) => x.title)).toEqual(["Nuovo", "Contenuto b"]);
    expect(mettiContenuto(c, testo("z")).assets.map((x) => x.id)).toEqual(["a", "b", "z"]);
  });
  it("mentre si riscrive un titolo il salvataggio non fallisce: il database ne vuole almeno due lettere", () => {
    const c = corso({ title: "", assets: [testo("a", { title: "P" })] });
    const pronto = perSalvataggio({ ...c, assets: [{ ...c.assets[0], moduleId: c.modules[0].id }], modules: [{ ...c.modules[0], title: "" }] });
    expect(pronto.title).toBe("Corso senza titolo");
    expect(pronto.modules[0]).toMatchObject({ title: "Modulo 1", lessons: 1 });
    expect(pronto.assets[0].title).toBe("Testo");
  });
  it("riconosce gli esempi mai toccati, non quelli che l'azienda ha fatto suoi", () => {
    const esempio = corso({ id: "sicurezza-base", title: "Sicurezza base in cantiere", assets: [testo("a")] });
    expect(eEsempio(esempio)).toBe(true);
    expect(eEsempio({ ...esempio, title: "La nostra sicurezza" })).toBe(false);
    expect(eEsempio({ ...esempio, assets: [testo("a", { source: "az/corso/file.pdf" })] })).toBe(false);
    expect(eEsempio(corso())).toBe(false);
  });
});

describe("chi vede il corso", () => {
  it("legge il gruppo dalla mansione e solo dopo dal reparto", () => {
    const casi: Array<[string | null, string | null, ReturnType<typeof gruppoPersona>]> = [
      ["Operaio", null, "operai"], ["Posatore serramenti", "Squadra B", "operai"], ["Tecnico impianti", "Produzione", "operai"],
      ["Capocantiere", "Produzione", "capicantiere"], ["Capo squadra", null, "capicantiere"],
      ["Responsabile Acquisti", "Acquisti", "ufficio"], ["Impiegato ufficio", null, "ufficio"], ["Direttore Tecnico", "Tecnico", "ufficio"],
      ["Venditore", "Commerciale", "commerciali"], ["Direttore Commerciale", "Commerciale", "commerciali"], [null, "Squadra A", "operai"],
      [null, null, null], ["Jolly", null, null],
    ];
    for (const [mansione, reparto, atteso] of casi) expect(gruppoPersona({ mansione, reparto }), `${mansione}/${reparto}`).toBe(atteso);
  });
  it("nasconde solo quello che è per altri: mai un corso assegnato, mai a chi non ha una mansione chiara, mai a chi gestisce", () => {
    const perOperai = { audience: "operai" as const };
    const ufficio = { gruppo: "ufficio" as const, iscritto: false, gestisce: false };
    expect(corsoVisibile(perOperai, ufficio)).toBe(false);
    expect(corsoVisibile({ audience: "tutti" }, ufficio)).toBe(true);
    expect(corsoVisibile(perOperai, { ...ufficio, iscritto: true })).toBe(true);
    expect(corsoVisibile(perOperai, { ...ufficio, gestisce: true })).toBe(true);
    expect(corsoVisibile(perOperai, { ...ufficio, gruppo: null })).toBe(true);
    expect(corsoVisibile(perOperai, { ...ufficio, gruppo: "capicantiere" })).toBe(true);
    expect(corsoVisibile({ audience: "capicantiere" }, { ...ufficio, gruppo: "operai" })).toBe(false);
  });
});

describe("a che punto è una persona", () => {
  const i = (progressPercent: number, dueAt: string | null = null, status = "assegnato") => ({ progressPercent, dueAt, status: status as "assegnato" });
  it("il giorno della scadenza è ancora in tempo, chi ha finito non è mai in ritardo", () => {
    expect(puntoIscrizione(i(0, "2026-12-22T00:00:00Z"), "2026-12-22")).toBe("da_iniziare");
    expect(puntoIscrizione(i(40, "2026-12-21T00:00:00Z"), "2026-12-22")).toBe("in_ritardo");
    expect(puntoIscrizione(i(100, "2026-12-01"), "2026-12-22")).toBe("finito");
    expect(puntoIscrizione(i(0, "2026-12-01", "completato"), "2026-12-22")).toBe("finito");
    expect(puntoIscrizione(i(40), "2026-12-22")).toBe("in_corso");
  });
});

describe("elenco", () => {
  it("cerca anche dentro i contenuti e tratta «revisione» come bozza", () => {
    const a = corso({ id: "a", title: "Ponteggio", status: "pubblicato", assets: [testo("x", { title: "Manuale DPI" })] });
    const b = corso({ id: "b", title: "Vendita", area: "commerciale", status: "revisione" });
    const cerca = (f: Partial<Parameters<typeof filtraCorsi>[1]>) => filtraCorsi([a, b], { testo: "", stato: "tutti", area: "tutte", ...f }).map((c) => c.id);
    expect(cerca({})).toEqual(["a", "b"]);
    expect(cerca({ testo: "dpi" })).toEqual(["a"]);
    expect(cerca({ stato: "bozze" })).toEqual(["b"]);
    expect(cerca({ stato: "pubblicati" })).toEqual(["a"]);
    expect(cerca({ area: "commerciale" })).toEqual(["b"]);
  });
});

describe("ordine e nome dei contenuti", () => {
  const c = () => corso({ modules: [{ ...corso().modules[0], id: "m1" }, { ...corso().modules[0], id: "m2" }], assets: [
    testo("a", { moduleId: "m1" }), testo("x", { moduleId: "m2" }), testo("b", { moduleId: "m1" }), testo("g"),
  ] });
  const ordine = (v: Corso) => v.assets.map((k) => k.id).join("");

  it("un contenuto scambia il posto con il vicino dello stesso modulo, non con quello di un altro", () => {
    expect(ordine(spostaContenuto(c(), "a", 1))).toBe("bxag");
    expect(ordine(spostaContenuto(c(), "b", -1))).toBe("bxag");
  });
  it("ai bordi e per un contenuto che non c'è resta tutto fermo", () => {
    for (const [id, passo] of [["a", -1], ["b", 1], ["x", 1], ["g", -1], ["zz", 1]] as const) expect(ordine(spostaContenuto(c(), id, passo))).toBe("axbg");
  });
  it("un «PDF» senza file si chiama testo; una procedura resta una procedura", () => {
    expect(tipoVero(testo("a", { type: "pdf" }))).toBe("testo");
    expect(tipoVero(testo("a", { type: "pdf", downloadUrl: "https://esempio.it/a.pdf" }))).toBe("pdf");
    expect(tipoVero(testo("a", { type: "procedura" }))).toBe("procedura");
  });
});

describe("file e link", () => {
  it("accetta un indirizzo scritto a mano e rifiuta quello che non si aprirebbe", () => {
    expect(indirizzo(" www.inail.it/dpi ")).toBe("https://www.inail.it/dpi");
    expect(indirizzo("http://esempio.it")).toBe("http://esempio.it/");
    for (const no of ["", "manuale", "due parole.it", "javascript:alert(1)", "file:///etc/hosts", "mailto:a@b.it"]) expect(indirizzo(no)).toBeNull();
  });
  it("YouTube, Vimeo e i filmati sono video, un canale o una pagina no", () => {
    for (const si of ["https://youtu.be/abc", "https://www.youtube.com/watch?v=abc", "https://vimeo.com/12345", "https://esempio.it/posa.mp4?x=1"]) expect(tipoDaLink(si)).toBe("video");
    for (const no of ["https://www.youtube.com/@canale", "https://vimeo.com/blog", "https://esempio.it/a.pdf"]) expect(tipoDaLink(no)).toBe("link");
  });
  it("riconosce il tipo del file e ferma quelli che l'archivio rifiuterebbe", () => {
    expect(["application/pdf", "image/png", "video/mp4", "application/msword"].map(tipoDaFile)).toEqual(["pdf", "immagine", "video", "documento"]);
    expect(fileRifiutato({ size: 101 * 1024 * 1024, type: "video/mp4" })).toBe("troppo_grande");
    expect(fileRifiutato({ size: 10, type: "application/x-msdownload" })).toBe("formato");
    expect(fileRifiutato({ size: 100 * 1024 * 1024, type: "application/pdf" })).toBeNull();
  });
  it("il peso si legge senza decimali", () => {
    expect([pesoFile(undefined), pesoFile(200), pesoFile(3 * 1024 * 1024)]).toEqual(["", "1 KB", "3 MB"]);
  });
});
