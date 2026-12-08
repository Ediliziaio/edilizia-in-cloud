import { agendaPersone, ordina, testoProgramma, type EsternoGiorno, type Giornata, type Intervento, type MezzoGiorno, type PersonaGiorno } from "@/lib/programmazione/giornata";

export type CoseDaFareGiornata = ReadonlyMap<string, readonly string[]>;
export interface DatiRiepilogoGiornata {
  giornata: Giornata;
  titolo: string;
  personaDi: ReadonlyMap<string, PersonaGiorno>;
  mezzoDi: ReadonlyMap<string, MezzoGiorno>;
  esternoDi?: ReadonlyMap<string, Pick<EsternoGiorno, "nome">>;
  coseDaFare?: CoseDaFareGiornata;
  avvisoFonti?: string;
}

const pulisci = (value: string | null | undefined) => value?.trim() ?? "";
export function coseDaFareIntervento(id: string, coseDaFare?: CoseDaFareGiornata): string[] {
  return [...new Set((coseDaFare?.get(id) ?? []).map(pulisci).filter(Boolean))];
}

/** Enrich a copy for the existing per-person message formatter; never change the plan. */
export function conCoseDaFare(interventi: Intervento[], coseDaFare?: CoseDaFareGiornata): Intervento[] {
  return interventi.map(i => {
    const cose = coseDaFareIntervento(i.id, coseDaFare);
    return cose.length ? { ...i, note: [pulisci(i.note), `Da fare:\n${cose.map(c => `- ${c}`).join("\n")}`].filter(Boolean).join("\n\n") } : i;
  });
}

/** Only explicit fields from the caller's authorized snapshot are exported. */
export function righeRiepilogoGiornata({ giornata, personaDi, mezzoDi, esternoDi, coseDaFare }: DatiRiepilogoGiornata) {
  return ordina(giornata.interventi).map(i => ({
    id: i.id,
    titolo: pulisci(i.titolo) || "Intervento senza titolo",
    codice: pulisci(i.codice),
    orario: i.inizio ? `${i.inizio}${i.fine ? `–${i.fine}` : ""}` : i.momento === "prima" ? "Prima del cantiere" : i.momento === "dopo" ? "Dopo il cantiere" : "In giornata",
    indirizzo: pulisci(i.indirizzo),
    persone: [...new Set(i.persone)].map(id => {
      const p = personaDi.get(id);
      const nome = p ? pulisci(`${p.nome} ${p.cognome}`) : "";
      return `${nome || "Persona non disponibile"}${i.capoId === id ? " (capocantiere)" : ""}`;
    }),
    mezzi: [...new Set(i.mezzi)].map(id => pulisci(mezzoDi.get(id)?.nome) || "Mezzo non disponibile"),
    esterni: [...new Set(i.esterni ?? [])].map(id => pulisci(esternoDi?.get(id)?.nome) || "Squadra esterna non disponibile"),
    note: pulisci(i.note),
    coseDaFare: coseDaFareIntervento(i.id, coseDaFare),
    /** Per la sicurezza: chi ha la scheda da completare (non va nei messaggi agli operai). */
    daVerificare: [...new Set(i.persone)].filter(id => personaDi.get(id)?.daCompletare).map(id => {
      const p = personaDi.get(id)!;
      return pulisci(`${p.nome} ${p.cognome}`);
    }),
  }));
}

export function testoRiepilogoGiornata(input: DatiRiepilogoGiornata): string {
  const righe = righeRiepilogoGiornata(input);
  const titolo = pulisci(input.titolo) || input.giornata.giorno;
  return [`PROGRAMMA DELLA GIORNATA · ${titolo} (${input.giornata.giorno})`, pulisci(input.avvisoFonti) || null, ...righe.map((r, n) => [
    `${n + 1}. ${r.titolo}${r.codice ? ` · ${r.codice}` : ""}`,
    `Orario: ${r.orario}`,
    r.indirizzo ? `Dove: ${r.indirizzo}` : "Dove: indirizzo da completare",
    `Persone: ${r.persone.join(", ") || "Da assegnare"}`,
    `Mezzi: ${r.mezzi.join(", ") || "Nessun mezzo assegnato"}`,
    r.esterni.length ? `Squadre esterne: ${r.esterni.join(", ")}` : null,
    r.coseDaFare.length ? `Da fare:\n${r.coseDaFare.map(c => `- ${c}`).join("\n")}` : null,
    r.note ? `Note:\n${r.note}` : null,
  ].filter(Boolean).join("\n")), !righe.length ? "Nessun intervento nella giornata." : null].filter(Boolean).join("\n\n");
}

/** Il link per il navigatore di un indirizzo (si apre anche da WhatsApp). */
export function linkNavigatore(indirizzo: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(indirizzo)}`;
}

/**
 * Il messaggio unico per il gruppo WhatsApp della squadra: un blocco per cantiere, con il grassetto
 * di WhatsApp (*testo*) e poche icone per leggerlo al volo dal telefono.
 */
export function testoGruppoWhatsApp(input: DatiRiepilogoGiornata): string {
  const righe = righeRiepilogoGiornata(input);
  const titolo = pulisci(input.titolo) || input.giornata.giorno;
  const blocchi = righe.map((r, n) => {
    const capo = r.persone.find((p) => p.endsWith(" (capocantiere)"))?.replace(" (capocantiere)", "");
    const altri = r.persone.filter((p) => !p.endsWith(" (capocantiere)"));
    return [
      `*${n + 1}. ${r.titolo}*${r.codice ? ` (${r.codice})` : ""}`,
      `🕖 ${r.orario}`,
      r.indirizzo ? `📍 ${r.indirizzo}\n${linkNavigatore(r.indirizzo)}` : "📍 Indirizzo da completare",
      capo ? `👷 Capo: *${capo}*${altri.length ? ` · con ${altri.join(", ")}` : ""}` : `👷 ${r.persone.join(", ") || "Da assegnare"}`,
      r.esterni.length ? `🤝 ${r.esterni.join(", ")}` : null,
      r.mezzi.length ? `🚚 ${r.mezzi.join(", ")}` : null,
      r.coseDaFare.length ? `🔨 Da fare: ${r.coseDaFare.join(" · ")}` : null,
      r.note ? `📝 ${r.note}` : null,
    ].filter(Boolean).join("\n");
  });
  return [`*📋 Programma di ${titolo}*`, pulisci(input.avvisoFonti) || null, ...blocchi, !righe.length ? "Nessun intervento in programma." : null, "Per dubbi chiamate l'ufficio."]
    .filter(Boolean).join("\n\n");
}

export interface MessaggioCaposquadra {
  personaId: string;
  nome: string;
  telefono: string | null;
  cantieri: number;
  testo: string;
}

/**
 * Un messaggio per ogni caposquadra: i suoi cantieri, chi ha con sé, mezzi, cose da fare e note.
 * Gli interventi senza capo restano fuori: li elenca `senzaCaposquadra`.
 */
export function messaggiCapisquadra(input: DatiRiepilogoGiornata): MessaggioCaposquadra[] {
  const perCapo = new Map<string, Intervento[]>();
  for (const i of ordina(input.giornata.interventi)) if (i.capoId) perCapo.set(i.capoId, [...(perCapo.get(i.capoId) ?? []), i]);
  const titolo = pulisci(input.titolo) || input.giornata.giorno;
  return [...perCapo.entries()].map(([id, lista]) => {
    const p = input.personaDi.get(id);
    const nome = p ? pulisci(p.nome) : "capo";
    const righe = righeRiepilogoGiornata({ ...input, giornata: { ...input.giornata, interventi: lista } });
    const testo = [
      `Ciao ${nome}, ecco il programma di *${titolo}*.`,
      ...righe.map((r) => {
        const squadra = r.persone.filter((x) => !x.endsWith(" (capocantiere)"));
        return [
          `*${r.titolo}*${r.codice ? ` (${r.codice})` : ""} · ${r.orario}`,
          r.indirizzo ? `📍 ${r.indirizzo}\n${linkNavigatore(r.indirizzo)}` : null,
          `👷 Con te: ${squadra.join(", ") || "nessun altro"}`,
          r.esterni.length ? `🤝 ${r.esterni.join(", ")}` : null,
          r.mezzi.length ? `🚚 ${r.mezzi.join(", ")}` : null,
          r.coseDaFare.length ? `🔨 Da fare: ${r.coseDaFare.join(" · ")}` : null,
          r.note ? `📝 ${r.note}` : null,
        ].filter(Boolean).join("\n");
      }),
      "Sei tu il capo: a fine giornata manda il rapportino. Grazie!",
    ].join("\n\n");
    return { personaId: id, nome: p ? pulisci(`${p.nome} ${p.cognome}`) : "Capo", telefono: p?.telefono ?? null, cantieri: lista.length, testo };
  });
}

export function senzaCaposquadra(giornata: Giornata): Intervento[] {
  return ordina(giornata.interventi).filter((i) => !i.capoId && i.persone.length > 0);
}

/** Il programma di ciascuno (i suoi interventi, con chi e con quale mezzo), lo stesso testo di «Un messaggio a ciascuno». */
export function messaggiPersonali(input: DatiRiepilogoGiornata): { personaId: string; nome: string; telefono: string | null; haApp: boolean; testo: string }[] {
  const agenda = agendaPersone(input.giornata);
  const nomeDi = (id: string) => { const p = input.personaDi.get(id); return p ? `${p.nome} ${p.cognome?.[0] ? `${p.cognome[0]}.` : ""}`.trim() : "?"; };
  const mezzo = (id: string) => input.mezzoDi.get(id)?.nome ?? "mezzo";
  return [...agenda.entries()].flatMap(([id, lista]) => {
    const p = input.personaDi.get(id);
    if (!p) return [];
    const testo = [testoProgramma(p.nome, `${pulisci(input.titolo)} (${input.giornata.giorno})`, conCoseDaFare(lista, input.coseDaFare), nomeDi, mezzo), pulisci(input.avvisoFonti) || null].filter(Boolean).join("\n\n");
    return [{ personaId: id, nome: pulisci(`${p.nome} ${p.cognome}`), telefono: p.telefono ?? null, haApp: !!p.haApp, testo }];
  });
}
