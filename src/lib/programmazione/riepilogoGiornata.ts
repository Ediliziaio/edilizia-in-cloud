import { ordina, type EsternoGiorno, type Giornata, type Intervento, type MezzoGiorno, type PersonaGiorno } from "@/lib/programmazione/giornata";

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
