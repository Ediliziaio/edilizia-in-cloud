// src/lib/orders/generali/avvisi.ts
// Gli avvisi delle commesse generali che escono dalla pagina: campanella, push ed email.
//
// Qui solo parole e conti: dati il riepilogo, il contratto e la checklist dei documenti di una
// generale, quali eventi meritano un avviso OGGI. Ogni evento ha una chiave stabile
// («garanzia:<id>:<scadenza>:7»): il database (generali_avvisi_registra, migrazione
// 20281105110000) ne tiene una sola aperta per chiave, ed è così che un avviso parte una volta.
// Una soglia nuova (30 giorni → 7 → scaduta) è una chiave nuova, quindi un avviso nuovo.
//
// Lo usa la edge function generali-avvisi (Deno): per questo gli import sono relativi e con
// l'estensione, e i moduli importati (documenti, contratto, commesseGenerali) non usano «@/».
// Lo controlla src/test/logic/generaleAvvisi.test.ts. ATTENZIONE: il CI ripubblica una edge
// function solo se cambia un file sotto supabase/functions/: chi cambia questo file (o quelli
// che importa) deve toccare anche supabase/functions/generali-avvisi/index.ts.
import { DEFINIZIONI_MODELLI, leggiRiepilogo, sommeDaGarantire, totaliGenerale, formattaEuro, type RiepilogoGenerale } from "../commesseGenerali.ts";
import {
  TIPI_GARANZIA,
  anticipazione,
  fineAggiornata,
  formattaEuroContratto,
  giorniTra,
  leggiDatiContratto,
  penaleMaturata,
  type DatiContratto,
} from "./contratto.ts";
import { accordoQuadro } from "./accordoQuadro.ts";
import {
  calcolaChecklist,
  vociDelModello,
  type AllegatoCommessa,
  type ChecklistDocumenti,
  type RigaVoceAzienda,
  type SegnoDocumento,
} from "./documenti.ts";

/** Dopo quanti giorni dalla nascita della generale un documento obbligatorio che manca diventa un avviso. */
export const GIORNI_PRIMA_DEI_MANCANTI = 30;

export type TipoAvviso =
  | "garanzia_scadenza"
  | "garanzia_svincolo"
  | "fine_lavori"
  | "penale"
  | "documento_scadenza"
  | "documento_mancante"
  | "fideiussione_122"
  | "oltre_valore"
  | "figlia_perdita";

export interface AvvisoDaMandare {
  chiave: string;
  tipo: TipoAvviso;
  /** Urgente: l'email non aspetta il lunedì. */
  urgente: boolean;
  /** Il testo cita importi o margini: chi non li vede non riceve l'avviso. */
  richiede: "importi" | "margini" | null;
  titolo: string;
  testo: string;
  link: string;
}

export interface ContestoAvvisi {
  riepilogo: RiepilogoGenerale;
  /** null = la generale non usa il contratto, o non ne ha uno. */
  contratto: DatiContratto | null;
  /** null = la generale non usa il modulo Documenti. */
  checklist: ChecklistDocumenti | null;
  oggi: string;
}

const dataIt = (iso: string) => {
  const [a, m, g] = iso.slice(0, 10).split("-");
  return `${g}/${m}/${a}`;
};
const traGiorni = (n: number) => (n === 0 ? "oggi" : n === 1 ? "domani" : `tra ${n} giorni`);
const giorniDi = (n: number) => `${n} ${n === 1 ? "giorno" : "giorni"}`;
/** «Polizza CAR» → «polizza CAR»: dentro una frase. */
const minuscola = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** Gli eventi di oggi, i più urgenti prima. */
export function avvisiDaMandare(c: ContestoAvvisi): AvvisoDaMandare[] {
  const r = c.riepilogo;
  const g = r.generale;
  const nome = g.codice ?? g.nome;
  const base = `/azienda/ordini/${g.id}`;
  const scheda = (id: string) => `${base}?scheda=${id}`;
  const nomeFiglia = new Map(r.figlie.map((f) => [f.id, f.codice ?? f.nome]));
  const def = DEFINIZIONI_MODELLI[g.modello];
  const out: AvvisoDaMandare[] = [];

  // ── Accordo quadro ────────────────────────────────────────────────────────
  // Accordo quadro: quello che non si usa entro la scadenza si perde. Ha avvisi suoi, anche se la data sta solo nella scheda.
  const accordo = accordoQuadro(r, totaliGenerale(r), c.contratto, c.oggi);
  if (accordo?.scadenza && (accordo.avviso === "scade" || accordo.avviso === "scaduto")) {
    const resta = formattaEuroContratto(accordo.resta);
    const giorni = accordo.mancano ?? 0;
    const soglia = giorni < 0 ? "scaduto" : giorni <= 7 ? 7 : giorni <= 30 ? 30 : 90;
    out.push({
      chiave: `accordo:${accordo.scadenza}:${soglia}`, tipo: "fine_lavori", urgente: giorni <= 7, richiede: "importi",
      titolo: `Accordo quadro ${giorni < 0 ? "scaduto" : "in scadenza"} · ${nome}`,
      testo: giorni < 0
        ? `L'accordo quadro è scaduto il ${dataIt(accordo.scadenza)} con ${resta} non usati. Se è stato prorogato, aggiorna la data.`
        : `L'accordo quadro scade il ${dataIt(accordo.scadenza)} (${traGiorni(giorni)}): ${resta} non ancora usati si perdono. Chiedi al committente i prossimi lavori.`,
      link: scheda("contratto"),
    });
  }

  // ── Contratto: garanzie, fine lavori, penali ──────────────────────────────
  const d = c.contratto;
  if (d && d.permessi.importi) {
    const ant = anticipazione(d.contratto, d.sal);
    for (const ga of d.garanzie) {
      if (ga.svincolataIl) continue;
      const tipo = TIPI_GARANZIA[ga.tipo];
      const chi = [ga.numero ? `n. ${ga.numero}` : null, ga.garante ? `di ${ga.garante}` : null].filter(Boolean).join(" ");
      const detta = chi ? `${tipo} ${chi}` : tipo;
      if (ga.scadenza) {
        const mancano = giorniTra(c.oggi, ga.scadenza);
        if (mancano < 0) {
          out.push({
            chiave: `garanzia:${ga.id}:${ga.scadenza}:scaduta`, tipo: "garanzia_scadenza", urgente: true, richiede: "importi",
            titolo: `${tipo} scaduta · ${nome}`,
            testo: `${detta} è scaduta il ${dataIt(ga.scadenza)}: chiedi il rinnovo o lo svincolo.`,
            link: scheda("contratto"),
          });
        } else if (mancano <= 30) {
          const sette = mancano <= 7;
          out.push({
            chiave: `garanzia:${ga.id}:${ga.scadenza}:${sette ? 7 : 30}`, tipo: "garanzia_scadenza", urgente: sette, richiede: "importi",
            titolo: `${tipo} in scadenza · ${nome}`,
            testo: `${detta} scade il ${dataIt(ga.scadenza)} (${traGiorni(mancano)}): chiedi per tempo il rinnovo, o lo svincolo se non serve più.`,
            link: scheda("contratto"),
          });
        }
      }
      // Da svincolare: la garanzia dell'anticipazione quando l'anticipazione è tutta recuperata,
      // la cauzione e la CAR quando i lavori sono ultimati.
      const anticipazioneRecuperata = ga.tipo === "garanzia_anticipazione" && ant.importo > 0 && ant.recuperato > 0 && ant.daRecuperare === 0;
      const lavoriUltimati = (ga.tipo === "cauzione_definitiva" || ga.tipo === "car") && !!d.contratto?.dataUltimazione;
      if (anticipazioneRecuperata || lavoriUltimati) {
        out.push({
          chiave: `svincolo:${ga.id}`, tipo: "garanzia_svincolo", urgente: false, richiede: "importi",
          titolo: `${tipo} da svincolare · ${nome}`,
          testo: anticipazioneRecuperata
            ? `L'anticipazione è tutta recuperata con i SAL: puoi chiedere lo svincolo della ${minuscola(tipo)}.`
            : `I lavori risultano ultimati il ${dataIt(d.contratto!.dataUltimazione!)}: verifica quando puoi chiedere lo svincolo della ${minuscola(tipo)}.`,
          link: scheda("contratto"),
        });
      }
    }

    const ct = d.contratto;
    const fine = fineAggiornata(ct, d.atti).data;
    if (ct && fine && !ct.dataUltimazione && !accordo) {
      const mancano = giorniTra(c.oggi, fine);
      if (mancano < 0) {
        const penale = penaleMaturata(ct, d.atti, c.oggi);
        const tetto = penale?.tetto ?? null;
        out.push({
          chiave: `fine:${fine}:superata`, tipo: "fine_lavori", urgente: true, richiede: "importi",
          titolo: `Lavori oltre la fine del contratto · ${nome}`,
          testo: `I lavori dovevano finire il ${dataIt(fine)} e non risultano ultimati (${giorniDi(-mancano)} di ritardo).`
            + (ct.penaleGiornaliera
              ? ` Matura la penale: ${formattaEuroContratto(ct.penaleGiornaliera)} al giorno${tetto !== null ? `, fino a ${formattaEuroContratto(tetto)}` : ""}${penale ? `; finora ${formattaEuroContratto(penale.importo)}` : ""}.`
              : " Se è previsto, segna la data di ultimazione nel contratto."),
          link: scheda("contratto"),
        });
        if (penale?.alTetto) {
          out.push({
            chiave: `penale:${fine}:tetto`, tipo: "penale", urgente: true, richiede: "importi",
            titolo: `Penale al tetto · ${nome}`,
            testo: `La penale per il ritardo ha raggiunto il tetto del contratto: ${formattaEuroContratto(penale.importo)}.`,
            link: scheda("contratto"),
          });
        }
      } else if (mancano <= 30) {
        const sette = mancano <= 7;
        out.push({
          chiave: `fine:${fine}:${sette ? 7 : 30}`, tipo: "fine_lavori", urgente: sette, richiede: "importi",
          titolo: `Fine lavori vicina · ${nome}`,
          testo: `Il contratto prevede la fine dei lavori il ${dataIt(fine)} (${traGiorni(mancano)})`
            + (ct.penaleGiornaliera ? `: dal giorno dopo matura una penale di ${formattaEuroContratto(ct.penaleGiornaliera)} al giorno.` : "."),
          link: scheda("contratto"),
        });
      }
    }
  }

  // ── Documenti richiesti ───────────────────────────────────────────────────
  const ck = c.checklist;
  if (ck) {
    const dallaNascita = g.creataIl ? giorniTra(g.creataIl.slice(0, 10), c.oggi) : 0;
    const caselle = [...ck.generale, ...ck.figlie.flatMap((x) => x.caselle)];
    for (const k of caselle) {
      const dove = k.orderId === g.id ? nome : `${nomeFiglia.get(k.orderId) ?? "una commessa"} (${nome})`;
      const voce = k.voce.nome;
      if (k.voce.id === "fideiussione_122") {
        // Unità che hanno incassato senza fideiussione: avviso a parte, con la legge.
        const figlia = r.figlie.find((f) => f.id === k.orderId);
        const acconti = figlia ? sommeDaGarantire(figlia) : 0;
        if (r.permessi.importi && acconti > 0 && (k.stato === "mancante" || k.stato === "scaduto")) {
          out.push({
            chiave: `fideiussione:${k.orderId}:${k.stato === "scaduto" ? `scaduta:${k.scadenza}` : "manca"}`,
            tipo: "fideiussione_122", urgente: true, richiede: "importi",
            titolo: `Acconti senza fideiussione · ${nomeFiglia.get(k.orderId) ?? nome}`,
            testo: `${nomeFiglia.get(k.orderId) ?? "Un'unità"} di ${nome} ha incassato ${formattaEuro(acconti)} tra caparre e acconti, `
              + (k.stato === "scaduto"
                ? `ma la fideiussione D.Lgs. 122/2005 è scaduta il ${dataIt(k.scadenza!)}.`
                : "ma tra i documenti non c'è la fideiussione D.Lgs. 122/2005.")
              + " Senza, l'acquirente può far annullare il preliminare.",
            link: scheda("documenti"),
          });
        }
        continue;
      }
      if (k.stato === "scaduto" && k.scadenza) {
        out.push({
          chiave: `documento:${k.orderId}:${k.voce.id}:${k.scadenza}:scaduto`, tipo: "documento_scadenza", urgente: true, richiede: null,
          titolo: `Documento scaduto · ${nome}`,
          testo: `«${voce}» di ${dove} non vale più dal ${dataIt(k.scadenza)}: carica quello nuovo.`,
          link: scheda("documenti"),
        });
      } else if (k.stato === "in_scadenza" && k.scadenza && k.giorni !== null) {
        out.push({
          chiave: `documento:${k.orderId}:${k.voce.id}:${k.scadenza}:in_scadenza`, tipo: "documento_scadenza", urgente: false, richiede: null,
          titolo: `Documento in scadenza · ${nome}`,
          testo: `«${voce}» di ${dove} scade il ${dataIt(k.scadenza)} (${traGiorni(k.giorni)}): procurati il rinnovo.`,
          link: scheda("documenti"),
        });
      }
    }
    // I mancanti: un avviso solo, con l'elenco, e solo per le voci della generale. Quelle di ogni
    // unità o ordine (APE, accatastamento…) arrivano a fine lavori: dopo 30 giorni sarebbero rumore.
    const mancanti = ck.generale.filter((k) => k.stato === "mancante" && k.obbligatoria).map((k) => `«${k.voce.nome}»`);
    if (mancanti.length > 0 && dallaNascita >= GIORNI_PRIMA_DEI_MANCANTI) {
      out.push({
        chiave: "documenti_mancanti", tipo: "documento_mancante", urgente: false, richiede: null,
        titolo: `${mancanti.length === 1 ? "Documento obbligatorio mancante" : "Documenti obbligatori mancanti"} · ${nome}`,
        testo: `${nome} è aperta da ${giorniDi(dallaNascita)} e ${mancanti.length === 1 ? "manca ancora" : `mancano ancora ${mancanti.length} documenti obbligatori:`} ${mancanti.join(", ")}.`,
        link: scheda("documenti"),
      });
    }
  }

  // ── Conti delle commesse dentro ───────────────────────────────────────────
  const t = totaliGenerale(r);
  if (t.daAssegnare !== null && t.daAssegnare < 0) {
    out.push({
      chiave: "oltre_valore", tipo: "oltre_valore", urgente: false, richiede: "importi",
      titolo: `Commesse oltre il valore · ${nome}`,
      testo: `Le commesse dentro ${nome} superano ${def.valore.etichetta.toLowerCase()} di ${formattaEuro(-t.daAssegnare)}.`,
      link: base,
    });
  }
  if (r.permessi.margini) {
    for (const f of r.figlie) {
      if (f.divisa || f.margine === null || f.margine >= 0) continue;
      out.push({
        chiave: `perdita:${f.id}`, tipo: "figlia_perdita", urgente: false, richiede: "margini",
        titolo: `In perdita · ${f.codice ?? f.nome}`,
        testo: `${f.codice ?? f.nome}, dentro ${nome}, è in perdita di ${formattaEuro(-f.margine)}: i costi superano i ricavi.`,
        link: base,
      });
    }
  }

  return out.sort((a, b) => Number(b.urgente) - Number(a.urgente));
}

// ── Dalla risposta di generali_avvisi_contesto agli avvisi ───────────────────

export interface DestinatarioAvvisi {
  user_id: string;
  email: string | null;
  nome: string | null;
  amministratore: boolean;
  importi: boolean;
  margini: boolean;
  in_app: boolean;
  email_attiva: boolean;
}

const elenco = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/**
 * Legge la risposta di generali_avvisi_contesto. null = niente da calcolare (generale sparita, o
 * nessun amministratore con cui leggerla). La checklist rifà lo stesso conto della scheda Documenti.
 */
export function contestoDaRisposta(data: unknown, oggi: string): ContestoAvvisi | null {
  const d = (data ?? {}) as Record<string, unknown>;
  const riepilogo = leggiRiepilogo(d.riepilogo);
  if (!riepilogo) return null;
  const contratto = d.contratto ? leggiDatiContratto(d.contratto) : null;
  const voci = vociDelModello(riepilogo.generale.modello, elenco<RigaVoceAzienda>(d.voci));
  const checklist = voci.some((v) => !v.tolta)
    ? calcolaChecklist({
      voci,
      generaleId: riepilogo.generale.id,
      // Come useChecklistGenerale: per la fideiussione contano anche caparre e acconti dell'unità.
      figlie: riepilogo.figlie.map((f) => ({
        id: f.id,
        incassato: riepilogo.permessi.importi ? sommeDaGarantire(f) : null,
      })),
      allegati: elenco<AllegatoCommessa>(d.allegati),
      segni: elenco<SegnoDocumento>(d.segni),
      oggi,
    })
    : null;
  return { riepilogo, contratto: contratto && (contratto.contratto || contratto.garanzie.length > 0) ? contratto : null, checklist, oggi };
}

export const destinatariDaRisposta = (data: unknown): DestinatarioAvvisi[] =>
  elenco<DestinatarioAvvisi>((data as Record<string, unknown> | null)?.destinatari).filter((x) => typeof x?.user_id === "string");

// ── Il giorno e l'email ──────────────────────────────────────────────────────

/** Data (AAAA-MM-GG), giorno della settimana (0 = domenica) e ora a Roma: il server gira in UTC. */
export function adessoARoma(d: Date = new Date()): { oggi: string; giornoSettimana: number; ora: number } {
  const parti = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23", weekday: "short",
    }).formatToParts(d).map((p) => [p.type, p.value]),
  );
  const giorni = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return { oggi: `${parti.year}-${parti.month}-${parti.day}`, giornoSettimana: giorni.indexOf(parti.weekday), ora: Number(parti.hour) };
}

export interface AvvisoInEmail {
  id: string;
  generale_id: string;
  generale: string;
  urgente: boolean;
  titolo: string;
  testo: string;
  link: string;
  /** Quando è nato l'avviso: serve a riportare a oggi i giorni scritti nel testo. */
  creato_il?: string | null;
}

/** Il cantiere dietro il codice: chi legge riconosce «Ufficio Nuovo», non «0001-0004». */
export interface LuogoGenerale {
  nome?: string | null;
  committente?: string | null;
  indirizzo?: string | null;
}

/** Il riepilogo parte il lunedì; un avviso urgente non aspetta e parte il giorno stesso, con gli altri. */
export const emailDaMandareOggi = (avvisi: readonly Pick<AvvisoInEmail, "urgente">[], giornoSettimana: number) =>
  avvisi.length > 0 && (giornoSettimana === 1 || avvisi.some((a) => a.urgente));

function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch] as string));
}

const DATA_E_QUANDO = /(\d{2})\/(\d{2})\/(\d{4}) \((?:oggi|domani|tra \d+ giorni)\)/;

/**
 * Il testo di un avviso nasce il giorno in cui si apre, l'email può partire dopo (il lunedì, o
 * quando l'invio riesce): «tra 7 giorni» va ricontato sul giorno dell'invio.
 */
export function testoAdOggi(a: Pick<AvvisoInEmail, "testo" | "creato_il">, oggi: string): { testo: string; quando: string | null } {
  let quando: string | null = null;
  let testo = a.testo.replace(DATA_E_QUANDO, (_tutto, g: string, m: string, anno: string) => {
    const mancano = giorniTra(oggi, `${anno}-${m}-${g}`);
    quando = mancano >= 0 ? traGiorni(mancano) : `${giorniDi(-mancano)} fa`;
    return `${g}/${m}/${anno} (${quando})`;
  });
  if (a.creato_il) {
    const passati = Math.max(0, giorniTra(adessoARoma(new Date(a.creato_il)).oggi, oggi));
    testo = testo.replace(/è aperta da (\d+) giorn[oi]/, (_t, n: string) => `è aperta da ${giorniDi(Number(n) + passati)}`);
  }
  return { testo, quando };
}

const unaRiga = (v: string | null | undefined, massimo: number) => {
  const t = (v ?? "").replace(/\s+/g, " ").trim();
  return t.length > massimo ? `${t.slice(0, massimo - 1).trimEnd()}…` : t;
};

/** «Fine lavori vicina» + «domani» → «Fine lavori domani»; «Polizza CAR in scadenza» → «Polizza CAR: scade domani». */
const titoloConQuando = (titolo: string, quando: string | null) => {
  const base = titolo.split(" · ")[0];
  if (!quando || quando.endsWith(" fa")) return base;
  return base.replace(/ vicina$/, ` ${quando}`).replace(/ in scadenza$/, `: scade ${quando}`);
};

const etichettaLink = (link: string) =>
  link.includes("scheda=contratto") ? "Apri il contratto" : link.includes("scheda=documenti") ? "Apri i documenti" : "Apri la commessa";

/** Che cosa fare, per l'unico avviso che dà la data e basta. */
const cosaFare = (titolo: string) =>
  titolo.startsWith("Fine lavori vicina")
    ? "Se i lavori sono finiti, segna la data di ultimazione. Se c'è una proroga, registrala nel contratto."
    : null;

/** L'email di una persona: gli avvisi raggruppati per generale, gli urgenti prima. */
export function emailAvvisi(p: {
  nome: string | null;
  avvisi: readonly AvvisoInEmail[];
  appUrl: string;
  /** Il giorno dell'invio (AAAA-MM-GG, Roma). */
  oggi?: string;
  luoghi?: ReadonlyMap<string, LuogoGenerale>;
  azienda?: { nome?: string | null; logoUrl?: string | null };
}): { oggetto: string; html: string; testo: string } {
  const oggi = p.oggi ?? adessoARoma().oggi;
  const url = p.appUrl.replace(/\/$/, "");
  const avvisi = p.avvisi.map((a) => {
    const { testo, quando } = testoAdOggi(a, oggi);
    return { ...a, testo, titolo: titoloConQuando(a.titolo, quando), fare: cosaFare(a.titolo) };
  });
  const perGenerale = new Map<string, typeof avvisi>();
  for (const a of avvisi) perGenerale.set(a.generale_id, [...(perGenerale.get(a.generale_id) ?? []), a]);
  const urgentiIn = (l: typeof avvisi) => l.filter((a) => a.urgente).length;
  // Prima le commesse con qualcosa di urgente, e dentro ognuna gli urgenti in testa.
  const gruppi = [...perGenerale.values()]
    .map((lista) => [...lista].sort((a, b) => Number(b.urgente) - Number(a.urgente)))
    .sort((a, b) => Number(urgentiIn(b) > 0) - Number(urgentiIn(a) > 0));

  const luogoDi = (a: AvvisoInEmail) => {
    const l = p.luoghi?.get(a.generale_id);
    const nome = unaRiga(l?.nome, 60);
    const codice = unaRiga(a.generale, 60);
    const diverso = !!nome && nome !== codice;
    return {
      titolo: diverso ? nome : codice,
      breve: diverso ? `${nome} (${codice})` : codice,
      sotto: [diverso ? `Commessa ${codice}` : "", unaRiga(l?.committente, 60), unaRiga(l?.indirizzo, 90)].filter(Boolean),
    };
  };

  const urgenti = urgentiIn(avvisi);
  const primo = gruppi[0]?.[0];
  const altri = avvisi.length - 1;
  const oggetto = !primo
    ? "Commesse generali"
    : urgenti > 0 || altri === 0
      ? `${primo.titolo} · ${luogoDi(primo).breve}${altri > 0 ? ` e ${altri === 1 ? "un altro avviso" : `altri ${altri} avvisi`}` : ""}`
      : `${avvisi.length} cose da sistemare questa settimana · ${gruppi.length === 1 ? luogoDi(primo).breve : `${gruppi.length} commesse`}`;

  const nome = unaRiga(p.nome, 40);
  const saluto = nome ? `Ciao ${nome},` : "Ciao,";
  const apertura = urgenti > 0
    ? urgenti === 1 ? "c'è una cosa urgente da sistemare." : `ci sono ${urgenti} cose urgenti da sistemare.`
    : avvisi.length === 1 ? "c'è una cosa da sistemare questa settimana." : `ci sono ${avvisi.length} cose da sistemare questa settimana.`;

  const blocchi = gruppi.map((lista) => {
    const luogo = luogoDi(lista[0]);
    const righe = lista.slice(0, 12).map((a) => `
          <tr><td style="padding:16px 20px;border-top:1px solid #E5E7EB;">
            ${a.urgente ? '<span style="display:inline-block;background:#FEE2E2;color:#B91C1C;font-size:12px;font-weight:bold;padding:3px 8px;border-radius:4px;">Urgente</span>' : ""}
            <p style="margin:${a.urgente ? "8px" : "0"} 0 4px 0;font-size:16px;font-weight:bold;color:#111827;">${esc(a.titolo)}</p>
            <p style="margin:0;font-size:14px;line-height:21px;color:#374151;">${esc(a.testo)}</p>
            ${a.fare ? `<p style="margin:8px 0 0 0;font-size:14px;line-height:21px;color:#374151;"><strong>Cosa fare:</strong> ${esc(a.fare)}</p>` : ""}
            ${url ? (a.urgente
              ? `<p style="margin:14px 0 0 0;"><a href="${esc(url + a.link)}" style="display:inline-block;background:#1D4ED8;color:#FFFFFF;font-size:14px;font-weight:bold;text-decoration:none;padding:11px 18px;border-radius:6px;">${etichettaLink(a.link)}</a></p>`
              : `<p style="margin:8px 0 0 0;"><a href="${esc(url + a.link)}" style="color:#1D4ED8;font-size:14px;font-weight:bold;">${etichettaLink(a.link)}</a></p>`) : ""}
          </td></tr>`).join("");
    const resto = lista.length > 12
      ? `<tr><td style="padding:12px 20px;border-top:1px solid #E5E7EB;color:#6B7280;font-size:13px;">…e altri ${lista.length - 12}.</td></tr>` : "";
    return `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px 0;border:1px solid #E5E7EB;border-radius:8px;border-collapse:separate;">
          <tr><td style="padding:14px 20px;background:#F3F6FB;border-radius:8px 8px 0 0;">
            <p style="margin:0;font-size:16px;font-weight:bold;color:#1E3A5F;">${esc(luogo.titolo)}</p>
            ${luogo.sotto.length ? `<p style="margin:3px 0 0 0;font-size:13px;line-height:19px;color:#4B5563;">${luogo.sotto.map(esc).join(" · ")}</p>` : ""}
          </td></tr>${righe}${resto}
        </table>`;
  }).join("");

  const logo = p.azienda?.logoUrl && /^https:\/\//i.test(p.azienda.logoUrl) ? p.azienda.logoUrl : null;
  const nomeAzienda = unaRiga(p.azienda?.nome, 60);
  const testata = logo
    ? `<img src="${esc(logo)}" alt="${esc(nomeAzienda)}" height="44" style="display:block;height:44px;width:auto;max-width:220px;border:0;margin:0 0 20px 0;">`
    : nomeAzienda ? `<p style="margin:0 0 20px 0;font-size:16px;font-weight:bold;color:#1E3A5F;">${esc(nomeAzienda)}</p>` : "";

  const html = `
    <div style="display:none;max-height:0;overflow:hidden;">${esc(primo?.testo ?? "")}</div>
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;padding:24px 16px;color:#111827;">
      ${testata}
      <p style="margin:0 0 18px 0;font-size:16px;line-height:24px;">${esc(saluto)}<br>${esc(apertura)}</p>
      ${blocchi}
      <p style="margin:20px 0 0 0;color:#6B7280;font-size:12px;line-height:18px;">
        Ricevi questa email perché gestisci queste commesse o amministri l'azienda. Ogni avviso arriva una volta sola.
        Puoi spegnere queste email da Impostazioni → Notifiche.
      </p>
    </div>`;

  const testo = [
    saluto,
    apertura,
    ...gruppi.map((lista) => {
      const luogo = luogoDi(lista[0]);
      return [
        "",
        [luogo.titolo, ...luogo.sotto].join(" · "),
        ...lista.map((a) => `- ${a.urgente ? "[Urgente] " : ""}${a.titolo}: ${a.testo}${a.fare ? ` ${a.fare}` : ""}${url ? ` ${url}${a.link}` : ""}`),
      ].join("\n");
    }),
    "",
    "Puoi spegnere queste email da Impostazioni → Notifiche.",
  ].join("\n");

  return { oggetto, html, testo };
}
