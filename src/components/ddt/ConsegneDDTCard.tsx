import { merceGiaCaricata } from "@/lib/ddt/bollaDaCarico";
import { AltraConsegna } from "@/components/warehouse/AltraConsegna";
import { leggiCodiciRicezione, type CodiciRicezione } from "@/lib/ddt/codiciFornitore";
import { AvvisoRicezioniPrecedenti, bloccataDaRicezioni } from "@/components/ddt/AvvisoRicezioniPrecedenti";
import { MaterialeRicevutoListino } from "@/components/listino/MaterialeRicevutoListino";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useQuoteRicezioniDDT } from "@/hooks/useQuoteRicezioniDDT";
import { refreshMaterialQueries } from "@/lib/orders/refreshMaterialQueries";
import {
  useConsegneDDT,
  type ConsegnaDdt as Consegna,
} from "@/hooks/useConsegneDDT";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { CheckCircle2, PackageCheck, Loader2, Info } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { WarehouseSelect } from "@/components/warehouse/WarehouseSelect";
import { useWarehouses } from "@/hooks/useWarehouses";
import {
  destinazioneRiga,
  messaggioErroreConsegna,
  senzaMagazzini,
} from "@/lib/ddt/senzaMagazzini";
import { OrderSelectCombobox } from "@/components/warehouse/OrderSelectCombobox";
import { useDDTRighe, type DDTRicezione, type DDTRiga } from "@/hooks/useDDTRicezione";
import { usePermissions } from "@/hooks/usePermissions";
import { documentiDb as db } from "@/lib/ddt/documentiPersistenti";
import { queryKeys } from "@/lib/queryKeys";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import { useControlloOrdiniDDT, useResiduiDestinazioni } from "@/hooks/useControlloOrdiniDDT";
import { quantitaResiduaDDT } from "@/lib/ddt/riepilogoConsegne";
import { unitaScritta } from "@/lib/ddt/unitaConfronto";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { numeroScritto, testoDelNumero } from "@/lib/parseDecimalIT";
import { useAuthUser } from "@/contexts/AuthContext";
import { RendiConsegna } from "@/components/ddt/RendiConsegna";
import { leggiMatricole, matricoleGiuste } from "@/lib/ddt/matricole";
import { articoloSimile, propostaConferma, riepilogoProposta, rigaNonMerce, type Proposta } from "@/lib/ddt/propostaConferma";
import { chiaveOperazioneConsegna, leggiOperazioneConsegna, rimuoviOperazioneConsegna, salvaOperazioneConsegna, type OperazioneConsegnaPendente } from "@/lib/ddt/operazioneConsegnaPersistente";

interface Scelta {
  ordineAcquisto?: string;
  quantita?: string;
  destinazione?: "cantiere" | "magazzino";
  orderId?: string;
  warehouseId?: string;
  articolo?: string;
  tipo?: "ingresso" | "reso" | "servizio";
  origine?: string;
  unita?: boolean;
  eccedenza?: boolean;
  altraConsegna?: boolean;
  matricole?: string;
}
interface Articolo {
  id: string;
  name: string;
  unita_misura: string | null;
  order_id?: string;
  warehouse_id?: string;
  product_code?: string | null;
  internal_code?: string | null;
  barcode?: string | null;
  tracking_mode?: string | null;
}
const numero = (n: number) =>
  n.toLocaleString(intlCampo(), { maximumFractionDigits: 4, useGrouping: true });
// Nelle finestre le tendine vanno a capo: qui, in griglia, ognuna resta di una riga e l'altezza è la stessa.
const input = "h-10 w-full rounded-md border bg-background px-2 text-sm [&>span]:!line-clamp-1";
// 11/11/2026 — Le spiegazioni erano due paragrafi fissi, sopra e sotto le
// righe: ora stanno nel suggerimento dell'icona accanto al titolo.
const SPIEGAZIONE =
  "Conferma ciò che è arrivato davvero. In cantiere aggiorna gli articoli della commessa; in magazzino aggiorna la giacenza. Ricevuto e consumato restano distinti. Per dividere una riga fra cantiere e magazzino, conferma la prima quota e poi assegna il resto. I prezzi mancanti restano da definire: la consegna non crea una nuova fattura o un secondo costo.";

export function ConsegneDDTCard({ ddt, proponiSubito = false }: { ddt: DDTRicezione & { orders?: { order_code: string; deleted_at?: string | null } | null }; proponiSubito?: boolean }) {
  const t = useT();
  const { user } = useAuthUser();
  const permessi = usePermissions();
  const puoConfermare =
    !permessi.solaLettura &&
    (permessi.canEditOrders ||
      permessi.canManagePurchasing ||
      permessi.canEditWarehouse);
  const righe = useDDTRighe(ddt.id);
  const controlloOrdini = useControlloOrdiniDDT(ddt);
  const residuiDestinazioni = useResiduiDestinazioni(ddt.company_id, (controlloOrdini.data?.ordini ?? []).map(o => o.id));
  // Senza magazzini (11/11/2026) le righe partono per il cantiere: la commessa
  // della bolla se c'è, altrimenti si sceglie. Il magazzino non si propone.
  const elencoMagazzini = useWarehouses();
  const nessunMagazzino = senzaMagazzini({
    magazzini: elencoMagazzini.warehouses,
    caricamento: elencoMagazzini.isLoading || !elencoMagazzini.isFetched,
    errore: elencoMagazzini.error,
  });
  const destinazioneDi = (s: Scelta) =>
    destinazioneRiga({
      sceltaRiga: s.destinazione,
      destinazioneBolla: ddt.destinazione,
      nessunMagazzino,
    });
  const qc = useQueryClient();
  const [selezione, setSelezione] = useState<Set<string>>(new Set());
  const [scelte, setScelte] = useState<Record<string, Scelta>>({});
  const [confermo, setConfermo] = useState(false);
  const [proposta, setProposta] = useState<ReturnType<typeof riepilogoProposta> | null>(null);
  const chiaveOperazione = user?.id ? chiaveOperazioneConsegna(ddt.company_id, ddt.id, user.id) : null;
  const chiaveArchivio = ["ddt-consegna-pendente", chiaveOperazione] as const;
  const archivio = useQuery({
    queryKey: chiaveArchivio,
    enabled: !!chiaveOperazione,
    retry: false,
    staleTime: Infinity,
    queryFn: () => leggiOperazioneConsegna(localStorage, chiaveOperazione!),
  });
  const pendente = archivio.data ?? null;
  const erroreArchivio = archivio.isError;
  const archivioCaricato = archivio.isSuccess;
  const setPendente = (op: OperazioneConsegnaPendente | null) => qc.setQueryData(chiaveArchivio, op);
  /** Righe che hanno cambiato posto: aspettano gli articoli del posto nuovo per rifare la proposta. */
  const daRiproporre = useRef(new Set<string>());
  const cambia = (id: string, patch: Scelta) => {
    setScelte((p) => ({ ...p, [id]: { ...p[id], ...patch } }));
    setConfermo(false);
    // Cambiato il luogo (destinazione, commessa, magazzino) l'articolo scelto non vale più: per la
    // riga spuntata si ripropone quello del luogo nuovo, quando i suoi articoli sono arrivati. Prima si
    // guardavano ancora quelli del luogo vecchio: nel magazzino nuovo sembrava non esserci niente, e si
    // proponeva un doppione di un articolo che c'era (23/12/2026).
    if (patch.articolo === "" && ("destinazione" in patch || "orderId" in patch || "warehouseId" in patch) && selezione.has(id)) {
      setProposta(null);
      daRiproporre.current.add(id);
    }
  };
  const consegne = useConsegneDDT(ddt.company_id, ddt.id);
  const quoteRicezioni = useQuoteRicezioniDDT(ddt.company_id, ddt.id);
  // Un reso di merce già confermata sulla stessa riga (200 caricati, 20 resi) non chiude altra merce
  // della bolla: la riga resta aperta per quello che manca, come nel server (20290820290000).
  const fatte = useMemo(() => {
    const perId = new Map((consegne.data ?? []).map(c => [c.id, c.riga_id]));
    const totali = new Map<string, number>();
    for (const c of consegne.data ?? []) {
      if (c.tipo === "reso" && c.consegna_origine_id && perId.get(c.consegna_origine_id) === c.riga_id) continue;
      totali.set(c.riga_id, (totali.get(c.riga_id) ?? 0) + Number(c.quantita));
    }
    for (const q of quoteRicezioni.data ?? []) {
      totali.set(q.riga_id, (totali.get(q.riga_id) ?? 0) + Number(q.quantita));
    }
    return totali;
  }, [consegne.data, quoteRicezioni.data]);
  const residui = new Map((righe.data ?? []).map((r) => [r.id, quantitaResiduaDDT(r.quantita, Number(fatte.get(r.id) ?? 0))]));
  const aperte = (righe.data ?? []).filter(
    (r) =>
      !quoteRicezioni.isLoading && !quoteRicezioni.isError &&
      !(r.arrivo_registrato_il && !fatte.get(r.id)) &&
      !r.movimento_id &&
      (residui.get(r.id) ?? 0) > 0,
  );
  // La commessa della bolla nel cestino non si propone: il server la rifiuta («Scegli una commessa
  // attiva»), e il selettore, che non la elenca, mostrava il campo vuoto tenendola come valore (07/12/2026).
  const commessaNelCestino = !!(ddt.order_id && ddt.orders?.deleted_at);
  const commessaBolla = commessaNelCestino ? null : ddt.order_id;
  const ordini = [
    ...new Set(
      [commessaBolla, ...Object.values(scelte).map((s) => s.orderId)].filter(
        Boolean,
      ),
    ),
  ].sort() as string[];
  const magazzini = [
    ...new Set(
      [
        ddt.warehouse_id,
        ...Object.values(scelte).map((s) => s.warehouseId),
      ].filter(Boolean),
    ),
  ].sort() as string[];
  const catalogo = useQuery<{
    commessa: Articolo[];
    stock: Articolo[];
    codici: CodiciRicezione;
    poi: Record<string, { order_item_id: string | null; stock_item_id: string | null }>;
  }>({
    queryKey: [
      "ddt-consegna-articoli", ddt.id, ddt.supplier_id, righe.data?.map(r => [r.id, r.codice_articolo]),
      ddt.company_id,
      ordini,
      magazzini,
      righe.data?.map((r) => r.purchase_order_item_id).filter(Boolean),
      Object.values(scelte).map((s) => s.ordineAcquisto).filter(Boolean),
    ],
    enabled: puoConfermare,
    queryFn: async () => {
      const ids = [...new Set([...(righe.data ?? []).map((r) => r.purchase_order_item_id), ...Object.values(scelte).map((s) => s.ordineAcquisto).filter((v) => v !== "__fuori__")].filter(Boolean))];
      const [codici, commessa, stock, poi] = await Promise.all([
        magazzini.length && ddt.supplier_id && righe.data?.some(r => r.codice_articolo)
          ? leggiCodiciRicezione(db, ddt.company_id, [ddt.id]) : [],
        ordini.length
          ? loadCatalogPages<Articolo>((a, b) =>
              db
                .from("order_items")
                .select(
                  "id,name,order_id,unita_misura,product_code,orders!inner(company_id)",
                )
                .in("order_id", ordini)
                .eq("orders.company_id", ddt.company_id)
                .order("id")
                .range(a, b),
            )
          : [],
        magazzini.length
          ? loadCatalogPages<Articolo>((a, b) =>
              db
                .from("warehouse_stock")
                .select("id,name,warehouse_id,unita_misura,internal_code,barcode,tracking_mode")
                .eq("company_id", ddt.company_id)
                .in("warehouse_id", magazzini)
                .order("id")
                .range(a, b),
            )
          : [],
        ids.length
          ? db
              .from("purchase_order_items")
              .select("id,order_item_id,stock_item_id")
              .eq("company_id", ddt.company_id)
              .in("id", ids)
          : { data: [], error: null },
      ]);
      if (poi.error) throw poi.error;
      return {
        commessa,
        stock,
        codici: new Map(codici.map(c => [c.id, c])),
        poi: Object.fromEntries(
          (poi.data ?? []).map(
            (p: { id: string; order_item_id: string | null; stock_item_id: string | null }) => [
              p.id,
              { order_item_id: p.order_item_id, stock_item_id: p.stock_item_id },
            ],
          ),
        ),
      };
    },
  });
  // Consegne da cui si può rendere: stesso fornitore, con bolla, articolo e luogo per riconoscerle, e
  // quanto ne resta da rendere (la quantità meno i resi già fatti). Scelta una, destinazione e
  // commessa/magazzino del reso diventano le sue: il server le pretende uguali (07/12/2026).
  type Origine = Consegna & {
    ddt_ricezione?: { numero_ddt: string | null } | null;
    ddt_righe?: { descrizione: string | null } | null;
    resi?: { quantita: number }[] | null;
  };
  const origini = useQuery<Origine[]>({
    queryKey: ["ddt-consegne-origini", ddt.company_id, ddt.supplier_id],
    enabled: Object.values(scelte).some((s) => s.tipo === "reso"),
    queryFn: async () => {
      const { data, error } = await db
        .from("ddt_consegne")
        .select("*,ddt_ricezione!inner(supplier_id,numero_ddt),ddt_righe(descrizione),orders(order_code),warehouses(name),resi:ddt_consegne!consegna_origine_id(quantita)")
        .eq("company_id", ddt.company_id)
        .eq("tipo", "ingresso")
        .eq("ddt_ricezione.supplier_id", ddt.supplier_id)
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      return data ?? [];
    },
  });
  const rigaOrdineDi = (r: DDTRiga, s: Scelta) =>
    s.ordineAcquisto === "__fuori__" ? null : s.ordineAcquisto ?? r.purchase_order_item_id ?? null;
  /**
   * L'articolo che si conosce già NEL LUOGO dove va la merce, come lo decide il server. In cantiere è
   * quello della riga d'ordine (o della bolla); in magazzino è l'articolo di magazzino della riga, se
   * sta proprio in quel magazzino. Un articolo della commessa non è mai un articolo di magazzino:
   * veniva spedito lo stesso, e il carico falliva con «Articolo di magazzino non valido» (23/12/2026).
   */
  const articoloNoto = (r: DDTRiga, s: Scelta): string | null => {
    const poi = rigaOrdineDi(r, s);
    const legato = poi ? catalogo.data?.poi[poi] : undefined;
    if (destinazioneDi(s) === "cantiere") return (poi ? legato?.order_item_id : s.ordineAcquisto ? null : r.order_item_id) ?? null;
    const magazzino = s.warehouseId ?? ddt.warehouse_id;
    return [legato?.stock_item_id, r.stock_item_id]
      .find((id) => !!id && !!catalogo.data?.stock.some((a) => a.id === id && a.warehouse_id === magazzino)) ?? null;
  };
  /**
   * La riga d'ordine ha già il suo articolo, ma in un altro magazzino: il server usa quello e rifiuta il
   * carico, quindi «nuovo» qui non esiste. Si sceglie quel magazzino, o un articolo che c'è già in questo.
   */
  const articoloAltrove = (r: DDTRiga, s: Scelta) => {
    const poi = rigaOrdineDi(r, s);
    return (s.tipo ?? "ingresso") === "ingresso" && destinazioneDi(s) === "magazzino" && !!poi
      && !!catalogo.data?.poi[poi]?.stock_item_id && !articoloNoto(r, s);
  };
  /** Quello che si vede è quello che parte: la scelta, altrimenti l'articolo che si conosce già. */
  const articoloDi = (r: DDTRiga, s: Scelta) => s.articolo || articoloNoto(r, s) || "";
  const quantitaDi = (r: DDTRiga, s: Scelta) =>
    s.quantita === undefined ? residui.get(r.id) ?? 0 : numeroScritto(s.quantita) ?? 0;
  /** Serve dire l'unità solo se l'ordine o l'articolo scelto non ce l'hanno: se è diversa il server rifiuta. */
  const serveUnita = (r: DDTRiga, s: Scelta) => {
    const poi = rigaOrdineDi(r, s);
    const ordine = poi ? controlloOrdini.data?.righe.find((i) => i.id === poi) : undefined;
    // Riga d'ordine che non si riesce a leggere: la casella resta, perché il server potrebbe chiederla.
    if (poi && (ordine ? !ordine.unit_of_measure?.trim() : !controlloOrdini.isLoading)) return true;
    const dest = destinazioneDi(s);
    const elenco = dest === "cantiere" ? catalogo.data?.commessa : catalogo.data?.stock;
    const articolo = elenco?.find((a) => a.id === articoloDi(r, s));
    return !!articolo && !articolo.unita_misura?.trim() && (dest === "magazzino" || !poi);
  };
  /**
   * Più di quello che l'ordine aspetta ancora: il server chiede un sì esplicito. Le righe si registrano
   * una dopo l'altra, quindi contano anche quelle spuntate prima sulla stessa riga d'ordine: due consegne
   * da 60 su 100 ordinati passano una alla volta, insieme no.
   */
  const superaOrdine = (r: DDTRiga, s: Scelta) => {
    const poi = rigaOrdineDi(r, s);
    if (!poi || (s.tipo ?? "ingresso") !== "ingresso") return false;
    const ordine = controlloOrdini.data?.righe.find((i) => i.id === poi);
    if (!ordine) return !controlloOrdini.isLoading;
    const prima = aperte.slice(0, aperte.findIndex((x) => x.id === r.id)).reduce((n, x) => {
      const sx = scelte[x.id] ?? {};
      return selezione.has(x.id) && (sx.tipo ?? "ingresso") === "ingresso" && rigaOrdineDi(x, sx) === poi ? n + (quantitaDi(x, sx) || 0) : n;
    }, 0);
    return prima + quantitaDi(r, s) > quantitaResiduaDDT(Number(ordine.quantity), Number(ordine.quantity_received ?? 0)) + 0.000001;
  };
  // «Crea nuovi articoli» serve se a una riga spuntata manca l'articolo: né l'ordine, né la proposta, né una scelta.
  const mancaArticolo = (r: DDTRiga) => {
    const s = scelte[r.id] ?? {};
    return selezione.has(r.id) && (s.tipo ?? "ingresso") === "ingresso"
      && (destinazioneDi(s) !== "magazzino" || (catalogo.isSuccess && !!(s.warehouseId ?? ddt.warehouse_id)))
      && !articoloDi(r, s) && !articoloAltrove(r, s);
  };
  const articoloDaScegliere = aperte.some(mancaArticolo);
  /** Righe di un ordine che la proposta lascia alla persona: il perché è scritto sotto l'articolo. */
  const daScegliere = aperte.filter((r) => {
    const s = scelte[r.id] ?? {};
    return selezione.has(r.id) && (s.tipo ?? "ingresso") === "ingresso" && !articoloDi(r, s)
      && (articoloAltrove(r, s) || (!!rigaOrdineDi(r, s) && !!rigaNonMerce(r.descrizione)));
  }).length;
  /** L'articolo di magazzino a matricola della riga (per il reso, quello della consegna resa). */
  const aMatricola = (r: DDTRiga, s: Scelta) => {
    const tipo = s.tipo ?? "ingresso";
    if (tipo === "servizio" || destinazioneDi(s) !== "magazzino") return false;
    const id = tipo === "reso" ? (origini.data ?? []).find((c) => c.id === s.origine)?.stock_item_id : articoloDi(r, s);
    return !!id && catalogo.data?.stock.some((a) => a.id === id && a.tracking_mode === "serialized") === true;
  };
  const righeDaInviare = aperte
    .filter((r) => selezione.has(r.id))
    .map((r) => {
      const s = scelte[r.id] ?? {};
      const dest = destinazioneDi(s);
      const articolo = articoloDi(r, s);
      return {
        riga_id: r.id,
        ...(s.ordineAcquisto !== undefined ? { purchase_order_item_id: rigaOrdineDi(r, s) } : {}),
        quantita: quantitaDi(r, s),
        residuo_atteso: residui.get(r.id) ?? 0,
        destinazione: dest,
        order_id: s.orderId ?? commessaBolla,
        warehouse_id:
          dest === "magazzino" ? (s.warehouseId ?? ddt.warehouse_id) : null,
        tipo: s.tipo ?? "ingresso",
        crea_articolo: articolo === "__nuovo__",
        order_item_id:
          dest === "cantiere" && articolo && articolo !== "__nuovo__"
            ? articolo
            : null,
        stock_item_id:
          dest === "magazzino" && articolo && articolo !== "__nuovo__"
            ? articolo
            : null,
        consegna_origine_id: s.origine ?? null,
        conferma_unita: !!s.unita && serveUnita(r, s),
        accetta_eccedenza: !!s.eccedenza && superaOrdine(r, s),
        // Sempre presente: se manca, il database crede a un'app non aggiornata e non controlla i doppioni.
        arrivo_distinto: !!s.altraConsegna,
        ...(aMatricola(r, s) ? { serial_numbers: leggiMatricole(s.matricole) } : {}),
      };
    });
  const erroriQuantita = new Map(righeDaInviare.flatMap((r) => {
    const residuo = residui.get(r.riga_id) ?? 0;
    // Il reso di merce della stessa riga ha come tetto la consegna che rende (lo controlla il server).
    const resoStessaRiga = r.tipo === "reso" && (consegne.data ?? []).some((o) => o.id === r.consegna_origine_id && o.riga_id === r.riga_id);
    const errore = !Number.isFinite(r.quantita) || r.quantita <= 0
      ? t("Inserisci una quantità valida, maggiore di zero.")
      : !resoStessaRiga && r.quantita > residuo + 0.000001
        ? t("Puoi confermare al massimo {residuo}: è la quantità ancora aperta sulla bolla.", { residuo: numero(residuo) })
        : null;
    return errore ? [[r.riga_id, errore] as const] : [];
  }));
  const matricoleMancanti = righeDaInviare.some((r) => "serial_numbers" in r && !matricoleGiuste(r.serial_numbers as string[], r.quantita));
  const inviaOperazione = async (op: OperazioneConsegnaPendente) => {
    const { data, error } = await db.rpc("ddt_conferma_consegna", {
      p_id: op.id, p_ddt: ddt.id, p_righe: op.righe,
    });
    if (error) {
      // Questi SQLSTATE sono risposte certe del database: la transazione è
      // stata annullata. Per timeout/rete l'esito resta incerto e si conserva.
      if (chiaveOperazione && ['PT409', '40001', 'P0001', '42501', '23503', '23505', '23514', '22023'].includes(error.code ?? '')) {
        rimuoviOperazioneConsegna(localStorage, chiaveOperazione, op.id);
        setPendente(null);
      }
      throw error;
    }
    return { op, giaRegistrata: !!(data as { gia_registrata?: boolean } | null)?.gia_registrata };
  };
  /** Una sola strada per mandare consegne e resi: l'operazione si conserva prima di inviarla. */
  const registra = async (daInviare: OperazioneConsegnaPendente["righe"]) => {
    if (!chiaveOperazione || !archivioCaricato || erroreArchivio) throw new Error(t("Impossibile conservare la conferma in modo sicuro. Ricarica e riprova."));
    const esistente = leggiOperazioneConsegna(localStorage, chiaveOperazione);
    if (esistente) { setPendente(esistente); throw new Error(t("Prima verifica la conferma precedente.")); }
    const op = { id: crypto.randomUUID(), righe: daInviare };
    salvaOperazioneConsegna(localStorage, chiaveOperazione, op);
    setPendente(op);
    return inviaOperazione(op);
  };
  const aggiorna = () => {
    refreshMaterialQueries(qc);
    void qc.invalidateQueries({ queryKey: queryKeys.warehouse.all });
    void qc.invalidateQueries({ queryKey: [...queryKeys.ddtRicezione.all, "stato-conferma"] });
    for (const chiave of ["ddt-consegne", "ddt-consegne-resi", "ddt-consegne-scorte", "ddt-consegne-matricole", "ddt-consegne-origini", "warehouse-codici"]) {
      void qc.invalidateQueries({ queryKey: [chiave] });
    }
  };
  // «Rendi» sulla consegna (30/12/2026): una bolla confermata per intero non ha più righe aperte, e il
  // reso non si poteva più registrare. Mai più del ricevuto (contando i resi fatti da qualsiasi bolla)
  // e, in magazzino, mai la giacenza prenotata: come «Preleva».
  const [rendo, setRendo] = useState<string | null>(null);
  const ingressi = puoConfermare ? (consegne.data ?? []).filter((c) => c.tipo === "ingresso") : [];
  const idIngressi = ingressi.map((c) => c.id);
  const idScorte = [...new Set(ingressi.filter((c) => c.destinazione === "magazzino").map((c) => c.stock_item_id).filter(Boolean))] as string[];
  const resi = useQuery<{ consegna_origine_id: string; quantita: number }[]>({
    queryKey: ["ddt-consegne-resi", ddt.company_id, idIngressi],
    enabled: idIngressi.length > 0,
    queryFn: async () => {
      const { data, error } = await db.from("ddt_consegne").select("consegna_origine_id,quantita")
        .eq("company_id", ddt.company_id).in("consegna_origine_id", idIngressi);
      if (error) throw error;
      return data ?? [];
    },
  });
  const scorte = useQuery<{ id: string; quantity: number; quantity_reserved: number | null; tracking_mode: string | null }[]>({
    queryKey: ["ddt-consegne-scorte", ddt.company_id, idScorte],
    enabled: idScorte.length > 0,
    queryFn: async () => {
      const { data, error } = await db.from("warehouse_stock").select("id,quantity,quantity_reserved,tracking_mode")
        .eq("company_id", ddt.company_id).in("id", idScorte);
      if (error) throw error;
      return data ?? [];
    },
  });
  const rendibile = (c: Consegna) => {
    if (c.tipo !== "ingresso" || !puoConfermare || !resi.isSuccess) return null;
    const residuo = Number(c.quantita) - resi.data.filter((x) => x.consegna_origine_id === c.id).reduce((n, x) => n + Number(x.quantita), 0);
    if (residuo <= 0.000001) return null;
    if (c.destinazione === "cantiere") return { massimo: residuo, scorta: null };
    const scorta = scorte.data?.find((x) => x.id === c.stock_item_id);
    if (!permessi.canEditWarehouse || !scorta) return null;
    const libera = Math.max(0, Number(scorta.quantity) - Number(scorta.quantity_reserved ?? 0));
    return { massimo: Math.min(residuo, libera), scorta };
  };
  const rendi = useMutation({
    meta: { silent: true },
    mutationFn: async ({ c, quantita, matricole }: { c: Consegna; quantita: number; matricole?: string[] }) => {
      const riga = (righe.data ?? []).find((r) => r.id === c.riga_id);
      return registra([{
        riga_id: c.riga_id,
        // La riga d'ordine è quella della consegna resa, anche se non ne aveva nessuna.
        ...(c.purchase_order_item_id || riga?.purchase_order_item_id ? { purchase_order_item_id: c.purchase_order_item_id } : {}),
        quantita,
        residuo_atteso: residui.get(c.riga_id) ?? 0,
        destinazione: c.destinazione,
        order_id: c.order_id,
        warehouse_id: c.warehouse_id,
        tipo: "reso",
        crea_articolo: false,
        order_item_id: null,
        stock_item_id: null,
        consegna_origine_id: c.id,
        conferma_unita: false,
        accetta_eccedenza: false,
        ...(matricole ? { serial_numbers: matricole } : {}),
      }]);
    },
    onSuccess: ({ op, giaRegistrata }) => {
      if (chiaveOperazione) rimuoviOperazioneConsegna(localStorage, chiaveOperazione, op.id);
      setPendente(null);
      setRendo(null);
      toast.success(giaRegistrata ? t("La conferma precedente era già stata registrata.") : t("Reso al fornitore registrato"));
      aggiorna();
    },
    onError: (e: Error) => {
      toast.error(t("Esito della consegna da verificare"), { description: messaggioErroreConsegna(e.message, nessunMagazzino) });
      void consegne.refetch();
      void resi.refetch();
      void scorte.refetch();
    },
  });
  const salva = useMutation({
    meta: { silent: true }, // L’errore specifico è già gestito qui sotto.
    mutationFn: async () => {
      if (
        !confermo ||
        !righeDaInviare.length ||
        erroriQuantita.size > 0 ||
        matricoleMancanti ||
        righeDaInviare.some(
          (r) => !Number.isFinite(r.quantita) || r.quantita <= 0,
        )
      )
        throw new Error(
          t("Seleziona le righe e controlla le quantità effettivamente arrivate"),
        );
      if (
        righeDaInviare.some(
          (r) => r.destinazione === "cantiere" && !r.order_id,
        )
      )
        throw new Error(
          t("Scegli la commessa di destinazione delle righe che vanno in cantiere"),
        );
      return registra(righeDaInviare);
    },
    onSuccess: ({ op, giaRegistrata }) => {
      if (chiaveOperazione) rimuoviOperazioneConsegna(localStorage, chiaveOperazione, op.id);
      setPendente(null);
      setSelezione(new Set());
      setScelte({});
      setConfermo(false);
      toast.success(giaRegistrata ? t("La conferma precedente era già stata registrata.") : t("Consegna confermata: aggiornate solo le quantità scelte"));
      aggiorna();
    },
    onError: (e: Error) => {
      toast.error(t("Esito della consegna da verificare"), {
        description: messaggioErroreConsegna(e.message, nessunMagazzino),
      });
      void consegne.refetch();
      // Se nel frattempo è arrivata altra merce, il residuo dell'ordine è cambiato e va richiesto il sì.
      void controlloOrdini.refetch();
    },
  });
  const riprendi = useMutation({
    meta: { silent: true },
    mutationFn: async () => {
      if (!chiaveOperazione) throw new Error(t("Sessione non disponibile."));
      const op = leggiOperazioneConsegna(localStorage, chiaveOperazione);
      if (!op) throw new Error(t("La conferma non è più disponibile. Ricarica la pagina."));
      return inviaOperazione(op);
    },
    onSuccess: ({ op, giaRegistrata }) => {
      if (chiaveOperazione) rimuoviOperazioneConsegna(localStorage, chiaveOperazione, op.id);
      setPendente(null); setSelezione(new Set()); setScelte({}); setConfermo(false);
      toast.success(giaRegistrata ? t("La conferma precedente era già stata registrata.") : t("Consegna precedente confermata."));
      aggiorna();
    },
    onError: (e: Error) => { toast.error(t("Esito della consegna da verificare"), { description: e.message }); void consegne.refetch(); },
  });

  // Spuntando una riga sola si propone solo per lei (articolo, servizio o nuovo), come fa
  // «Seleziona tutte e proponi»: prima la riga spuntata restava su «Scegli un articolo».
  // Il resto di una riga già confermata in parte va, di norma, dove è andata la prima parte: stesso
  // luogo e stesso articolo. Prima si ripartiva dalla destinazione della bolla, e i 100 mattoni rimasti
  // di 300 (200 già caricati in magazzino) venivano proposti «in cantiere, articolo nuovo» (07/12/2026).
  const sceltaPrecedente = (id: string): Scelta => {
    const c = (consegne.data ?? [])
      .filter((x) => x.riga_id === id && x.tipo === "ingresso")
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    if (!c || (c.destinazione === "cantiere" && !c.order_id)) return {};
    return {
      destinazione: c.destinazione,
      ...(c.destinazione === "cantiere" ? { orderId: c.order_id ?? undefined } : { warehouseId: c.warehouse_id ?? undefined }),
      ...((c.destinazione === "cantiere" ? c.order_item_id : c.stock_item_id) ? { articolo: (c.destinazione === "cantiere" ? c.order_item_id : c.stock_item_id) as string } : {}),
    };
  };
  const conPrecedente = (id: string, s: Scelta | undefined): Scelta =>
    s?.destinazione || s?.orderId || s?.warehouseId ? s : { ...sceltaPrecedente(id), ...s };

  // Alla proposta la riga va «già legata» solo se il suo articolo si conosce nel luogo dove va: la merce
  // di un ordine che entra in magazzino restava senza proposta, perché legata a un articolo della commessa.
  const perProposta = (r: DDTRiga, s: Scelta): DDTRiga =>
    articoloNoto(r, s) ? r : { ...r, purchase_order_item_id: null, order_item_id: null, stock_item_id: null };

  const proponiRiga = (id: string, scelta?: Scelta) => {
    const riga = aperte.find((r) => r.id === id);
    if (!riga || !catalogo.isSuccess) return;
    const base = conPrecedente(id, scelta ?? scelte[id]);
    const sceltaDi = (rid: string) => (rid === id ? base : scelte[rid] ?? {});
    const x: Partial<Proposta> = propostaConferma({
      righe: [perProposta(riga, base)],
      diOrdine: () => !!rigaOrdineDi(riga, base),
      senzaNuovo: () => articoloAltrove(riga, base),
      destinazione: (rid) => destinazioneDi(sceltaDi(rid)),
      luogo: (rid) => {
        const s = sceltaDi(rid);
        return destinazioneDi(s) === "cantiere" ? s.orderId ?? commessaBolla : s.warehouseId ?? ddt.warehouse_id;
      },
      articoliCommessa: (catalogo.data?.commessa ?? []).map((a) => ({ ...a, codice: a.product_code })),
      codici: catalogo.data?.codici,
      articoliStock: (catalogo.data?.stock ?? []).map((a) => ({ ...a, codice: a.internal_code })),
    })[id] ?? {};
    setScelte((p) => {
      const prima = conPrecedente(id, p[id]);
      return {
        ...p,
        [id]: {
          ...prima,
          ...(x.tipo && !prima.tipo ? { tipo: x.tipo } : {}),
          ...(x.articolo && !prima.articolo ? { articolo: x.articolo } : {}),
        },
      };
    });
  };

  useEffect(() => {
    if (!catalogo.isSuccess || !daRiproporre.current.size) return;
    const ids = [...daRiproporre.current];
    daRiproporre.current.clear();
    ids.forEach((id) => proponiRiga(id));
  });

  const proponiTutte = () => {
    // L1, 07/12/2026: selezionare tutte propone anche articolo, servizio o articolo
    // nuovo per ogni riga (src/lib/ddt/propostaConferma.ts). Le scelte già fatte a
    // mano restano: la proposta riempie solo quello che manca.
    const base = Object.fromEntries(aperte.map((r) => [r.id, conPrecedente(r.id, scelte[r.id])]));
    const proposte = propostaConferma({
      righe: aperte.map((r) => perProposta(r, base[r.id] ?? {})),
      diOrdine: (id) => aperte.some((r) => r.id === id && !!rigaOrdineDi(r, base[id] ?? {})),
      senzaNuovo: (id) => aperte.some((r) => r.id === id && articoloAltrove(r, base[id] ?? {})),
      destinazione: (id) => destinazioneDi(base[id] ?? {}),
      luogo: (id) => {
        const s = base[id] ?? {};
        return destinazioneDi(s) === "cantiere" ? s.orderId ?? commessaBolla : s.warehouseId ?? ddt.warehouse_id;
      },
      articoliCommessa: (catalogo.data?.commessa ?? []).map((a) => ({ ...a, codice: a.product_code })),
      codici: catalogo.data?.codici,
      articoliStock: (catalogo.data?.stock ?? []).map((a) => ({ ...a, codice: a.internal_code })),
    });
    setScelte((p) => ({
      ...p,
      ...Object.fromEntries(aperte.map((r) => {
        const id = r.id;
        const x: Partial<(typeof proposte)[string]> = proposte[id] ?? {};
        const prima = conPrecedente(id, p[id]);
        return [id, {
          ...prima,
          ...(x.tipo && !prima.tipo ? { tipo: x.tipo } : {}),
          ...(x.articolo && !prima.articolo ? { articolo: x.articolo } : {}),
        }];
      })),
    }));
    // Le righe senza proposta hanno già il loro articolo: sono abbinate anche loro.
    const riepilogo = riepilogoProposta(proposte);
    setProposta({ ...riepilogo, abbinate: riepilogo.abbinate + aperte.filter((r) => !proposte[r.id]).length });
    setSelezione(new Set(aperte.map((r) => r.id)));
  };
  // Arrivando dal caricamento della bolla (?conferma=1) la proposta è già pronta: resta da
  // controllare e premere Conferma. Una volta sola, e solo se nessuno ha già scelto qualcosa.
  const [proposteAutomatiche, setProposteAutomatiche] = useState(false);
  const prontoPerProporre = proponiSubito && !proposteAutomatiche && puoConfermare && aperte.length > 0
    && !righe.isLoading && !consegne.isLoading && catalogo.isSuccess && selezione.size === 0;
  // Stato derivato durante il render (schema di React per «adeguare lo stato a un cambio»), non in
  // un effetto: la proposta compare insieme alle righe, senza un render vuoto in mezzo.
  if (prontoPerProporre) {
    setProposteAutomatiche(true);
    proponiTutte();
  }
  // Solo quello che c'è: «0 articoli nuovi, 0 servizi» non dice niente.
  const pezziProposta = !proposta ? [] : [
    proposta.abbinate === 1 ? t("1 riga su un articolo già presente") : proposta.abbinate > 1 && t("{n} righe su articoli già presenti", { n: proposta.abbinate }),
    proposta.nuove === 1 ? t("1 articolo nuovo") : proposta.nuove > 1 && t("{n} articoli nuovi", { n: proposta.nuove }),
    proposta.servizi === 1 ? t("1 servizio o bancale senza giacenza") : proposta.servizi > 1 && t("{n} servizi o bancali senza giacenza", { n: proposta.servizi }),
  ].filter((x): x is string => !!x);
  return (
    <Card>
      {salva.error && bloccataDaRicezioni(salva.error.message) && (
        <div className="m-4"><AvvisoRicezioniPrecedenti companyId={ddt.company_id} supplierId={ddt.supplier_id ?? null} ddtId={ddt.id} /></div>
      )}
      {(pendente || erroreArchivio) && <div role="alert" className="m-4 space-y-2 rounded-md border border-orange-200 bg-card p-3 text-sm">
        <p>{erroreArchivio ? t("Non riesco a leggere la conferma precedente. Verifica la consegna prima di procedere.") : t("Una conferma precedente potrebbe essere stata registrata. Verifica il suo esito prima di registrare altre quantità.")}</p>
        {pendente && <Button type="button" size="sm" variant="outline" disabled={!puoConfermare || riprendi.isPending || salva.isPending} onClick={() => riprendi.mutate()}>{t("Verifica conferma precedente")}</Button>}
      </div>}
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <PackageCheck className="h-4 w-4 text-orange-600" />
            {t("Consegne e materiali")}
            <span
              title={t(SPIEGAZIONE)}
              aria-label={t(SPIEGAZIONE)}
              role="img"
              className="cursor-help text-muted-foreground"
            >
              <Info className="h-3.5 w-3.5" />
            </span>
          </CardTitle>
          {puoConfermare && aperte.length > 0 && !righe.isLoading && !consegne.isLoading && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8"
              disabled={salva.isPending || (selezione.size !== aperte.length && (catalogo.isLoading || catalogo.isError))}
              onClick={() => {
                setConfermo(false);
                if (selezione.size === aperte.length) {
                  setSelezione(new Set());
                  setProposta(null);
                  return;
                }
                proponiTutte();
              }}
            >
              {selezione.size === aperte.length
                ? t("Deseleziona")
                : t("Seleziona tutte e proponi")}
            </Button>
          )}
        </div>
        {puoConfermare && aperte.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {t("Spunta le righe arrivate davvero per confermarle.")}
          </p>
        )}
        {commessaNelCestino && aperte.length > 0 && (
          <p role="status" className="text-xs font-medium text-orange-800">
            {t("La commessa della bolla ({codice}) è nel cestino: ripristinala, oppure scegli un'altra commessa per ogni riga.", { codice: ddt.orders?.order_code ?? "" })}
          </p>
        )}
        {catalogo.isSuccess && daScegliere > 0 && (
          <p className="text-xs text-orange-800">{t("{n} da scegliere a mano: il motivo è sulla riga.", { n: daScegliere })}</p>
        )}
        {proposta && selezione.size > 0 && (
          <p className="text-xs">
            {pezziProposta.length > 0 && t("Proposta: {elenco}.", { elenco: pezziProposta.join(", ") })}
            {proposta.daGuardare > 0 && (
              <span className="text-orange-800">
                {" "}{t("{n} da verificare per codice, deposito o unità di misura.", { n: proposta.daGuardare })}
              </span>
            )}
            {proposta.simili > 0 && (
              <span className="text-orange-800">
                {" "}{t("{n} con un articolo dal nome quasi uguale: scegli tu se è lo stesso.", { n: proposta.simili })}
              </span>
            )}
            {proposta.ripetute > 0 && (
              <span className="text-orange-800">
                {" "}{t(proposta.ripetute === 1 ? "1 uguale a un’altra riga nuova: confermata quella, ripremi «Seleziona tutte e proponi»." : "{n} uguali a un’altra riga nuova: confermata quella, ripremi «Seleziona tutte e proponi».", { n: proposta.ripetute })}
              </span>
            )}
          </p>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {righe.isLoading || consegne.isLoading || quoteRicezioni.isLoading ? (
          <p className="text-sm text-muted-foreground">{t("Caricamento consegne…")}</p>
        ) : consegne.isError || righe.isError || quoteRicezioni.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {t("Non riesco a controllare le consegne precedenti.")}{" "}
            <button
              className="underline"
              onClick={() => { void consegne.refetch(); void quoteRicezioni.refetch(); }}
            >
              {t("Riprova")}
            </button>
          </p>
        ) : (
          <>
            {!!consegne.data?.length && (
              <ul
                className="divide-y rounded-md border bg-emerald-50/30"
                aria-label={t("Consegne confermate")}
              >
                {consegne.data.map((c) => {
                  const reso = rendibile(c);
                  const unita = unitaScritta(righe.data?.find((r) => r.id === c.riga_id)?.unita_misura, c.unita_misura);
                  return (
                  <li
                    key={c.id}
                    className="flex flex-wrap items-center gap-2 px-2.5 py-1.5 text-sm"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                    <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-1.5">
                      <span className="font-medium tabular-nums">
                        {numero(Number(c.quantita))} {unitaScritta(righe.data?.find((r) => r.id === c.riga_id)?.unita_misura, c.unita_misura)}
                      </span>
                      <span className="min-w-0 truncate">
                        {righe.data?.find((r) => r.id === c.riga_id)
                          ?.descrizione ?? ""}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {c.tipo === "reso"
                          ? c.destinazione === "cantiere"
                            ? t("Reso al fornitore dal cantiere")
                            : t("Reso al fornitore da {magazzino}", { magazzino: c.warehouses?.name || t("magazzino") })
                          : c.tipo === "servizio"
                            ? rigaNonMerce(righe.data?.find((r) => r.id === c.riga_id)?.descrizione) === "bancale"
                              ? t("Vuoto a rendere, nessuna giacenza")
                              : t("Servizio / noleggio, nessuna giacenza")
                            : c.destinazione === "cantiere"
                              ? t("Consegnato in cantiere")
                              : t("Caricato in {magazzino}", { magazzino: c.warehouses?.name || t("magazzino") })}
                        {c.order_id && (
                          <>
                            {" "}
                            ·{" "}
                            <Link
                              className="underline"
                              to={`/azienda/ordini/${c.order_id}`}
                            >
                              {c.orders?.order_code || t("Commessa")}
                            </Link>
                          </>
                        )}
                      </span>
                      {c.tipo === "ingresso" && <MaterialeRicevutoListino
                        companyId={ddt.company_id} tipo="ddt" documento={ddt.id} fonte={c.id} />}
                    </div>
                    {reso && (reso.massimo > 0.000001
                      ? rendo !== c.id && <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs"
                          aria-label={t("Rendi {descrizione}", { descrizione: String(righe.data?.find((r) => r.id === c.riga_id)?.descrizione ?? "") })}
                          disabled={rendi.isPending || salva.isPending || !!pendente} onClick={() => setRendo(c.id)}>{t("Rendi")}</Button>
                      : <span className="text-xs text-muted-foreground">{t("Niente da rendere: giacenza prenotata o già uscita")}</span>)}
                    {reso && rendo === c.id && reso.massimo > 0.000001 && <RendiConsegna
                      companyId={ddt.company_id} ddtId={ddt.id} massimo={reso.massimo} unita={unita}
                      stockMatricolaId={reso.scorta?.tracking_mode === "serialized" ? c.stock_item_id : null}
                      inCorso={rendi.isPending} onAnnulla={() => setRendo(null)}
                      onConferma={(quantita, matricole) => rendi.mutate({ c, quantita, matricole })} />}
                  </li>
                  );
                })}
              </ul>
            )}
            {puoConfermare && aperte.length > 0 && (
              <>
                {[...selezione].some((id) => (scelte[id]?.tipo ?? "ingresso") === "ingresso") && (
                  <p className="text-xs text-muted-foreground">{t("Inserisci solo la merce accettata: quantità mancanti o danneggiate restano da gestire. I servizi e i resi si registrano con l’operazione dedicata.")}</p>
                )}
                <ul className="space-y-2">
                  {aperte.map((r) => {
                    const s = scelte[r.id] ?? {};
                    const dest = destinazioneDi(s);
                    const oid = s.orderId ?? commessaBolla;
                    const wid = s.warehouseId ?? ddt.warehouse_id;
                    const tipo = s.tipo ?? "ingresso";
                    const poiScelto = rigaOrdineDi(r, s);
                    const destinazioniPreviste = controlloOrdini.data?.righe.find((i) => i.id === poiScelto)?.destinazioni_previste ?? [];
                    const residuiDestinazione = poiScelto ? residuiDestinazioni.data?.[poiScelto] : undefined;
                    const articoli =
                      (dest === "cantiere"
                        ? catalogo.data?.commessa.filter(
                            (a) => a.order_id === oid,
                          )
                        : catalogo.data?.stock.filter(
                            (a) => a.warehouse_id === wid,
                          )) ?? [];
                    const valore = articoloDi(r, s);
                    // In cantiere l'articolo della riga d'ordine vince sempre: sceglierne un altro non avrebbe effetto.
                    const articoloFisso = dest === "cantiere" && !!poiScelto && !!articoloNoto(r, s);
                    // Un articolo dal nome quasi uguale («Mattoni forati» per «Mattoni forati 12cm»): si
                    // indica sotto la scelta e va in cima all'elenco, perché non nasca un doppione.
                    const simile =
                      tipo !== "servizio" && (valore === "" || valore === "__nuovo__")
                        ? articoloSimile({ descrizione: r.descrizione, unita_misura: r.unita_misura }, articoli)
                        : null;
                    const articoliOrdinati = simile ? [simile, ...articoli.filter((a) => a.id !== simile.id)] : articoli;
                    return (
                      <li
                        className={`space-y-3 rounded-md border px-2.5 py-2 ${selezione.has(r.id) ? "border-primary/40 bg-primary/5" : ""}`}
                        key={r.id}
                      >
                        <label className="flex cursor-pointer items-start gap-2 text-sm font-medium">
                          <input
                            type="checkbox"
                            className="mt-1 h-4 w-4"
                            checked={selezione.has(r.id)}
                            disabled={salva.isPending}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setSelezione((p) => {
                                const n = new Set(p);
                                if (checked) n.add(r.id);
                                else n.delete(r.id);
                                return n;
                              });
                              if (checked) proponiRiga(r.id);
                              setConfermo(false);
                            }}
                          />
                          <span>
                            {r.descrizione}
                            <span className="block text-xs font-normal text-muted-foreground">
                              {t("Da confermare:")}{" "}
                              {numero(residui.get(r.id) ?? 0)}{" "}
                              {r.unita_misura || t("· unità da correggere")}
                              {/* Collegata a un ordine, il prezzo intanto è quello dell'ordine. */}
                              {r.prezzo_unitario == null && !poiScelto
                                ? ` ${t("· Prezzo da definire")}`
                                : ""}
                            </span>
                          </span>
                        </label>
                        {selezione.has(r.id) && (
                          <fieldset
                            className="space-y-3"
                            disabled={salva.isPending}
                          >
                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.5fr)]">
                              <label className="space-y-1 text-xs">
                                {tipo === "reso" ? t("Quantità resa") : t("Quantità accettata")}
                                <Input
                                  aria-label={t("Quantità consegnata {descrizione}", { descrizione: String(r.descrizione ?? "") })}
                                  aria-invalid={erroriQuantita.has(r.id) || undefined}
                                  aria-describedby={erroriQuantita.has(r.id) ? `${r.id}-errore-quantita` : undefined}
                                  inputMode="decimal"
                                  value={
                                    s.quantita ??
                                    testoDelNumero(residui.get(r.id) ?? 0)
                                  }
                                  onChange={(e) =>
                                    cambia(r.id, { quantita: e.target.value })
                                  }
                                />
                                {erroriQuantita.has(r.id) && <p role="alert" id={`${r.id}-errore-quantita`} className="text-xs text-destructive">{erroriQuantita.get(r.id)}</p>}
                              </label>
                              <label className="space-y-1 text-xs">
                                {t("Operazione")}
                                <UniformSelect
                                  className={input}
                                  value={tipo}
                                  onChange={(e) =>
                                    cambia(r.id, {
                                      tipo: e.target.value as Scelta["tipo"],
                                    })
                                  }
                                >
                                  <option value="ingresso">
                                    {t("Merce ricevuta")}
                                  </option>
                                  <option value="reso">
                                    {t("Reso al fornitore")}
                                  </option>
                                  <option value="servizio">
                                    {t("Servizio / noleggio")}
                                  </option>
                                </UniformSelect>
                              </label>
                              <label className="space-y-1 text-xs">
                                {t("Destinazione")}
                                <UniformSelect
                                  className={input}
                                  value={dest}
                                  onChange={(e) =>
                                    cambia(r.id, {
                                      destinazione: e.target
                                        .value as Scelta["destinazione"],
                                      articolo: "",
                                    })
                                  }
                                >
                                  <option value="cantiere">{t("Cantiere")}</option>
                                  {permessi.canEditWarehouse &&
                                    (!nessunMagazzino ||
                                      dest === "magazzino") && (
                                      <option value="magazzino">
                                        {t("Magazzino")}
                                      </option>
                                    )}
                                </UniformSelect>
                              </label>
                              <div className="min-w-0 text-xs">
                                <span className="block">{dest === "cantiere" ? t("Commessa") : t("Magazzino")}</span>
                                {dest === "cantiere" ? (
                                  <OrderSelectCombobox
                                    companyId={ddt.company_id}
                                    value={oid ?? undefined}
                                    placeholder={t("Scegli una commessa")}
                                    ariaLabel={t("Commessa")}
                                    filtroIniziale="all"
                                    compatto
                                    onChange={(id) =>
                                      cambia(r.id, { orderId: id, articolo: "" })
                                    }
                                  />
                                ) : (
                                  <WarehouseSelect
                                    value={wid}
                                    onChange={(id) =>
                                      cambia(r.id, {
                                        warehouseId: id ?? "",
                                        articolo: "",
                                      })
                                    }
                                  />
                                )}
                              </div>
                            </div>
                            {tipo !== "servizio" && <div className={cn("grid gap-2", tipo === "ingresso" && !!controlloOrdini.data?.righe.length && "sm:grid-cols-2")}>
                              {tipo === "ingresso" && !!controlloOrdini.data?.righe.length && <label className="block min-w-0 space-y-1 text-xs">{t("Riga d'ordine")}
                                <UniformSelect className={input} title={controlloOrdini.data.righe.find((i) => i.id === poiScelto)?.description ?? undefined} aria-label={t("Ordine per {descrizione}", { descrizione: String(r.descrizione ?? "") })} value={poiScelto ?? "__fuori__"} onChange={(e) => {
                                  const item = controlloOrdini.data?.righe.find((i) => i.id === e.target.value);
                                  const po = controlloOrdini.data?.ordini.find((o) => o.id === item?.purchase_order_id);
                                  cambia(r.id, { ordineAcquisto: e.target.value, ...(po?.order_id ? { orderId: po.order_id } : {}), articolo: "" });
                                }}>
                                  <option value="__fuori__">{t("Articolo fuori ordine")}</option>
                                  {controlloOrdini.data.righe.map((i) => <option key={i.id} value={i.id}>{t("{oda_number} · {description} · residuo {valore} {unit_of_measure}", { oda_number: String(i.oda_number ?? ""), description: String(i.description ?? ""), valore: String(numero(Math.max(0, Number(i.quantity) - Number(i.quantity_received ?? 0))) ?? ""), unit_of_measure: String(i.unit_of_measure ?? "") })}</option>)}
                                </UniformSelect>
                                {controlloOrdini.data.ordini.length > 1 && <span className="block text-muted-foreground">{t("Puoi confermare una parte su un ordine e attribuire il residuo a un altro, senza duplicare la bolla.")}</span>}
                              </label>}
                              {tipo === "reso" ? (
                                <label className="block space-y-1 text-xs">
                                  {t("Consegna originale")}
                                  <UniformSelect
                                    className={input}
                                    value={s.origine ?? ""}
                                    onChange={(e) => {
                                      const c = (origini.data ?? []).find((x) => x.id === e.target.value);
                                      cambia(r.id, c
                                        ? { origine: c.id, destinazione: c.destinazione, orderId: c.order_id ?? undefined, warehouseId: c.warehouse_id ?? undefined }
                                        : { origine: "" });
                                    }}
                                  >
                                    <option value="">
                                      {t("Scegli la consegna da rendere")}
                                    </option>
                                    {(origini.data ?? [])
                                      .map((c) => ({ c, rendibile: Number(c.quantita) - (c.resi ?? []).reduce((n, x) => n + Number(x.quantita), 0) }))
                                      .filter(({ c, rendibile }) =>
                                        (rendibile > 0 || c.id === s.origine) &&
                                        String(c.unita_misura ?? "").trim().toLowerCase() === String(r.unita_misura ?? "").trim().toLowerCase())
                                      // Prima le consegne dello stesso articolo della riga.
                                      .sort((a, b) => Number(b.c.ddt_righe?.descrizione === r.descrizione) - Number(a.c.ddt_righe?.descrizione === r.descrizione))
                                      .map(({ c, rendibile }) => (
                                        <option key={c.id} value={c.id}>
                                          {t("Bolla {numero} del {data} · {articolo} · {luogo} · si possono rendere {q} {um}", {
                                            numero: c.ddt_ricezione?.numero_ddt || t("senza numero"),
                                            data: new Date(c.created_at).toLocaleDateString(intlCampo()),
                                            articolo: c.ddt_righe?.descrizione || t("Articolo"),
                                            luogo: c.destinazione === "cantiere" ? c.orders?.order_code || t("Cantiere") : c.warehouses?.name || t("Magazzino"),
                                            q: String(numero(rendibile) ?? ""),
                                            um: c.unita_misura,
                                          })}
                                        </option>
                                      ))}
                                  </UniformSelect>
                                </label>
                              ) : (
                                <label className="block min-w-0 space-y-1 text-xs">
                                  {dest === "cantiere"
                                    ? t("Articolo della commessa")
                                    : t("Articolo di magazzino")}
                                  <UniformSelect
                                    className={input}
                                    value={valore}
                                    aria-invalid={mancaArticolo(r) || undefined}
                                    aria-describedby={mancaArticolo(r) ? `${r.id}-errore-articolo` : undefined}
                                    disabled={!catalogo.isSuccess || articoloFisso || (dest === "magazzino" && !wid)}
                                    title={articoloFisso ? t("È l'articolo della riga d'ordine") : undefined}
                                    onChange={(e) =>
                                      cambia(r.id, { articolo: e.target.value })
                                    }
                                  >
                                    <option value="">
                                      {dest === "magazzino" && !wid ? t("Scegli prima il magazzino") : t("Scegli un articolo o creane uno nuovo")}
                                    </option>
                                    {!articoloAltrove(r, s) && <option value="__nuovo__">
                                      {t("+ Crea nuovo articolo dalla bolla")}
                                    </option>}
                                    {articoliOrdinati.map((a) => (
                                      <option value={a.id} key={a.id}>
                                        {a.name} ·{" "}
                                        {a.unita_misura ||
                                          t("unità da confermare")}
                                      </option>
                                    ))}
                                  </UniformSelect>
                                  {/* Dice dove intervenire prima del clic su Conferma; non blocca, decide il database. */}
                                  {mancaArticolo(r) && (
                                    <p role="alert" id={`${r.id}-errore-articolo`} className="text-xs text-destructive">
                                      {dest === "cantiere"
                                        ? t("Scegli l’articolo della commessa, oppure «Crea nuovo articolo dalla bolla».")
                                        : t("Scegli l’articolo di magazzino, oppure «Crea nuovo articolo dalla bolla».")}
                                    </p>
                                  )}
                                  {!valore && articoloAltrove(r, s) && (
                                    <span className="block text-muted-foreground">{t("L’articolo di questa riga d’ordine è in un altro magazzino: scegli quel magazzino, o un articolo che c’è già qui.")}</span>
                                  )}
                                  {!valore && !articoloAltrove(r, s) && !!poiScelto && !!rigaNonMerce(r.descrizione) && (
                                    <span className="block text-muted-foreground">{t("Se non è merce scegli «Servizio / noleggio»: sull’ordine resta da ricevere.")}</span>
                                  )}
                                  {simile && (
                                    <span className="flex flex-wrap items-center gap-x-2 text-orange-800">
                                      {t("C'è già «{nome}» ({um}): è lo stesso materiale?", { nome: simile.name, um: simile.unita_misura ?? "" })}
                                      <button
                                        type="button"
                                        className="font-medium underline"
                                        onClick={() => cambia(r.id, { articolo: simile.id })}
                                      >
                                        {t("Usa questo")}
                                      </button>
                                    </span>
                                  )}
                                </label>
                              )}
                            </div>}
                            {tipo === "ingresso" && destinazioniPreviste.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                <span className="text-muted-foreground">{t("Destinazioni previste")}</span>
                                {destinazioniPreviste.map(d => {
                                  const residue = residuiDestinazione?.destinazioni.find(x => x.tipo === d.tipo && x.id === d.id);
                                  return (
                                  <Button key={`${d.tipo}:${d.id}`} type="button" size="sm" variant="outline"
                                    className="h-7 px-2 text-xs"
                                    disabled={d.tipo === "magazzino" && !permessi.canEditWarehouse}
                                    aria-pressed={d.tipo === "commessa" ? dest === "cantiere" && oid === d.id : dest === "magazzino" && wid === d.id}
                                    onClick={() => cambia(r.id, {
                                      destinazione: d.tipo === "commessa" ? "cantiere" : "magazzino",
                                      orderId: d.tipo === "commessa" ? d.id : undefined,
                                      warehouseId: d.tipo === "magazzino" ? d.id : undefined,
                                      articolo: "",
                                    })}>
                                    {d.nome ?? (d.tipo === "commessa" ? t("Cantiere") : t("Magazzino"))} · {
                                      residue ? t("{residua} da consegnare", { residua: String(numero(residue.residua) ?? "") }) : numero(d.quantita)
                                    }
                                    {!!residue?.eccedenza && ` ${t("· {eccedenza} in più", { eccedenza: String(numero(residue.eccedenza) ?? "") })}`}
                                  </Button>
                                );})}
                                {(residuiDestinazione?.da_verificare || !!residuiDestinazione?.fuori_piano) && (
                                  <p className="basis-full text-orange-800 dark:text-orange-300">
                                    {residuiDestinazione.non_attribuita > 0
                                      ? `${t("{non_attribuita} ricevuti con destinazione da attribuire.", { non_attribuita: String(numero(residuiDestinazione.non_attribuita) ?? "") })} `
                                      : residuiDestinazione.da_verificare ? `${t("Verifica le quantità registrate.")} ` : ""}
                                    {residuiDestinazione.fuori_piano > 0 && t("{fuori_piano} consegnati fuori piano.", { fuori_piano: String(numero(residuiDestinazione.fuori_piano) ?? "") })}
                                  </p>
                                )}
                                {residuiDestinazioni.isError && <p className="basis-full text-muted-foreground">{t("Residui per destinazione da verificare.")}</p>}
                              </div>
                            )}
                            {(() => {
                              // Senza commessa della bolla (o con quella nel cestino) la commessa va scelta riga
                              // per riga: scelta una, si offre di usarla per le altre righe spuntate ancora senza.
                              const altre = dest === "cantiere" && s.orderId && !commessaBolla
                                ? [...selezione].filter((id) => id !== r.id && destinazioneDi(scelte[id] ?? {}) === "cantiere" && !scelte[id]?.orderId)
                                : [];
                              return altre.length > 0 ? (
                                <button
                                  type="button"
                                  className="text-xs font-medium text-primary underline"
                                  onClick={() => altre.forEach((id) => cambia(id, { orderId: s.orderId, articolo: "" }))}
                                >
                                  {altre.length === 1
                                    ? t("Usa questa commessa anche per l'altra riga spuntata")
                                    : t("Usa questa commessa anche per le altre {n} righe spuntate", { n: altre.length })}
                                </button>
                              ) : null;
                            })()}
                            {aMatricola(r, s) && (
                              <label className="block space-y-1 text-xs">
                                {t("Matricole, una per riga")}
                                <textarea rows={3} className="w-full rounded-md border bg-background p-2 font-mono text-xs"
                                  aria-label={t("Matricole di {descrizione}", { descrizione: String(r.descrizione ?? "") })}
                                  value={s.matricole ?? ""} onChange={(e) => cambia(r.id, { matricole: e.target.value })} />
                                <span className={matricoleGiuste(leggiMatricole(s.matricole), quantitaDi(r, s)) ? "text-muted-foreground" : "text-orange-800"}>
                                  {t("{lette} di {n} matricole, tutte diverse.", { lette: leggiMatricole(s.matricole).length, n: numero(quantitaDi(r, s) || 0) })}
                                </span>
                              </label>
                            )}
                            {catalogo.isError && (
                              <p
                                role="alert"
                                className="text-xs text-destructive"
                              >
                                {t("Articoli non disponibili.")}{" "}
                                <button
                                  type="button"
                                  className="underline"
                                  onClick={() => void catalogo.refetch()}
                                >
                                  {t("Riprova")}
                                </button>
                              </p>
                            )}
                            {tipo !== "servizio" && serveUnita(r, s) && (
                              <label className="flex items-start gap-2 text-xs">
                                <input
                                  type="checkbox"
                                  checked={!!s.unita}
                                  onChange={(e) =>
                                    cambia(r.id, { unita: e.target.checked })
                                  }
                                />
                                {t("Se l’articolo non ha un’unità registrata, confermo che è")}{" "}
                                {r.unita_misura ||
                                  t("quella da correggere sulla bolla")}
                                .
                              </label>
                            )}
                            {superaOrdine(r, s) && (
                                <label className="flex items-start gap-2 text-xs">
                                  <input
                                    type="checkbox"
                                    checked={!!s.eccedenza}
                                    onChange={(e) =>
                                      cambia(r.id, {
                                        eccedenza: e.target.checked,
                                      })
                                    }
                                  />
                                  {t("Accetto l’eventuale quantità in più rispetto all’OdA.")}
                                </label>
                              )}
                            {tipo === "ingresso" && (s.altraConsegna || merceGiaCaricata(salva.error?.message)) && (
                              <AltraConsegna checked={!!s.altraConsegna} onChange={(v) => cambia(r.id, { altraConsegna: v })} disabled={salva.isPending} />
                            )}
                          </fieldset>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {/* Le azioni compaiono quando c'è qualcosa da confermare. */}
                {selezione.size > 0 && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border bg-muted/30 p-2.5">
                    <label className="flex min-w-0 flex-1 basis-72 items-start gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4"
                        checked={confermo}
                        disabled={!righeDaInviare.length || erroriQuantita.size > 0 || matricoleMancanti || salva.isPending}
                        onChange={(e) => setConfermo(e.target.checked)}
                      />
                      {t("Ho controllato quantità, destinazione e articoli delle righe selezionate.")}
                    </label>
                    <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
                      {articoloDaScegliere && <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={salva.isPending}
                        onClick={() => {
                          setScelte((p) => ({
                            ...p,
                            ...Object.fromEntries(
                              // Solo dove l'articolo manca: chi ne ha già uno non si duplica.
                              aperte.filter(mancaArticolo)
                                .map((r) => [r.id, { ...p[r.id], articolo: "__nuovo__" }]),
                            ),
                          }));
                          setConfermo(false);
                        }}
                      >
                        {t("Crea nuovi articoli per le selezionate")}
                      </Button>}
                      <Button
                        type="button"
                        size="sm"
                        disabled={
                          !confermo ||
                          !righeDaInviare.length ||
                          erroriQuantita.size > 0 ||
                          matricoleMancanti ||
                          salva.isPending ||
                          riprendi.isPending || !!pendente || erroreArchivio || !archivioCaricato || !chiaveOperazione ||
                          !catalogo.isSuccess
                        }
                        onClick={() => salva.mutate()}
                      >
                        {salva.isPending && (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        )}
                        {t(righeDaInviare.length === 1 ? "Conferma {n} consegna" : "Conferma {n} consegne", { n: righeDaInviare.length })}
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
            {!aperte.length && !consegne.data?.length && (
              <p className="text-sm text-muted-foreground">
                {!(righe.data ?? []).length ? t("Aggiungi prima le righe e le quantità nella sezione Merce sulla bolla. Potrai poi abbinarle all'ordine e confermare la consegna qui.") : t("Le righe non hanno quantità da confermare, oppure sono già state ricevute con la procedura precedente.")}
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
