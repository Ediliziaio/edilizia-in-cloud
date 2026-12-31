import { leggiCodiciRicezione, type CodiciRicezione } from "./codiciFornitore";
/**
 * Conferma della consegna di più bolle insieme (07/12/2026, docs/piano-magazzino-bolla-fattura.md,
 * lotto L1). Dall'elenco «Da confermare»: si scelgono le bolle, si vede che cosa succederà riga per
 * riga (la stessa proposta della schermata «Conferma consegne», `propostaConferma`), e solo dopo
 * il clic si conferma. Una bolla alla volta, ognuna con la sua `ddt_conferma_consegna`: se una non
 * passa, le altre restano confermate e si dice quale e perché.
 *
 * Entra solo quello che non richiede una decisione:
 * - la bolla sa dove va la merce (commessa per il cantiere, magazzino per il magazzino);
 * - la bolla non è legata a un ordine d'acquisto (lì le righe vanno abbinate all'ordine);
 * - la riga ha quantità aperta e unità di misura;
 * - la proposta è sicura: articolo già legato o trovato con la stessa unità, articolo nuovo, servizio.
 * Il resto resta da confermare nella pagina della bolla.
 */
import { documentiDb } from "@/lib/ddt/documentiPersistenti";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import { propostaConferma, type ArticoloProponibile, type RigaDaProporre } from "@/lib/ddt/propostaConferma";

type Db = Pick<typeof documentiDb, "from" | "rpc">;

export interface BollaDaConfermare {
  id: string;
  company_id: string;
  supplier_id?: string | null;
  numero_ddt: string | null;
  destinazione: "cantiere" | "magazzino" | string | null;
  order_id: string | null;
  warehouse_id: string | null;
  purchase_order_id: string | null;
}

export interface RigaBolla extends RigaDaProporre {
  ddt_ricezione_id: string;
  movimento_id?: string | null;
  arrivo_registrato_il?: string | null;
}

export interface RigaInvio {
  riga_id: string;
  quantita: number;
  residuo_atteso: number;
  destinazione: "cantiere" | "magazzino";
  order_id: string | null;
  warehouse_id: string | null;
  tipo: "ingresso" | "servizio";
  crea_articolo: boolean;
  order_item_id: string | null;
  stock_item_id: string | null;
  conferma_unita: false;
  accetta_eccedenza: false;
  /** Se la merce risulta già entrata ci si ferma: «è un'altra consegna» si dichiara nella pagina della bolla. */
  arrivo_distinto: false;
}

export interface PianoBolla {
  bolla: BollaDaConfermare;
  invio: RigaInvio[];
  saltate: { riga_id: string; descrizione: string; motivo: string; ripeti?: boolean }[];
  /** La bolla intera non entra: perché. */
  ferma?: string;
  conteggi: { esistenti: number; nuovi: number; servizi: number };
}

const SALTO: Record<string, string> = {
  codice_da_verificare: "verifica il codice fornitore e il deposito",
  unita_diversa: "unità diversa dall'articolo trovato",
  unita_articolo: "l'articolo trovato non ha unità",
  nuovo_ripetuto: "uguale a un'altra riga nuova: entra al giro dopo",
  simile: "nome quasi uguale a un articolo esistente: scegli tu se è lui",
};

/** Che cosa si confermerebbe per una bolla. Non scrive niente. */
export function pianoBolla(p: {
  bolla: BollaDaConfermare;
  righe: ReadonlyArray<RigaBolla>;
  /** Quantità già confermata o collegata, per riga. */
  gia: ReadonlyMap<string, number>;
  articoliCommessa: ReadonlyArray<ArticoloProponibile>;
  codici?: CodiciRicezione;
  articoliStock: ReadonlyArray<ArticoloProponibile>;
  /** I magazzini dell'azienda: se è uno solo, è quello della bolla che non ne ha scelto uno. */
  magazzini?: ReadonlyArray<string>;
  /** Commesse nel cestino: il server rifiuterebbe la bolla («Scegli una commessa attiva»). */
  commesseNelCestino?: ReadonlySet<string>;
}): PianoBolla {
  const magazzinoUnico = p.magazzini?.length === 1 ? p.magazzini[0] : null;
  const bolla = p.bolla.destinazione === "magazzino" && !p.bolla.warehouse_id && magazzinoUnico
    ? { ...p.bolla, warehouse_id: magazzinoUnico }
    : p.bolla;
  const vuoto = { esistenti: 0, nuovi: 0, servizi: 0 };
  const dest = bolla.destinazione === "cantiere" ? "cantiere" : bolla.destinazione === "magazzino" ? "magazzino" : null;
  if (!dest) return { bolla, invio: [], saltate: [], ferma: "manca la destinazione", conteggi: vuoto };
  if (bolla.purchase_order_id) return { bolla, invio: [], saltate: [], ferma: "legata a un ordine d'acquisto: si conferma dalla bolla", conteggi: vuoto };
  if (dest === "cantiere" && !bolla.order_id) return { bolla, invio: [], saltate: [], ferma: "manca la commessa", conteggi: vuoto };
  if (dest === "cantiere" && p.commesseNelCestino?.has(bolla.order_id!)) {
    return { bolla, invio: [], saltate: [], ferma: "la commessa è nel cestino: ripristinala o scegline un'altra", conteggi: vuoto };
  }
  if (dest === "magazzino" && !bolla.warehouse_id) {
    const ferma = p.magazzini && p.magazzini.length === 0
      ? "l'azienda non ha un magazzino: crealo, o manda la bolla al cantiere"
      : "manca il magazzino: sceglilo sulla bolla";
    return { bolla, invio: [], saltate: [], ferma, conteggi: vuoto };
  }

  const saltate: PianoBolla["saltate"] = [];
  const aperte: (RigaBolla & { residuo: number })[] = [];
  for (const r of p.righe) {
    if (r.movimento_id) continue;
    const gia = p.gia.get(r.id) ?? 0;
    if (r.arrivo_registrato_il && gia === 0) continue;
    // Senza quantità: una riga che ha unità o codice è merce con la quantità mancante, e lo si dice
    // (il server la rifiuterebbe). Senza nemmeno quelli è una nota («materiale caricato da…», «.»):
    // sulle bolle vere sono 90 righe su 95, e mostrarle come saltate sarebbe solo rumore.
    if (!(Number(r.quantita) > 0)) {
      const merce = (r.unita_misura ?? "").trim() || (r.codice_articolo ?? "").trim();
      if (gia === 0 && merce) saltate.push({ riga_id: r.id, descrizione: r.descrizione, motivo: "manca la quantità" });
      continue;
    }
    const residuo = Math.round((Number(r.quantita ?? 0) - gia) * 1e6) / 1e6;
    if (!(residuo > 0)) continue;
    if (!(r.unita_misura ?? "").trim()) { saltate.push({ riga_id: r.id, descrizione: r.descrizione, motivo: "manca l'unità di misura" }); continue; }
    if (r.purchase_order_item_id) { saltate.push({ riga_id: r.id, descrizione: r.descrizione, motivo: "abbinata a un ordine" }); continue; }
    aperte.push({ ...r, residuo });
  }
  const luogo = dest === "cantiere" ? bolla.order_id : bolla.warehouse_id;
  const proposte = propostaConferma({
    righe: aperte,
    codici: p.codici,
    destinazione: () => dest,
    luogo: () => luogo,
    articoliCommessa: p.articoliCommessa,
    articoliStock: p.articoliStock,
  });
  const invio: RigaInvio[] = [];
  const conteggi = { ...vuoto };
  for (const r of aperte) {
    const x = proposte[r.id];
    const gia = dest === "cantiere" ? r.order_item_id : r.stock_item_id;
    let articolo: string | null = null;
    let nuovo = false;
    let servizio = false;
    if (gia) { articolo = gia; conteggi.esistenti++; }
    else if (x?.tipo === "servizio") { servizio = true; conteggi.servizi++; }
    else if (x?.articolo === "__nuovo__") { nuovo = true; conteggi.nuovi++; }
    else if (x?.articolo) { articolo = x.articolo; conteggi.esistenti++; }
    else {
      saltate.push({
        riga_id: r.id, descrizione: r.descrizione, motivo: SALTO[x?.motivo ?? ""] ?? "da scegliere a mano",
        ...(x?.motivo === "nuovo_ripetuto" ? { ripeti: true } : {}),
      });
      continue;
    }
    invio.push({
      riga_id: r.id,
      quantita: r.residuo,
      residuo_atteso: r.residuo,
      destinazione: dest,
      order_id: dest === "cantiere" ? bolla.order_id : null,
      warehouse_id: dest === "magazzino" ? bolla.warehouse_id : null,
      tipo: servizio ? "servizio" : "ingresso",
      crea_articolo: nuovo,
      order_item_id: dest === "cantiere" && !servizio ? articolo : null,
      stock_item_id: dest === "magazzino" && !servizio ? articolo : null,
      conferma_unita: false,
      accetta_eccedenza: false,
      arrivo_distinto: false,
    });
  }
  return { bolla, invio, saltate, ...(invio.length ? {} : { ferma: saltate.length ? "nessuna riga confermabile senza scegliere" : "niente da confermare" }), conteggi };
}

/** Legge in poche chiamate tutto ciò che serve per i piani di più bolle. */
export async function preparaPiani(bolle: ReadonlyArray<BollaDaConfermare>, db: Db = documentiDb): Promise<PianoBolla[]> {
  if (!bolle.length) return [];
  const companyId = bolle[0].company_id;
  const ids = bolle.map((b) => b.id);
  const commesse = [...new Set(bolle.map((b) => b.order_id).filter(Boolean))] as string[];
  const magazzini = [...new Set(bolle.map((b) => b.warehouse_id).filter(Boolean))] as string[];
  const aPezzi = <T,>(ids: string[], leggi: (pezzo: string[]) => Promise<T[]>) =>
    Promise.all(Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => leggi(ids.slice(i * 100, i * 100 + 100)))).then((x) => x.flat());
  // Bolla per il magazzino senza magazzino scelto: se l'azienda ne ha uno solo, è quello.
  let magazziniAzienda: string[] | undefined;
  if (bolle.some((b) => b.destinazione === "magazzino" && !b.warehouse_id)) {
    const { data, error } = await db.from("warehouses").select("id").eq("company_id", companyId);
    if (error) throw error;
    magazziniAzienda = ((data ?? []) as { id: string }[]).map((w) => w.id);
    if (magazziniAzienda.length === 1 && !magazzini.includes(magazziniAzienda[0])) magazzini.push(magazziniAzienda[0]);
  }
  const [codici, righe, consegne, quote, articoliCommessa, articoliStock, cestino] = await Promise.all([
    aPezzi(bolle.filter(b => b.destinazione === "magazzino" && b.supplier_id).map(b => b.id),
      pezzo => leggiCodiciRicezione(db, companyId, pezzo)),
    aPezzi(ids, (pezzo) => loadCatalogPages<RigaBolla>((a, b) => db.from("ddt_righe")
      .select("id,ddt_ricezione_id,descrizione,codice_articolo,unita_misura,quantita,order_item_id,stock_item_id,purchase_order_item_id,movimento_id,arrivo_registrato_il")
      .in("ddt_ricezione_id", pezzo).order("id").range(a, b))),
    aPezzi(ids, (pezzo) => loadCatalogPages<{ id: string; riga_id: string; quantita: number }>((a, b) => db.from("ddt_consegne")
      .select("id,riga_id,quantita").in("ddt_id", pezzo).order("id").range(a, b))),
    db.rpc("ddt_quote_ricezioni_azienda", { p_company: companyId }).then(({ data, error }) => {
      if (error) throw error;
      return (data ?? []) as { ddt_riga_id: string; quantita: number }[];
    }),
    commesse.length
      ? aPezzi(commesse, (pezzo) => loadCatalogPages<{ id: string; name: string; unita_misura: string | null; product_code: string | null; order_id: string }>((a, b) =>
          db.from("order_items").select("id,name,unita_misura,product_code,order_id,orders!inner(company_id)")
            .in("order_id", pezzo).eq("orders.company_id", companyId).order("id").range(a, b)))
      : Promise.resolve([]),
    magazzini.length
      ? aPezzi(magazzini, (pezzo) => loadCatalogPages<{ id: string; name: string; unita_misura: string | null; internal_code: string | null; barcode: string | null; warehouse_id: string }>((a, b) =>
          db.from("warehouse_stock").select("id,name,unita_misura,internal_code,barcode,warehouse_id").eq("company_id", companyId).in("warehouse_id", pezzo).order("id").range(a, b)))
      : Promise.resolve([]),
    commesse.length
      ? aPezzi(commesse, async (pezzo) => {
          const { data, error } = await db.from("orders").select("id").eq("company_id", companyId).in("id", pezzo).not("deleted_at", "is", null);
          if (error) throw error;
          return ((data ?? []) as { id: string }[]).map((o) => o.id);
        })
      : Promise.resolve([] as string[]),
  ]);
  const commesseNelCestino = new Set(cestino);
  const gia = new Map<string, number>();
  for (const c of consegne) gia.set(c.riga_id, (gia.get(c.riga_id) ?? 0) + Number(c.quantita));
  for (const q of quote) gia.set(q.ddt_riga_id, (gia.get(q.ddt_riga_id) ?? 0) + Number(q.quantita));
  const perBolla = new Map<string, RigaBolla[]>();
  for (const r of righe) perBolla.set(r.ddt_ricezione_id, [...(perBolla.get(r.ddt_ricezione_id) ?? []), r]);
  const commessa: ArticoloProponibile[] = articoliCommessa.map((a) => ({ ...a, codice: a.product_code }));
  const stock: ArticoloProponibile[] = articoliStock.map((a) => ({ ...a, codice: a.internal_code }));
  const perRiga = new Map(codici.map(c => [c.id, c]));
  return bolle.map((bolla) => pianoBolla({
    codici: perRiga,
    bolla, righe: perBolla.get(bolla.id) ?? [], gia, articoliCommessa: commessa, articoliStock: stock, magazzini: magazziniAzienda, commesseNelCestino,
  }));
}

export interface EsitoBolla { ddt_id: string; numero: string | null; righe: number; errore?: string }

/**
 * Conferma i piani uno alla volta. Non lancia: ogni bolla ha il suo esito.
 *
 * Prima di ogni bolla la proposta si ricalcola sui dati di quel momento: l'articolo che la bolla
 * precedente ha appena creato c'è, e la riga uguale ci va sopra invece di crearne un secondo. Le righe
 * nuove ripetute nella stessa bolla entrano al giro successivo, sulla stessa bolla (al massimo 4 giri).
 */
export async function confermaPiani(
  piani: ReadonlyArray<PianoBolla>,
  db: Db = documentiDb,
  avanzamento?: (fatte: number, totale: number) => void,
): Promise<EsitoBolla[]> {
  const daFare = piani.filter((p) => p.invio.length);
  const esiti: EsitoBolla[] = [];
  for (const [i, p] of daFare.entries()) {
    let righe = 0;
    let errore: string | undefined;
    for (let giro = 0; giro < 4; giro++) {
      let piano: PianoBolla | undefined;
      try {
        [piano] = await preparaPiani([p.bolla], db);
      } catch (e) {
        errore = e instanceof Error ? e.message : "lettura non riuscita";
        break;
      }
      if (!piano?.invio.length) break;
      const { error } = await db.rpc("ddt_conferma_consegna", { p_id: crypto.randomUUID(), p_ddt: p.bolla.id, p_righe: piano.invio });
      if (error) { errore = (error as { message?: string }).message ?? "errore sconosciuto"; break; }
      righe += piano.invio.length;
      if (!piano.saltate.some((s) => s.ripeti)) break;
    }
    esiti.push({ ddt_id: p.bolla.id, numero: p.bolla.numero_ddt, righe, ...(errore ? { errore } : {}) });
    avanzamento?.(i + 1, daFare.length);
  }
  return esiti;
}
