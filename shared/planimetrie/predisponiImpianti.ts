import { campoSulTetto, faldeDelLivello, eCamino, type TipoCamino } from "./energiaVilla.ts";
import { quotaFalde } from "./tetto.ts";
import type { Tetto } from "./modello.ts";
import {
  areaConSegno,
  areaPoligono,
  contornoIncrociato,
  distanza,
  distanzaDalContorno,
  puntoInterno,
  puntoNelPoligono,
  segmentiSiIncrociano,
} from "./geometria.ts";
import { dotazioneCei } from "./dotazioniElettriche.ts";
import { angoli } from "./interferenze.ts";
import { DESTINAZIONI_CLIMA, haAttaccoAcqua } from "./impianti.ts";
import {
  eAmbienteInterno,
  type Elemento,
  LIMITE_CIRCUITO_RADIANTE_M,
  type Locale,
  PASSO_RADIANTE_CM,
  type Punto,
  QUOTA_COLLETTORE_RADIANTE_CM,
  type StatoPianta,
  type ZonaRadiante,
} from "./modello.ts";
import { areaFissiMq, eArredoFissoRadiante, ingombriRadianti } from "./ostacoliRadianti.ts";
import { misureOscurante } from "./serramenti.ts";

const dimensioni = {
  campo_fotovoltaico: [24,18,300], inverter:[50,20,140], batteria_accumulo:[60,25,0], wallbox:[30,15,120],
  unita_canalizzata:[90,56,245], bocchetta_mandata:[40,14,240], bocchetta_ripresa:[50,22,240],
  camino_legna:[110,55,110], camino_pellet:[62,54,114], camino_gas:[98,44,96], camino_elettrico:[104,31,80],
  terminale_fumi:[38,38,350],
  punto_luce: [18, 18, 270],
  presa: [12, 10, 30],
  interruttore: [12, 10, 110],
  quadro_elettrico: [40, 15, 160],
  punto_acqua: [12, 10, 50],
  scarico: [12, 10, 0],
  collettore: [50, 12, 40],
  colonna_scarico: [16, 16, 0],
  caldaia: [45, 35, 75],
  pompa_calore: [100, 40, 0],
  split: [90, 25, 220],
  unita_esterna: [80, 30, 30],
  bollitore: [60,60,0], termostato:[14,6,150], vmc:[60,45,245],
  bocchetta_vmc_mandata:[20,20,240], bocchetta_vmc_estrazione:[20,20,240],
  presa_aria_esterna:[25,15,220], espulsione_aria:[25,15,220],
} as const;
type PuntoImpianto = keyof typeof dimensioni;
const vicino = (p: Punto, altri: Punto[]) => altri.reduce((min, a) => Math.min(min, distanza(p, a)), Infinity);
const arrotonda = (p: Punto) => ({ x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 });
type FasciaVerticale = readonly [number, number];
const fasceSiToccano = (a: FasciaVerticale, b: FasciaVerticale) => a[0] <= b[1] && b[0] <= a[1];

/** Ingombri verticali noti del catalogo 3D, in cm. Gli altri restano ostacoli a tutta altezza. */
function fasciaVerticale(e: Pick<Elemento, "tipo" | "altezza">): FasciaVerticale | undefined {
  const h = e.altezza;
  if (typeof h !== "number" || !Number.isFinite(h) || h <= 0) {
    return e.tipo === "scarico" ? [0, 0] : undefined;
  }
  switch (e.tipo) {
    // Per questi apparecchi altezza è una quota di posa, non l'altezza del corpo.
    case "vmc": return [Math.max(h - 30, 200), Math.max(h - 30, 200) + 30];
    case "presa": case "interruttore": return [h - 4, h + 4];
    case "termostato": return [h - 5, h + 5];
    case "punto_luce": return [Math.max(h - 6, 220), Math.max(h - 6, 220) + 5];
    case "quadro_elettrico": return [Math.max(h - 30, 120), Math.max(h - 30, 120) + 50];
    case "collettore": return [h, h + 60];
    case "punto_acqua": return [h, h];
    // Corpi da pavimento con altezza esplicita: nessuna ipotesi sui pensili,
    // sui simboli non riconosciuti o sulle colonne che attraversano il locale.
    case "lavatrice": case "lavastoviglie": case "frigorifero": case "armadio": return [0, h];
    default: return undefined;
  }
}

function vaniAperture(stato: StatoPianta) {
  const muri = new Map(stato.muri.filter((m) => m.stato !== "da_demolire").map((m) => [m.id, m]));
  return stato.aperture.flatMap((a) => {
    const m = muri.get(a.muroId);
    if (!m || a.stato === "da_demolire") return [];
    const len = distanza(m.p1, m.p2);
    if (!len) return [];
    const t = (a.offset + a.larghezza / 2) / len;
    return [{
      p: { x: m.p1.x + (m.p2.x - m.p1.x) * t, y: m.p1.y + (m.p2.y - m.p1.y) * t },
      r: a.larghezza / 2 + 12,
      porta: a.tipo !== "finestra",
      fascia: Number.isFinite(a.davanzale) && a.davanzale >= 0 && Number.isFinite(a.altezza) && a.altezza > 0
        ? [a.davanzale, a.davanzale + a.altezza + (misureOscurante(a)?.spazioSopra ?? 0)] as FasciaVerticale
        : undefined,
    }];
  });
}

function posizioniParete(l: Locale, aperture: ReturnType<typeof vaniAperture>, profondita = 10) {
  const risultati: (Punto & { direzione: number })[] = [];
  const verso = Math.sign(areaConSegno(l.contorno));
  l.contorno.forEach((a, i) => {
    const b = l.contorno[(i + 1) % l.contorno.length], len = distanza(a, b);
    if (len < 26) return;
    const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
    const n = Math.min(180, Math.max(1, Math.floor(len / 22)));
    for (let j = 0; j < n; j++) {
      const t = (j + .5) * len / n;
      const p = arrotonda({ x: a.x + ux * t - verso * uy * profondita, y: a.y + uy * t + verso * ux * profondita });
      if (puntoNelPoligono(p, l.contorno) && aperturaLibera(p)) {
        risultati.push({ ...p, direzione: Math.atan2(uy, ux) * 180 / Math.PI });
      }
    }
  });
  function aperturaLibera(p: Punto) {
    return aperture.every((a) => distanza(p, a.p) > a.r);
  }
  return risultati;
}

function posizioniLuce(locale: Locale) {
  const c = locale.contorno, xs = c.map((p) => p.x), ys = c.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
  const pts: Punto[] = [];
  for (let i = 1; i < 12; i++) {
    for (let j = 1; j < 12; j++) {
      const p = arrotonda({ x: x + w * i / 12, y: y + h * j / 12 });
      if (puntoNelPoligono(p, c)) pts.push(p);
    }
  }
  const dentro = puntoInterno(c);
  if (dentro) pts.push(dentro);
  return pts;
}

export interface OpzioniPredisposizione {
  generatore?: "pompa_calore" | "caldaia" | "nessuno";
  climatizzazione?: boolean;
  distribuzioneClima?: "split" | "canalizzata";
  potenzaGeneratoreKw?: number;
  potenzaClimaKw?: number;
  fotovoltaico?: boolean;
  accumulo?: boolean;
  ricaricaAuto?: boolean;
  camino?: TipoCamino;
  quotaSboccoCm?: number;
  tetto?: Tetto;
  accumuloSanitario?: boolean;
  termoregolazione?: boolean;
  ventilazione?: boolean;
}

/** Completa le dotazioni del piano, conservando gli interventi già disegnati. */
export function predisponiImpianti(
  stato: StatoPianta,
  opzioni: OpzioniPredisposizione = {},
) {
  const { generatore = "pompa_calore", climatizzazione = true } = opzioni;
  const canalizzato = opzioni.distribuzioneClima === "canalizzata";
  const falde = opzioni.fotovoltaico || opzioni.camino ? faldeDelLivello(stato,opzioni.tetto) : [];
  const pannelli = opzioni.fotovoltaico ? campoSulTetto(falde,opzioni.tetto) : [];
  const positiva = (n: number | undefined): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;
  const locali = stato.locali.filter((l) =>
    eAmbienteInterno(l) && !/\b(scala|scale|ascensore)\b/i.test(l.nome) &&
    l.contorno.length >= 3 && !contornoIncrociato(l.contorno) && areaPoligono(l.contorno) > 100
  );
  const esterni = stato.locali.filter((l) =>
    ["terrazzo", "balcone", "giardino"].includes(l.destinazione) &&
    !/da verificare|ipotetic|possibile/i.test(l.nome) && l.contorno.length >= 3 && !contornoIncrociato(l.contorno)
  );
  const aggiunti: Elemento[] = [], zoneAggiunte: ZonaRadiante[] = [], avvisi = new Set<string>();
  const elementi = stato.elementi.filter((e) => e.stato !== "da_demolire");
  const aperture = vaniAperture(stato);
  const gruppi = new Map<string, Locale[]>();
  const attrezzature = new Map<string, Elemento[]>();
  const pareti = new Map<string, ReturnType<typeof posizioniParete>>();

  function inserisci(tipo: PuntoImpianto, l: Locale, p: Punto, etichetta: string, quotaPresa?: number) {
    const id = crypto.randomUUID();
    const [larghezza, profondita, h] = dimensioni[tipo];
    const quota = ["unita_canalizzata", "bocchetta_mandata", "bocchetta_ripresa"].includes(tipo)
      ? Math.min(l.altezza, quotaPresa ?? h) : quotaPresa ?? h;
    const e: Elemento = {
      id,
      tipo,
      localeId: l.id,
      posizione: arrotonda(p),
      larghezza,
      profondita,
      ...(h > 0 ? { altezza: tipo === "punto_luce" ? l.altezza : quota } : {}),
      rotazione: "direzione" in p && typeof p.direzione === "number" ? p.direzione : 0,
      origine: "stimata",
      stato: "nuovo",
      etichetta,
    };
    const potenza = tipo===generatore ? opzioni.potenzaGeneratoreKw :
      tipo===(canalizzato ? "unita_canalizzata" : "unita_esterna") ? opzioni.potenzaClimaKw : undefined;
    if (positiva(potenza)) e.potenzaKw = potenza;
    aggiunti.push(e);
    attrezzature.get(l.id)!.push(e);
    return e;
  }
  function posto(l: Locale, tipo: PuntoImpianto, verso?: Punto) {
    const att = attrezzature.get(l.id)!;
    const macchina = ["pompa_calore","unita_esterna","caldaia","batteria_accumulo","inverter","wallbox","unita_canalizzata","bollitore","vmc"].includes(tipo) || eCamino(tipo);
    const fascia = tipo === "vmc" ? fasciaVerticale({ tipo, altezza: dimensioni.vmc[2] }) : undefined;
    if (fascia && (!positiva(l.altezza) || fascia[0] < 0 || fascia[1] > l.altezza)) return;
    const interferisce = (e: Elemento) => {
      const altra = fascia && fasciaVerticale(e);
      return !fascia || !altra || fasceSiToccano(fascia, altra);
    };
    const apertureAllaQuota = fascia ? aperture.filter(a => !a.fascia || fasceSiToccano(fascia, a.fascia)) : aperture;
    const ostacoli = att.filter((e) =>
      interferisce(e) && ((macchina && !(e.tipo in dimensioni)) || eArredoFissoRadiante(e.tipo) ||
      ((e.tipo !== "punto_luce" || fascia !== undefined) && e.tipo in dimensioni))
    ).map(angoli);
    const punti = att.filter((e) => e.tipo in dimensioni && interferisce(e)).map((e) => e.posizione);
    const docce = att.filter((e) => ["doccia", "vasca"].includes(e.tipo)).map(angoli);
    const elettrico = tipo === "presa" || tipo === "interruttore" || tipo === "quadro_elettrico";
    const [larghezza, profondita] = dimensioni[tipo];
    const candidati = profondita > 16 ? posizioniParete(l, apertureAllaQuota, profondita / 2 + 4) : pareti.get(l.id)!;
    return candidati.filter((p) => {
      if (vicino(p, punti) <= 19) return false;
      const impronta = angoli({ tipo, larghezza, profondita, posizione: p, rotazione: p.direzione });
      if (!impronta.every((v) => puntoNelPoligono(v, l.contorno))) return false;
      if (
        (macchina || tipo === "split") &&
        apertureAllaQuota.some((a) => impronta.some((v) => distanza(v, a.p) < a.r + (macchina && a.porta ? 55 : 0)))
      ) return false;
      const occupato = ostacoli.some((o) =>
        impronta.some((v) => puntoNelPoligono(v, o)) || o.some((v) => puntoNelPoligono(v, impronta)) ||
        impronta.some((a, i) => o.some((b, j) => segmentiSiIncrociano(a, impronta[(i + 1) % 4], b, o[(j + 1) % 4])))
      );
      return !occupato && (!elettrico || docce.every((o) => impronta.every((v) => distanzaDalContorno(v, o) > 65)));
    }).sort((a, b) => {
      if (verso) return distanza(a, verso) - distanza(b, verso);
      return Math.min(vicino(b, punti), 1000) - Math.min(vicino(a, punti), 1000);
    })[0];
  }
  function posa(l: Locale, tipo: PuntoImpianto, nome: string, target?: Punto, quotaPresa?: number) {
    const p = posto(l, tipo, target);
    if (p) return inserisci(tipo, l, p, nome, quotaPresa);
    avvisi.add(l.nome + " · spazio da verificare per " + nome.toLowerCase());
  }

  for (const l of locali) {
    const gruppo = l.unita?.trim().toLowerCase() ?? "";
    gruppi.set(gruppo, [...gruppi.get(gruppo) ?? [], l]);
    const arredi = elementi.filter((e) => puntoNelPoligono(e.posizione, l.contorno));
    attrezzature.set(l.id, [...arredi]);
    pareti.set(l.id, posizioniParete(l, aperture));
    const localeUmido = ["bagno", "cucina", "lavanderia"].includes(l.destinazione) ||
      /\b(cucina|cottura)\b/i.test(l.nome);
    const attacco = arredi.some(haAttaccoAcqua);
    if (localeUmido && !attacco) {
      posa(l, "punto_acqua", "Attacco acqua proposto");
    }
    if (localeUmido && !arredi.some((e) => e.tipo === "scarico" || (e.tipo !== "punto_acqua" && haAttaccoAcqua(e)))) {
      posa(l, "scarico", "Scarico proposto");
    }
    const dotazione = dotazioneCei(l.destinazione, areaPoligono(l.contorno) / 10000);
    const lampade = arredi.filter((e) => e.tipo === "punto_luce").map((e) => e.posizione), griglia = posizioniLuce(l);
    const tavolo = arredi.find((e) => ["tavolo", "tavolo_rotondo"].includes(e.tipo));
    const cucina = arredi.find((e) => ["cucina", "cucina_lineare", "cucina_angolare", "isola_cucina"].includes(e.tipo));
    const lavabo = l.destinazione === "bagno" ? arredi.find((e) => e.tipo === "lavabo") : undefined;
    const lavoro = cucina ?? lavabo;
    const obiettiviLuce: { p: Punto; nome: string }[] = [];
    if (tavolo) obiettiviLuce.push({ p: tavolo.posizione, nome: "Luce sul tavolo" });
    if (lavoro) {
      // Sul bordo operatore: la rotazione nel modello è cartesiana e il fronte locale punta a -y.
      const a = lavoro.rotazione * Math.PI / 180;
      const d = (lavoro.profondita ?? 50) / 2 + 10;
      const p = { x: lavoro.posizione.x + Math.sin(a) * d, y: lavoro.posizione.y - Math.cos(a) * d };
      if (puntoNelPoligono(p, l.contorno)) {
        obiettiviLuce.push({ p, nome: cucina ? "Luce sul piano cucina" : "Luce al lavabo" });
      }
    }
    const luci = Math.max(dotazione.luci, obiettiviLuce.length + (cucina && l.destinazione === "soggiorno" ? 1 : 0));
    for (let i = lampade.length; i < luci; i++) {
      const obiettivo = obiettiviLuce.find((o) => vicino(o.p, lampade) > 65);
      const scelta = obiettivo ? obiettivo.p : griglia.slice().sort((a, b) => {
        const peso = (p: Punto) => Math.min(distanzaDalContorno(p, l.contorno), vicino(p, lampade) * .65);
        return peso(b) - peso(a);
      })[0];
      if (!scelta || vicino(scelta, lampade) < 16) break;
      inserisci("punto_luce", l, scelta, obiettivo?.nome ?? "Punto luce");
      lampade.push(scelta);
    }
    const porte = aperture.filter((a) => a.porta && distanzaDalContorno(a.p, l.contorno) < 45);
    for (let i = arredi.filter((e) => e.tipo === "interruttore").length; i < luci; i++) {
      posa(l, "interruttore", "Comando luce", porte[i % Math.max(1, porte.length)]?.p);
    }
    const obiettivi = arredi.flatMap((e) => {
      const nomi: Record<string, string> = {
        mobile_tv: "Presa TV",
        scrivania: "Presa scrivania",
        comodino: "Presa comodino",
        lavabo: "Presa di servizio bagno",
        cucina: "Presa piano cucina",
        cucina_angolare: "Presa piano cucina",
        cucina_lineare: "Presa piano cucina",
      };
      return nomi[e.tipo]
        ? [{
          posizione: e.posizione,
          nome: nomi[e.tipo],
          quota: e.tipo === "lavabo" || e.tipo.startsWith("cucina") ? 110 : undefined,
        }]
        : [];
    });
    const prese = dotazione.prese + (cucina && l.destinazione === "soggiorno" ? 2 : 0);
    for (let i = arredi.filter((e) => e.tipo === "presa").length; i < prese; i++) {
      posa(l, "presa", obiettivi[i]?.nome ?? "Presa", obiettivi[i]?.posizione, obiettivi[i]?.quota);
    }
    if (
      !["garage", "cantina", "ripostiglio"].includes(l.destinazione) &&
      !(stato.pavimentoRadiante ?? []).some((z) => z.localeId === l.id)
    ) {
      if (areaPoligono(l.contorno) / 10000 - areaFissiMq(l.contorno, ingombriRadianti(arredi)) > .05) {
        zoneAggiunte.push({
          localeId: l.id,
          passoCm: PASSO_RADIANTE_CM.iniziale,
          superficieEsclusaMq: 0,
          escludiArrediFissi: true,
        });
      }
    }
  }

  for (const l of esterni) {
    attrezzature.set(l.id, elementi.filter((e) => puntoNelPoligono(e.posizione, l.contorno)));
    pareti.set(l.id, posizioniParete(l, aperture));
  }
  function posaMacchina(tipo: PuntoImpianto, stanze: Locale[], nome: string, riferimento?: Punto) {
    for (const l of stanze) {
      const p = posto(l, tipo, riferimento);
      if (p) return inserisci(tipo, l, p, nome);
    }
    avvisi.add(nome + " · posizione da definire dopo il sopralluogo.");
  }
  const unitaDichiarate = stato.locali.some((l) => l.unita?.trim());
  let collettore = stato.collettoreRadiante;
  for (const [unita, stanze] of gruppi) {
    const tutti = stanze.flatMap((l) => attrezzature.get(l.id)!);
    // Il motore di computo separa le reti delle diverse unità immobiliari.
    if (!unita && [...gruppi.keys()].some(Boolean)) {
      avvisi.add("Assegna un’unità ai locali senza appartenenza per collegare le reti.");
      continue;
    }
    const ingresso = stanze.find((l) => ["ingresso", "disimpegno", "corridoio"].includes(l.destinazione)) ?? stanze[0];
    if (!tutti.some((e) => e.tipo === "quadro_elettrico")) {
      posa(ingresso, "quadro_elettrico", "Quadro elettrico proposto");
    }
    const umida = stanze.find((l) => attrezzature.get(l.id)!.some(haAttaccoAcqua));
    if (umida) {
      if (!tutti.some((e) => ["collettore", "caldaia", "bollitore"].includes(e.tipo))) {
        posa(umida, "collettore", "Collettore sanitario proposto");
      }
      if (!tutti.some((e) => e.tipo === "colonna_scarico")) {
        posa(umida, "colonna_scarico", "Ipotesi di recapito scarichi da rilevare");
      }
    }
    const pertinenze = esterni.filter((l) => (l.unita?.trim().toLowerCase() ?? "") === unita);
    // Nei vecchi disegni i simboli esterni possono essere fuori da una pertinenza perimetrata.
    const apparecchi = unitaDichiarate ? [...tutti, ...pertinenze.flatMap((l) => attrezzature.get(l.id)!)] : elementi;
    const termiche = stanze.filter((l) => !["garage", "cantina", "ripostiglio"].includes(l.destinazione));
    const preesistente = apparecchi.find((e) => e.tipo === "caldaia" || e.tipo === "pompa_calore");
    if (generatore !== "nessuno" && termiche.length) {
      if (preesistente && generatore !== preesistente.tipo) {
        avvisi.add("Il generatore già disegnato è stato conservato.");
      }
      if (!preesistente) {
        if (generatore === "pompa_calore") posaMacchina(generatore, pertinenze, "Pompa di calore esterna proposta");
        else {
          const localiTecnici = termiche.filter((l) =>
            l.destinazione === "lavanderia" || /tecnico|caldaia/i.test(l.nome)
          );
          const cucine = termiche.filter((l) => l.destinazione === "cucina" || /cucina|cottura/i.test(l.nome));
          posaMacchina(generatore, [...new Set([...localiTecnici, ...pertinenze, ...cucine])], "Caldaia proposta");
        }
      }
    }
    const pdcPresente = [...apparecchi, ...aggiunti.filter(e => pertinenze.some(l => l.id === e.localeId))]
      .some(e => e.tipo === "pompa_calore");
    const localiTecniciCasa = stanze.filter(l=>["lavanderia","ripostiglio","cantina","garage"].includes(l.destinazione) || /tecnic/i.test(l.nome));
    if (opzioni.accumuloSanitario && umida && !tutti.some(e=>e.tipo==="bollitore")) {
      posaMacchina("bollitore",[...localiTecniciCasa,umida],"Accumulo sanitario con serpentina proposto");
      avvisi.add("ACS: verificare capacità, collegamento del generatore alla serpentina, temperature, miscelazione e ricircolo se previsto.");
    }
    if (opzioni.termoregolazione && (preesistente || generatore!=="nessuno" || stato.pavimentoRadiante?.length)) {
      for (const l of termiche) if (!attrezzature.get(l.id)!.some(e=>e.tipo==="termostato")) posa(l,"termostato","Termostato di zona proposto");
      avvisi.add("Termoregolazione: verificare zone, attuatori e tipo di collegamento al collettore o generatore.");
    }
    if (opzioni.ventilazione) {
      const macchinaVmc=tutti.find(e=>e.tipo==="vmc") ?? posaMacchina("vmc",[...localiTecniciCasa,ingresso],"VMC con recupero proposta");
      if (macchinaVmc) {
        for (const l of stanze) {
          const umido=["bagno","cucina","lavanderia"].includes(l.destinazione) || /cucina|cottura/i.test(l.nome);
          const tipo=umido?"bocchetta_vmc_estrazione":DESTINAZIONI_CLIMA.has(l.destinazione)?"bocchetta_vmc_mandata":null;
          if (tipo && !attrezzature.get(l.id)!.some(e=>e.tipo===tipo)) posa(l,tipo,umido?"Estrazione VMC proposta":"Aria nuova VMC proposta",macchinaVmc.posizione,Math.min(240,l.altezza-10));
        }
        for (const [tipo,nome] of [["presa_aria_esterna","Presa aria esterna VMC proposta"],["espulsione_aria","Espulsione VMC proposta"]] as const) {
          if (!apparecchi.some(e=>e.tipo===tipo)) posaMacchina(tipo,pertinenze,nome,macchinaVmc.posizione);
        }
      }
      avvisi.add("VMC: verificare con il rilievo quota di posa, altezza utile, accesso per manutenzione e sostituzione filtri, portate, bilanciamento, silenziatori, condensa, passaggi d’aria tra i locali e separazione tra presa ed espulsione; non è la cappa della cucina.");
    }
    if (pdcPresente && !stanze.some(l=>attrezzature.get(l.id)!.some(e => e.tipo === "bollitore"))) {
      avvisi.add("Acqua calda sanitaria: verificare il sistema di produzione e l’eventuale accumulo a servizio dell’unità.");
    }
    if (climatizzazione) {
      const ambienti = stanze.filter((l) => DESTINAZIONI_CLIMA.has(l.destinazione));
      if (canalizzato && ambienti.length && !tutti.some(e=>e.tipo==="split")) {
        const tecnici = stanze.filter(l=>["lavanderia","disimpegno","corridoio","ripostiglio"].includes(l.destinazione));
        const macchina = tutti.find(e=>e.tipo==="unita_canalizzata") ??
          posaMacchina("unita_canalizzata",tecnici,"Unità interna canalizzata proposta");
        if (macchina) {
          for (const l of ambienti) {
            if (!attrezzature.get(l.id)!.some(e=>e.tipo==="bocchetta_mandata")) posa(l,"bocchetta_mandata","Mandata aria proposta",macchina.posizione,Math.min(l.altezza-10,240));
          }
          if (!tutti.some(e=>e.tipo==="bocchetta_ripresa")) posaMacchina("bocchetta_ripresa",[ingresso,...ambienti],"Griglia di ripresa proposta",macchina.posizione);
        }
        avvisi.add("Verificare portate, sezioni, ripresa, controsoffitto e accesso manutenzione della macchina canalizzata.");
      } else if (!canalizzato && !tutti.some(e=>e.tipo==="unita_canalizzata")) {
        for (const l of ambienti) {
          if (!attrezzature.get(l.id)!.some(e=>e.tipo==="split")) posa(l,"split","Split clima proposto");
        }
      } else if (ambienti.length) avvisi.add("Configurazione clima già presente conservata. Per confrontare alternative usa una variante separata.");
      const dotazioni = stanze.flatMap((l) => attrezzature.get(l.id)!);
      const split = dotazioni.filter((e) => e.tipo === "split" || e.tipo === "unita_canalizzata");
      if (split.length && !dotazioni.some((e) => e.tipo === "scarico" || e.tipo === "colonna_scarico")) {
        avvisi.add("Recapito condensa da individuare: nessuno scarico indicato per questa unità.");
      }
      if (split.length && !apparecchi.some((e) => e.tipo === "unita_esterna")) {
        posaMacchina("unita_esterna", pertinenze, "Unità esterna climatizzazione proposta", split[0].posizione);
      }
    }
    const usoTecnico = stanze.filter(l=>["garage","lavanderia","ripostiglio","cantina"].includes(l.destinazione) || /tecnic/i.test(l.nome));
    const ha = (tipo: string) => apparecchi.some(e=>e.tipo===tipo);
    if (opzioni.fotovoltaico) {
      const modulo = pannelli.map(p=>({p,l:stanze.find(l=>puntoNelPoligono(p,l.contorno))})).find(m=>m.l);
      if (gruppi.size > 1) avvisi.add("Campo FV condiviso: assegnare manualmente il punto di raccolta all’unità servita.");
      else if (!modulo?.l) avvisi.add("Attiva sul tetto del livello un campo fotovoltaico con moduli collocabili sopra l’unità.");
      else {
        if (!ha("campo_fotovoltaico")) inserisci("campo_fotovoltaico",modulo.l,modulo.p,"Raccolta campo sul tetto",modulo.p.quota);
        if (!ha("inverter")) posaMacchina("inverter",usoTecnico,"Inverter FV proposto");
        if (opzioni.accumulo && !ha("batteria_accumulo")) posaMacchina("batteria_accumulo",usoTecnico,"Batteria per inverter ibrido proposta");
        avvisi.add("Da verificare stringhe, compatibilità dell’inverter con l’accumulo, ventilazione e protezioni AC/DC.");
      }
    }
    if (opzioni.ricaricaAuto && !ha("wallbox")) {
      const auto = stanze.filter(l=>l.destinazione==="garage");
      posaMacchina("wallbox",auto,"Wallbox proposta");
    }
    if (opzioni.camino) {
      const caminoEsistente = tutti.find(e=>eCamino(e.tipo));
      const soggiorni = stanze.filter(l=>l.destinazione==="soggiorno");
      const camino = caminoEsistente ?? posaMacchina(opzioni.camino,soggiorni,"Camino proposto · "+opzioni.camino.replace("camino_",""));
      if (camino && camino.tipo!==opzioni.camino) avvisi.add("Camino già presente conservato.");
      if (camino && camino.tipo!=="camino_elettrico") {
        const sbocco = opzioni.quotaSboccoCm, tetto = quotaFalde(falde,camino.posizione.x,-camino.posizione.y);
        const locale = stanze.find(l=>puntoNelPoligono(camino.posizione,l.contorno));
        if (!ha("terminale_fumi") && locale) {
          if (positiva(sbocco) && tetto!==null && sbocco>tetto) {
            inserisci("terminale_fumi",locale,camino.posizione,"Sbocco fumi ipotizzato in verticale",sbocco);
          } else avvisi.add("Per proporre lo sbocco indicare il tetto reale e una quota superiore alla falda. In alternativa posizionare il terminale a mano.");
        }
        avvisi.add(camino.tipo==="camino_gas" ? "Verificare allaccio gas, aerazione, evacuazione e terminale con il tecnico." :
          "Verificare presa d’aria, attraversamenti, distanze dai combustibili e sbocco con il tecnico.");
      }
    }
    if (!collettore && gruppi.size === 1 && ((stato.pavimentoRadiante?.length ?? 0) + zoneAggiunte.length) > 0) {
      const p = posto(ingresso, "collettore");
      if (p) {
        collettore = {
          posizione: arrotonda(p),
          quotaCm: QUOTA_COLLETTORE_RADIANTE_CM.iniziale,
          limiteCircuitoM: LIMITE_CIRCUITO_RADIANTE_M.iniziale,
        };
      }
    }
  }
  if (!collettore && gruppi.size > 1) {
    avvisi.add("Più unità sul piano: definire la distribuzione radiante per appartamento.");
  }
  const collettoreAggiunto = !!collettore && !stato.collettoreRadiante;
  const modificata = !!(aggiunti.length || zoneAggiunte.length || collettoreAggiunto);
  return {
    stato: modificata
      ? {
        ...stato,
        elementi: [...stato.elementi, ...aggiunti],
        pavimentoRadiante: [...stato.pavimentoRadiante ?? [], ...zoneAggiunte],
        ...(collettore ? { collettoreRadiante: collettore } : {}),
      }
      : stato,
    aggiunti,
    zoneAggiunte,
    collettoreAggiunto,
    avvisi: [...avvisi],
  };
}
