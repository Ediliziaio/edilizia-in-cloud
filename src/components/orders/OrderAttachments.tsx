import "@/components/shared/caricamento/caricamento.css";
import { AttachmentAccessDialog } from "./AttachmentAccessDialog";
/**
 * Documenti della commessa, divisi nelle cartelle dell'azienda
 * (Impostazioni → Cantieri & Costi → Cartelle documenti).
 *
 * Cartelle di vetro in fila; quelle vuote si aprono a richiesta.
 * Si caricano tanti file insieme, da pulsante o trascinandoli sulla card
 * o direttamente sopra una cartella, che si apre per riceverli.
 */
import { EtichettaRevisione, RevisioneDocumentoDialog } from "@/components/orders/RevisioneDocumento";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { logger } from "@/utils/logger";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Paperclip,
  Upload,
  Eye,
  EyeOff,
  Trash2,
  FileText,
  Download,
  Loader2,
  Folder,
  FolderInput,
  AlertTriangle,
  Search,
  MoreHorizontal,
  LayoutGrid,
  List,
  X,
  FileCheck2,
  HardHat,
  QrCode,
} from "lucide-react";
import { FileThumb } from "./filePreview";
import { useUrlMiniature, toStoragePath, fmtBytes, fileKind, KIND_LABEL, KIND_TINT,
         scaricaAllegato, attachmentStorage, type PreviewableFile } from "./filePreviewUtils";
import { CaricaDocumentiDialog } from "./CaricaDocumentiDialog";
import { NOME_CORTO_DOCUMENTO_CANTIERE, TIPI_DOCUMENTO_CANTIERE, documentoAdattoAlQr, type TipoDocumentoCantiere } from "@/lib/commesse/documentiCantiere";
import { QrCantiereDialog } from "./QrCantiereDialog";
import { useQrCantiere } from "@/hooks/useQrCantiere";
import { CartellaVetro, FilaCartelle } from "@/components/ui/cartella-vetro";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import { useCartelleDocumenti } from "@/hooks/useCartelleDocumenti";
import { invalidaChecklistCollegate } from "@/hooks/useGeneraleDocumenti";
import { DocumentFoldersNavigation, SENZA_CARTELLA, TUTTI_DOCUMENTI } from "./DocumentFoldersNavigation";
import { usePermissions } from "@/hooks/usePermissions";
import { BUCKET_DOCUMENTI_CLIENTE, ETICHETTA_DOCUMENTO_CLIENTE } from "@/lib/clienti/documentiCliente";
import { MESSAGGIO_PERMESSI } from "@/lib/userErrorMessage";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import {
  ACCEPT_INPUT,
  cartellaDocumentiCliente,
  cartelleMancanti,
  contaPerCartella,
  corrispondeRicerca,
  problemaFile,
  type CartellaDocumenti,
} from "@/lib/commesse/documentiCommessa";

interface OrderAttachment {
  id: string;
  order_id: string;
  file_name: string;
  file_url: string; // percorso relativo nel bucket
  file_type: string;
  file_size: number;
  visible_to_customer: boolean;
  created_at: string;
  folder_id: string | null;
  access_scope?: string;
  cantiere_tipo?: TipoDocumentoCantiere | null;
  /** Miniatura creata al caricamento e salvata accanto al file. */
  thumb_path?: string | null;
  /** Documento personale del cliente (carta d'identità, CF…): sta sul cliente, qui solo si consulta. */
  daCliente?: { tipo: string };
  /** Revisione (20281222220000): tavola A-01 rev. B, approvata o superata. */
  tipo_documento?: string | null;
  codice_elaborato?: string | null;
  revisione?: string | null;
  stato_revisione?: string | null;
}

interface OrderAttachmentsProps {
  orderId: string;
  orderCode?: string;
  editable?: boolean;
  actions?: ReactNode;
  documentiCollegati?: ReactNode;
  cartellaIniziale?: string;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getFileIcon(fileType: string) {
  if (fileType.includes("pdf")) return "📄";
  if (fileType.includes("image")) return "🖼️";
  if (fileType.includes("word") || fileType.includes("document")) return "📝";
  if (fileType.includes("sheet") || fileType.includes("excel")) return "📊";
  return "📎";
}

/** Generate a signed URL (1h) from a relative file path */
async function getSignedUrl(filePath: string): Promise<string | null> {
  const target = attachmentStorage(filePath);
  const { data, error } = await supabase.storage
    .from(target.bucket)
    .createSignedUrl(target.path, 60);
  if (error) {
    logger.error("Signed URL error:", error);
    return null;
  }
  return data.signedUrl;
}

/**
 * Ogni sezione ha il suo accento: l'ufficio sul colore dell'app, il cantiere sull'ambra — ma
 * solo sulla linguetta e sui richiami (QR, trascina qui): il pannello resta uguale per peso
 * visivo fra le due schede. Prima «cantiere» lavava l'intero pannello di ambra (bg-amber-50/50,
 * bordo al 60%), mentre «commessa» è quasi invisibile (primary al 3%): la stessa pagina sembrava
 * passare da «normale» a «avviso attivo» solo cambiando scheda, e l'ambra è già il colore degli
 * avvisi veri qui dentro (vedi «Mancano:» e l'errore cliente, poco sotto). Allineato il 09/12/2026.
 */
const ACCENTI = {
  commessa: {
    targhetta: "bg-primary/10 text-primary",
    bordo: "border-primary/25",
  },
  cantiere: {
    targhetta: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300",
    bordo: "border-amber-300/70 dark:border-amber-900/70",
  },
} as const;

/** Selezione nel pannello: tutte, una cartella, o i file senza cartella. */
const TUTTI = TUTTI_DOCUMENTI;
const SENZA = SENZA_CARTELLA;
const TIPI_CANTIERE = Object.keys(TIPI_DOCUMENTO_CANTIERE) as TipoDocumentoCantiere[];

export function OrderAttachments(props: OrderAttachmentsProps) {
  // Filtri e conferme appartengono alla commessa, non alla pagina riutilizzata.
  return <OrderAttachmentsPanel key={props.orderId} {...props} />;
}

function OrderAttachmentsPanel({ orderId, orderCode, editable = true, actions, documentiCollegati, cartellaIniziale }: OrderAttachmentsProps) {
  const t = useT();
  const queryClient = useQueryClient();
  const permissions = usePermissions();
  const puoGestireCartelle = permissions.isAdmin || permissions.canEditSettingsOrders;
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { cartelle, isLoading: caricoCartelle, isError: erroreCartelle, refetch: rileggiCartelle } = useCartelleDocumenti({ tutte: true });
  const cartelleAttive = cartelle.filter(c => !c.archiviata_at);
  const [selezione, setSelezione] = useState(cartellaIniziale ?? TUTTI);
  const [ricerca, setRicerca] = useState("");
  const [visibilita, setVisibilita] = useState<"tutti" | "interni" | "condivisi">("tutti");
  const [sezione, setSezione] = useState<"commessa" | "cantiere">("commessa");
  const [tipoCantiere, setTipoCantiere] = useState(TUTTI);
  const [qrAperto, setQrAperto] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [sopraCartella, setSopraCartella] = useState<string | null>(null);

  const [dialogAperto, setDialogAperto] = useState(false);
  const [fileDaCaricare, setFileDaCaricare] = useState<File[]>([]);
  const [cartellaDialog, setCartellaDialog] = useState<string | null>(null);
  const [aperture, setAperture] = useState(0);

  const { data: attachments = [], isLoading, isError: erroreAllegati, refetch: rileggiAllegati } = useQuery({
    queryKey: ["order-attachments", orderId],
    staleTime: 60_000,
    retry: 1,
    queryFn: async () => {
      return loadCatalogPages<OrderAttachment>((from, to) => supabase
        .from("order_attachments")
        .select("*")
        .eq("order_id", orderId)
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to) as unknown as PromiseLike<{ data: OrderAttachment[] | null; error: { message: string } | null }>);
    },
    enabled: !!orderId,
  });

  // Documenti personali del cliente della commessa: si mostrano nella
  // cartella documenti cliente, senza copiarli.
  const { data: righeCliente = [], isError: erroreCliente, isFetching: caricoCliente, refetch: rileggiCliente } = useQuery({
    queryKey: ["documenti-cliente-commessa", orderId],
    enabled: !!orderId,
    staleTime: 60_000,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("documenti_cliente_della_commessa" as never, { p_order_id: orderId } as never);
      if (error) throw error;
      return (data ?? []) as unknown as {
        id: string; document_type: string; file_name: string; file_path: string;
        file_type: string | null; file_size: number | null; created_at: string; thumb_path: string | null;
      }[];
    },
  });
  const cartellaCliente = useMemo(() => cartellaDocumentiCliente(cartelle), [cartelle]);
  const documentiCliente = useMemo<OrderAttachment[]>(
    () => righeCliente.map((d) => ({
      id: `cliente-${d.id}`,
      order_id: orderId,
      file_name: d.file_name,
      file_url: d.file_path,
      file_type: d.file_type ?? "",
      file_size: d.file_size ?? 0,
      visible_to_customer: false,
      created_at: d.created_at,
      folder_id: cartellaCliente,
      thumb_path: d.thumb_path,
      daCliente: { tipo: d.document_type },
    })),
    [righeCliente, cartellaCliente, orderId],
  );
  const documentiCantiere = useMemo(() => attachments.filter(a => a.cantiere_tipo), [attachments]);
  const documentiGenerali = useMemo(() => [...attachments.filter(a => !a.cantiere_tipo), ...documentiCliente], [attachments, documentiCliente]);
  const inCantiere = sezione === "cantiere";
  // Il QR è una scelta fissa di documenti: uno caricato dopo non ci entra da solo, e va detto qui.
  const qr = useQrCantiere(orderId, inCantiere && editable && permissions.isAdmin);
  const adattiAlQr = useMemo(() => documentiCantiere.filter(documentoAdattoAlQr), [documentiCantiere]);
  const nelQr = adattiAlQr.filter(a => qr.data?.documento_ids.includes(a.id)).length;
  const fuoriDalQr = qr.data ? adattiAlQr.length - nelQr : 0;
  const accento = ACCENTI[sezione];
  const tutti = inCantiere ? documentiCantiere : documentiGenerali;

  const invalida = () => {
    queryClient.invalidateQueries({ queryKey: ["campo-scheda-cantiere", orderId] });
    queryClient.invalidateQueries({ queryKey: ["order-attachments", orderId] });
    void invalidaChecklistCollegate(queryClient, orderId);
    queryClient.invalidateQueries({ queryKey: ["order-documents-summary", orderId] });
    queryClient.invalidateQueries({ queryKey: ["order_attachments", orderId] });
    queryClient.invalidateQueries({ queryKey: ["customer-order-attachments", orderId] });
    queryClient.invalidateQueries({ queryKey: ["spazio-archiviazione"] });
    queryClient.invalidateQueries({ queryKey: ["cartelle-documenti-uso"] });
  };

  const toggleVisibilityMutation = useMutation({
    mutationFn: async ({ id, visible }: { id: string; visible: boolean }) => {
      if (!editable) throw new Error("Commessa in sola lettura");
      const { data, error } = await supabase
        .from("order_attachments")
        .update({ visible_to_customer: visible })
        .eq("id", id)
        .eq("order_id", orderId)
        .select("id, visible_to_customer")
        .maybeSingle();
      if (error) throw error;
      if (!data || data.visible_to_customer !== visible) throw new Error("Documento non aggiornato");
    },
    onSuccess: (_d, { visible }) => {
      invalida();
      toast.success(visible ? t("Ora il cliente vede il documento") : t("Documento tornato privato"));
    },
    onError: () => toast.error(t("Visibilità non aggiornata")),
  });

  const spostaMutation = useMutation({
    mutationFn: async ({ id, folderId, tipo }: { id: string; folderId: string | null; tipo?: TipoDocumentoCantiere | null }) => {
      if (!editable) throw new Error("Commessa in sola lettura");
      if (folderId && !cartelleAttive.some(c => c.id === folderId)) throw new Error("Cartella non disponibile per nuovi file");
      const { error } = await supabase
        .from("order_attachments")
        .update({ folder_id: folderId, cantiere_tipo: tipo ?? null })
        .eq("id", id)
        .eq("order_id", orderId)
        .select("id").single();
      if (error) throw error;
    },
    onMutate: async ({ id, folderId, tipo }) => {
      const key = ["order-attachments", orderId];
      const prima = queryClient.getQueryData<OrderAttachment[]>(key);
      if (prima) queryClient.setQueryData(key, prima.map((a) => (a.id === id ? { ...a, folder_id: folderId, cantiere_tipo: tipo ?? null } : a)));
      return { prima };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prima) queryClient.setQueryData(["order-attachments", orderId], ctx.prima);
      toast.error(t("Documento non spostato"));
    },
    onSuccess: (_d, { folderId, tipo }) => {
      const nome = tipo ? t(TIPI_DOCUMENTO_CANTIERE[tipo]) : cartelle.find((c) => c.id === folderId)?.nome ?? t("Senza cartella");
      toast.success(t("Spostato in «{nome}»", { nome }));
    },
    onSettled: invalida,
  });

  const deleteAttachmentMutation = useMutation({
    mutationFn: async (attachment: OrderAttachment) => {
      if(attachment.file_url.startsWith("order-variation-documents/")) throw new Error(t("Originale conservato: annulla la proposta senza eliminare i documenti."));
      const { data: tolte, error } = await supabase
        .from("order_attachments")
        .delete()
        .eq("id", attachment.id)
        .select("id");
      if (error) throw error;
      // Il file si toglie dopo la riga: se la riga resta, il file deve restare. Una riga che la
      // regola non lascia togliere non dà errore: prima si cancellava il file e la riga restava.
      if (!tolte?.length) throw new Error(MESSAGGIO_PERMESSI);
      if (attachment.file_url) {
        const daTogliere = [toStoragePath(attachment.file_url), ...(attachment.thumb_path ? [attachment.thumb_path] : [])];
        await supabase.storage.from("order-attachments").remove(daTogliere);
      }
    },
    onSuccess: () => {
      invalida();
      toast.success(t("Documento eliminato"));
    },
    onError: (e: unknown) => toast.error(t("Documento non eliminato"), { description: (e as { message?: string } | null)?.message }),
  });

  const apriCaricamento = (files: File[], cartellaId: string | null) => {
    const buoni = files.filter((f) => {
      const problema = problemaFile(f);
      if (problema) toast.error(t("File escluso"), { description: problema });
      return !problema;
    });
    if (buoni.length === 0) return;
    setFileDaCaricare(buoni);
    setCartellaDialog(cartellaId);
    setAperture((n) => n + 1);
    setDialogAperto(true);
  };

  /** Cartella «aperta»: è quella proposta ai file senza indizi nel nome. */
  const cartellaAperta = !inCantiere && selezione !== TUTTI && selezione !== SENZA ? selezione : null;

  // Trascinamento sulla card (cartella aperta) o su una cartella precisa.
  const handleDragEnter = (e: React.DragEvent) => {
    if (!e.dataTransfer.types?.includes("Files")) return;
    e.preventDefault(); e.stopPropagation();
    setIsDragging(true);
  };
  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    // relatedTarget fuori dalla card = si è usciti davvero.
    const dentro = e.relatedTarget instanceof Node && (e.currentTarget as Node).contains(e.relatedTarget);
    if (!dentro) { setIsDragging(false); setSopraCartella(null); }
  };
  const handleDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types?.includes("Files")) return;
    e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = "copy";
    setIsDragging(true);
    setSopraCartella(null);
  };
  const handleDrop = (e: React.DragEvent, cartellaId: string | null = cartellaAperta) => {
    e.preventDefault(); e.stopPropagation();
    setIsDragging(false); setSopraCartella(null);
    apriCaricamento(Array.from(e.dataTransfer.files), cartellaId);
  };

  // Miniature salvate al caricamento: un solo gruppo di URL firmati per bucket.
  const { data: miniCommessa = {} } = useUrlMiniature(attachments.map((a) => a.thumb_path), attachments.length > 0);
  const { data: miniCliente = {} } = useUrlMiniature(documentiCliente.map((a) => a.thumb_path), documentiCliente.length > 0, BUCKET_DOCUMENTI_CLIENTE);
  const miniaturaDi = (a: OrderAttachment) =>
    a.thumb_path ? (a.daCliente ? miniCliente : miniCommessa)[a.thumb_path] : undefined;
  const scarica = (a: OrderAttachment) => {
    void scaricaAllegato(a.file_url, a.file_name, a.daCliente ? BUCKET_DOCUMENTI_CLIENTE : undefined);
  };

  // Elenco o griglia con anteprime: la scelta resta per questo browser.
  const [vista, setVista] = useState<"elenco" | "griglia">(() => {
    try { return localStorage.getItem("documenti-commessa-vista") === "griglia" ? "griglia" : "elenco"; } catch { return "elenco"; }
  });
  const cambiaVista = (v: "elenco" | "griglia") => {
    setVista(v);
    try { localStorage.setItem("documenti-commessa-vista", v); } catch { /* solo comodità */ }
  };

  // Una cartella archiviata che contiene ancora file resta nell'elenco.
  const conteggi = useMemo(() => contaPerCartella(tutti), [tutti]);
  const nomeCartella = useMemo(() => {
    const m = new Map(cartelle.map((c) => [c.id, c.nome]));
    return (id: string | null) => (id ? m.get(id) ?? (caricoCartelle ? t("Caricamento categoria…") : erroreCartelle ? t("Categoria non disponibile") : t("Cartella non disponibile")) : t("Senza cartella"));
  }, [cartelle, caricoCartelle, erroreCartelle, t]);
  const mancanti = useMemo(() => cartelleMancanti(cartelle, documentiGenerali), [cartelle, documentiGenerali]);
  const orfani = tutti.filter((a) => a.folder_id && !cartelle.some((c) => c.id === a.folder_id)).length;
  const senzaCartella = (conteggi[""] ?? 0) + orfani;

  const visibili = tutti.filter((a) => {
    const inCartella = inCantiere ? tipoCantiere === TUTTI || a.cantiere_tipo === tipoCantiere :
      selezione === TUTTI ||
      (selezione === SENZA
        ? !a.folder_id || !cartelle.some((c) => c.id === a.folder_id)
        : a.folder_id === selezione);
    const condiviso = !a.daCliente && a.visible_to_customer;
    return inCartella && (visibilita === "tutti" || (visibilita === "condivisi" ? condiviso : !condiviso))
      && corrispondeRicerca(a.file_name, a.cantiere_tipo ? TIPI_DOCUMENTO_CANTIERE[a.cantiere_tipo] : nomeCartella(a.folder_id), ricerca);
  });
  const condivisi = tutti.filter(a => a.visible_to_customer).length;
  const filtriAttivi = (inCantiere ? tipoCantiere !== TUTTI : selezione !== TUTTI) || !!ricerca || visibilita !== "tutti";
  const mostraFiltri = tutti.length > 0 || filtriAttivi || (!inCantiere && mancanti.length > 0);
  const azzeraFiltri = () => { setSelezione(TUTTI); setTipoCantiere(TUTTI); setRicerca(""); setVisibilita("tutti"); };

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
            <Paperclip className="h-5 w-5" />
            {t("Documenti commessa")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {documentiCollegati}
          <div className="flex items-center justify-center py-4">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        </CardContent>
      </Card>
    );
  }
  if (erroreAllegati || erroreCartelle) return <Card><CardHeader><CardTitle>{t("Documenti commessa")}</CardTitle></CardHeader><CardContent>
    {documentiCollegati}
    <div role="alert" className="space-y-2 text-sm text-destructive"><p>{t("Documenti o categorie non disponibili. Non possiamo confermare che siano vuoti.")}</p>
      <Button type="button" variant="outline" onClick={() => { void rileggiAllegati(); void rileggiCartelle(); }}>{t("Riprova")}</Button>
    </div>
  </CardContent></Card>;

  return (
    <Card
      {...(editable ? {
        onDragEnter: handleDragEnter,
        onDragLeave: handleDragLeave,
        onDragOver: handleDragOver,
        onDrop: (e: React.DragEvent) => handleDrop(e),
      } : {})}
      className={`relative transition-colors ${editable && isDragging ? "border-dashed border-2 border-primary/50" : ""}`}
    >
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-4 space-y-0">
        <CardTitle className="flex items-center gap-2 min-w-0 text-base sm:text-lg">
          <Paperclip className="h-4 w-4 sm:h-5 sm:w-5 shrink-0" />
          <span className="truncate">{t("Documenti commessa")}</span>

        </CardTitle>
        {editable && (
          <div className="flex flex-wrap items-center gap-2">
            {actions}
            <input
              ref={fileInputRef}
              id={`documenti-commessa-${orderId}`}
              type="file"
              multiple
              accept={ACCEPT_INPUT}
              className="hidden"
              onChange={(e) => {
                apriCaricamento(Array.from(e.target.files ?? []), cartellaAperta);
                e.target.value = "";
              }}
            />
            <Button size="sm" aria-label={t("Carica file")} className="min-h-11 shrink-0 font-semibold" onClick={() => fileInputRef.current?.click()}>
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span className="ml-1.5 hidden sm:inline">{t("Carica file")}</span><span className="ml-1.5 sm:hidden">{t("Carica")}</span>
            </Button>
          </div>
        )}
      </CardHeader>

      <CardContent className="space-y-3">
        {documentiCollegati}
        {/* Due aree distinte, stessa struttura: l'ufficio (cartelle dell'azienda) e il cantiere (tipi di documento). */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <div role="group" aria-label={t("Sezioni documenti")} className="flex max-w-full items-stretch gap-1 overflow-x-auto rounded-xl border p-1">
          {([
            ["commessa", Paperclip, t("Allegati commessa"), documentiGenerali.length],
            ["cantiere", HardHat, t("Documenti di cantiere"), documentiCantiere.length],
          ] as const).map(([id, Icona, etichetta, conteggio]) => {
            const attiva = sezione === id;
            const stile = ACCENTI[id];
            return (
              <button
                key={id}
                type="button"
                aria-pressed={attiva}
                onClick={() => { setSezione(id); azzeraFiltri(); }}
                className={`flex min-h-9 shrink-0 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors max-sm:min-h-11 ${attiva ? "border-orange-100 bg-orange-50 font-semibold text-[color:var(--blu)] dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-white" : "border-transparent text-muted-foreground hover:text-foreground"}`}
              >
                <Icona className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{etichetta}</span>
                <span className={`rounded-full px-1.5 py-0.5 text-xs tabular-nums ${attiva ? stile.targhetta : "bg-muted text-muted-foreground"}`}>{conteggio}</span>
              </button>
            );
          })}
        </div>

          <p className="min-w-0 flex-1 basis-64 text-xs text-muted-foreground max-sm:hidden">
            {inCantiere
              ? t("I documenti operativi approvati compaiono nell’app per il capocantiere e le persone abilitate alla scheda.")
              : t("Contratti, pratiche, fatture e allegati d’ufficio: ogni file nella sua cartella.")}
          </p>
        </div>

        {/* I comandi della sezione. Senza documenti non c'è niente da filtrare: resta l'invito a caricare. */}
        {(inCantiere && editable && permissions.isAdmin || isDragging || mostraFiltri) && <div className="space-y-3">

          {inCantiere && editable && permissions.isAdmin && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-muted/40 px-3 py-2">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-background text-[color:var(--blu)] dark:text-white"><QrCode className="size-5" aria-hidden="true" /></span>
              <div className="min-w-0 flex-1 basis-52">
                <p className="text-sm font-medium">{t("QR documenti di cantiere")}</p>
                <p className="text-xs text-muted-foreground">{!qr.data || adattiAlQr.length === 0
                  ? t("Scegli i documenti consultabili sul posto e stampa il QR della commessa.")
                  : t("{n} di {totale} documenti nel QR", { n: nelQr, totale: adattiAlQr.length })}
                  {fuoriDalQr > 0 && <span className="font-medium text-orange-700 dark:text-orange-300"> · {t("Da aggiungere: {n}", { n: fuoriDalQr })}</span>}</p>
              </div>
              <Button type="button" variant="outline" size="sm" className="gap-2" onClick={() => setQrAperto(true)}><QrCode className="h-4 w-4" /> {t("Gestisci QR")}</Button>
            </div>
          )}

          {/*
           * Niente banda «trascina qui», in nessuno stato: «Carica file» in intestazione e il
           * trascinamento su tutta la scheda (bordo in evidenza, sopra) bastano da soli, anche a
           * sezione vuota — lì lo stato vuoto qui sotto fa già da invito. Una banda propria era
           * un secondo controllo identico, e a sezione vuota affiancava un secondo riquadro
           * tratteggiato (lo stato vuoto) proprio sotto: due inviti per la stessa azione.
           * Il trascinamento resta attivo ovunque sulla Card (vedi isDragging lì sopra), a
           * prescindere da cosa è a schermo qui sotto. Allineato il 09/12/2026.
           */}
          {isDragging && (
            <div className={`area-caricamento-sopra rounded-xl border-2 border-dashed px-3 py-2 text-center text-sm font-medium text-primary ${accento.bordo} bg-primary/10`}>
              {sopraCartella ? t("Rilascia in «{nome}»", { nome: sopraCartella === SENZA ? t("Senza cartella") : nomeCartella(sopraCartella) }) : t("Rilascia i file qui")}
            </div>
          )}

          {mostraFiltri && inCantiere && <nav aria-label={t("Tipo di documento di cantiere")} style={{ minHeight: 0 }} className="min-w-0"><FilaCartelle>
            {[TUTTI, ...TIPI_CANTIERE].map(id => {
              const nome = id === TUTTI ? t("Tutti i documenti") : t(NOME_CORTO_DOCUMENTO_CANTIERE[id as TipoDocumentoCantiere]);
              const n = id === TUTTI ? tutti.length : tutti.filter(a => a.cantiere_tipo === id).length;
              return <CartellaVetro key={id} nome={nome} documenti={n} attiva={tipoCantiere === id} raccolta={id === TUTTI}
                etichetta={t("{nome}: {n} documenti", { nome, n })} onClick={() => setTipoCantiere(id)} />;
            })}
          </FilaCartelle></nav>}
          {mostraFiltri && !inCantiere && <DocumentFoldersNavigation
            compact
            cartelle={cartelle} conteggi={conteggi} totale={tutti.length} senzaCartella={senzaCartella}
            mancanti={mancanti.map((c) => c.id)} loading={caricoCartelle}
            selezione={selezione} onSelect={setSelezione} puoGestireCartelle={puoGestireCartelle}
            sopraCartella={sopraCartella}
            onDragOverCartella={editable ? (_e, id) => setSopraCartella(id) : undefined}
            onDropCartella={editable ? handleDrop : undefined}
          />}

          {/* Ricerca, vista e visibilità su una riga sola, quando c'è posto. */}
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
          {mostraFiltri && <div className="flex min-w-0 flex-1 flex-col gap-2 xl:flex-row xl:items-center">
            {tutti.length > 0 && (
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    id={`cerca-documenti-${orderId}`}
                    value={ricerca}
                    aria-label={t("Cerca documenti")}
                    onChange={(e) => setRicerca(e.target.value)}
                    placeholder={inCantiere || selezione === TUTTI ? t("Cerca nei documenti…") : t("Cerca in «{nome}»…", { nome: selezione === SENZA ? t("Senza cartella") : nomeCartella(selezione) })}
                    className="h-9 bg-background pl-8 text-sm max-sm:h-11"
                  />
                </div>
                <div className="flex shrink-0 rounded-md border bg-background p-0.5" role="group" aria-label={t("Vista documenti")}>
                  <Button
                    type="button" size="icon" variant={vista === "griglia" ? "secondary" : "ghost"} className="tap-compact h-8 w-8 max-sm:h-10 max-sm:w-10"
                    onClick={() => cambiaVista("griglia")} aria-pressed={vista === "griglia"} aria-label={t("Vista con anteprime")}
                  >
                    <LayoutGrid className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button" size="icon" variant={vista === "elenco" ? "secondary" : "ghost"} className="tap-compact h-8 w-8 max-sm:h-10 max-sm:w-10"
                    onClick={() => cambiaVista("elenco")} aria-pressed={vista === "elenco"} aria-label={t("Vista elenco")}
                  >
                    <List className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}
          </div>}

          {tutti.length > 0 && <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
            <div role="group" aria-label={t("Visibilità documenti")} className="flex flex-wrap gap-1">
              {([
                ["tutti", t("Tutti"), tutti.length],
                ["interni", t("Interni"), tutti.length - condivisi],
                ["condivisi", t("Condivisi con cliente"), condivisi],
              ] as const).map(([value, label, count]) => <Button key={value} type="button" size="sm"
                variant={visibilita === value ? "secondary" : "ghost"} className="tap-compact h-8 gap-1.5 px-2.5 text-xs max-sm:h-10"
                aria-label={t("{etichetta}: {n} documenti", { etichetta: label, n: count })}
                aria-pressed={visibilita === value} onClick={() => setVisibilita(value)}>
                {value === "condivisi" ? <><span className="sm:hidden">{t("Condivisi")}</span><span className="hidden sm:inline">{label}</span></> : label}
                <span className="text-xs tabular-nums text-muted-foreground">{count}</span>
              </Button>)}
            </div>
            {filtriAttivi && <Button type="button" variant="ghost" size="sm" onClick={azzeraFiltri}>
              <X className="mr-1 h-3.5 w-3.5" aria-hidden="true" />{t("Azzera filtri")}
            </Button>}
          </div>}
          </div>
        </div>}

        {!inCantiere && erroreCliente && <div role="alert" className="flex flex-wrap items-center gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm"><span>{t("Documenti del cliente non disponibili. L'elenco mostra solo gli allegati della commessa.")}</span><Button type="button" variant="outline" size="sm" onClick={() => { void rileggiCliente(); }}>{t("Riprova documenti cliente")}</Button></div>}
        {!inCantiere && caricoCliente && <p role="status" className="text-xs text-muted-foreground">{t("Verifica documenti del cliente…")}</p>}
        {!inCantiere && mancanti.length > 0 && (
          <div className="flex items-start gap-2 rounded-md border border-amber-300/70 bg-amber-50 px-3 py-1.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle className="mt-px size-3.5 shrink-0" />
            <span>
              <strong>{t("Mancano:")}</strong>{" "}
              {mancanti.map((c, i) => (
                <span key={c.id}>
                  {i > 0 && ", "}
                  <button type="button" className="underline underline-offset-2" onClick={() => setSelezione(c.id)}>
                    {c.nome}
                  </button>
                </span>
              ))}
            </span>
          </div>
        )}

        <div className="space-y-3">
          <div className="min-w-0 space-y-2">
            {visibili.length === 0 ? (
              <div className="rounded-lg border border-dashed px-4 py-4 text-center text-sm text-muted-foreground max-sm:text-xs">
                {filtriAttivi
                  ? <><p>{t("Nessun documento con questi filtri.")}</p><Button type="button" variant="link" onClick={azzeraFiltri}>{t("Mostra tutti i documenti")}</Button></>
                  : inCantiere
                    ? (editable ? (
                        <>
                          <span className="max-sm:hidden">{t("Nessun documento di cantiere (POS, PSC, tavole, verbali). Premi «Carica file» o trascina qui i file.")}</span>
                          <span className="sm:hidden">{t("Nessun documento di cantiere. Premi «Carica file».")}</span>
                        </>
                      ) : t("Nessun documento di cantiere."))
                    : selezione === TUTTI
                    ? (editable ? (
                        <>
                          {/* Dal telefono non si trascina: basta «Carica file». */}
                          <span className="max-sm:hidden">{t("Nessun documento. Premi «Carica file» o trascina qui i file.")}</span>
                          <span className="sm:hidden">{t("Nessun documento.")}</span>
                        </>
                      ) : t("Nessun documento caricato."))
                    : editable
                      ? (
                        <>
                          {t("Nessun documento in questa cartella.")}{" "}
                          <button type="button" className="underline underline-offset-2 text-foreground" onClick={() => fileInputRef.current?.click()}>
                            {t("Carica file")}
                          </button>{" "}
                          {t("o trascinali qui.")}
                        </>
                      )
                      : t("Nessun documento in questa cartella.")}
              </div>
            ) : (
              <div className={vista === "griglia" ? "grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 2xl:grid-cols-8" : "overflow-hidden rounded-xl border divide-y bg-background"}>
                {visibili.map((attachment) => (
                  <AttachmentItem
                    key={attachment.id}
                    attachment={attachment}
                    editable={editable}
                    cartelle={cartelleAttive}
                    nomeCartella={attachment.cantiere_tipo ? t(TIPI_DOCUMENTO_CANTIERE[attachment.cantiere_tipo]) : selezione === TUTTI || ricerca ? nomeCartella(attachment.folder_id) : null}
                    thumbUrl={miniaturaDi(attachment)}
                    vista={vista}
                    visibilityPending={toggleVisibilityMutation.isPending}
                    onPreview={() => scarica(attachment)}
                    onToggleVisibility={(visible) => toggleVisibilityMutation.mutate({ id: attachment.id, visible })}
                    onMove={(folderId, tipo) => spostaMutation.mutate({ id: attachment.id, folderId, tipo })}
                    onDelete={() => deleteAttachmentMutation.mutate(attachment)}
                  />
                ))}
              </div>
            )}

            {tutti.length > 0 && <p role="status" className="text-xs text-muted-foreground flex flex-wrap justify-between gap-2 pt-1">
              <span>{t("{visibili} di {totale} documenti", { visibili: visibili.length, totale: tutti.length })}</span>
              <span>{condivisi === 0 ? t("Nessun documento condiviso con il cliente") : t("{n} documenti condivisi con il cliente", { n: condivisi })}</span>
            </p>}
          </div>
        </div>
      </CardContent>


      {editable && dialogAperto && (
        <CaricaDocumentiDialog
          key={aperture}
          open={dialogAperto}
          onOpenChange={setDialogAperto}
          orderId={orderId}
          filesIniziali={fileDaCaricare}
          cartelle={cartelleAttive}
          cartellaPredefinita={cartellaDialog}
          cantierePredefinito={inCantiere ? (tipoCantiere === TUTTI ? true : tipoCantiere as TipoDocumentoCantiere) : null}
          onMostraCantiere={!inCantiere ? () => { setDialogAperto(false); setSezione("cantiere"); azzeraFiltri(); } : undefined}
        />
      )}
      {qrAperto && <QrCantiereDialog orderId={orderId} codice={orderCode} documenti={adattiAlQr} esclusi={documentiCantiere.length - adattiAlQr.length} onClose={() => setQrAperto(false)} />}
    </Card>
  );
}

interface AttachmentItemProps {
  attachment: OrderAttachment;
  editable: boolean;
  cartelle: CartellaDocumenti[];
  /** Nome cartella da mostrare sotto il file (vista «Tutti» o ricerca). */
  nomeCartella: string | null;
  /** URL firmato della miniatura salvata al caricamento. */
  thumbUrl?: string;
  vista: "elenco" | "griglia";
  visibilityPending: boolean;
  /** Clic sul file: lo scarica. */
  onPreview: () => void;
  onToggleVisibility: (visible: boolean) => void;
  onMove: (folderId: string | null, tipo?: TipoDocumentoCantiere) => void;
  onDelete: () => void;
}

/** Scarica + menu (cliente, sposta, elimina): uguale in elenco e in griglia. */
function AzioniDocumento({
  attachment, editable, cartelle, onToggleVisibility, onMove, onDelete, visibilityPending, compatta,
}: Pick<AttachmentItemProps, "attachment" | "editable" | "cartelle" | "onToggleVisibility" | "onMove" | "onDelete" | "visibilityPending"> & {
  compatta: boolean;
}) {
  const t = useT();
  const daCliente = attachment.daCliente;
  const [confermaElimina, setConfermaElimina] = useState(false);
  const [confermaVisibilita, setConfermaVisibilita] = useState(false);
  const [revisioneAperta, setRevisioneAperta] = useState(false);
  const [accessOpen,setAccessOpen] = useState(false);
  const {isAdmin} = usePermissions();
  return (
    <div className={`flex items-center shrink-0 ${compatta ? "" : "gap-1"} ${compatta ? "" : "col-span-2 justify-end sm:col-span-1"}`}>
      {!daCliente && !compatta && (editable ? <Button type="button" variant="ghost" size="sm"
        className={`tap-compact h-8 gap-1.5 text-xs max-sm:h-10 ${attachment.visible_to_customer ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"}`}
        disabled={visibilityPending} aria-label={attachment.visible_to_customer ? t("Visibilità di {nome}: condiviso con cliente", { nome: attachment.file_name }) : t("Visibilità di {nome}: interno", { nome: attachment.file_name })}
        onClick={() => setConfermaVisibilita(true)}>
        {attachment.visible_to_customer ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
        {attachment.visible_to_customer ? t("Condiviso") : t("Interno")}
      </Button> : <span className={`mr-2 text-xs ${attachment.visible_to_customer ? "text-emerald-700" : "text-muted-foreground"}`}>
        {attachment.visible_to_customer ? t("Condiviso con cliente") : t("Interno")}
      </span>)}

      <Button
        variant="ghost"
        size="icon"
        className="tap-compact h-8 w-8 max-sm:h-10 max-sm:w-10"
        aria-label={t("Scarica {nome}", { nome: attachment.file_name })}
        onClick={(e) => {
          e.stopPropagation();
          void scaricaAllegato(attachment.file_url, attachment.file_name, daCliente ? BUCKET_DOCUMENTI_CLIENTE : undefined);
        }}
      >
        <Download className="h-4 w-4" />
      </Button>

      {editable && !daCliente && (
        <>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="tap-compact h-8 w-8 max-sm:h-10 max-sm:w-10" aria-label={t("Altre azioni per {nome}", { nome: attachment.file_name })} onClick={(e) => e.stopPropagation()}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-[60vh] overflow-y-auto w-64">
              <DropdownMenuItem disabled={visibilityPending} onSelect={() => setConfermaVisibilita(true)}>
                {attachment.visible_to_customer ? <EyeOff className="h-4 w-4 mr-2" /> : <Eye className="h-4 w-4 mr-2" />}
                {attachment.visible_to_customer ? t("Nascondi al cliente") : t("Mostra al cliente")}
              </DropdownMenuItem>
              {isAdmin && <DropdownMenuItem onSelect={()=>setAccessOpen(true)}>{t("Riservatezza del documento…")}</DropdownMenuItem>}
              <DropdownMenuItem onSelect={() => setRevisioneAperta(true)}>
                <FileCheck2 className="h-4 w-4 mr-2" /> {t("Revisione…")}
              </DropdownMenuItem>
              <DropdownMenuLabel className="flex items-center gap-2 text-xs text-muted-foreground font-normal">
                <FolderInput className="h-3.5 w-3.5" /> {t("Sposta in…")}
              </DropdownMenuLabel>
              {cartelle.map((c) => (
                <DropdownMenuItem
                  key={c.id}
                  disabled={!attachment.cantiere_tipo && c.id === attachment.folder_id}
                  onSelect={() => onMove(c.id)}
                  className="pl-7"
                >
                  {c.nome}
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem onSelect={() => onMove(null)} disabled={!attachment.cantiere_tipo && !attachment.folder_id} className="pl-7">{t("Senza categoria")}</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs text-muted-foreground font-normal">{t("Documenti di cantiere")}</DropdownMenuLabel>
              {Object.entries(TIPI_DOCUMENTO_CANTIERE).map(([tipo, nome]) => <DropdownMenuItem key={tipo} className="pl-7"
                disabled={tipo === attachment.cantiere_tipo} onSelect={() => onMove(null, tipo as TipoDocumentoCantiere)}>{t(nome)}</DropdownMenuItem>)}
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={attachment.file_url.startsWith("order-variation-documents/")} className="text-destructive focus:text-destructive" onSelect={() => setConfermaElimina(true)}>
                <Trash2 className="h-4 w-4 mr-2" /> {t("Elimina")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {accessOpen && <AttachmentAccessDialog file={attachment} onClose={()=>setAccessOpen(false)} />}
          {revisioneAperta && <RevisioneDocumentoDialog open={revisioneAperta} onOpenChange={setRevisioneAperta} doc={attachment} />}
          <AlertDialog open={confermaVisibilita} onOpenChange={setConfermaVisibilita}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{attachment.visible_to_customer ? t("Rendere interno il documento?") : t("Condividere con il cliente?")}</AlertDialogTitle>
                <AlertDialogDescription>
                  {attachment.visible_to_customer
                    ? t("«{nome}». Non sarà più visibile nell'area cliente. Eventuali copie già scaricate restano al cliente.", { nome: attachment.file_name })
                    : t("«{nome}». Sarà visibile nell'area cliente. La condivisione può inviare una notifica: controlla che il file sia quello corretto.", { nome: attachment.file_name })}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
                <AlertDialogAction disabled={visibilityPending} onClick={() => onToggleVisibility(!attachment.visible_to_customer)}>
                  {attachment.visible_to_customer ? t("Rendi interno") : t("Condividi documento")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <AlertDialog open={confermaElimina} onOpenChange={setConfermaElimina}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t("Eliminare il documento?")}</AlertDialogTitle>
                <AlertDialogDescription>
                  {t("«{nome}» verrà eliminato definitivamente dalla commessa.", { nome: attachment.file_name })}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
                <AlertDialogAction
                  onClick={onDelete}
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                >
                  {t("Elimina")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </div>
  );
}

function AttachmentItem(props: AttachmentItemProps) {
  const t = useT();
  const { attachment, nomeCartella, thumbUrl, vista, onPreview } = props;
  const daCliente = attachment.daCliente;
  const file = attachment as unknown as PreviewableFile;
  const kind = fileKind(file);
  const data = new Date(attachment.created_at).toLocaleDateString(intlCampo(), { day: "2-digit", month: "2-digit", year: "2-digit" });
  const peso = fmtBytes(attachment.file_size);

  if (vista === "griglia") {
    return (
      <div className="group relative flex flex-col overflow-hidden rounded-xl border bg-card transition-[box-shadow,border-color] hover:border-orange-200 hover:shadow-md dark:hover:border-orange-500/40">
        <button
          type="button"
          onClick={onPreview}
          aria-label={t("Scarica {nome}", { nome: attachment.file_name })}
          className="relative h-20 w-full overflow-hidden border-b focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <FileThumb file={file} thumbUrl={thumbUrl} size="tile" />
          {thumbUrl && <span className={`absolute left-2 top-2 rounded px-1.5 py-0.5 text-[10px] font-semibold ${KIND_TINT[kind]}`}>
            {t(KIND_LABEL[kind])}
          </span>}
          {daCliente && (
            <span className="absolute bottom-1.5 left-1.5 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-950 dark:text-sky-300">
              {t("Dal cliente")}
            </span>
          )}
        </button>
        <button type="button" onClick={onPreview} className="tap-compact block w-full min-w-0 px-2 py-1.5 text-left"
          title={[attachment.file_name, peso].filter(Boolean).join(" · ")}>
          <span className="block truncate text-xs font-medium">{attachment.file_name}</span>
          <span className="block truncate text-[11px] text-muted-foreground">
            {!daCliente && <><span className={attachment.visible_to_customer ? "text-sky-700 dark:text-sky-400" : undefined}>{attachment.visible_to_customer ? t("Condiviso con cliente") : t("Interno")}</span> · </>}
            {nomeCartella ? `${nomeCartella} · ` : ""}{data}
          </span>
          <EtichettaRevisione doc={attachment} />
        </button>
        {/* Sopra l'anteprima: accanto al nome gli toglievano metà della riga. */}
        <div className={`absolute right-1 top-1 rounded-lg ${thumbUrl ? "bg-card/85" : ""}`}>
          <AzioniDocumento {...props} compatta />
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-0.5 px-3 py-1.5 transition-colors hover:bg-orange-50/50 dark:hover:bg-orange-500/5 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
      <button
        type="button"
        onClick={onPreview}
        aria-label={t("Scarica {nome}", { nome: attachment.file_name })}
        className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0"
      >
        <FileThumb file={file} thumbUrl={thumbUrl} size="sm" />
      </button>

      <div className="flex-1 min-w-0">
        <button
          type="button"
          onClick={onPreview}
          className="block max-w-full break-words text-left text-[13px] font-medium hover:underline [overflow-wrap:anywhere]"
          title={attachment.file_name}
        >
          {attachment.file_name}
        </button>
        <EtichettaRevisione doc={attachment} />
        <span className="text-xs text-muted-foreground flex flex-wrap gap-x-1.5">
          {nomeCartella && (
            <span className="inline-flex items-center gap-1 text-foreground/70">
              <Folder className="h-3 w-3 text-orange-500" aria-hidden="true" /> {nomeCartella} ·
            </span>
          )}
          {daCliente && (
            <span className="text-sky-700 dark:text-sky-400">
              {t("Dal cliente: {tipo} ·", { tipo: ETICHETTA_DOCUMENTO_CLIENTE[daCliente.tipo] ? t(ETICHETTA_DOCUMENTO_CLIENTE[daCliente.tipo]) : t("documento") })}
            </span>
          )}
          <span>{t(KIND_LABEL[kind])}{peso ? ` · ${peso}` : ""} · {data}</span>
        </span>
      </div>

      <AzioniDocumento {...props} compatta={false} />
    </div>
  );
}

// Customer-facing component (read-only, only shows visible documents)
export function CustomerOrderAttachments({ orderId }: { orderId: string }) {
  const t = useT();
  const { data: attachments = [], isLoading } = useQuery({
    queryKey: ["customer-order-attachments", orderId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("order_attachments")
        .select("*")
        .eq("order_id", orderId)
        .eq("visible_to_customer", true)
        .order("created_at", { ascending: false });

      if (error) throw error;
      return data as unknown as OrderAttachment[];
    },
    enabled: !!orderId,
  });

  if (isLoading || attachments.length === 0) {
    return null;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg flex items-center gap-2">
          <FileText className="h-5 w-5" />
          {t("Documenti")}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-2">
          {attachments.map((attachment) => (
            <CustomerAttachmentItem key={attachment.id} attachment={attachment} />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function CustomerAttachmentItem({ attachment }: { attachment: OrderAttachment }) {
  const t = useT();
  const [loadingUrl, setLoadingUrl] = useState(false);

  const handleDownload = async () => {
    setLoadingUrl(true);
    const url = await getSignedUrl(attachment.file_url);
    setLoadingUrl(false);
    if (url) {
      window.open(url, "_blank");
    }
  };

  return (
    <div className="flex items-center gap-3 p-3 rounded-lg border bg-muted/30">
      <span className="text-lg">{getFileIcon(attachment.file_type)}</span>
      
      <div className="flex-1 min-w-0">
        <span className="text-sm font-medium truncate block">
          {attachment.file_name}
        </span>
        <span className="text-xs text-muted-foreground">
          {formatFileSize(attachment.file_size)}
        </span>
      </div>

      <Button variant="outline" size="sm" onClick={handleDownload} disabled={loadingUrl}>
        {loadingUrl ? (
          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
        ) : (
          <Download className="h-4 w-4 mr-2" />
        )}
        {t("Scarica")}
      </Button>
    </div>
  );
}
