/**
 * Il modello di sopralluogo «bagno» di serie, portato al livello della checklist di rilievo tecnico.
 *
 * Tre promesse: il modello si può disegnare (controllo di forma), niente di quello che c'era prima è
 * sparito (i rilievi salvati e chi legge quelle chiavi continuano a funzionare), e ognuna delle 89 voci
 * della checklist ha un campo o una foto. La migrazione porta lo stesso schema della fixture.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import modello from "@/test/fixtures/modelloSopralluogoBagno.json";
import { campiPiatti, controllaModello } from "@/lib/surveys/controllaModello";
import { schemaPerTipo } from "@/lib/surveys/sezioniPerTipo";
import type { FieldDefinition, PhotoChecklistItem, TemplateSchema } from "@/types/surveys";

const schema = modello as unknown as TemplateSchema;
const leggi = (file: string) => readFileSync(resolve(process.cwd(), "supabase/migrations", file), "utf8");

/** Lo schema di serie com'era: la riga del seed, con le due sezioni «solo tecnico» segnate dopo. */
const precedente = JSON.parse(
  leggi("20260510131000_surveys_seed_templates.sql").split("\n")
    .find((r) => r.includes('"area_definition":{"label":"Bagno"'))!
    .replace(/^\s*\$schema\$/, "").replace(/\$schema\$.*$/, ""),
) as TemplateSchema;

/** Ogni cosa che un modello contiene, come percorso: è l'unità con cui si confrontano due modelli. */
function percorsi(s: TemplateSchema): Map<string, FieldDefinition | PhotoChecklistItem> {
  const out = new Map<string, FieldDefinition | PhotoChecklistItem>();
  for (const sez of s.header_schema) for (const f of campiPiatti(sez.fields)) out.set(`testata:${sez.key}.${f.key}`, f);
  for (const f of campiPiatti(s.area_definition.fields)) out.set(`area:${f.key}`, f);
  for (const p of s.area_definition.required_photos ?? []) out.set(`area:foto.${p.key}`, p);
  for (const t of s.element_types) {
    for (const sez of t.sections) for (const f of campiPiatti(sez.fields)) out.set(`${t.key}:${sez.key}.${f.key}`, f);
    for (const p of t.required_photos) out.set(`${t.key}:foto.${p.key}`, p);
  }
  for (const p of s.general_required_photos) out.set(`generale:foto.${p.key}`, p);
  return out;
}
const nuovo = percorsi(schema);

/**
 * La checklist di rilievo tecnico, voce per voce, e dove sta nel modello. Un percorso con «=valore»
 * chiede anche che il campo abbia quella scelta (per gli elenchi di punti su parete: il tipo di punto).
 */
const CHECKLIST: Record<string, string[]> = {
  // 1. Informazioni generali
  "1.1 Tipologia abitazione": ["testata:immobile.tipo_immobile"],
  "1.2 Piano": ["testata:immobile.piano"],
  "1.3 Ascensore": ["testata:immobile.ascensore"],
  "1.4 Altri bagni presenti": ["testata:immobile.altri_bagni"],
  "1.5 Amministratore condominiale sì/no": ["testata:immobile.condominio", "testata:immobile.amministratore"],
  "1.6 Amministratore: nome": ["testata:immobile.amministratore_nome"],
  "1.7 Amministratore: telefono": ["testata:immobile.amministratore_telefono"],
  "1.8 Amministratore: e-mail": ["testata:immobile.amministratore_email"],
  // 2. Rilievo dimensionale
  "2.1 Misure perimetrali": ["rilievo_locale:pareti.parete_a_lunghezza", "rilievo_locale:pareti.parete_b_lunghezza", "rilievo_locale:pareti.parete_c_lunghezza", "rilievo_locale:pareti.parete_d_lunghezza", "rilievo_locale:pareti.altre_pareti"],
  "2.2 Diagonali e pareti fuori squadra": ["rilievo_locale:pareti.diagonale_1", "rilievo_locale:pareti.diagonale_2", "rilievo_locale:pareti.fuori_squadra", "rilievo_locale:pareti.pareti_fuori_squadra"],
  "2.3 Altezza locale": ["rilievo_locale:altezze.altezza_locale", "area:altezza_soffitto"],
  "2.4 Altezza soffitto e controsoffitto": ["rilievo_locale:altezze.controsoffitto_presente", "rilievo_locale:altezze.altezza_controsoffitto", "rilievo_locale:altezze.altezza_soffitto_solaio"],
  "2.5 Nicchie, pilastri, rientranze": ["rilievo_locale:ingombri.ingombri_presenti=nicchia", "rilievo_locale:ingombri.ingombri_presenti=pilastro", "rilievo_locale:ingombri.ingombri_presenti=rientranza", "rilievo_locale:ingombri.ingombri_dettaglio"],
  "2.6 Spessore pareti": ["rilievo_locale:pareti.spessore_pareti"],
  "2.7 Dislivelli e gradini": ["rilievo_locale:altezze.dislivelli", "rilievo_locale:altezze.dislivello_altezza"],
  "2.8 Porta: misure, stipiti, senso di apertura": ["rilievo_locale:porta.porta_larghezza", "rilievo_locale:porta.porta_altezza", "rilievo_locale:porta.porta_stipiti", "rilievo_locale:porta.porta_verso", "rilievo_locale:porta.porta_cerniere"],
  "2.9 Finestra: misure, senso di apertura": ["rilievo_locale:finestra.fin_larghezza", "rilievo_locale:finestra.fin_altezza", "rilievo_locale:finestra.fin_apertura", "area:finestra_larghezza"],
  "2.10 Altezza davanzale e maniglia finestra": ["rilievo_locale:finestra.fin_altezza_davanzale", "rilievo_locale:finestra.fin_altezza_maniglia"],
  "2.11 Ingombro cassonetto": ["rilievo_locale:finestra.fin_cassonetto", "rilievo_locale:finestra.fin_cassonetto_altezza", "rilievo_locale:finestra.fin_cassonetto_sporgenza"],
  // 3. Impianto idraulico
  "3.1 Chiusura acqua autonoma/condominiale": ["testata:impianti_casa.chiusura_acqua=autonoma", "testata:impianti_casa.chiusura_acqua=condominiale"],
  "3.2 Posizione e funzionamento saracinesche": ["impianti:idrico.saracinesche_posizione", "impianti:idrico.saracinesche_funzionano", "impianti:idrico.punti_idraulici=saracinesca"],
  "3.3 Necessità di sostituire le saracinesche": ["impianti:idrico.saracinesche_da_sostituire"],
  "3.4 Posizione attacchi calda/fredda": ["impianti:idrico.punti_idraulici=attacco_calda", "impianti:idrico.punti_idraulici=attacco_fredda"],
  "3.5 Posizione e altezza scarichi": ["impianti:idrico.punti_idraulici=scarico"],
  "3.6 Scarico WC parete/pavimento": ["wc:stato.scarico_posizione=parete", "wc:stato.scarico_posizione=pavimento", "impianti:idrico.punti_idraulici=scarico_wc"],
  "3.7 Posizione colonna di scarico": ["impianti:idrico.colonna_scarico", "impianti:idrico.punti_idraulici=colonna_scarico"],
  "3.8 Fattibilità spostamento sanitari": ["impianti:idrico.spostamento_sanitari"],
  "3.9 Attacchi lavatrice": ["impianti:idrico.attacchi_lavatrice", "impianti:idrico.punti_idraulici=carico_lavatrice", "impianti:idrico.punti_idraulici=scarico_lavatrice"],
  "3.10 Perdite o infiltrazioni": ["impianti:idrico.perdite_infiltrazioni", "impianti:idrico.perdite_dettaglio"],
  // 4. Riscaldamento e acqua calda
  "4.1 Riscaldamento autonomo/condominiale": ["testata:impianti_casa.riscaldamento_impianto=autonomo", "testata:impianti_casa.riscaldamento_impianto=condominiale"],
  "4.2 Acqua calda autonoma/condominiale": ["testata:impianti_casa.acqua_calda=autonoma", "testata:impianti_casa.acqua_calda=condominiale"],
  "4.3 Caldaia: presenza, posizione": ["testata:impianti_casa.caldaia_presente", "testata:impianti_casa.caldaia_posizione"],
  "4.4 Scaldabagno: presenza, posizione": ["testata:impianti_casa.scaldabagno_presente", "testata:impianti_casa.scaldabagno_posizione"],
  "4.5 Svuotamento impianto autonomo/condominiale": ["testata:impianti_casa.svuotamento_impianto=autonomo", "testata:impianti_casa.svuotamento_impianto=condominiale"],
  "4.6 Calorifero: posizione, dimensioni, interasse attacchi": ["riscaldamento:calorifero.calorifero_parete", "riscaldamento:calorifero.calorifero_larghezza", "riscaldamento:calorifero.calorifero_altezza", "riscaldamento:calorifero.calorifero_interasse"],
  "4.7 Termoarredo elettrico/idraulico/misto": ["riscaldamento:tipo.scaldasalviette_alimentazione=elettrico", "riscaldamento:tipo.scaldasalviette_alimentazione=idraulico", "riscaldamento:tipo.scaldasalviette_alimentazione=misto"],
  "4.8 Riscaldamento a pavimento": ["riscaldamento:tipo.pavimento_radiante"],
  // 5. Impianto elettrico
  "5.1 Prese e interruttori: posizione e altezza": ["impianti:elettrico.punti_elettrici=presa", "impianti:elettrico.punti_elettrici=interruttore", "impianti:elettrico.prese_n", "impianti:elettrico.interruttori_n"],
  "5.2 Punti luce": ["impianti:elettrico.punti_luce_n", "impianti:elettrico.punti_elettrici=punto_luce"],
  "5.3 Alimentazione specchio": ["impianti:elettrico.alimentazione_specchio", "impianti:elettrico.punti_elettrici=alimentazione_specchio"],
  "5.4 Lavatrice e asciugatrice": ["impianti:elettrico.lavatrice_in_bagno", "impianti:elettrico.asciugatrice_in_bagno"],
  "5.5 Aspiratore": ["impianti:elettrico.aspiratore"],
  "5.6 Scatola di derivazione": ["impianti:elettrico.scatola_derivazione"],
  "5.7 Nuovi punti da predisporre": ["impianti:elettrico.nuovi_punti"],
  // 6. Opere murarie e rivestimenti
  "6.1 Tipologia: tradizionale o a sovrapposizione": ["testata:intervento.tipologia_ristrutturazione=tradizionale", "testata:intervento.tipologia_ristrutturazione=cover"],
  "6.2 Pavimento esistente": ["rivestimenti:pavimento.pavimento_tipo_attuale"],
  "6.3 Altezza rivestimento esistente": ["opere_murarie:stato.rivestimento_altezza_attuale"],
  "6.4 Condizioni": ["opere_murarie:stato.condizioni"],
  "6.5 Muffa, umidità, crepe": ["opere_murarie:stato.problemi=muffa", "opere_murarie:stato.problemi=umidita", "opere_murarie:stato.problemi=crepe"],
  "6.6 Muri portanti": ["opere_murarie:stato.muri_portanti"],
  "6.7 Cavedi tecnici": ["opere_murarie:stato.cavedi_tecnici"],
  "6.8 Demolizioni": ["opere_murarie:lavori.demolizioni", "testata:intervento.demolizione_richiesta"],
  "6.9 Nuove pareti": ["opere_murarie:lavori.nuove_pareti"],
  "6.10 Nicchie": ["opere_murarie:lavori.nicchie_nuove"],
  "6.11 Controsoffitto": ["opere_murarie:lavori.controsoffitto_nuovo"],
  "6.12 Sostituzione porta": ["opere_murarie:lavori.sostituzione_porta"],
  "6.13 Sostituzione serramenti": ["opere_murarie:lavori.sostituzione_serramenti", "area:finestra_da_sostituire"],
  "6.14 Tinteggiatura": ["opere_murarie:lavori.tinteggiatura"],
  "6.15 Elementi da mantenere o recuperare": ["opere_murarie:lavori.elementi_da_mantenere"],
  // 7. Logistica del cantiere
  "7.1 Parcheggio": ["testata:logistica.parcheggio"],
  "7.2 Carico/scarico": ["testata:logistica.carico_scarico"],
  "7.3 Dimensioni ascensore": ["testata:logistica.ascensore_larghezza", "testata:logistica.ascensore_profondita", "testata:logistica.ascensore_porta"],
  "7.4 Vano scala": ["testata:logistica.vano_scala", "testata:logistica.vano_scala_larghezza"],
  "7.5 Trasporto materiali e macerie": ["testata:logistica.trasporto_materiali"],
  "7.6 Deposito materiali": ["testata:logistica.deposito_materiali"],
  "7.7 Protezione parti comuni": ["testata:logistica.protezione_parti_comuni"],
  "7.8 Limitazioni orarie": ["testata:logistica.limitazioni_orarie", "testata:logistica.limitazioni_orarie_dettaglio"],
  "7.9 Modalità di accesso": ["testata:logistica.modalita_accesso"],
  // 8. Verifica progetto
  "8.1 Corrispondenza progetto commerciale/rilievo": ["testata:verifica_progetto.progetto_corrisponde"],
  "8.2 Compatibilità dimensionale prodotti": ["testata:verifica_progetto.prodotti_compatibili"],
  "8.3 Ingombri e aperture": ["testata:verifica_progetto.ingombri_aperture_ok"],
  "8.4 Modifiche al progetto": ["testata:verifica_progetto.modifiche_progetto"],
  "8.5 Integrazioni al preventivo": ["testata:verifica_progetto.integrazioni_preventivo"],
  "8.6 Prodotti su misura": ["testata:verifica_progetto.prodotti_su_misura"],
  "8.7 Secondo rilievo": ["testata:verifica_progetto.secondo_rilievo"],
  "8.8 Pratica edilizia": ["testata:verifica_progetto.pratica_edilizia"],
  "8.9 Lavorazioni a carico del cliente": ["testata:verifica_progetto.lavorazioni_cliente"],
  "8.10 Criticità tecniche": ["testata:verifica_progetto.criticita_tecniche"],
  // 9. Documentazione fotografica
  "9.1 Planimetria quotata": ["area:foto.planimetria_quotata"],
  "9.2 Panoramiche": ["area:foto.panoramica_4_angoli"],
  "9.3 Tutte le pareti": ["area:foto.pareti_attuali", "rivestimenti:foto.rivestimenti_4_angoli"],
  "9.4 Impianti": ["impianti:foto.tubazioni_visibili", "impianti:foto.attacchi_scarichi", "impianti:foto.prese_interruttori", "impianti:foto.quadro_elettrico_zona"],
  "9.5 Saracinesche": ["impianti:foto.saracinesche"],
  "9.6 Caldaia": ["generale:foto.caldaia_scaldabagno"],
  "9.7 Calorifero e attacchi": ["riscaldamento:foto.radiatore_attuale", "riscaldamento:foto.attacchi_calorifero"],
  "9.8 Porte e finestre": ["generale:foto.porta_ingresso_bagno", "area:foto.finestra_bagno", "rilievo_locale:foto.porta_stipiti", "rilievo_locale:foto.finestra_cassonetto"],
  "9.9 Accessi al cantiere": ["generale:foto.accessi_cantiere"],
  "9.10 Criticità": ["generale:foto.criticita", "opere_murarie:foto.muffa_umidita_crepe"],
  "9.11 Note del tecnico": ["testata:verifica_progetto.note_tecnico"],
};

describe("modello di sopralluogo bagno: rilievo tecnico", () => {
  it("si può disegnare: nessun difetto di forma, né nel modello nuovo né in quello di prima", () => {
    expect(controllaModello(schema)).toEqual([]);
    expect(controllaModello(precedente)).toEqual([]);
  });

  it("il controllo di forma vede i difetti veri", () => {
    const rotto = structuredClone(schema);
    rotto.header_schema[0].fields.push(
      { key: "tipo_intervento", label: "Doppio", type: "text" },
      { key: "orfano", label: "Orfano", type: "text", show_if: { field: "non_esiste", operator: "truthy" } },
      { key: "scelta", label: "Scelta", type: "select", options: [{ value: "a", label: "A" }] },
      { key: "misura", label: "Misura", type: "dimension" },
      { key: "dopo", label: "Dopo", type: "text", show_if: { field: "tempistica", operator: "eq", value: "mai" } },
    );
    const difetti = controllaModello(rotto).join("\n");
    expect(difetti).toContain("tipo_intervento: chiave doppia");
    expect(difetti).toContain("punta a «non_esiste»");
    expect(difetti).toContain("scelta: servono almeno due scelte");
    expect(difetti).toContain("misura: misura senza unità");
    expect(difetti).toContain("«tempistica» non ha la scelta «mai»");
  });

  it("non toglie e non rinomina niente del modello di prima", () => {
    const prima = percorsi(precedente);
    expect(prima.size).toBeGreaterThan(80);
    const sparite = [...prima.keys()].filter((p) => !nuovo.has(p));
    expect(sparite).toEqual([]);
    // Stesso tipo di campo e nessuna scelta tolta: un valore già salvato si legge come prima.
    for (const [p, vecchio] of prima) {
      const ora = nuovo.get(p)!;
      if (!("type" in vecchio) || !("type" in ora)) continue;
      expect(ora.type, p).toBe(vecchio.type);
      const scelte = new Set((ora.options ?? []).map((o) => o.value));
      for (const o of vecchio.options ?? []) expect(scelte.has(o.value), `${p}=${o.value}`).toBe(true);
    }
    expect(precedente.element_types.map((t) => t.key).every((k) => schema.element_types.some((t) => t.key === k))).toBe(true);
    expect(schema.output_mapping).toEqual(precedente.output_mapping);
  });

  it("ognuna delle 89 voci della checklist ha un campo o una foto", () => {
    expect(Object.keys(CHECKLIST)).toHaveLength(89);
    const scoperte: string[] = [];
    for (const [voce, dove] of Object.entries(CHECKLIST)) {
      expect(dove.length, voce).toBeGreaterThan(0);
      for (const d of dove) {
        const [percorso, scelta] = d.split("=");
        const trovato = nuovo.get(percorso);
        if (!trovato) scoperte.push(`${voce} → ${percorso}`);
        else if (scelta && !("options" in trovato && trovato.options?.some((o) => o.value === scelta)))
          scoperte.push(`${voce} → ${percorso} senza la scelta ${scelta}`);
      }
    }
    expect(scoperte).toEqual([]);
  });

  it("il commerciale resta veloce: niente rilievo del locale, impianti, logistica e verifica", () => {
    const c = schemaPerTipo(schema, "commerciale");
    expect(c.header_schema.map((s) => s.key)).toEqual(["intervento", "immobile", "fiscale"]);
    expect(c.element_types.map((t) => t.key)).not.toContain("rilievo_locale");
    expect(c.element_types.find((t) => t.key === "riscaldamento")!.sections.map((s) => s.key)).toEqual(["tipo"]);
    expect(c.element_types.find((t) => t.key === "impianti")!.sections).toEqual([]);
    expect(c.element_types.find((t) => t.key === "opere_murarie")!.sections.map((s) => s.key)).toEqual(["stato", "lavori"]);
    expect(c.general_required_photos.map((p) => p.key)).toEqual(["porta_ingresso_bagno", "criticita"]);
    // Il tecnico vede tutto, nell'ordine in cui lavora: prima le misure del locale.
    expect(schemaPerTipo(schema, "tecnico").element_types[0].key).toBe("rilievo_locale");
  });

  it("compilazione da telefono: le sezioni del tecnico in testata partono chiuse, una nota per sezione, cm ovunque", () => {
    for (const k of ["impianti_casa", "logistica", "verifica_progetto"]) {
      const sez = schema.header_schema.find((s) => s.key === k)!;
      expect(sez.solo_tecnico, k).toBe(true);
      expect(sez.default_open, k).toBe(false);
      expect(sez.fields.some((f) => f.type === "textarea"), `${k}: nota`).toBe(true);
    }
    const nuoviCampi = [...nuovo].filter(([p]) => !percorsi(precedente).has(p)).map(([, f]) => f).filter((f): f is FieldDefinition => "type" in f);
    expect(nuoviCampi.length).toBeGreaterThan(120);
    // Lunghezze sempre in centimetri, e affiancate a due a due sul telefono.
    for (const f of nuoviCampi.filter((x) => x.type === "dimension")) {
      expect(f.unit, f.key).toBe("cm");
      expect(f.mobile_width, f.key).toBe(6);
    }
    // Niente «Sì/No con sotto-campi» tra i campi nuovi: nel PDF il valore uscirebbe come elenco di chiavi.
    expect(nuoviCampi.filter((f) => f.type === "compound_boolean")).toEqual([]);
    // Pochi obbligatori: solo le misure senza le quali il rilievo non serve.
    expect(nuoviCampi.filter((f) => f.required).map((f) => f.key)).toEqual(["parete_a_lunghezza", "parete_b_lunghezza", "altezza_locale"]);
  });

  it("la migrazione porta lo stesso schema della fixture e tocca solo la riga di serie", () => {
    const sql = leggi("20291220173100_modello_sopralluogo_bagno_rilievo_tecnico.sql");
    const [, json] = sql.match(/\$modello\$(.*)\$modello\$::jsonb/s)!;
    expect(JSON.parse(json)).toEqual(schema);
    expect(sql).toMatch(/where is_system\s+and company_id is null\s+and category = 'bagno'/);
    // Rilanciarla non riscrive: si ferma se il «Rilievo del locale» c'è già.
    expect(sql).toContain(`and not schema->'element_types' @> '[{"key":"rilievo_locale"}]'`);
    expect(sql).toContain("set local lock_timeout = '3s'");
    expect(sql.match(/\bupdate\b/gi)).toHaveLength(1);
    expect(sql).not.toMatch(/\b(delete|drop|truncate|insert)\b/i);
  });
});
