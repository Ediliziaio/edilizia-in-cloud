import { useIsMobile } from "@/hooks/use-mobile";
import { NuovaAttivitaCollegata } from "@/components/attivita/NuovaAttivitaCollegata";
import { quantitaOmogenea, quantitaRicevutaLegacy, formattaQuantitaPerUnita } from "@/lib/ddt/quantitaPerUnita";
import type * as React from "react";
import { BOTTONE_SECONDARIO, TestataScheda } from "@/components/orders/TestataScheda";
import "@/components/ui/fish-agent-pipeline.css"; // il quadratino arancione dell'icona accanto al titolo
import { useConsegneDDT } from "@/hooks/useConsegneDDT";
import { PaginaDocumentoGenerale, percorsoDocumentoGenerale, useAspettoOperativo } from "@/components/orders/generali/design/ContestoOperativo";
import { ricezioneNonAllineata } from "@/lib/magazzino/ricezioneNonAllineata";
import { useFileDDT } from "@/hooks/useFileDDT";
import { useQueryClient } from "@tanstack/react-query";
import { riceviResiduoOda } from "@/lib/orders/riceviResiduoOda";
// ============================================================================
// DDTRicezioneDetail — la scheda di una bolla ricevuta
// ----------------------------------------------------------------------------
// Una bolla risponde a quattro domande, e la pagina le pone in quest'ordine:
//
//   1. CHE COSA È ARRIVATO    le righe della merce, col prezzo, correggibili a
//                             mano. È la prima cosa che si guarda su una bolla.
//   2. COM'ERA IL DOCUMENTO   «Documenti della bolla»: l'originale e gli allegati
//                             (le righe si correggono guardandolo).
//   3. TORNA CON L'ORDINE?    ricezioni per articolo e articoli dell'ODA, con
//                             le quantità che mancano.
//   4. CHI L'HA PORTATA       corriere, mezzo, autista, orari.
//   5. CHI L'HA PRESA         ricevente, firma, non conformità, danni.
//
//   Testata: numero, data, righe della merce, stato, e le azioni
//            (verifica / non conforme / modifica).
//   Colonna destra: collegamenti (ordini, fornitore, commesse, destinazione,
//            fattura e confronto prezzi — modificabili), chi l'ha portata, chi
//            l'ha presa, storia.
//
// 29/10/2026 — Prima l'ordine era un altro: il file, gli allegati, il corriere,
// la targa, l'autista, e la merce al sesto posto. Il corriere veniva prima di
// quello che era arrivato. Le righe, poi, erano in sola lettura: l'AI scriveva
// e nessuno poteva correggere.
// ============================================================================

import { useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useDentroPopupDocumento, useIdDocumento, useNavigaDocumento, useParametriDocumento } from "@/lib/orders/documentoPopup";
import { format } from "date-fns";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DDTRigheCard } from "@/components/ddt/DDTRigheCard";
import { DocumentiBollaCard } from "@/components/ddt/DocumentiBollaCard";
import { RileggiOriginaleBolla } from "@/components/ddt/RileggiOriginaleBolla";
import { ConsegneDDTCard } from "@/components/ddt/ConsegneDDTCard";
import { ControlloOrdiniDDTCard } from "@/components/ddt/ControlloOrdiniDDTCard";
import { OriginaliConfronto } from "@/components/fatturazione/OriginaliConfronto";
import { useOriginaliConfronto } from "@/hooks/useConfrontoFattura";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CLASSE_DIALOG_CONFRONTO } from "@/components/acquisti/RiepilogoConfronto";
import { ArrivoPosizioniPanel } from "@/components/ddt/ArrivoPosizioniPanel";
import { CollegamentiDDTCard, TimelineBolla } from "@/components/ddt/CollegamentiDDTCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { numeroScritto, testoDelNumero } from "@/lib/parseDecimalIT";
import { unitaConsumoConfrontabile } from "@/lib/distinta/consumiMateriali";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ArrowLeft, FileCheck, Loader2, Truck, FileText,
  Package, Plus, CheckCircle2, Trash2, Edit3, Save, X, ExternalLink,
  Camera, User, Phone, Clock, MapPin, AlertTriangle, ShieldCheck,
  FilePlus2, Calendar, PenLine, ArrowLeftRight, MoreHorizontal,
  Maximize2,
  PackageCheck,
} from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import {
  useDDTRicezioneDetail,
  useDDTRicezioneMutations,
  useDDTAttachments,
  useDDTRighe,
  type DDTStato,
  type DDTAttachment,
} from "@/hooks/useDDTRicezione";
import { useRigheOrdineDDT } from "@/hooks/useRigheOrdineDDT";
import { WarehouseSelect } from "@/components/warehouse/WarehouseSelect";
import { DDTStatusBadge } from "@/components/ddt/DDTStatusBadge";
import { arrivoBolla } from "@/lib/ddt/arrivoBolla";
import { useQuoteRicezioniDDT } from "@/hooks/useQuoteRicezioniDDT";
import { conSigla } from "@/lib/orders/conSigla";
import { cn } from "@/lib/utils";
import { useT, intlCampo, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

// Fallback icon import name — lucide-react's signature icon is exported as
// `Signature` but to avoid clashes with the DOM type we alias locally.
// Note: "SignatureIcon" above comes from the same import line as a fallback.

const QUALITY_LABELS: Record<string, string> = {
  ok: "OK",
  damaged: "Danneggiato",
  partial: "Parziale",
  pending: "In verifica",
};

const QUALITY_COLORS: Record<string, string> = {
  ok: "bg-emerald-100 text-emerald-800",
  damaged: "bg-rose-100 text-rose-800",
  partial: "bg-orange-50 text-orange-800",
  pending: "bg-muted text-muted-foreground",
};

export default function DDTRicezioneDetail() {
  return <PaginaDocumentoGenerale><ContenutoDDTRicezioneDetail /></PaginaDocumentoGenerale>;
}

function ContenutoDDTRicezioneDetail() {
  const t = useT();
  const queryClient = useQueryClient();
  const { ddtId: ddtIdIndirizzo } = useParams();
  const ddtId = useIdDocumento(ddtIdIndirizzo);
  const navigate = useNavigaDocumento();
  const inPopup = useDentroPopupDocumento();
  const telefono = useIsMobile();
  const parametri = useParametriDocumento();
  // L1, 07/12/2026: dal caricamento della bolla (?conferma=1) si arriva sulla conferma già proposta.
  const daCaricamento = parametri.get("conferma") === "1";
  const portatoAlleConsegne = useRef(false);
  const [confrontoAperto, setConfrontoAperto] = useState(() => parametri.get("confronto") === "ordini");
  const [originaleAperto, setOriginaleAperto] = useState(false);
  const confermaVerifica = useConfirm();
  const ordineOrigine = parametri.get("confronto") === "ordini" ? parametri.get("oda") : null;
  const aspettoGenerale = useAspettoOperativo();
  const { ddt, isLoading, isError: erroreDDT, refetch: rileggiDDT, receipts, isReceiptsLoading, isReceiptsError } = useDDTRicezioneDetail(ddtId);
  const fileDocumento = useFileDDT(ddt);
  // Si decide dalla scheda già letta, non dalla lettura del file: le colonne non si spostano mentre arriva.
  const conOriginale = !!ddt?.ddt_file_url;
  const originaliDocumento = useOriginaliConfronto(ddt?.company_id ?? "", (originaleAperto || (conOriginale && !telefono)) && ddt ? {
    id: ddt.id, tipo: "ddt", numero: ddt.numero_ddt, data: ddt.data_ricezione,
    fornitore: "", collegato: true, righe: [], bolle: [], avviso: null, dati: { ...ddt },
  } : undefined);
  const consegneDocumento = useConsegneDDT(ddt?.company_id ?? "",ddtId ?? "");
  const quoteRicezioni = useQuoteRicezioniDDT(ddt?.company_id ?? "", ddtId ?? "");
  const destinazioneMista = new Set((consegneDocumento.data ?? []).filter(c=>c.tipo!=="servizio").map(c=>c.destinazione)).size>1;
  const { updateDDT, deleteDDT, createGoodsReceipt, deleteGoodsReceipt } =
    useDDTRicezioneMutations(ddt?.purchase_order_id ?? null);
  const {
    uploadMainDDT,
    uploadAttachments,
    uploadSignature,
    deleteAttachment,
  } = useDDTAttachments(ddtId);

  const po = ddt?.purchase_orders;
  // Le righe servono già alla card della merce: stessa chiave di query, quindi
  // qui non parte nessuna chiamata in più.
  const { data: righeMerce = [] } = useDDTRighe(ddtId);
  // L6, 07/12/2026: una bolla con le sue righe si carica solo dalla conferma della consegna.
  // Il «Ricevi» per articolo dell'ordine resta per le bolle storiche senza righe; il database
  // lo rifiuterebbe comunque (a_goods_receipt_bolla_con_righe, ricezione_ddt_legacy_guard).
  const bollaConRighe = righeMerce.length > 0;
  // Il fornitore sta sulla bolla dal 29/10/2026: una bolla senza ordine
  // d'acquisto lo ha solo lì. Prima la colonna propria, poi l'ODA.
  const fornitoreNome = ddt?.suppliers?.name ?? po?.suppliers?.name ?? null;
  const { data: poItems = [], isLoading: isItemsLoading, isError: erroreRigheOrdine } = useRigheOrdineDDT(ddt?.company_id, po?.id);

  // ── Edit header state ────────────────────────────────────
  const [isEditingHeader, setIsEditingHeader] = useState(false);
  const [editHeader, setEditHeader] = useState<{
    numero_ddt: string;
    data_ricezione: string;
    stato: DDTStato;
    quantita_ricevuta: string;
    warehouse_id: string | null;
    note: string;
  } | null>(null);

  const startEditHeader = () => {
    if (!ddt) return;
    setEditHeader({
      numero_ddt: ddt.numero_ddt,
      data_ricezione: ddt.data_ricezione,
      stato: ddt.stato,
      quantita_ricevuta: testoDelNumero(ddt.quantita_ricevuta),
      warehouse_id: ddt.warehouse_id ?? null,
      note: ddt.note ?? "",
    });
    setIsEditingHeader(true);
  };

  const saveEditHeader = () => {
    if (!ddt || !editHeader) return;
    if (!editHeader.numero_ddt.trim()) {
      toast.error(t("Numero bolla obbligatorio"));
      return;
    }
    const quantitaScritta = numeroScritto(editHeader.quantita_ricevuta) ?? 0;
    if (Number.isNaN(quantitaScritta)) {
      toast.error(t("Quantità non valida"));
      return;
    }
    updateDDT.mutate(
      {
        id: ddt.id,
        updates: {
          numero_ddt: editHeader.numero_ddt.trim(),
          data_ricezione: editHeader.data_ricezione,
          stato: editHeader.stato,
          quantita_ricevuta: quantitaRicevutaLegacy(righeMerce, quantitaScritta),
          warehouse_id: editHeader.warehouse_id,
          note: editHeader.note.trim() || null,
        },
      },
      {
        onSuccess: () => {
          setIsEditingHeader(false);
          setEditHeader(null);
        },
      }
    );
  };

  const handleDelete = () => {
    if (!ddt) return;
    if (!confirm(t("Eliminare la bolla {numero_ddt}? L'operazione non è reversibile.", { numero_ddt: String(ddt.numero_ddt ?? "") }))) return;
    deleteDDT.mutate(ddt.id, {
      onSuccess: () => {
        if (po?.id) navigate(`/azienda/ordini-acquisto/${po.id}`);
        else navigate("/azienda/ordini?tab=ddt");
      },
    });
  };

  // ── Consegna (corriere / autista) edit state ──────────────
  const [isEditingConsegna, setIsEditingConsegna] = useState(false);
  const [editConsegna, setEditConsegna] = useState<{
    /** Stringa vuota = «non si sa»: il campo nel database resta NULL. */
    trasporto_a_cura_di: string;
    porto: string;
    corriere: string;
    targa_mezzo: string;
    autista_nome: string;
    autista_telefono: string;
    ora_arrivo: string; // HH:mm locale
    ora_partenza: string; // HH:mm locale
  } | null>(null);

  const startEditConsegna = () => {
    if (!ddt) return;
    const toHM = (iso: string | null | undefined) => {
      if (!iso) return "";
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return "";
      return format(d, "HH:mm");
    };
    setEditConsegna({
      trasporto_a_cura_di: ddt.trasporto_a_cura_di ?? "",
      porto: ddt.porto ?? "",
      corriere: ddt.corriere ?? "",
      targa_mezzo: ddt.targa_mezzo ?? "",
      autista_nome: ddt.autista_nome ?? "",
      autista_telefono: ddt.autista_telefono ?? "",
      ora_arrivo: toHM(ddt.ora_arrivo ?? null),
      ora_partenza: toHM(ddt.ora_partenza ?? null),
    });
    setIsEditingConsegna(true);
  };

  const saveEditConsegna = () => {
    if (!ddt || !editConsegna) return;
    const base = ddt.data_ricezione;
    const isoFromHM = (hm: string) => {
      if (!hm) return null;
      try {
        return new Date(`${base}T${hm}:00`).toISOString();
      } catch {
        return null;
      }
    };
    updateDDT.mutate(
      {
        id: ddt.id,
        updates: {
          trasporto_a_cura_di:
            (editConsegna.trasporto_a_cura_di || null) as "fornitore" | "noi" | "terzi" | null,
          porto: (editConsegna.porto || null) as "franco" | "assegnato" | null,
          corriere: editConsegna.corriere.trim() || null,
          targa_mezzo: editConsegna.targa_mezzo.trim().toUpperCase() || null,
          autista_nome: editConsegna.autista_nome.trim() || null,
          autista_telefono: editConsegna.autista_telefono.trim() || null,
          ora_arrivo: isoFromHM(editConsegna.ora_arrivo),
          ora_partenza: isoFromHM(editConsegna.ora_partenza),
        },
      },
      {
        onSuccess: () => {
          setIsEditingConsegna(false);
          setEditConsegna(null);
        },
      }
    );
  };

  // ── Ricevente + non conformità edit ──────────────────────
  const [editRicevutoDa, setEditRicevutoDa] = useState("");
  const [editNonConf, setEditNonConf] = useState("");
  const [editHasDamages, setEditHasDamages] = useState(false);
  const [isEditingQC, setIsEditingQC] = useState(false);

  const startEditQC = () => {
    if (!ddt) return;
    setEditRicevutoDa(ddt.ricevuto_da_nome ?? "");
    setEditNonConf(ddt.non_conformita ?? "");
    setEditHasDamages(!!ddt.has_damages);
    setIsEditingQC(true);
  };

  const saveEditQC = () => {
    if (!ddt) return;
    updateDDT.mutate(
      {
        id: ddt.id,
        updates: {
          ricevuto_da_nome: editRicevutoDa.trim() || null,
          non_conformita: editNonConf.trim() || null,
          has_damages: editHasDamages,
          // Se c'è non conformità e non è già non_conforme, aggiorna stato
          ...(editHasDamages && ddt.stato !== "non_conforme"
            ? { stato: "non_conforme" as DDTStato }
            : {}),
        },
      },
      { onSuccess: () => setIsEditingQC(false) }
    );
  };

  // ── Firma upload ─────────────────────────────────────────
  const signatureRef = useRef<HTMLInputElement>(null);
  const onSignatureClick = () => signatureRef.current?.click();

  // ── Quick action: segna verificato ────────────────────────
  const markVerified = async () => {
    if (!ddt || ddt.stato === "verificato" || updateDDT.isPending) return;
    if (!(await confermaVerifica({
      title: t("Segnare la bolla come verificata?"),
      description: t("Conferma che hai controllato la bolla e che la merce è conforme."),
      confirmLabel: t("Segna verificato"),
    }))) return;
    updateDDT.mutate({
      id: ddt.id,
      updates: { stato: "verificato" },
    });
  };

  const markNonConforme = () => {
    if (!ddt) return;
    updateDDT.mutate({
      id: ddt.id,
      updates: { stato: "non_conforme", has_damages: true },
    });
    setIsEditingQC(true);
    setEditHasDamages(true);
    setEditRicevutoDa(ddt.ricevuto_da_nome ?? "");
    setEditNonConf(ddt.non_conformita ?? "");
  };

  // ── Goods receipts ───────────────────────────────────────
  const [receiveItemId, setReceiveItemId] = useState<string | null>(null);
  const [receiveQty, setReceiveQty] = useState("");
  const [ricezioneOdaInCorso, setRicezioneOdaInCorso] = useState(false);
  const [receiveQuality, setReceiveQuality] = useState<
    "ok" | "damaged" | "partial" | "pending"
  >("ok");
  const [receiveNotes, setReceiveNotes] = useState("");

  const selectedItem = useMemo(
    () => poItems.find((i) => i.id === receiveItemId) || null,
    [poItems, receiveItemId]
  );

  const itemPendingQty = (it: (typeof poItems)[number]) => {
    const qty = Number(it.quantity) || 0;
    const recv = Number(it.quantity_received) || 0;
    return Math.max(0, Math.round((qty - recv) * 1000) / 1000);
  };

  /**
   * Quello che non torna fra la bolla e l'ordine. Prima bisognava dedurlo
   * scorrendo tutti gli articoli e confrontando due numeri a testa: nessuno lo
   * faceva, e una consegna incompleta passava liscia.
   */
  const scostamenti = useMemo(() => {
    const incompleti = poItems.filter((it) => {
      const qty = Number(it.quantity) || 0;
      const recv = Number(it.quantity_received) || 0;
      return Math.max(0, qty - recv) > 0;
    });
    return {
      nonAllineato: poItems.some((it) => ricezioneNonAllineata(it, receipts)),
      mancanti: incompleti.reduce((s, it) => {
        const qty = Number(it.quantity) || 0;
        const recv = Number(it.quantity_received) || 0;
        return s + Math.max(0, qty - recv);
      }, 0),
      articoliIncompleti: incompleti.length,
      // Senza articoli d'ordine non c'è niente a cui abbinare le righe: dirlo
      // sarebbe un allarme per una cosa che non si può fare.
      righeNonAbbinate:
        poItems.length > 0
          ? righeMerce.filter((r) => !r.purchase_order_item_id && !r.order_item_id).length
          : 0,
    };
  }, [poItems, righeMerce, receipts]);

  const openReceiveFor = (itemId: string) => {
    if (ddt?.destinazione === "cantiere") return;
    const it = poItems.find((x) => x.id === itemId);
    if (!it || isReceiptsLoading || isReceiptsError) return;
    if (!po || !["inviato", "confermato", "parziale"].includes(po.status)) {
      toast.error(t("Verifica e conferma l’ordine prima di registrare una ricezione."));
      return;
    }
    if (it.order_item_id && ricezioneNonAllineata(it, receipts)) {
      toast.error(t("Ricezione già registrata: verifica il riepilogo OdA prima di aggiungere altra merce."));
      return;
    }
    setReceiveItemId(itemId);
    setReceiveQty(testoDelNumero(itemPendingQty(it) || 1));
    setReceiveQuality("ok");
    setReceiveNotes("");
  };

  const submitReceive = () => {
    if (!ddt || ddt.destinazione === "cantiere" || !selectedItem || isReceiptsLoading || isReceiptsError) return;
    if (!po || !["inviato", "confermato", "parziale"].includes(po.status)) {
      toast.error(t("Lo stato dell’ordine non consente nuove ricezioni."));
      return;
    }
    if (selectedItem.order_item_id && ricezioneNonAllineata(selectedItem, receipts)) {
      toast.error(t("Ricezione già registrata: il riepilogo OdA deve essere verificato."));
      return;
    }
    const rawQty = numeroScritto(receiveQty);
    if (!rawQty || rawQty <= 0) {
      toast.error(t("La quantità deve essere maggiore di zero"));
      return;
    }
    // Un tetto ai valori abnormi e l'arrotondamento al millesimo, la precisione
    // con cui l'ordine tiene le quantità.
    if (rawQty > 999999) {
      toast.error(t("Quantità troppo alta (max 999.999). Controlla il valore."));
      return;
    }
    const qty = Math.round(rawQty * 1000) / 1000;
    if (qty <= 0) { toast.error(t("La quantità deve essere maggiore di zero")); return; }
    // Come il database: interi i pezzi, decimali metri e chili.
    if (!Number.isInteger(qty) && unitaConsumoConfrontabile(selectedItem.unit_of_measure || "pz") === "pz") {
      toast.error(t("Per questo articolo servono quantità intere."));
      return;
    }
    const pending = itemPendingQty(selectedItem);
    if (qty > pending) {
      toast.error(t("La quantità ricevuta supera il residuo"));
      return;
    }
    if (!selectedItem.order_item_id) {
      if (ricezioneOdaInCorso) return;
      if (receiveQuality !== "ok") { toast.error(t("Per questa ricezione registra solo la merce conforme; segnala separatamente eventuali danni.")); return; }
      setRicezioneOdaInCorso(true);
      void riceviResiduoOda({ companyId: ddt.company_id, odaId: ddt.purchase_order_id, ddtId: ddt.id, data: ddt.data_ricezione, warehouseId: ddt.warehouse_id, note: receiveNotes.trim() || null, quantitaPerRiga: { [selectedItem.id]: qty } })
        .then(async (esito) => {
          if (esito.errori.length || !esito.righe) throw new Error(esito.errori[0]?.errore || "Nessuna quantità registrata.");
          await queryClient.invalidateQueries();
          setReceiveItemId(null); setReceiveQty(""); setReceiveNotes("");
          toast.success(t("Quantità ricevuta registrata"));
        })
        .catch((e: Error) => toast.error(e.message || t("Ricezione non registrata")))
        .finally(() => setRicezioneOdaInCorso(false));
      return;
    }
    createGoodsReceipt.mutate(
      {
        ddt_ricezione_id: ddt.id,
        order_item_id: selectedItem.order_item_id,
        quantity_received: qty,
        warehouse_id: ddt.warehouse_id,
        supplier_id: null,
        ddt_number: ddt.numero_ddt,
        quality_check_status: receiveQuality,
        quality_notes: null,
        notes: receiveNotes.trim() || null,
      },
      {
        onSuccess: () => {
          setReceiveItemId(null);
          setReceiveQty("");
          setReceiveNotes("");
        },
      }
    );
  };

  const handleDeleteReceipt = (receiptId: string) => {
    // Messaggio corretto: l'RPC insert_goods_receipt_atomic NON tocca
    // warehouse_stock.quantity (lo stock fisico è gestito separatamente
    // dal carico rapido / batch_carico_from_scans). Quindi il DELETE
    // pulisce solo il fulfillment status su order_items.
    if (!confirm(t("Eliminare questa registrazione di ricezione? Lo stato della riga commessa tornerà a 'in attesa'."))) return;
    deleteGoodsReceipt.mutate(receiptId);
  };

  // ── Render ───────────────────────────────────────────────
  if (isLoading) {
    return (
      <div className="space-y-3 pb-10">
        <div className="space-y-2">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-7 w-56" />
          <Skeleton className="h-4 w-40" />
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          <Skeleton className="h-48 w-full rounded-xl" />
          <Skeleton className="h-48 w-full rounded-xl" />
        </div>
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (!ddt) {
    return (
      <div className="text-center py-12 space-y-3">
        <FileCheck className="h-12 w-12 mx-auto text-muted-foreground/40" />
        <p role={erroreDDT ? "alert" : undefined} className="text-muted-foreground">{erroreDDT ? t("Non riesco a caricare la bolla. Riprova; il documento non è stato eliminato.") : t("Bolla non trovata")}</p>
        {erroreDDT && <Button variant="outline" onClick={() => rileggiDDT()}>{t("Riprova")}</Button>}
        <Button variant="outline" onClick={() => navigate("/azienda/ordini?tab=ddt")}>
          <ArrowLeft className="h-4 w-4" /> {t("Torna alle bolle")}
        </Button>
      </div>
    );
  }

  const attachments = (ddt.attachments ?? []) as DDTAttachment[];
  const totalReceivedInDDT = receipts.reduce(
    (s, r) => s + Number(r.quantity_received || 0),
    0
  );
  const odaConQuantitaRicevute = poItems.some((item) => Number(item.quantity_received) > 0);
  const trasportoVuoto = !(ddt.corriere || ddt.targa_mezzo || ddt.autista_nome || ddt.autista_telefono || ddt.ora_arrivo || ddt.ora_partenza);
  const canVerify = ddt.stato !== "verificato" && ddt.stato !== "non_conforme";
  // Ritiro: non l'ha portata nessuno, siamo andati a prenderla noi. Cambia che
  // cosa la pagina chiede e che cosa mostra.
  const ritiro = ddt.trasporto_a_cura_di === "noi";
  const arrivo = consegneDocumento.isError ? "non_letto" as const
    : arrivoBolla(righeMerce, consegneDocumento.data ?? [],
      quoteRicezioni.isError ? null : new Map((quoteRicezioni.data ?? []).map((q) => [q.riga_id, q.quantita])));
  const apriConsegne = () => {
    const consegne = document.getElementById("consegne-ddt");
    consegne?.focus({ preventScroll: true });
    consegne?.scrollIntoView({ block: "start" });
  };

  // Torna da dove si è arrivati (Magazzino, ODA, Commesse): prima riportava sempre alla lista DDT di Commesse.
  const indietroDdt = () => ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0 ? navigate(-1) : navigate("/azienda/ordini?tab=ddt");
  const statoDdt = <>
              <DDTStatusBadge stato={ddt.stato} arrivo={arrivo} />
              {ddt.has_damages && ddt.stato !== "non_conforme" && (
                <Badge className="bg-orange-50 text-orange-800 text-[10px]">
                  <AlertTriangle className="h-3 w-3 mr-1" />
                  {t("danni segnalati")}
                </Badge>
              )}
  </>;
  const dettagliDdt = <>
              <p className="text-xs text-muted-foreground">
                <Calendar className="h-3 w-3 inline mr-1" />
                {format(new Date(ddt.data_ricezione), "dd MMMM yyyy", { locale: dateFnsCampo() })}
              </p>
              {fornitoreNome && (
                <p className="text-xs text-muted-foreground">
                  · <Truck className="h-3 w-3 inline mr-1" />
                  {fornitoreNome}
                </p>
              )}
              {ddt.verified_at && (
                <p className="text-xs text-emerald-700 dark:text-emerald-400">
                  · <ShieldCheck className="h-3 w-3 inline mr-1" />
                  {t("verificato il {data}", { data: format(new Date(ddt.verified_at), "dd/MM/yyyy HH:mm", { locale: dateFnsCampo() }) })}
                </p>
              )}
  </>;
  const originaleBolla = originaliDocumento.isLoading ? <p role="status" className="text-sm">{t("Caricamento originale…")}</p>
    : originaliDocumento.isError ? <p role="alert" className="text-sm text-destructive">
      {t("Originale non disponibile.")}{" "}
      <button type="button" className="underline" onClick={() => void originaliDocumento.refetch()}>{t("Riprova")}</button>
    </p>
    : <OriginaliConfronto companyId={ddt.company_id} files={originaliDocumento.data ?? []} adatta />;
  // Un'azione sola in evidenza: prima si dice che cosa è arrivato, poi si chiude il controllo.
  const daConfermare = canVerify && righeMerce.length > 0 && arrivo !== "tutta" && arrivo !== "non_letto";
  const confermaArrivo = () => apriConsegne();
  const azioniDdt = <>
          {/* 26/11/2026: comandi tutti da 32px come le altre testate; «Confronta» non più azzurro. */}
          {!isEditingHeader && daConfermare && (
            <Button size="sm" onClick={confermaArrivo} className={cn(BOTTONE_SECONDARIO, "max-md:hidden")}>
              <PackageCheck className="h-4 w-4" />{t("Conferma l'arrivo")}
            </Button>
          )}
          {!isEditingHeader && canVerify && !daConfermare && (
            <Button size="sm" onClick={markVerified} className={cn(BOTTONE_SECONDARIO, "max-md:hidden")} disabled={updateDDT.isPending}>
              <ShieldCheck className="h-4 w-4" />{t("Segna come verificata")}
            </Button>
          )}
          <Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, conOriginale && "lg:hidden")} onClick={() => setOriginaleAperto(true)}>
            <FileText className="size-4 max-sm:hidden" aria-hidden="true" /> {t("Originale")}
          </Button>
          <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} aria-label={t("Confronta con ordini")}
            onClick={() => setConfrontoAperto(true)}>
            <ArrowLeftRight className="size-4 max-sm:hidden" aria-hidden="true" />
            <span className="max-sm:hidden">{t("Confronta con ordini")}</span><span className="sm:hidden">{t("Confronta")}</span>
          </Button>
          {!isEditingHeader && <NuovaAttivitaCollegata kind="ddt_ricezione" id={ddt.id} className={BOTTONE_SECONDARIO} />}
          {!isEditingHeader ? (
            <>
              {/* Le azioni rare (correzioni, non conforme, elimina) stanno qui anche al computer: erano sette pulsanti pari grado. */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" className="h-8 w-8" aria-label={t("Altre azioni sulla bolla")}>
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  {daConfermare && (
                    <DropdownMenuItem onSelect={() => void markVerified()} disabled={updateDDT.isPending}>
                      <ShieldCheck className="mr-2 h-4 w-4" />{t("Segna come verificata")}
                    </DropdownMenuItem>
                  )}
                  {ddt.stato !== "non_conforme" && (
                    <DropdownMenuItem onSelect={() => void markNonConforme()} disabled={updateDDT.isPending}>
                      <AlertTriangle className="mr-2 h-4 w-4 text-rose-600" />{t("Segna non conforme")}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onSelect={startEditHeader}>
                    <Edit3 className="mr-2 h-4 w-4" />{t("Modifica i dati")}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => void handleDelete()} className="text-destructive focus:text-destructive">
                    <Trash2 className="mr-2 h-4 w-4" />{t("Elimina la bolla")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : (
            <>
              <Button
                variant="outline"
                size="sm"
                className={BOTTONE_SECONDARIO}
                onClick={() => {
                  setIsEditingHeader(false);
                  setEditHeader(null);
                }}
              >
                <X aria-hidden="true" /> {t("Annulla")}
              </Button>
              <Button size="sm" className={cn(BOTTONE_SECONDARIO, "max-md:hidden")} onClick={saveEditHeader} disabled={updateDDT.isPending}>
                {updateDDT.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Save aria-hidden="true" />} {t("Salva")}
              </Button>
            </>
          )}
  </>;

  return (
    <div className="riquadri-commessa space-y-3 pb-10">
      {/* ═══════════════════════════════════════════════════════════
          HEADER — back + title + status + azioni rapide
          ═══════════════════════════════════════════════════════════ */}
      {telefono ? (
        <TestataScheda titolo={conSigla(t("Bolla"), ddt.numero_ddt)} icona={FileCheck} azioni={azioniDdt} sotto={<>{statoDdt}{dettagliDdt}</>}
          indietro={inPopup || aspettoGenerale ? undefined : { etichetta: t("Indietro"), onClick: indietroDdt }}
          nuovo={isEditingHeader ? { etichetta: t("Salva"), icona: Save, disabled: updateDDT.isPending, onClick: () => void saveEditHeader() }
            : daConfermare ? { etichetta: t("Conferma l'arrivo"), icona: PackageCheck, onClick: confermaArrivo }
            : canVerify ? { etichetta: t("Segna come verificata"), icona: ShieldCheck, disabled: updateDDT.isPending, onClick: () => void markVerified() } : undefined} />
      ) : (
      <div className={cn("commessa-document-header flex items-start justify-between gap-3 flex-wrap", inPopup && isEditingHeader && "sticky top-0 z-20 rounded-lg bg-background p-3 shadow-sm")}>
        {/* Il numero della bolla tiene tutto lo spazio che gli serve (con sei bottoni accanto si leggeva «DDT TES…», 25/11/2026):
            i bottoni vanno a capo solo quando non ci stanno davvero. */}
        <div className="flex w-full items-center gap-2 min-w-0 sm:w-auto sm:flex-auto">
          {!inPopup && !aspettoGenerale && <Button
            variant="ghost"
            size="sm"
            onClick={indietroDdt}
            aria-label={t("Indietro")}
            className="shrink-0"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>}
          <span aria-hidden="true" className="eic-workspace-icon eic-icona-pagina max-sm:!hidden"><FileCheck className="size-5" /></span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg sm:text-xl font-bold truncate">
                {conSigla(t("Bolla"), ddt.numero_ddt)}
              </h1>
              {statoDdt}
            </div>
            <div className="flex items-center gap-2 flex-wrap mt-0.5">
              {dettagliDdt}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">{azioniDdt}</div>
      </div>
      )}

      {/* ═══════════════════════════════════════════════════════════
          METADATI BASE CARD (con edit inline)
          ═══════════════════════════════════════════════════════════ */}
      {/* 23/12/2026 — Numero, data e righe li dicono già il titolo e la merce qui sotto: resta la nota. */}
      {(isEditingHeader || ddt.note) && <Card>
        <CardContent className="py-3">
          {!isEditingHeader ? (
            <>
              <p className="text-xs text-muted-foreground">{t("Note")}</p>
              <p className="whitespace-pre-wrap break-words text-sm">{ddt.note}</p>
            </>
          ) : editHeader ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="ddt-edit-numero" className="text-xs">{t("Numero bolla *")}</Label>
                <Input
                  id="ddt-edit-numero"
                  value={editHeader.numero_ddt}
                  onChange={(e) =>
                    setEditHeader({ ...editHeader, numero_ddt: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ddt-edit-data" className="text-xs">{t("Data ricezione")}</Label>
                <Input
                  id="ddt-edit-data"
                  type="date"
                  value={editHeader.data_ricezione}
                  onChange={(e) =>
                    setEditHeader({ ...editHeader, data_ricezione: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ddt-edit-stato" className="text-xs">{t("Stato")}</Label>
                <Select
                  value={editHeader.stato}
                  onValueChange={(v) =>
                    setEditHeader({ ...editHeader, stato: v as DDTStato })
                  }
                >
                  <SelectTrigger id="ddt-edit-stato">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="atteso">{t("In arrivo (preavviso)")}</SelectItem>
                    <SelectItem value="ricevuto">{t("Ricevuto completo")}</SelectItem>
                    <SelectItem value="parziale">{t("Parziale")}</SelectItem>
                    <SelectItem value="verificato">{t("Verificata")}</SelectItem>
                    <SelectItem value="non_conforme">{t("Non conforme")}</SelectItem>
                    <SelectItem value="attesa">{t("In attesa (legacy)")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="ddt-edit-quantita" className="text-xs">{t("Quantità ricevuta")}</Label>
                {righeMerce.length ? <output className="block min-h-9 rounded-md border px-3 py-2 text-sm" aria-label={t("Quantità ricevuta per unità")}>{formattaQuantitaPerUnita(righeMerce, intlCampo(), t)}</output> : <Input
                  id="ddt-edit-quantita"
                  type="text"
                  inputMode="decimal"
                  value={editHeader.quantita_ricevuta}
                  onChange={(e) =>
                    setEditHeader({
                      ...editHeader,
                      quantita_ricevuta: e.target.value,
                    })
                  }
                />}
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label className="text-xs">{t("Magazzino")}</Label>
                <WarehouseSelect
                  value={editHeader.warehouse_id}
                  onChange={(v) =>
                    setEditHeader({ ...editHeader, warehouse_id: v })
                  }
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="ddt-edit-note" className="text-xs">{t("Note")}</Label>
                <Textarea
                  id="ddt-edit-note"
                  rows={2}
                  value={editHeader.note}
                  onChange={(e) =>
                    setEditHeader({ ...editHeader, note: e.target.value })
                  }
                />
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>}

      {/* ═══════════════════════════════════════════════════════════
          GRID: Colonna sx (documenti / consegna / QC / items) + sidebar
          ═══════════════════════════════════════════════════════════ */}
      <div className={cn("grid grid-cols-1 gap-3 items-start", conOriginale ? "lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" : "lg:grid-cols-3")}>
        {/* ─── MAIN COLUMN ─────────────────────────────────── */}
        <div className={cn("space-y-3 min-w-0", !conOriginale && "lg:col-span-2")}>

          {/* ─── 1. LA MERCE: che cosa è arrivato ───
              Che cosa c'è scritto sul documento, prezzi compresi. Sotto, le
              ricezioni per articolo: un'altra cosa, cioè le quantità entrate in
              magazzino contro una riga d'ordine. Tenerle separate è ciò che
              evita di contare la stessa merce due volte. */}
          <DDTRigheCard
            ddtId={ddtId}
            consegnaDiretta={ddt.destinazione === "cantiere" && !destinazioneMista}
            gestioneConsegneEsplicita={true}
            odaId={ddt?.purchase_order_id}
            fornitoreId={ddt?.supplier_id}
            aiConfidenza={ddt?.ai_confidenza}
            aiAvvisi={ddt?.ai_avvisi}
            ricezioni={receipts.length}
            quantitaInTestata={
              righeMerce.length ? quantitaOmogenea(righeMerce) : ddt?.quantita_ricevuta != null ? Number(ddt.quantita_ricevuta) : null
            }
          />

          {/* Sul telefono la colonna destra finisce in fondo, dopo tutta la
              merce: i collegamenti si vedono qui, subito sotto le righe. */}
          <div className="lg:hidden">
            <CollegamentiDDTCard ddt={ddt} ricezioni={receipts.length} onApriConsegne={apriConsegne} />
          </div>

          {/* Le posizioni su misura dell'ordine: la bolla propone, chi riceve conferma. */}
          {ddt?.purchase_order_id && <ArrivoPosizioniPanel odaId={ddt.purchase_order_id} ddtId={ddtId} nascondiSeVuoto />}

          <ControlloOrdiniDDTCard key={`controllo:${ddt.id}`} ddt={ddt}
            apertoDallaScheda={confrontoAperto} onApertoChange={setConfrontoAperto}
            ordineIniziale={ordineOrigine} mostraOriginale={!!ordineOrigine}
            onApriConsegne={apriConsegne} />
          <Dialog open={originaleAperto} onOpenChange={setOriginaleAperto}>
            <DialogContent className={`${CLASSE_DIALOG_CONFRONTO} max-w-5xl`}>
              <DialogHeader className="border-b px-4 py-3 pr-12">
                <DialogTitle>{t("Bolla originale")}</DialogTitle>
                <DialogDescription>{conSigla(t("Bolla"), ddt.numero_ddt)}</DialogDescription>
              </DialogHeader>
              <div className="flex min-h-0 flex-1 flex-col p-3 sm:p-4">
                {originaleBolla}
              </div>
            </DialogContent>
          </Dialog>
          {/* 12/11/2026 — Bolla per il magazzino registrata senza magazzino (l'azienda
              non ne aveva, o dal telefono non è stato scelto): il carico resta in
              sospeso finché non se ne sceglie uno. */}
          {ddt.destinazione === "magazzino" && !ddt.warehouse_id && arrivo !== "tutta" && (
            <div role="status" data-testid="avviso-magazzino-mancante" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-orange-200 bg-card px-4 py-3 text-sm">
              <span className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                {t("Merce per il magazzino: crea o scegli un magazzino per caricarla")}
              </span>
              <span className="flex gap-2">
                <Button size="sm" variant="outline" onClick={startEditHeader}>{t("Scegli il magazzino")}</Button>
                <Button size="sm" variant="ghost" asChild><Link to="/azienda/magazzino/gestione">{t("Crea un magazzino")}</Link></Button>
              </span>
            </div>
          )}
          <div id="consegne-ddt" className="scroll-mt-5" tabIndex={-1} aria-label="Consegne della bolla">
            <div ref={(el) => {
              // Dal caricamento (?conferma=1) si arriva qui, una volta sola.
              if (el && daCaricamento && !portatoAlleConsegne.current) {
                portatoAlleConsegne.current = true;
                requestAnimationFrame(apriConsegne);
              }
            }}>
              <ConsegneDDTCard key={ddt.id} ddt={ddt} proponiSubito={daCaricamento} />
            </div>
            {ordineOrigine && <div className="mt-2 flex justify-end">
              <Button type="button" variant="outline" size="sm" onClick={() => navigate(percorsoDocumentoGenerale(
                `/azienda/ordini-acquisto/${encodeURIComponent(ordineOrigine)}?vista=fornitura`, aspettoGenerale?.generaleId,
              ))}>
                <ArrowLeft className="size-4" aria-hidden="true" /> Torna all’OdA e al residuo
              </Button>
            </div>}
          </div>
          {/* ─── 2. I DOCUMENTI: l'originale in cima, poi gli allegati ───
              11/11/2026 — Erano due schede con due caricatori grandi
              («Documento DDT» e «Allegati»): ora un elenco e un pulsante.
              I prezzi dalla fattura stanno nei Collegamenti, vicino alla
              fattura: ripeterli qui era una terza scheda per la stessa cosa. */}
          <DocumentiBollaCard
            key={`documenti:${ddt.id}`}
            ddt={ddt}
            fileUrl={fileDocumento.data}
            fileErrore={fileDocumento.isError}
            onRiprovaFile={() => void fileDocumento.refetch()}
            allegati={attachments}
            inCaricamento={uploadMainDDT.isPending || uploadAttachments.isPending}
            onCaricaOriginale={(file) => uploadMainDDT.mutate({ ddtId: ddt.id, file })}
            onRimuoviOriginale={() =>
              updateDDT.mutate({
                id: ddt.id,
                updates: {
                  ddt_file_url: null,
                  ddt_file_name: null,
                  ddt_file_mime: null,
                  ddt_file_bucket: null,
                },
              })
            }
            onCaricaAllegati={(files) => uploadAttachments.mutate({ ddtId: ddt.id, files })}
            onEliminaAllegato={(path) => deleteAttachment.mutate({ ddtId: ddt.id, path })}
          />
          {/* 23/11/2026: la bolla scritta a mano si completa dall'originale allegato, senza riscriverla. */}
          {!ddt.ddt_file_bucket && !!ddt.ddt_file_url && <RileggiOriginaleBolla ddt={ddt} fileUrl={fileDocumento.data} />}

          {/* ─── 3. TORNA CON L'ORDINE? ricezioni per articolo e articoli dell'ODA ─── */}
          {((!!ddt.purchase_order_id && !(ddt.ricezione_esplicita || consegneDocumento.data?.length)) || receipts.length > 0) && <Card>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base flex items-center gap-2">
                  <Package className="h-4 w-4" />
                  {t("Ricezioni merce per articolo")}
                  <Badge variant="secondary" className="text-xs">
                    {receipts.length}
                  </Badge>
                </CardTitle>
                {totalReceivedInDDT > 0 && (
                  <span className="text-xs text-muted-foreground">
                    {t("Totale:")}{" "}
                    <strong>
                      {totalReceivedInDDT.toLocaleString(intlCampo(), {
                        maximumFractionDigits: 2, useGrouping: true,
                      })}
                    </strong>
                  </span>
                )}
              </div>
            </CardHeader>
            <CardContent className="pt-0 space-y-3">
              {/* Che cosa non torna, detto in una riga invece che lasciato
                  dedurre scorrendo venti articoli. */}
              {ddt?.destinazione !== "cantiere" && (scostamenti.mancanti > 0 || scostamenti.righeNonAbbinate > 0) && (
                <div className="rounded-md border border-orange-200 bg-card p-2.5 text-xs space-y-1">
                  {scostamenti.nonAllineato && <p>{t("Residuo da verificare: le ricezioni registrate e il riepilogo OdA non sono allineati. Non ripetere le ricezioni già presenti.")}</p>}
                  {!scostamenti.nonAllineato && scostamenti.mancanti > 0 && (
                    <p className="flex items-start gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      {t(scostamenti.articoliIncompleti === 1 ? "Mancano ancora {mancanti} unità su {n} articolo dell'ordine." : "Mancano ancora {mancanti} unità su {n} articoli dell'ordine.", { mancanti: scostamenti.mancanti.toLocaleString(intlCampo(), { maximumFractionDigits: 2, useGrouping: true }), n: scostamenti.articoliIncompleti })}
                    </p>
                  )}
                  {scostamenti.righeNonAbbinate > 0 && (
                    <p className="flex items-start gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      {t(scostamenti.righeNonAbbinate === 1 ? "{n} riga della bolla non è abbinata a un articolo dell'ordine. Verifica se è merce aggiuntiva oppure una riga da abbinare prima di registrare altre ricezioni." : "{n} righe della bolla non sono abbinate a un articolo dell'ordine. Verifica se è merce aggiuntiva oppure una riga da abbinare prima di registrare altre ricezioni.", { n: scostamenti.righeNonAbbinate })}
                    </p>
                  )}
                </div>
              )}

              {isReceiptsLoading ? (
                <div className="flex justify-center py-4">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : isReceiptsError ? (
                <p className="text-sm text-destructive" role="alert">
                  {t("Impossibile leggere le ricezioni. Ricarica la pagina prima di registrare altra merce.")}
                </p>
              ) : receipts.length === 0 ? (
                <div className="text-center py-4 text-sm text-muted-foreground">
                  {odaConQuantitaRicevute
                    ? t("Nessuna ricezione per articolo collegata a questa bolla. L’OdA riporta già quantità ricevute, anche tramite altri percorsi o altre bolle: verifica i Movimenti prima di registrare altra merce.")
                    : t("Nessuna ricezione per articolo collegata a questa bolla. Prima di registrare un arrivo, verifica che la merce non sia già stata caricata da un altro percorso.")}
                </div>
              ) : (
                <div className="divide-y border rounded-md">
                  {receipts.map((r) => (
                    <div
                      key={r.id}
                      className="flex items-start justify-between gap-3 p-3 text-sm"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium truncate">
                            {r.order_items?.description || t("Articolo")}
                          </span>
                          {r.quality_check_status && (
                            <Badge
                              className={`text-[10px] ${
                                QUALITY_COLORS[r.quality_check_status] || ""
                              }`}
                            >
                              {t(QUALITY_LABELS[r.quality_check_status] ||
                                r.quality_check_status)}
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {format(new Date(r.receipt_date), "dd/MM/yyyy HH:mm", {
                            locale: dateFnsCampo(),
                          })}
                          {r.notes ? ` · ${r.notes}` : ""}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-semibold">
                          {Number(r.quantity_received).toLocaleString(intlCampo(), {
                            maximumFractionDigits: 2, useGrouping: true,
                          })}
                        </p>
                        <p className="text-[10px] text-muted-foreground">{t("unità")}</p>
                      </div>
                      <Button aria-label={t("Elimina")}
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 shrink-0 text-destructive hover:text-destructive"
                        onClick={() => handleDeleteReceipt(r.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              {/* Item picker & quick-receive */}
              <div className="pt-2 border-t">
                <p className="text-xs font-medium text-muted-foreground mb-2 flex items-center gap-1.5">
                  <FilePlus2 className="h-3.5 w-3.5" />
                  {t("Articoli OdA · quantità ricevute complessive")}
                </p>
                {bollaConRighe && (
                  <p className="mb-2 text-xs text-muted-foreground">
                    {t("Questa bolla ha le sue righe: la merce si conferma da lì, riga per riga, e l'ordine si aggiorna da solo.")}
                  </p>
                )}
                {isItemsLoading ? (
                  <div className="flex justify-center py-4">
                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                  </div>
                ) : erroreRigheOrdine ? (
                  <p role="alert" className="text-sm text-destructive">{t("Impossibile leggere le righe dell’ordine. Riprova prima di registrare la consegna.")}</p>
                ) : poItems.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-4">
                    {t("Nessun articolo nell'ODA collegato.")}
                  </p>
                ) : (
                  <div className="divide-y border rounded-md">
                    {poItems.map((it) => {
                      const qty = Number(it.quantity) || 0;
                      const recv = Number(it.quantity_received) || 0;
                      const pending = itemPendingQty(it);
                      const pct = qty > 0 ? Math.round((recv / qty) * 100) : 0;
                      const linkedToOrder = !!it.order_item_id;
                      const nonAllineata = !!it.order_item_id && ricezioneNonAllineata(it, receipts);
                      const isReceiving = receiveItemId === it.id;
                      return (
                        <div key={it.id} className="p-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <p className="font-medium truncate text-sm">
                                {it.description}
                              </p>
                              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                {it.sku && (
                                  <span className="text-xs font-mono text-muted-foreground">
                                    {it.sku}
                                  </span>
                                )}
                                <span className="text-xs text-muted-foreground">
                                  {t("Registrato sull’OdA: {ricevuti} / {ordinati} {unita}", { ricevuti: recv.toLocaleString(intlCampo(), { maximumFractionDigits: 2, useGrouping: true }), ordinati: qty.toLocaleString(intlCampo(), { maximumFractionDigits: 2, useGrouping: true }), unita: it.unit_of_measure || t("pz") })}
                                </span>
                                <Badge
                                  variant={pct === 100 ? "default" : "secondary"}
                                  className={`text-[10px] ${
                                    pct === 100
                                      ? "bg-emerald-100 text-emerald-800"
                                      : ""
                                  }`}
                                >
                                  {pct}%
                                </Badge>
                                {!linkedToOrder && (
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] text-orange-800 border-orange-200"
                                  >
                                    {t("non collegato a un articolo della commessa")}
                                  </Badge>
                                )}
                              </div>
                            </div>
                            {ddt?.destinazione !== "cantiere" && !bollaConRighe && !isReceiving && pending > 0 && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openReceiveFor(it.id)}
                                disabled={isReceiptsLoading || isReceiptsError || nonAllineata || !po || !["inviato", "confermato", "parziale"].includes(po.status)}
                                className="shrink-0"
                              >
                                <Plus className="h-3.5 w-3.5" /> {t("Ricevi")}
                              </Button>
                            )}
                            {!isReceiving && pending === 0 && (
                              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-1" />
                            )}
                          </div>

                          {po && !["inviato", "confermato", "parziale"].includes(po.status) && <p className="mt-2 text-sm text-orange-800" role="status">{po.status === "ricevuto"
                            ? t("Ordine già ricevuto: consulta le ricezioni e i movimenti registrati prima di effettuare altre operazioni.")
                            : po.status === "annullato"
                              ? t("Ordine annullato: non è possibile registrare nuove ricezioni.")
                              : t("Ordine in stato {status}: verifica e conferma l’ordine prima di registrare nuove ricezioni.", { status: String(po.status ?? "") })}</p>}
                          {nonAllineata && <p className="mt-2 text-sm text-orange-800" role="status">{po?.status === "bozza" ? t("La ricezione è già registrata, ma il riepilogo OdA non è allineato perché l’ordine è ancora in bozza. Controlla le ricezioni qui sopra e lo stato dell’ordine prima di aggiungere altra merce: ripetere la ricezione può duplicare la giacenza.") : t("La ricezione è già registrata, ma il riepilogo OdA non è allineato. Controlla le ricezioni qui sopra e lo stato dell’ordine prima di aggiungere altra merce: ripetere la ricezione può duplicare la giacenza.")}</p>}
                          {isReceiptsError && <p className="mt-2 text-sm text-destructive" role="alert">{t("Impossibile verificare le ricezioni esistenti. Ricarica la pagina prima di registrare altra merce.")}</p>}
                          {isReceiving && (
                            <div className="mt-3 p-3 rounded-md bg-muted/30 space-y-3">
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                <div className="space-y-1">
                                  <Label className="text-xs">
                                    {t("Quantità ricevuta")}
                                  </Label>
                                  <Input
                                    type="text"
                                    inputMode="decimal"
                                    value={receiveQty}
                                    onChange={(e) => setReceiveQty(e.target.value)}
                                    placeholder={testoDelNumero(pending)}
                                  />
                                  <p className="text-[10px] text-muted-foreground">{t("Max da ricevere: {pending}", { pending: testoDelNumero(pending) })}</p>
                                </div>
                                <div className="space-y-1">
                                  <Label className="text-xs">{t("Qualità")}</Label>
                                  <Select
                                    value={receiveQuality}
                                    onValueChange={(v) =>
                                      setReceiveQuality(v as typeof receiveQuality)
                                    }
                                  >
                                    <SelectTrigger>
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="ok">OK</SelectItem>
                                      <SelectItem value="partial">
                                        {t("Parziale")}
                                      </SelectItem>
                                      <SelectItem value="damaged">
                                        {t("Danneggiato")}
                                      </SelectItem>
                                      <SelectItem value="pending">
                                        {t("In verifica")}
                                      </SelectItem>
                                    </SelectContent>
                                  </Select>
                                </div>
                                <div className="space-y-1">
                                  <Label className="text-xs">{t("Note")}</Label>
                                  <Input
                                    value={receiveNotes}
                                    onChange={(e) =>
                                      setReceiveNotes(e.target.value)
                                    }
                                    placeholder={t("Opzionale")}
                                  />
                                </div>
                              </div>
                              <div className="flex gap-2">
                                <Button
                                  size="sm"
                                  onClick={submitReceive}
                                  disabled={
                                    createGoodsReceipt.isPending || ricezioneOdaInCorso || !receiveQty
                                  }
                                >
                                  {createGoodsReceipt.isPending || ricezioneOdaInCorso ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <>
                                      <CheckCircle2 className="h-3.5 w-3.5" />{" "}
                                      {t("Conferma ricezione")}
                                    </>
                                  )}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => setReceiveItemId(null)}
                                >
                                  <X className="h-3.5 w-3.5" /> {t("Annulla")}
                                </Button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>}
        </div>

        {/* ─── COLONNA DESTRA: le schede brevi, una sotto l'altra ───
            11/11/2026 — Prima «Chi ha portato» stava da sola nella prima riga
            della griglia, alta quanto tutta la colonna della merce: sotto, uno
            spazio vuoto enorme, e «Dove si incastra» finiva in fondo alla
            pagina. Ora le schede brevi stanno insieme in una colonna sola,
            collegamenti per primi. Non sticky: la colonna è più alta dello
            schermo e la parte bassa diventerebbe irraggiungibile. */}
        <div className="space-y-3 min-w-0">
          {/* L'originale accanto alle righe: si controlla la merce senza aprire una finestra sopra. */}
          {conOriginale && !telefono && (
            <Card className="max-lg:hidden">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-base"><FileText className="h-4 w-4" />{t("Bolla originale")}</CardTitle>
                  <Button size="sm" variant="ghost" className="-mr-3" onClick={() => setOriginaleAperto(true)}>
                    <Maximize2 className="h-3.5 w-3.5" />{t("Ingrandisci")}
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="flex h-[min(65dvh,42rem)] min-h-0 flex-col pt-0">{!originaleAperto && originaleBolla}</CardContent>
            </Card>
          )}
          <div className="hidden lg:block">
            <CollegamentiDDTCard ddt={ddt} ricezioni={receipts.length} onApriConsegne={apriConsegne} />
          </div>

          {/* ─── 4. CHI L'HA PORTATA: corriere, mezzo, autista, orari ─── */}
          <Card>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base flex items-center gap-2">
                  <Truck className="h-4 w-4" />
                  {ritiro ? t("Ritirata da noi") : t("Chi ha portato la merce")}
                </CardTitle>
                {!isEditingConsegna ? (
                  <Button aria-label={t("Modifica")} size="sm" variant="ghost" className="-mr-3" onClick={startEditConsegna}>
                    <Edit3 className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{t("Modifica")}</span>
                  </Button>
                ) : (
                  <div className="flex gap-1">
                    <Button aria-label={t("Annulla")}
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setIsEditingConsegna(false);
                        setEditConsegna(null);
                      }}
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      onClick={saveEditConsegna}
                      disabled={updateDDT.isPending}
                    >
                      {updateDDT.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <>
                          <Save className="h-3.5 w-3.5" /> {t("Salva")}
                        </>
                      )}
                    </Button>
                  </div>
                )}
              </div>
            </CardHeader>
            <CardContent className="pt-0">
              {!isEditingConsegna && (ddt.trasporto_a_cura_di || ddt.porto) && (
                <p className="mb-2 text-xs text-muted-foreground">
                  {[ddt.trasporto_a_cura_di ? t(TRASPORTO_ETICHETTA[ddt.trasporto_a_cura_di]) : null, ddt.porto ? t("porto {porto}", { porto: ddt.porto }) : null].filter(Boolean).join(" · ")}
                </p>
              )}
              {!isEditingConsegna && trasportoVuoto ? (
                <p className="text-sm text-muted-foreground">{t("Corriere, targa, autista e orari non sono stati indicati.")}</p>
              ) : !isEditingConsegna ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-3">
                  {/* Su un ritiro non c'è nessun corriere: c'è il nostro
                      furgone e il nostro uomo. Le celle vuote del corriere
                      erano il 99,6% delle bolle. */}
                  {!ritiro && ddt.corriere && (
                    <MetaCell
                      icon={Truck}
                      label={ddt.trasporto_a_cura_di === "terzi" ? t("Corriere") : t("Chi l'ha portata")}
                      value={ddt.corriere || "—"}
                      muted={!ddt.corriere}
                    />
                  )}
                  {ddt.targa_mezzo && <MetaCell
                    icon={MapPin}
                    label={ritiro ? t("Il nostro mezzo") : t("Targa mezzo")}
                    value={
                      ddt.targa_mezzo ? (
                        <span className="font-mono">{ddt.targa_mezzo}</span>
                      ) : (
                        "—"
                      )
                    }
                    muted={!ddt.targa_mezzo}
                  />}
                  {ddt.autista_nome && <MetaCell
                    icon={User}
                    label={ritiro ? t("Chi è andato a ritirarla") : t("Autista")}
                    value={ddt.autista_nome || "—"}
                    muted={!ddt.autista_nome}
                  />}
                  {!ritiro && ddt.autista_telefono && (
                    <MetaCell
                      icon={Phone}
                      label={t("Telefono")}
                      value={
                        ddt.autista_telefono ? (
                          <a
                            href={`tel:${ddt.autista_telefono}`}
                            className="text-primary hover:underline"
                          >
                            {ddt.autista_telefono}
                          </a>
                        ) : (
                          "—"
                        )
                      }
                      muted={!ddt.autista_telefono}
                    />
                  )}
                  {ddt.ora_arrivo && <MetaCell
                    icon={Clock}
                    label={t("Ora arrivo")}
                    value={
                      ddt.ora_arrivo
                        ? format(new Date(ddt.ora_arrivo), "HH:mm", { locale: dateFnsCampo() })
                        : "—"
                    }
                    muted={!ddt.ora_arrivo}
                  />}
                  {ddt.ora_partenza && <MetaCell
                    icon={Clock}
                    label={t("Ora partenza")}
                    value={
                      ddt.ora_partenza
                        ? format(new Date(ddt.ora_partenza), "HH:mm", { locale: dateFnsCampo() })
                        : "—"
                    }
                    muted={!ddt.ora_partenza}
                  />}
                </div>
              ) : editConsegna ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Una bolla vecchia, o caricata senza AI, deve poter dire
                      «questa l'abbiamo ritirata noi»: senza questo campo in
                      modifica, il ritiro si poteva dire solo alla creazione. */}
                  <div className="space-y-1">
                    <Label className="text-xs flex items-center gap-1">
                      <Truck className="h-3.5 w-3.5" /> {t("Chi ha portato la merce")}
                    </Label>
                    <Select
                      value={editConsegna.trasporto_a_cura_di || "non_so"}
                      onValueChange={(v) =>
                        setEditConsegna({
                          ...editConsegna,
                          trasporto_a_cura_di: v === "non_so" ? "" : v,
                        })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="non_so">{t("Non si sa")}</SelectItem>
                        <SelectItem value="fornitore">{t("L'ha portata il fornitore")}</SelectItem>
                        <SelectItem value="noi">{t("Siamo andati a ritirarla")}</SelectItem>
                        <SelectItem value="terzi">{t("Un corriere")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{t("Il trasporto chi lo paga")}</Label>
                    <Select
                      value={editConsegna.porto || "non_so"}
                      onValueChange={(v) =>
                        setEditConsegna({ ...editConsegna, porto: v === "non_so" ? "" : v })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="non_so">{t("Non si sa")}</SelectItem>
                        <SelectItem value="franco">{t("Compreso nel prezzo (franco)")}</SelectItem>
                        <SelectItem value="assegnato">{t("A nostro carico (assegnato)")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-xs flex items-center gap-1">
                      <Truck className="h-3.5 w-3.5" /> {t("Corriere / trasportatore")}
                    </Label>
                    <Input
                      value={editConsegna.corriere}
                      onChange={(e) =>
                        setEditConsegna({ ...editConsegna, corriere: e.target.value })
                      }
                      placeholder={t("es. GLS, DHL, SDA")}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" /> {t("Targa mezzo")}
                    </Label>
                    <Input
                      value={editConsegna.targa_mezzo}
                      onChange={(e) =>
                        setEditConsegna({
                          ...editConsegna,
                          targa_mezzo: e.target.value.toUpperCase(),
                        })
                      }
                      placeholder={t("AB123CD")}
                      className="font-mono uppercase"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs flex items-center gap-1">
                      <User className="h-3.5 w-3.5" /> {t("Nome autista")}
                    </Label>
                    <Input
                      value={editConsegna.autista_nome}
                      onChange={(e) =>
                        setEditConsegna({
                          ...editConsegna,
                          autista_nome: e.target.value,
                        })
                      }
                      placeholder={t("Mario Rossi")}
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-xs flex items-center gap-1">
                      <Phone className="h-3.5 w-3.5" /> {t("Telefono autista")}
                    </Label>
                    <Input
                      type="tel"
                      value={editConsegna.autista_telefono}
                      onChange={(e) =>
                        setEditConsegna({
                          ...editConsegna,
                          autista_telefono: e.target.value,
                        })
                      }
                      placeholder="+39 123 456 7890"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" /> {t("Ora arrivo")}
                    </Label>
                    <Input
                      type="time"
                      value={editConsegna.ora_arrivo}
                      onChange={(e) =>
                        setEditConsegna({
                          ...editConsegna,
                          ora_arrivo: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" /> {t("Ora partenza")}
                    </Label>
                    <Input
                      type="time"
                      value={editConsegna.ora_partenza}
                      onChange={(e) =>
                        setEditConsegna({
                          ...editConsegna,
                          ora_partenza: e.target.value,
                        })
                      }
                    />
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>

          {/* ─── 5. CHI L'HA PRESA, E COM'ERA ─── */}
          <Card>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4" />
                  {t("Ricevente & controllo qualità")}
                </CardTitle>
                {!isEditingQC ? (
                  <Button aria-label={t("Modifica")} size="sm" variant="ghost" className="-mr-3" onClick={startEditQC}>
                    <Edit3 className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{t("Modifica")}</span>
                  </Button>
                ) : (
                  <div className="flex gap-1">
                    <Button aria-label={t("Annulla")}
                      size="sm"
                      variant="ghost"
                      onClick={() => setIsEditingQC(false)}
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      onClick={saveEditQC}
                      disabled={updateDDT.isPending}
                    >
                      {updateDDT.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <>
                          <Save className="h-3.5 w-3.5" /> {t("Salva")}
                        </>
                      )}
                    </Button>
                  </div>
                )}
              </div>
            </CardHeader>
            <CardContent className="pt-0 space-y-4">
              {/* Ricevuto da */}
              {!isEditingQC ? (
                <div className="grid grid-cols-2 gap-3">
                  <MetaCell
                    icon={User}
                    label={t("Ricevuto da")}
                    value={ddt.ricevuto_da_nome || "—"}
                    muted={!ddt.ricevuto_da_nome}
                  />
                  <div>
                    <p className="text-xs text-muted-foreground flex items-center gap-1">
                      <PenLine className="h-3 w-3" /> {t("Firma")}
                    </p>
                    {ddt.signature_url ? (
                      <a
                        href={ddt.signature_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 mt-0.5 group"
                      >
                        <img loading="lazy"
                          src={ddt.signature_url}
                          alt={t("Firma")}
                          className="h-10 bg-white border rounded-md px-1 group-hover:border-primary transition"
                        />
                        <ExternalLink className="h-3 w-3 text-muted-foreground" />
                      </a>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2 mt-0.5">
                        <span className="text-sm text-muted-foreground italic">
                          {t("Nessuna")}
                        </span>
                        <input
                          ref={signatureRef}
                          type="file"
                          accept="image/*"
                          capture="environment"
                          className="sr-only"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f && ddt) {
                              uploadSignature.mutate({
                                ddtId: ddt.id,
                                file: f,
                              });
                            }
                            if (signatureRef.current)
                              signatureRef.current.value = "";
                          }}
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={onSignatureClick}
                          disabled={uploadSignature.isPending}
                          className="h-7 text-xs gap-1"
                        >
                          <Camera className="h-3 w-3" /> {t("Acquisisci")}
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="space-y-1">
                    <Label className="text-xs">{t("Nome ricevente")}</Label>
                    <Input
                      value={editRicevutoDa}
                      onChange={(e) => setEditRicevutoDa(e.target.value)}
                      placeholder={t("es. Luca Bianchi (magazziniere)")}
                    />
                  </div>
                </div>
              )}

              {/* Danni + non conformità */}
              <div
                className={cn(
                  (isEditingQC || ddt.has_damages || ddt.non_conformita) && "rounded-lg border p-3",
                  (isEditingQC ? editHasDamages : ddt.has_damages) && "border-rose-200 bg-rose-50/50",
                )}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertTriangle
                      className={cn(
                        "h-4 w-4 shrink-0 mt-0.5",
                        (isEditingQC ? editHasDamages : ddt.has_damages)
                          ? "text-rose-500"
                          : "text-muted-foreground"
                      )}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-medium">
                        {t("Presenza di danni o difformità")}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {isEditingQC
                          ? t("Attiva se la merce presenta difformità rispetto all'ODA.")
                          : ddt.has_damages
                            ? t("Sì, segnalate")
                            : t("Nessuna difformità segnalata")}
                      </p>
                    </div>
                  </div>
                  {isEditingQC && (
                    <Switch
                      checked={editHasDamages}
                      onCheckedChange={setEditHasDamages}
                    />
                  )}
                </div>

                {isEditingQC ? (
                  editHasDamages && (
                    <Textarea
                      value={editNonConf}
                      onChange={(e) => setEditNonConf(e.target.value)}
                      rows={3}
                      className="mt-3 text-sm bg-white"
                      placeholder={t("Descrivi la non conformità: pezzi mancanti, articoli danneggiati, imballo rotto, errori di quantità…")}
                    />
                  )
                ) : ddt.non_conformita ? (
                  <div className="mt-2 rounded-md bg-white border border-rose-100 p-2.5 text-sm">
                    {ddt.non_conformita}
                  </div>
                ) : null}
              </div>
            </CardContent>
          </Card>

          <TimelineBolla ddt={ddt} />
        </div>
      </div>
    </div>
  );
}

// ─── Piccolo cell helper per metadati ────────────────────────────────────
function MetaCell({
  icon: Icon,
  label,
  value,
  muted = false,
  className,
}: {
  className?: string;
  icon: React.ElementType;
  label: string;
  value: React.ReactNode;
  muted?: boolean;
}) {
  return (
    <div className={cn("commessa-document-meta min-w-0", className)}>
      <p className="flex items-center gap-1 text-xs text-muted-foreground">
        <Icon className="h-3 w-3" />
        {label}
      </p>
      <div
        className={cn(
          "text-sm mt-0.5 truncate",
          muted ? "text-muted-foreground italic" : "font-medium"
        )}
      >
        {value}
      </div>
    </div>
  );
}

const TRASPORTO_ETICHETTA: Record<"fornitore" | "noi" | "terzi", string> = {
  fornitore: "portata dal fornitore",
  noi: "ritirata da noi",
  terzi: "portata da un corriere",
};
