import type { BozzaWordPos } from "./posDocx";
import { valutazioneAttiva } from "../../../supabase/functions/_shared/posModello";

export interface VariabileTemplatePos {
  id: string;
  etichetta: string;
  valore: string;
  fonte: string;
  stato: "disponibile" | "mancante";
}

/** A single allowlist: original POS values, never diagnoses, signatures or approvals. */
export function variabiliTemplatePos(dati: BozzaWordPos): VariabileTemplatePos[] {
  const p = dati.contenuto;
  const righe: Array<[string, string, string, string]> = [];
  const add = (id: string, etichetta: string, valore: unknown, fonte: string) => {
    righe.push([id, etichetta, typeof valore === "string" ? valore.trim() : typeof valore === "number" && Number.isFinite(valore) ? String(valore) : "", fonte]);
  };
  const lista = (valori: Array<string | null | undefined>) => [...new Set(valori.map(v => v?.trim()).filter(Boolean))].join("\n");
  add("azienda_ragione_sociale", "Ragione sociale", p.impresa.ragione_sociale, "impresa.ragione_sociale");
  add("azienda_partita_iva", "Partita IVA", p.impresa.partita_iva, "impresa.partita_iva");
  add("azienda_datore_lavoro", "Datore di lavoro", p.impresa.datore_lavoro, "impresa.datore_lavoro");
  add("azienda_sede_legale", "Sede legale", p.impresa.sede_legale.indirizzo, "impresa.sede_legale.indirizzo");
  add("azienda_telefono", "Telefono dell’impresa", p.impresa.sede_legale.telefono, "impresa.sede_legale.telefono");
  add("azienda_email", "Email dell’impresa", p.impresa.sede_legale.email, "impresa.sede_legale.email");
  add("azienda_sede_operativa", "Sede operativa", p.impresa.sede_operativa?.indirizzo, "impresa.sede_operativa.indirizzo");
  add("azienda_affidataria", "Impresa affidataria", p.impresa.subappalto_a, "impresa.subappalto_a");
  add("commessa_codice", "Codice commessa", dati.codiceCommessa, "codiceCommessa");
  add("committente_nominativo", "Committente", p.opera.committente.nominativo, "opera.committente.nominativo");
  add("committente_indirizzo", "Indirizzo del committente", p.opera.committente.indirizzo, "opera.committente.indirizzo");
  add("committente_codice_fiscale", "Codice fiscale del committente", p.opera.committente.codice_fiscale, "opera.committente.codice_fiscale");
  add("cantiere_indirizzo", "Indirizzo del cantiere", [p.opera.cantiere.via, p.opera.cantiere.localita, p.opera.cantiere.provincia].filter(Boolean).join(", "), "opera.cantiere");
  add("cantiere_via", "Via del cantiere", p.opera.cantiere.via, "opera.cantiere.via");
  add("cantiere_localita", "Località del cantiere", p.opera.cantiere.localita, "opera.cantiere.localita");
  add("cantiere_provincia", "Provincia del cantiere", p.opera.cantiere.provincia, "opera.cantiere.provincia");
  add("cantiere_descrizione", "Descrizione delle attività", p.opera.descrizione_attivita, "opera.descrizione_attivita");
  add("cantiere_data_inizio", "Inizio lavori", p.opera.data_inizio, "opera.data_inizio");
  add("cantiere_data_fine", "Fine lavori prevista", p.opera.data_fine, "opera.data_fine");
  add("cantiere_turni", "Turni da verificare", p.opera.turni_lavoro, "opera.turni_lavoro");
  add("cantiere_organizzazione", "Organizzazione del cantiere", p.opera.modalita_organizzative, "opera.modalita_organizzative");
  add("cantiere_responsabile_lavori", "Responsabile dei lavori", p.opera.responsabile_lavori?.nominativo, "opera.responsabile_lavori.nominativo");
  add("sicurezza_rspp", "RSPP", p.rspp.nominativo, "rspp.nominativo");
  add("sicurezza_rls", "RLS / RLST", p.rls.nominativo, "rls.nominativo");
  add("sicurezza_medico_competente", "Medico competente", p.medico_competente.previsto ? p.medico_competente.nominativo : "", "medico_competente");
  add("sicurezza_preposti", "Preposti", lista(p.preposti.map(f => [f.nominativo, f.mansioni_sicurezza].filter(Boolean).join(" — "))), "preposti");
  add("sicurezza_dirigenti", "Dirigenti", lista(p.dirigenti.map(f => [f.nominativo, f.mansioni_sicurezza].filter(Boolean).join(" — "))), "dirigenti");
  add("sicurezza_addetti_emergenze", "Addetti alle emergenze", lista(p.emergenze.addetti.map(f => [f.nominativo, f.antincendio ? "Antincendio" : "", f.primo_soccorso ? "Primo soccorso" : ""].filter(Boolean).join(" — "))), "emergenze.addetti");
  add("sicurezza_piano_emergenze", "Piano di emergenza", p.emergenze.piano ? Object.entries(p.emergenze.piano).filter(([, v]) => !!v).map(([k, v]) => `${k}: ${v}`).join("\n") : "", "emergenze.piano");
  add("sicurezza_rumore_esito", "Esito della valutazione del rumore", p.rumore.esito, "rumore.esito");
  add("cantiere_lavoratori", "Lavoratori per qualifica", p.lavoratori.filter(l => l.numero > 0).map(l => `${l.qualifica}: ${l.numero}${l.note ? ` — ${l.note}` : ""}`).join("\n"), "lavoratori");
  add("cantiere_formazione", "Formazione da verificare", p.formazione.map(f => [f.nominativo, f.qualifica, f.attestati, f.verificata ? "Verifica dichiarata dal compilatore" : "Da verificare"].filter(Boolean).join(" — ")).join("\n"), "formazione");
  add("cantiere_lavorazioni", "Lavorazioni", p.lavorazioni.map((l, i) => `${i + 1}. ${l.titolo}\n${l.descrizione}\n${l.modalita}`).join("\n\n"), "lavorazioni");
  add("cantiere_attrezzature", "Attrezzature dichiarate", lista(p.lavorazioni.flatMap(l => [l.macchine, l.opere_provvisionali, l.impianti])), "lavorazioni.macchine/opere_provvisionali/impianti");
  add("cantiere_prodotti", "Prodotti e sostanze dichiarati", lista(p.lavorazioni.map(l => l.sostanze)), "lavorazioni.sostanze");
  add("cantiere_rischi_misure", "Rischi e misure da verificare", p.lavorazioni.map(l => {
    const v = valutazioneAttiva(l);
    return [l.titolo, ...(v ? v.righe.map(r => [r.rischio, r.misure, r.dpi].filter(Boolean).join(" — ")) : [l.rischi, l.misure, l.dpi])].filter(Boolean).join("\n");
  }).join("\n\n"), "lavorazioni.valutazione");
  add("cantiere_dpi", "DPI previsti", lista(p.lavorazioni.map(l => l.dpi)), "lavorazioni.dpi");
  add("sicurezza_procedure_psc", "Procedure PSC dichiarate", p.procedure_psc.voci.map(v => [v.procedura, v.indicazioni].filter(Boolean).join(" — ")).join("\n"), "procedure_psc.voci");
  add("sicurezza_psc_riferimento", "Originale PSC di riferimento", p.procedure_psc.documento ? [p.procedure_psc.documento.titolo, p.procedure_psc.documento.revisione, p.procedure_psc.documento.sha256].join(" — ") : "", "procedure_psc.documento");
  add("documento_allegati", "Elenco degli allegati", p.allegati.map(a => a.nome).join("\n"), "allegati.nome");
  add("documento_revisione", "Revisione della bozza", dati.revisione, "revisione");
  add("documento_stato", "Stato della copia", "BOZZA DA VERIFICARE — NON APPROVATA NÉ FIRMATA", "stato fisso della copia di lavoro");
  return righe.map(([id, etichetta, valore, fonte]) => ({ id, etichetta, valore, fonte, stato: valore ? "disponibile" : "mancante" }));
}
