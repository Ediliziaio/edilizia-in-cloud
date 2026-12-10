/**
 * Il «Riepilogo per registri IVA»: i tipi e le due domande che la tabella fa
 * ai numeri (30/11/2026).
 *
 * I numeri arrivano da `iva_riepilogo_registri` come stringhe decimali — è
 * così che PostgREST serializza i `numeric`, per non perdere centesimi in un
 * double. Si convertono qui, in un posto solo.
 */
export interface ValoriRegistroIva {
  imponibile: number;
  imposta: number;
  imposta_detraibile: number;
  imposta_indetraibile: number;
  imposta_differita: number;
  non_imponibile_esente: number;
  /**
   * Imposta in scissione dei pagamenti (art. 17-ter DPR 633/72, dal 2027 art. 65
   * del Testo unico IVA): la versa il committente. È un SOTTOINSIEME di `imposta`,
   * come `imposta_differita`, non un addendo: non si somma ai totali, si legge
   * accanto. La fattura si annota per intero (DM 23 gennaio 2015 art. 2 c. 2), ma
   * questa quota non concorre alla liquidazione del periodo.
   */
  imposta_split_payment: number;
}
export interface RigaRegistroIva extends ValoriRegistroIva {
  codice: string;
  descrizione: string;
}
export interface RegistroIvaRiepilogo {
  chiave: "acquisti_1" | "vendite_1" | "vendite_2" | "vendite_3";
  nome: string;
  lato: "acquisti" | "vendite";
  ordine: number;
  righe: RigaRegistroIva[];
  totale: ValoriRegistroIva;
}
/**
 * I contatori che il riepilogo produce, gli stessi del motore: quante fatture
 * in reverse charge aspettano l'aliquota, e quali. Un periodo con una di
 * queste righe non si dichiara calcolabile (P0-1 dell'audit del 30/11/2026):
 * l'imposta non si presume, e il numero che manca si dice.
 */
export interface DocumentiRegistriIva {
  /** I documenti del periodo, e quelli che non hanno il riepilogo per aliquota. */
  acquisti: number;
  vendite: number;
  acquisti_senza_riepilogo: number;
  vendite_senza_riepilogo: number;
  /**
   * Senza riepilogo e senza nemmeno i totali: entrano per 0,00. Un periodo in
   * cui gli importi mancano non è un periodo a zero (P0-2 dell'audit).
   */
  documenti_senza_importi: number;
  reverse_charge: number;
  reverse_charge_aliquota_ignota: number;
  reverse_charge_da_chiedere: { id?: string; numero?: string; data?: string; imponibile?: number }[];
}

export interface RiepilogoRegistriIva {
  calcolabile: boolean;
  motivo?: string;
  documenti?: DocumentiRegistriIva;
  etichetta?: string;
  anno?: number;
  periodo?: number;
  dal?: string;
  al?: string;
  registri?: RegistroIvaRiepilogo[];
  totali_lato?: Partial<Record<"acquisti" | "vendite", ValoriRegistroIva>>;
  avvisi?: string[];
}

export const CAMPI_REGISTRO_IVA = [
  "imponibile",
  "imposta",
  "imposta_detraibile",
  "imposta_indetraibile",
  "imposta_differita",
  "non_imponibile_esente",
  "imposta_split_payment",
] as const;

const numero = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number.parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : 0;
};

const valori = (v: Partial<Record<string, unknown>> | undefined): ValoriRegistroIva =>
  Object.fromEntries(CAMPI_REGISTRO_IVA.map((c) => [c, numero(v?.[c])])) as unknown as ValoriRegistroIva;

/** Normalizza la risposta della RPC: numeri veri, elenchi mai `undefined`. */
export function leggiRiepilogoRegistri(dati: unknown): RiepilogoRegistriIva {
  const d = (dati ?? {}) as Record<string, unknown>;
  const registri = Array.isArray(d.registri) ? (d.registri as Record<string, unknown>[]) : [];
  const lati = (d.totali_lato ?? {}) as Record<string, Record<string, unknown>>;
  const doc = (d.documenti ?? {}) as Record<string, unknown>;
  return {
    calcolabile: d.calcolabile === true,
    motivo: typeof d.motivo === "string" ? d.motivo : undefined,
    documenti: {
      acquisti: numero(doc.acquisti),
      vendite: numero(doc.vendite),
      acquisti_senza_riepilogo: numero(doc.acquisti_senza_riepilogo),
      vendite_senza_riepilogo: numero(doc.vendite_senza_riepilogo),
      documenti_senza_importi: numero(doc.documenti_senza_importi),
      reverse_charge: numero(doc.reverse_charge),
      reverse_charge_aliquota_ignota: numero(doc.reverse_charge_aliquota_ignota),
      reverse_charge_da_chiedere: Array.isArray(doc.reverse_charge_da_chiedere)
        ? (doc.reverse_charge_da_chiedere as Record<string, unknown>[]).map((x) => ({
            id: typeof x.id === "string" ? x.id : undefined,
            numero: x.numero == null ? undefined : String(x.numero),
            data: x.data == null ? undefined : String(x.data),
            imponibile: numero(x.imponibile),
          }))
        : [],
    },
    etichetta: typeof d.etichetta === "string" ? d.etichetta : undefined,
    anno: typeof d.anno === "number" ? d.anno : undefined,
    periodo: typeof d.periodo === "number" ? d.periodo : undefined,
    dal: typeof d.dal === "string" ? d.dal : undefined,
    al: typeof d.al === "string" ? d.al : undefined,
    avvisi: Array.isArray(d.avvisi) ? d.avvisi.map(String) : undefined,
    registri: registri.map((r) => ({
      chiave: String(r.chiave) as RegistroIvaRiepilogo["chiave"],
      nome: String(r.nome ?? ""),
      lato: r.lato === "acquisti" ? "acquisti" : "vendite",
      ordine: numero(r.ordine),
      righe: (Array.isArray(r.righe) ? (r.righe as Record<string, unknown>[]) : []).map((x) => ({
        codice: String(x.codice ?? ""),
        descrizione: String(x.descrizione ?? ""),
        ...valori(x),
      })),
      totale: valori(r.totale as Record<string, unknown>),
    })),
    totali_lato: {
      ...(lati.acquisti ? { acquisti: valori(lati.acquisti) } : {}),
      ...(lati.vendite ? { vendite: valori(lati.vendite) } : {}),
    },
  };
}

/** Una riga senza movimenti: lo studio la stampa, e si tiene più in basso. */
export const rigaVuota = (r: RigaRegistroIva): boolean =>
  CAMPI_REGISTRO_IVA.every((c) => r[c] === 0);

/**
 * L'imposta dovuta nel periodo, dal lato del registro vendite: il totale annotato
 * meno la quota in scissione dei pagamenti, che la versa il committente. È questa,
 * e non il totale, che deve coincidere col VP4 della liquidazione: la differenza
 * legittima fra i due numeri è esattamente l'imposta in split payment.
 */
export const impostaDovutaDelRegistro = (v: ValoriRegistroIva): number =>
  Math.round((v.imposta - v.imposta_split_payment) * 100) / 100;

/**
 * Il doppio passaggio visto dal lato del controllo: ogni riga di un registro
 * vendite proiettato deve avere la gemella in acquisti, con gli stessi numeri.
 * Se non ce l'ha, il riepilogo sta mentendo su qualcosa.
 */
export function scartiDelDoppioPassaggio(registri: readonly RegistroIvaRiepilogo[]): string[] {
  const acquisti = registri.find((r) => r.chiave === "acquisti_1");
  if (!acquisti) return [];
  const fuori: string[] = [];
  for (const reg of registri) {
    if (reg.chiave !== "vendite_2" && reg.chiave !== "vendite_3") continue;
    for (const riga of reg.righe) {
      if (rigaVuota(riga)) continue;
      const gemella = acquisti.righe.find((x) => x.codice === riga.codice);
      if (!gemella) {
        fuori.push(`${riga.codice}: in ${reg.nome} ma non nel registro acquisti`);
      } else if (gemella.imponibile !== riga.imponibile || gemella.imposta !== riga.imposta) {
        fuori.push(`${riga.codice}: ${reg.nome} e acquisti non coincidono`);
      }
    }
  }
  return fuori;
}
