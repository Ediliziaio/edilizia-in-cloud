import { type clienteUtente } from "./aziendaTools.ts";
import { sha256Hex, ToolError } from "./lib.ts";
import { canonicalJson } from "./protocol.ts";

type ClientRevisione = ReturnType<typeof clienteUtente>;
type ModelloRevisione = { id: string; modulo: string; chiave: string };

export async function leggiProgetto(
  db: ClientRevisione,
  cid: string,
  pref: string,
  id: string,
  i: ModelloRevisione,
) {
  const fv = pref === "fv";
  const query = db.from(pref + "_progetti").select("*").eq("company_id", cid)
    .eq("id", id);
  const { data: p, error } =
    await (fv ? query.eq("annullato", false) : query.is("deleted_at", null))
      .maybeSingle();
  const s = p?.modello_snapshot;
  if (
    error || p?.company_id !== cid || p.id !== id || s?.version !== 1 ||
    s.companyId !== cid || s.modelId !== i.id ||
    (!fv && s.modulo !== i.modulo) || s.template?.company_id !== cid ||
    s.template.pdf_blocchi?.modulo_intervento !== i.id ||
    !Number.isFinite(Date.parse(s.capturedAt))
  ) {
    throw new ToolError(
      "Progetto o modello salvato non disponibile. Controlla la chiave e la bozza.",
    );
  }
  return p;
}

const vociVendita = [
  [
    "serramenti",
    "sr_serramenti_progetto",
    "id,tipologia_label,larghezza_mm,altezza_mm,quantita,prezzo_unitario,prezzo_totale,family_id",
  ],
  [
    "accessori",
    "sr_accessori_progetto",
    "id,descrizione,quantita,prezzo_unitario,prezzo_totale,family_id",
  ],
  [
    "servizi",
    "sr_servizi_progetto",
    "id,descrizione,quantita,unita,prezzo_unitario_vendita,prezzo_totale_vendita",
  ],
];
const vociFv = [
  [
    "componenti",
    "fv_componenti_progetto",
    "id,articolo_id,descrizione,marca,modello,quantita,unita_misura,prezzo_unitario_vendita",
  ],
  ["servizi", "fv_servizi_progetto", "id,descrizione,quantita,prezzo_vendita"],
];
function campiVendita(row: Record<string, unknown>, fields: string) {
  return Object.fromEntries(
    fields.split(",").map((key) => [key, row[key] ?? null]),
  );
}
export async function revisionePreventivo(
  db: ClientRevisione,
  cid: string,
  pref: string,
  id: string,
  i: ModelloRevisione,
  offset = 0,
  verificato?: Awaited<ReturnType<typeof leggiProgetto>>,
) {
  const p = verificato ?? await leggiProgetto(db, cid, pref, id, i);
  const fv = pref === "fv", sr = pref === "sr";
  const gruppi = fv ? vociFv : sr ? vociVendita : [[
    "computo",
    pref + "_computo_voci",
    "id,capitolo_nome,descrizione,quantita,unita_misura,prezzo_unitario,sconto_pct,opzionale,importo,famiglia_id",
  ]];
  const righe =
    (await Promise.all(gruppi.map(async ([gruppo, table, fields]) => {
      const q = db.from(table).select(fields).eq("progetto_id", id);
      // Le tabelle figlie FV hanno solo progetto_id. Il padre è già verificato e le letture usano RLS.
      if (!fv) q.eq("company_id", cid);
      const { data, error } = await q.order(
        fv ? "ordinamento" : sr ? "position" : "ordine",
      ).order("id").limit(201);
      if (error || !data || data.length > 200) {
        throw new ToolError("Righe non verificabili o oltre 200 per gruppo.");
      }
      return data.map((row) => ({
        gruppo,
        ...campiVendita(row as unknown as Record<string, unknown>, fields),
      }));
    }))).flat();
  const importi = campiVendita(
    p,
    fv
      ? "iva_aliquota,prezzo_vendita_iva_inclusa,sconto_eur_applicato"
      : sr
      ? "iva_inclusa,iva_percentuale,sconto_importo,sconto_percentuale,totale_min,totale_max"
      : "iva_pct,sconto_pct,totale_imponibile,totale",
  );
  const testata = {
    chiave: i.chiave,
    progetto_id: id,
    numero: p.numero ?? p.code,
    stato: p.stato,
    aggiornato_il: p.updated_at,
    importi,
  };
  const revisione = await sha256Hex(
    canonicalJson({
      cid,
      testata,
      righe,
      modello: p.modello_snapshot.capturedAt,
    }),
  );
  return {
    ...testata,
    revisione,
    numero_righe: righe.length,
    righe: righe.slice(offset, offset + 25),
    prossimo_offset: offset + 25 < righe.length ? offset + 25 : null,
  };
}
