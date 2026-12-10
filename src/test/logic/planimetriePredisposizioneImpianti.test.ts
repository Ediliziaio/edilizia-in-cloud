import { meshImpianti } from "@/lib/planimetrie/tred/impianti3d";
import { costruisciScena, pianteDaPlanimetria } from "@/lib/planimetrie/tred";
import { aPlanimetria, daPlanimetria } from "@/components/planimetrie/editor/adattatore";
import { ID_COLLETTORE_RADIANTE } from "../../../shared/planimetrie/modello";
import { describe, expect, it } from "vitest";
import {
  type Elemento,
  type Locale,
  nuovaPlanimetria,
  type StatoPianta,
  validaPlanimetria,
} from "../../../shared/planimetrie/modello.ts";
import { predisponiImpianti } from "../../../shared/planimetrie/predisponiImpianti.ts";
import { percorsiImpianti } from "../../../shared/planimetrie/impianti.ts";
import { zoneRadianti } from "../../../shared/planimetrie/pavimentoRadiante.ts";
import { circuitiRadianti } from "../../../shared/planimetrie/circuitiRadianti.ts";
import { puntoNelPoligono } from "../../../shared/planimetrie/geometria.ts";

const stanza = (id: string, destinazione: Locale["destinazione"], x: number): Locale => ({
  id,
  nome: id,
  destinazione,
  altezza: 270,
  origine: "rilevata",
  contorno: [{ x, y: 0 }, { x: x + 400, y: 0 }, { x: x + 400, y: 360 }, { x, y: 360 }],
});
const oggetto = (id: string, tipo: Elemento["tipo"], x: number, y: number): Elemento => ({
  id,
  tipo,
  posizione: { x, y },
  rotazione: 0,
  larghezza: 80,
  profondita: 60,
  altezza: 90,
  stato: "esistente",
  origine: "rilevata",
});
const base = (locali: Locale[], elementi: Elemento[] = []): StatoPianta => ({
  ...nuovaPlanimetria().livelli[0].fatto,
  locali,
  elementi,
});

describe("Predisposizione impianti nell’editor", () => {
  it("mantiene il lavoro manuale, completa i locali interni e sulla seconda richiesta conserva lo stesso documento", () => {
    const manuale = oggetto("p1", "presa", 10, 170);
    const tavolo = oggetto("t1", "tavolo", 250, 200);
    const lavabo = oggetto("lavabo", "lavabo", 435, 120);
    const stato = base([
      stanza("zona", "soggiorno", 0),
      stanza("bagno", "bagno", 400),
      stanza("esterno", "terrazzo", 800),
      { ...stanza("vano-scale", "altro", 1200), nome: "Vano scale" },
    ], [manuale, tavolo, lavabo]);
    const { stato: progetto, aggiunti, zoneAggiunte } = predisponiImpianti(stato);
    expect(progetto.elementi[0]).toBe(manuale);
    expect(aggiunti.filter((e) => e.localeId === "zona" && e.tipo === "presa")).toHaveLength(3);
    expect(aggiunti.find((e) => e.etichetta === "Luce sul tavolo")?.posizione).toEqual(tavolo.posizione);
    expect(zoneAggiunte.map((z) => z.localeId)).toEqual(["zona", "bagno"]);
    expect(aggiunti.filter((e) => e.localeId === "esterno").map((e) => e.tipo).sort()).toEqual([
      "pompa_calore",
      "unita_esterna",
    ]);
    expect(aggiunti.some((e) => e.localeId === "vano-scale")).toBe(false);
    const doc = nuovaPlanimetria();
    doc.livelli[0].proposte = [{ ...progetto, id: "A", nome: "Progetto" }];
    const esito = validaPlanimetria(doc);
    expect(esito.ok, JSON.stringify("errori" in esito ? esito.errori : [])).toBe(true);
    const linee = percorsiImpianti(progetto).percorsi.filter((p) => p.aId === "lavabo");
    expect(linee.map((p) => p.linea).sort()).toEqual(["acqua", "scarico"]);
    expect(predisponiImpianti(progetto).stato).toBe(progetto);
    expect(stato.elementi.length).toBe(3);
  });

  it("riserva agli arredi fissi ruotati la loro superficie una sola volta e fa passare la serpentina negli spazi liberi", () => {
    const armadio = { ...oggetto("arm", "armadio", 200, 180), rotazione: 45, larghezza: 120, profondita: 80 };
    const proposta = predisponiImpianti(base([stanza("camera", "camera", 0)], [armadio])).stato;
    expect(zoneRadianti(proposta)[0].superficieMq).toBeCloseTo(14.4 - .96, 3);
    for (const c of circuitiRadianti(proposta)) {
      for (let i = 1; i < c.serpentina.length; i++) {
        const a = c.serpentina[i - 1], b = c.serpentina[i];
        for (let j = 1; j <= 8; j++) {
          const p = { x: a.x + (b.x - a.x) * j / 9, y: a.y + (b.y - a.y) * j / 9 };
          expect(puntoNelPoligono(p, zoneRadianti(proposta)[0].ostacoli[0])).toBe(false);
        }
      }
    }
  });

  it("separa le sorgenti di due appartamenti senza ipotizzare un solo collettore radiante per entrambi", () => {
    const proposta = predisponiImpianti(
      base([{ ...stanza("bagnoA", "bagno", 0), unita: "A" }, { ...stanza("bagnoB", "bagno", 450), unita: "B" }]),
    );
    for (const id of ["bagnoA", "bagnoB"]) {
      expect(proposta.aggiunti.filter((e) => e.localeId === id).map((e) => e.tipo)).toEqual(
        expect.arrayContaining(["quadro_elettrico", "collettore", "colonna_scarico", "punto_acqua", "scarico"]),
      );
    }
    expect(proposta.collettoreAggiunto).toBe(false);
    expect(proposta.avvisi.join(" ")).toContain("unità");
  });
});

it("collega PDC e collettore, rame allo split e condensa a uno scarico anche dopo il salvataggio e nel 3D", () => {
  const stato = base([
    stanza("salone", "soggiorno", 0),
    stanza("bagno", "bagno", 400),
    stanza("terrazzo", "terrazzo", 800),
  ]);
  const doc = nuovaPlanimetria();
  const proposta = predisponiImpianti(stato);
  const elementi = proposta.stato.elementi;
  const sulPiano = (tipo: string) => elementi.find((e) => e.tipo === tipo)!;
  const percorsi = percorsiImpianti(proposta.stato).percorsi;
  const dorsale = percorsi.find((e) => e.linea === "riscaldamento")!;
  expect(dorsale).toMatchObject({ daId: sulPiano("pompa_calore").id, aId: ID_COLLETTORE_RADIANTE });
  const rame = percorsi.find((e) => e.linea === "frigorifera")!;
  expect(rame).toMatchObject({ daId: sulPiano("unita_esterna").id, aId: sulPiano("split").id });
  const condensa = percorsi.find((e) => e.linea === "condensa")!;
  expect(["colonna_scarico", "scarico"]).toContain(elementi.find((e) => e.id === condensa.daId)?.tipo);
  expect(percorsi.some((e) => e.linea === "elettrica" && e.aId === sulPiano("unita_esterna").id)).toBe(true);
  doc.livelli[0].fatto = stato;
  const vertici = [{ x: 301, y: 170 }];
  doc.livelli[0].proposte = [{
    ...proposta.stato,
    id: "A",
    nome: "Clima",
    tracciatiImpianti: [{ linea: "riscaldamento", daId: dorsale.daId, aId: ID_COLLETTORE_RADIANTE, vertici }],
  }];
  expect(validaPlanimetria(doc).ok).toBe(true);
  const editor = daPlanimetria(doc);
  const salvata = aPlanimetria(editor, doc, doc.livelli[0].id, "A", editor);
  expect(salvata.livelli[0].proposte[0].tracciatiImpianti?.[0].vertici).toEqual(vertici);
  const scena = meshImpianti(pianteDaPlanimetria(doc).progetto);
  expect(scena.impianti.map((i) => i.linea)).toEqual(
    expect.arrayContaining(["riscaldamento", "frigorifera", "condensa", "radiante"]),
  );
  expect(scena.mesh.filter((m) => m.materiale.startsWith("impianto_")).length).toBeGreaterThan(4);
});

it("permette di scegliere la caldaia e disattivare il clima; conserva le macchine esistenti al cambio dell'opzione", () => {
  const stato = base([
    stanza("cucina", "cucina", 0),
    stanza("bagno", "bagno", 400),
    stanza("terrazzo", "terrazzo", 800),
  ]);
  const p = predisponiImpianti(stato, { generatore: "caldaia", climatizzazione: false });
  expect(
    p.aggiunti.filter((e) => ["caldaia", "pompa_calore", "split", "unita_esterna"].includes(e.tipo)).map((e) => e.tipo),
  ).toEqual(["caldaia"]);
  const dopo = predisponiImpianti(p.stato, { generatore: "pompa_calore", climatizzazione: false });
  expect(dopo.stato).toBe(p.stato);
  expect(dopo.avvisi.join(" ")).toContain("conservato");
  expect(
    predisponiImpianti(stato, { generatore: "nessuno", climatizzazione: false }).aggiunti.some((e) =>
      e.tipo === "caldaia" || e.tipo === "pompa_calore"
    ),
  ).toBe(false);
});

it("lascia da verificare recapito e spazi esterni incerti, separando anche le reti clima fra unità", () => {
  const stato = base([
    { ...stanza("sala", "soggiorno", 0), unita: "A" },
    { ...stanza("balcone", "balcone", 400), nome: "Affaccio da verificare", unita: "A" },
    { ...stanza("salaB", "soggiorno", 800), unita: "B" },
    { ...stanza("balconeB", "terrazzo", 1200), unita: "B" },
  ]);
  const proposta = predisponiImpianti(stato);
  const reti = percorsiImpianti(proposta.stato);
  const splitA = proposta.aggiunti.find((e) => e.tipo === "split" && e.localeId === "sala")!;
  expect(proposta.aggiunti.some((e) => e.localeId === "balcone")).toBe(false);
  expect(reti.percorsi.some((p) => p.aId === splitA.id && p.linea === "frigorifera")).toBe(false);
  expect(reti.percorsi.some((p) => p.linea === "condensa")).toBe(false);
  expect(reti.mancano).toContain("recapito_condensa");
  expect(proposta.avvisi.join(" ")).toContain("Recapito condensa");
});

it("segnala i percorsi di condensa legacy da ricollegare e conserva il tracciato disegnato", () => {
  const l = stanza("camera", "camera", 0);
  const split = oggetto("s", "split", 170, 60), macchina = oggetto("u", "unita_esterna", 250, 135);
  const stato = base([l], [split, macchina]);
  const legacy = { linea: "condensa" as const, daId: macchina.id, aId: split.id, vertici: [{ x: 180, y: 95 }] };
  stato.tracciatiImpianti = [legacy];
  const reti = percorsiImpianti(stato);
  expect(reti.tracciatiDaRicollegare).toEqual([legacy]);
  expect(reti.percorsi.filter((p) => p.linea === "condensa")).toHaveLength(0);
  expect(reti.mancano).toContain("recapito_condensa");
});

it("prevede luce lavoro e presa al piano cucina e al lavabo conservando le quote nella pianta", () => {
  const stato = base([stanza("zona", "soggiorno", 0), stanza("bagno", "bagno", 400)], [
    oggetto("base-cucina", "cucina", 185, 320),
    oggetto("lavabo", "lavabo", 455, 200),
    oggetto("tavolo", "tavolo", 200, 100),
  ]);
  const p = predisponiImpianti(stato);
  for (const etichetta of ["Luce sul piano cucina", "Luce al lavabo", "Luce sul tavolo"]) {
    expect(p.aggiunti.find((e) => e.etichetta === etichetta)?.tipo).toBe("punto_luce");
  }
  for (const etichetta of ["Presa piano cucina", "Presa di servizio bagno"]) {
    expect(p.aggiunti.find((e) => e.etichetta === etichetta)?.altezza).toBe(110);
  }
});

it("segnala il generatore mancante anche quando il radiante ha il collettore e nessun radiatore", () => {
  const stato = base([stanza("salone", "soggiorno", 0)]);
  const proposta = predisponiImpianti(stato, { generatore: "nessuno", climatizzazione: false });
  expect(proposta.stato.collettoreRadiante).toBeDefined();
  const reti = percorsiImpianti(proposta.stato);
  expect(reti.mancano).toContain("generatore");
  expect(reti.percorsi.some(p => p.linea === "riscaldamento")).toBe(false);
});

describe("posa VMC sospesa e collisioni alla quota del corpo", () => {
  const tecnico = (altezza = 270): Locale => ({
    ...stanza("tecnico", "ripostiglio", 0), altezza,
    contorno: [{ x: 0, y: 0 }, { x: 110, y: 0 }, { x: 110, y: 100 }, { x: 0, y: 100 }],
  });
  const ingombro = (tipo: string, altezza?: number): Elemento => ({
    ...oggetto("ostacolo-" + tipo, tipo, 55, 50), larghezza: 108, profondita: 98, altezza,
  });
  const predisponi = (stato: StatoPianta) => predisponiImpianti(stato, {
    generatore: "nessuno", climatizzazione: false, ventilazione: true,
  });

  it("mantiene il contratto tra quota di posa e ingombro effettivo del catalogo 3D", () => {
    const risultato = predisponi(base([tecnico()]));
    const vmc = risultato.aggiunti.find(e => e.tipo === "vmc")!;
    const doc = nuovaPlanimetria();
    doc.livelli[0].fatto = risultato.stato;
    const scena = costruisciScena(pianteDaPlanimetria(doc).fatto);
    const quote = scena.mesh.filter(m => m.riferimento === vmc.id).flatMap(m => m.posizioni.filter((_, i) => i % 3 === 1));
    expect(quote.length).toBeGreaterThan(0);
    expect(Math.min(...quote)).toBeCloseTo(2.15, 6);
    expect(Math.max(...quote)).toBeCloseTo(2.45, 6);
  });

  it.each([
    ["presa", 30], ["interruttore", 110], ["termostato", 150],
    ["lavatrice", 85], ["lavastoviglie", 85], ["frigorifero", 185], ["armadio", 180],
  ])("può sovrapporsi in pianta a %s basso con quota/altezza nota %i", (tipo, altezza) => {
    const ostacolo = ingombro(tipo as string, altezza as number);
    const risultato = predisponi(base([tecnico()], [ostacolo]));
    // Il corpo VMC è alto 30 cm e sta tra 215 e 245 cm; altezza è qui la quota superiore.
    expect(risultato.aggiunti.find(e => e.tipo === "vmc")).toMatchObject({ altezza: 245, larghezza: 60, profondita: 45 });
    expect(risultato.stato.elementi[0]).toBe(ostacolo);
    expect(risultato.avvisi.join(" ")).toMatch(/quota di posa.*manutenzione.*filtri/);
  });

  it.each([
    ["armadio", 240], ["lavatrice", undefined], ["pensile_sconosciuto", 50],
    ["colonna_scarico", undefined], ["presa", 230], ["termostato", 230], ["punto_luce", 240],
  ])("conserva l'ostacolo %s con altezza %s se interseca il corpo o non ha quote affidabili", (tipo, altezza) => {
    const risultato = predisponi(base([tecnico()], [ingombro(tipo as string, altezza as number | undefined)]));
    expect(risultato.aggiunti.some(e => e.tipo === "vmc")).toBe(false);
    expect(risultato.avvisi.join(" ")).toMatch(/VMC con recupero proposta · posizione da definire/);
  });

  it.each([244, 220, NaN])("non propone la VMC fuori dal locale alto %s cm", altezza => {
    expect(predisponi(base([tecnico(altezza)])).aggiunti.some(e => e.tipo === "vmc")).toBe(false);
  });

  it.each([
    ["porta", 0, 210, undefined, true],
    ["porta", 0, 250, undefined, false],
    ["finestra", 80, 130, undefined, true],
    ["finestra", 100, 150, undefined, false],
    // Il cassonetto a filo sopra il vano va contato anche se il vetro termina a 210 cm.
    ["finestra", 80, 130, "a_filo", false],
  ] as const)("rispetta %s con davanzale %i, altezza %i e cassonetto %s", (tipo, davanzale, altezza, cassonetto, libera) => {
    const l = tecnico();
    const stato = base([l]);
    stato.muri = l.contorno.map((p1, i) => ({
      id: "m-" + i, p1, p2: l.contorno[(i + 1) % 4], spessore: 10, altezza: 270,
      tipo: "tramezzo", stato: "esistente", origine: "rilevata",
    }));
    stato.aperture = stato.muri.map((m, i) => ({
      id: "a-" + i, muroId: m.id, tipo, offset: 1,
      larghezza: Math.hypot(m.p2.x - m.p1.x, m.p2.y - m.p1.y) - 2,
      altezza, davanzale, manovra: "battente", stato: "esistente", origine: "rilevata",
      ...(cassonetto ? { oscurante: "tapparella", cassonetto } : {}),
    }));
    expect(predisponi(stato).aggiunti.some(e => e.tipo === "vmc")).toBe(libera);
  });

  it("non ricava spazio ACS a pavimento dalla separazione verticale della VMC", () => {
    const risultato = predisponiImpianti(base([tecnico()], [ingombro("lavatrice", 85)]), {
      generatore: "nessuno", climatizzazione: false, accumuloSanitario: true, ventilazione: true,
    });
    expect(risultato.aggiunti.some(e => e.tipo === "vmc")).toBe(true);
    expect(risultato.aggiunti.some(e => e.tipo === "bollitore")).toBe(false);
    expect(risultato.avvisi.join(" ")).toContain("Accumulo sanitario con serpentina proposto · posizione da definire");
  });
});
