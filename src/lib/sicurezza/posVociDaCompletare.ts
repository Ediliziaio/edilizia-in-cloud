import type { SezionePos, VoceMancante } from "../../../supabase/functions/_shared/posModello";

export type TipoPassoPos = "dati" | "riesame";
export type GruppoVociPos = NonNullable<VoceMancante["gruppo"]>;
export type ElementoVociPos = { tipo: "voce"; voce: VoceMancante } |
  { tipo: "gruppo"; gruppo: GruppoVociPos; voci: VoceMancante[] };

export const SEZIONI_VOCI_POS: Array<{ id: SezionePos; titolo: string }> = [
  { id: "opera", titolo: "Opera e cantiere" }, { id: "impresa", titolo: "Impresa" },
  { id: "figure", titolo: "Figure della sicurezza" }, { id: "emergenze", titolo: "Emergenze" },
  { id: "lavoratori", titolo: "Lavoratori" }, { id: "formazione", titolo: "Formazione" },
  { id: "rumore", titolo: "Rumore" }, { id: "lavorazioni", titolo: "Lavorazioni" },
  { id: "psc", titolo: "Procedure PSC" }, { id: "allegati", titolo: "Allegati" },
];
const CAMPI_DATI = new Set([
  "comm-nome", "comm-ind", "cant-via", "cant-loc", "data-inizio", "data-fine", "turni",
  "rag-soc", "datore", "sede_legale-ind", "sede_legale-tel", "sub-a", "rspp-nome", "medico-nome", "rls-nome",
]);
const DATI_SENZA_CAMPO = new Set([
  "Nominativo del direttore tecnico di cantiere", "Nominativo del capocantiere",
  "Numero e qualifica dei lavoratori in cantiere",
]);
/** Presentation only. Unknown items remain in review; this never changes the
 * validator, severity, applicability or whether approval is possible. */
export function tipoPassoPos(voce: VoceMancante): TipoPassoPos {
  if (voce.gruppo || voce.lavorazione_id) return "riesame";
  if (voce.campo && CAMPI_DATI.has(voce.campo) && ["opera", "impresa", "figure"].includes(voce.sezione)) return "dati";
  return !voce.campo && DATI_SENZA_CAMPO.has(voce.testo) ? "dati" : "riesame";
}

/** Existing product grouping is kept: no item is deduplicated or removed. */
export function raggruppaVoci(voci: VoceMancante[]): ElementoVociPos[] {
  const perGruppo = new Map<GruppoVociPos, VoceMancante[]>();
  const gruppoProdotti = (voce: VoceMancante) => voce.gruppo === "prodotti-riesame" || voce.gruppo === "prodotti-identifica" ? voce.gruppo : undefined;
  for (const voce of voci) {
    const gruppo = gruppoProdotti(voce);
    if (gruppo) perGruppo.set(gruppo, [...(perGruppo.get(gruppo) ?? []), voce]);
  }
  const fatti = new Set<GruppoVociPos>();
  const elementi: ElementoVociPos[] = [];
  for (const voce of voci) {
    const gruppo = gruppoProdotti(voce);
    if (!gruppo || (perGruppo.get(gruppo)?.length ?? 0) < 2) { elementi.push({ tipo: "voce", voce }); continue; }
    if (fatti.has(gruppo)) continue;
    fatti.add(gruppo);
    elementi.push({ tipo: "gruppo", gruppo, voci: perGruppo.get(gruppo)! });
  }
  return elementi;
}

export interface SezioneVociPos {
  sezione: SezionePos;
  titolo: string;
  voci: VoceMancante[];
  elementi: ElementoVociPos[];
}
function blocchiVociPos(voci: VoceMancante[]) {
  const note = new Set<string>(SEZIONI_VOCI_POS.map(s => s.id));
  // A newer server may name a section this client does not yet know. Keep
  // those checks visible under review rather than silently dropping them.
  const aggiuntive = [...new Set(voci.map(v => v.sezione))].filter(id => !note.has(id))
    .map(id => ({ id, titolo: "Altre verifiche" }));
  const sezioni = [...SEZIONI_VOCI_POS, ...aggiuntive];
  const organizza = (tipo: TipoPassoPos): SezioneVociPos[] => sezioni.flatMap(sezione => {
    const contenuto = voci.filter(voce => voce.sezione === sezione.id && tipoPassoPos(voce) === tipo);
    return contenuto.length ? [{ sezione: sezione.id, titolo: sezione.titolo, voci: contenuto, elementi: raggruppaVoci(contenuto) }] : [];
  });
  return { dati: organizza("dati"), riesame: organizza("riesame") };
}

/** The editor guide and its checklist share exactly the same priority order.
 * PSC applicability remains first; every other input item appears once. */
export function ordinaPassiPos(voci: VoceMancante[]): VoceMancante[] {
  const blocchi = blocchiVociPos(voci);
  return [
    ...voci.filter(voce => voce.campo === "pos-impostazioni-psc"),
    ...[...blocchi.dati, ...blocchi.riesame].flatMap(s => s.elementi.flatMap(e => e.tipo === "voce" ? [e.voce] : e.voci)).filter(voce => voce.campo !== "pos-impostazioni-psc"),
  ];
}

export function organizzaVociPos(voci: VoceMancante[]) {
  const blocchi = blocchiVociPos(voci);
  return { ...blocchi, prossimo: ordinaPassiPos(voci)[0] ?? null };
}
