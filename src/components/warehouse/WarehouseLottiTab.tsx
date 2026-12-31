/**
 * WarehouseLottiTab — gestione lotti di magazzino (refactor 2026-05-20).
 *
 * Cambio architetturale: prima usava la tabella legacy `warehouse_lotti`
 * (testi liberi, NO FK al catalogo). Ora usa `stock_lotti` con FK opzionali
 * a warehouse_stock + suppliers + warehouses. Effetto:
 *  - il filtro lotto in /azienda/magazzino vede ANCHE questi lotti
 *  - drill-down "Vedi seriali del lotto" funziona quando articolo è serialized
 *  - report fornitore + magazzino per lotto possibili senza join testuale
 *
 * Form Nuovo Lotto migliorato:
 *  - Selettore articolo (autocomplete su nome + internal_code + barcode)
 *  - Selettore fornitore (dropdown con tutti i fornitori company)
 *  - Selettore magazzino destinazione
 *  - Posizione fisica (testo libero)
 *  - Data scadenza
 *  - Note
 */
import { casellaCaricamento } from "@/components/shared/caricamento/areaCaricamento";
import { useState, useMemo, useRef, type ChangeEvent, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Plus, Search, Trash2, Package, Loader2, AlertTriangle, Clock, ListPlus, Eye, ScanLine, Camera } from "lucide-react";
import { differenceInDays, parseISO, format } from "date-fns";
import { StockUnitsDrilldownSheet } from "@/components/warehouse/StockUnitsDrilldownSheet";
import { AssignSerialsToLottoDialog } from "@/components/warehouse/AssignSerialsToLottoDialog";
import { SceltaArticolo } from "./SceltaArticolo";
import { formattaQuantitaMovimento } from "@/lib/magazzino/quantitaMovimento";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { BOTTONE_NUOVO } from "@/components/orders/TestataScheda";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";

interface Lotto {
  id: string;
  codice_lotto: string;
  articolo: string | null;
  descrizione: string | null;
  fornitore: string | null;
  supplier_id: string | null;
  stock_item_id: string | null;
  warehouse_id: string | null;
  quantita: number;
  unita_misura: string | null;
  data_scadenza: string | null;
  posizione: string | null;
  note: string | null;
  foto_url: string | null;
  created_at: string;
}

/** Upload foto bancale/lotto sul bucket pubblico article-images (RLS per company
 *  via primo segmento del path), ritorna l'URL pubblico con cache-bust. */
async function uploadLottoFoto(companyId: string, lottoId: string, file: File): Promise<string> {
  const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
  const path = `${companyId}/lotto-${lottoId}.${ext}`;
  const { error } = await supabase.storage
    .from("article-images")
    .upload(path, file, { upsert: true, cacheControl: "3600" });
  if (error) throw error;
  const { data } = supabase.storage.from("article-images").getPublicUrl(path);
  return `${data.publicUrl}?t=${Date.now()}`;
}

interface LottoForm {
  codice_lotto: string;
  articolo: string;
  stock_item_id: string;       // "" = libero
  supplier_id: string;          // "" = libero
  fornitore_libero: string;
  warehouse_id: string;         // "" = nessuno
  quantita: string;
  unita_misura: string;
  data_scadenza: string;
  posizione: string;
  note: string;
}

const emptyForm: LottoForm = {
  codice_lotto: "",
  articolo: "",
  stock_item_id: "",
  supplier_id: "",
  fornitore_libero: "",
  warehouse_id: "",
  quantita: "",
  unita_misura: "pz",
  data_scadenza: "",
  posizione: "",
  note: "",
};

function ScadenzaBadge({ data }: { data: string | null }) {
  const t = useT();
  if (!data) return <span className="text-muted-foreground text-xs">—</span>;
  const days = differenceInDays(parseISO(data), new Date());
  let variant: "default" | "secondary" | "destructive" | "outline" = "default";
  const label = format(parseISO(data), "dd/MM/yyyy");
  let nota = "";
  if (days < 0) {
    variant = "destructive";
    nota = t(days === -1 ? "scaduto da {n} giorno" : "scaduto da {n} giorni", { n: Math.abs(days) });
  } else if (days <= 30) {
    variant = "outline";
    nota = days === 0 ? t("scade oggi") : t(days === 1 ? "fra {n} giorno" : "fra {n} giorni", { n: days });
  }
  return <span className="whitespace-nowrap tabular-nums">{label}{nota && <Badge variant={variant} className={cn("ml-1.5 text-[11px] font-medium", variant === "outline" && "border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300")}>{nota}</Badge>}</span>;
}

interface WarehouseLottiTabProps {
  readOnly?: boolean;
  /** Pulsanti della pagina, in testata. */
  comandi?: ReactNode;
  /** Inventario | Lotti | Valore, a destra nella barra. */
  sottoViste?: ReactNode;
}

export default function WarehouseLottiTab({ readOnly = false, comandi, sottoViste }: WarehouseLottiTabProps) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();

  const [cerca, setCerca] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Lotto | null>(null);
  const [form, setForm] = useState<LottoForm>(emptyForm);
  const [isSaving, setIsSaving] = useState(false);
  const creatingRef = useRef(false); // guard atomico anti double-submit (lo stato React è async)
  const [drilldownLottoId, setDrilldownLottoId] = useState<string | null>(null);
  const [assignLottoId, setAssignLottoId] = useState<string | null>(null);
  // Foto bancale: file selezionato nel dialog "Nuovo lotto" + lightbox + input
  // riusabile per aggiungere/cambiare foto a un lotto esistente dalla tabella.
  const [fotoFile, setFotoFile] = useState<File | null>(null);
  const [fotoPreview, setFotoPreview] = useState<string | null>(null);
  const [fotoZoom, setFotoZoom] = useState<string | null>(null);
  const fotoInputRef = useRef<HTMLInputElement | null>(null);
  const fotoTargetIdRef = useRef<string | null>(null);

  // ── Lista lotti ─────────────────────────────────────────────────────────
  const { data: lotti = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["warehouse-lotti-list-full", companyId],
    enabled: !!companyId,
    queryFn: async (): Promise<Lotto[]> => {
      const { data, error } = await supabase
        .from("stock_lotti")
        .select(
          "id, codice_lotto, articolo, descrizione, fornitore, supplier_id, stock_item_id, warehouse_id, quantita, unita_misura, data_scadenza, posizione, note, foto_url, created_at",
        )
        .eq("company_id", companyId!)
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      return (data ?? []) as unknown as Lotto[];
    },
  });

  // ── Cataloghi per i selettori ───────────────────────────────────────────
  const { data: stockItems = [], isLoading: articoliInLettura, isError: articoliNonLetti } = useQuery({
    queryKey: ["lotti-stock-items", companyId],
    enabled: !!companyId,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("warehouse_stock")
        .select("id, name, internal_code, barcode, tracking_mode")
        .eq("company_id", companyId!)
        .order("name")
        .limit(1000);
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: suppliers = [] } = useQuery({
    queryKey: ["lotti-suppliers", companyId],
    enabled: !!companyId,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("suppliers")
        .select("id, name")
        .eq("company_id", companyId!)
        .order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: warehouses = [] } = useQuery({
    queryKey: ["lotti-warehouses", companyId],
    enabled: !!companyId,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("warehouses")
        .select("id, name, is_default")
        .eq("company_id", companyId!)
        .eq("is_active", true)
        .order("position");
      if (error) throw error;
      return data ?? [];
    },
  });

  // ── Selected stock item info (per auto-popolamento) ─────────────────────
  const articoliDaScegliere = useMemo(() => stockItems.map((s) => ({ ...s, nota: s.tracking_mode === "serialized" ? t("Con matricola") : undefined })), [stockItems, t]);
  const selectedStockItem = useMemo(
    () => stockItems.find((s) => s.id === form.stock_item_id),
    [stockItems, form.stock_item_id],
  );

  // ── Drilldown lotto selezionato (per nome del Sheet) ────────────────────
  const drilldownLotto = useMemo(
    () => lotti.find((l) => l.id === drilldownLottoId),
    [lotti, drilldownLottoId],
  );
  const assignLotto = useMemo(
    () => lotti.find((l) => l.id === assignLottoId),
    [lotti, assignLottoId],
  );

  // ── Mutations ────────────────────────────────────────────────────────────
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      if(readOnly||!companyId)throw new Error(t("Non puoi modificare i lotti."));
      const { error } = await supabase.from("stock_lotti").delete().eq("id", id).eq("company_id",companyId);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("Lotto eliminato"));
      queryClient.invalidateQueries({ queryKey: ["wh"] }); // scadenze e valore leggono gli stessi lotti
      queryClient.invalidateQueries({ queryKey: ["warehouse-lotti-list-full", companyId] });
      queryClient.invalidateQueries({ queryKey: ["warehouse-lotti-list", companyId] });
      setDeleteTarget(null);
    },
    onError: (e: Error) => {
      toast.error(e.message || t("Errore nell'eliminazione del lotto"));
      setDeleteTarget(null);
    },
  });

  // Aggiunge/cambia la foto a un lotto ESISTENTE (dalla tabella).
  const setFotoMutation = useMutation({
    mutationFn: async ({ lottoId, file }: { lottoId: string; file: File }) => {
      if (readOnly||!companyId) throw new Error(t("Modifica del lotto non autorizzata"));
      if (!file.type.startsWith("image/")) throw new Error(t("Seleziona un'immagine"));
      const url = await uploadLottoFoto(companyId, lottoId, file);
      const { error } = await supabase
        .from("stock_lotti")
        .update({ foto_url: url } as never)
        .eq("id", lottoId).eq("company_id",companyId);
      if (error) throw error;
      return url;
    },
    onSuccess: () => {
      toast.success(t("Foto del lotto aggiornata"));
      queryClient.invalidateQueries({ queryKey: ["wh"] }); // scadenze e valore leggono gli stessi lotti
      queryClient.invalidateQueries({ queryKey: ["warehouse-lotti-list-full", companyId] });
    },
    onError: (e: Error) => toast.error(e.message || t("Errore caricamento foto")),
  });

  const handlePickFotoFor = (lottoId: string) => {
    fotoTargetIdRef.current = lottoId;
    fotoInputRef.current?.click();
  };
  const handleFotoInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const lottoId = fotoTargetIdRef.current;
    e.target.value = ""; // permette di ri-selezionare lo stesso file
    fotoTargetIdRef.current = null;
    if (file && lottoId) setFotoMutation.mutate({ lottoId, file });
  };

  const handleCreate = async () => {
    if (readOnly) return;
    // Guard ATOMICO contro double-submit: il button è `disabled={isSaving}`, ma lo
    // stato React si aggiorna in modo asincrono, lasciando una micro-finestra in cui
    // due click ravvicinati passano entrambi → 2 lotti duplicati. Il ref viene
    // settato in modo SINCRONO prima dell'await, quindi il 2° click è bloccato qui.
    if (creatingRef.current) return;
    if (!form.codice_lotto.trim()) {
      toast.error(t("Inserisci il codice lotto"));
      return;
    }
    if (!form.articolo.trim() && !form.stock_item_id) {
      toast.error(t("Seleziona un articolo dal catalogo o inserisci il nome"));
      return;
    }
    if (!form.quantita || isNaN(Number(form.quantita)) || Number(form.quantita) < 0) {
      toast.error(t("Inserisci una quantità valida"));
      return;
    }
    creatingRef.current = true;
    setIsSaving(true);
    try {
      // Articolo: usa nome catalogo se selezionato, altrimenti testo libero.
      const articoloName =
        selectedStockItem?.name?.trim() || form.articolo.trim();
      // Fornitore: usa supplier_id se selezionato, altrimenti testo libero.
      const fornitoreText =
        suppliers.find((s) => s.id === form.supplier_id)?.name ||
        form.fornitore_libero.trim() ||
        null;

      const { data: createdRaw, error } = await supabase.from("stock_lotti").insert({
        company_id: companyId!,
        codice_lotto: form.codice_lotto.trim(),
        articolo: articoloName,
        descrizione: articoloName, // legacy NOT NULL
        stock_item_id: form.stock_item_id || null,
        supplier_id: form.supplier_id || null,
        fornitore: fornitoreText,
        warehouse_id: form.warehouse_id || null,
        quantita: Number(form.quantita),
        unita_misura: form.unita_misura || "pz",
        data_scadenza: form.data_scadenza || null,
        posizione: form.posizione.trim() || null,
        note: form.note.trim() || null,
      } as never).select("id").single();
      if (error) {
        toast.error(error.message);
        return;
      }
      // Foto opzionale del bancale: caricata dopo l'insert (serve l'id nel path).
      const createdId = (createdRaw as { id: string } | null)?.id;
      if (fotoFile && createdId && companyId) {
        try {
          const url = await uploadLottoFoto(companyId, createdId, fotoFile);
          const {error: photoError}=await supabase.from("stock_lotti").update({ foto_url: url } as never).eq("id", createdId).eq("company_id",companyId);
          if(photoError)throw photoError;
        } catch {
          toast.error(t("Lotto creato, ma foto non caricata"));
        }
      }
      toast.success(t("Lotto creato"));
      setDialogOpen(false);
      setForm(emptyForm);
      setFotoFile(null);
      setFotoPreview(null);
      queryClient.invalidateQueries({ queryKey: ["wh"] }); // scadenze e valore leggono gli stessi lotti
      queryClient.invalidateQueries({ queryKey: ["warehouse-lotti-list-full", companyId] });
      queryClient.invalidateQueries({ queryKey: ["warehouse-lotti-list", companyId] });
    } finally {
      setIsSaving(false);
      creatingRef.current = false;
    }
  };

  const setField =
    <K extends keyof LottoForm>(field: K) =>
    (value: LottoForm[K]) =>
      setForm((prev) => ({ ...prev, [field]: value }));

  if (isLoading) {
    return (
      <div className="space-y-2">
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-14" />
        ))}
      </div>
    );
  }

  if (isError) return <div role="alert" className="rounded-lg border border-destructive/30 p-4 text-sm">{t("Impossibile verificare i lotti.")} <Button variant="outline" size="sm" onClick={()=>void refetch()}>{t("Riprova lotti")}</Button></div>;

  const today = new Date();
  const expiredLotti = lotti.filter(
    (l) => l.data_scadenza && differenceInDays(parseISO(l.data_scadenza), today) < 0,
  );
  const expiringLotti = lotti.filter(
    (l) =>
      l.data_scadenza &&
      differenceInDays(parseISO(l.data_scadenza), today) >= 0 &&
      differenceInDays(parseISO(l.data_scadenza), today) <= 30,
  );

  const testo = cerca.trim().toLowerCase();
  const visibili = testo ? lotti.filter((l) => `${l.codice_lotto} ${l.articolo ?? ""}`.toLowerCase().includes(testo)) : lotti;

  return (
    <>
      <ComandiPagina
        azioni={comandi}
        nuovo={!readOnly && <Button size="sm" className={BOTTONE_NUOVO} onClick={() => setDialogOpen(true)}><Plus className="h-3.5 w-3.5" aria-hidden="true" /> {t("Nuovo lotto")}</Button>}
      />
      <BarraElenco label={t("Lotti")} className="mb-3" destra={sottoViste}>
        <div className={RICERCA_ELENCO}>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input aria-label={t("Cerca articoli per nome o codice")} placeholder={t("Cerca per nome o codice...")} value={cerca} onChange={(e) => setCerca(e.target.value)} className="h-8 pl-8 sm:text-xs max-sm:h-9" />
        </div>
      </BarraElenco>

      {/* Expiry alerts */}
      {expiredLotti.length > 0 && (
        <Card className="border-destructive/50 bg-destructive/5 mb-4">
          <CardContent className="py-3 flex items-start gap-2">
            <AlertTriangle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-destructive">
                {expiredLotti.length === 1 ? t("{n} lotto scaduto", { n: 1 }) : t("{n} lotti scaduti", { n: expiredLotti.length })}
              </p>
              <p className="text-xs text-destructive/80">
                {expiredLotti.map((l) => `${l.codice_lotto} (${l.articolo || "—"})`).join(", ")}
              </p>
            </div>
          </CardContent>
        </Card>
      )}
      {expiringLotti.length > 0 && (
        <Card className="border-orange-500/50 bg-orange-50 dark:bg-orange-950/50 mb-4">
          <CardContent className="py-3 flex items-start gap-2">
            <Clock className="h-5 w-5 text-orange-500 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-orange-800 dark:text-orange-300">
                {expiringLotti.length === 1 ? t("{n} lotto in scadenza entro 30 giorni", { n: 1 }) : t("{n} lotti in scadenza entro 30 giorni", { n: expiringLotti.length })}
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {lotti.length === 0 ? (
        <Card>
          <CardContent className="py-8 flex flex-col items-center justify-center gap-2 text-center">
            <Package className="h-8 w-8 text-muted-foreground/30" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium">{t("Nessun lotto registrato")}</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t("Tieni traccia di numeri lotto, scadenze, fornitori e magazzino per ogni materiale.")}
              </p>
            </div>
            {!readOnly && (
              <Button size="sm" variant="outline" onClick={() => setDialogOpen(true)}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> {t("Crea primo lotto")}
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-auto">
            <Table className="[&_td]:py-1.5">
              <TableHeader className="[&_th]:h-9 [&_th]:text-xs">
                <TableRow>
                  <TableHead>{t("N° Lotto")}</TableHead>
                  <TableHead>{t("Articolo")}</TableHead>
                  <TableHead>{t("Fornitore")}</TableHead>
                  <TableHead className="text-right">{t("Quantità")}</TableHead>
                  <TableHead>{t("Scadenza")}</TableHead>
                  <TableHead className="w-24" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibili.map((lotto) => (
                  <TableRow key={lotto.id}>
                    <TableCell className="font-mono text-sm font-medium">
                      <div className="flex items-center gap-2">
                        {lotto.foto_url && (
                          <img
                            src={lotto.foto_url}
                            alt=""
                            loading="lazy"
                            className="h-8 w-8 shrink-0 rounded border object-cover cursor-zoom-in"
                            onClick={() => setFotoZoom(lotto.foto_url)}
                          />
                        )}
                        <span>{lotto.codice_lotto}</span>
                      </div>
                    </TableCell>
                    <TableCell className="max-w-[20rem] truncate" title={lotto.articolo || undefined}>{lotto.articolo || "—"}</TableCell>
                    <TableCell className="text-muted-foreground text-sm">{lotto.fornitore || "—"}</TableCell>
                    <TableCell className="text-right font-medium">
                      {formattaQuantitaMovimento(Number(lotto.quantita))} {lotto.unita_misura || t("pz")}
                    </TableCell>
                    <TableCell>
                      <ScadenzaBadge data={lotto.data_scadenza} />
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        {!readOnly && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => handlePickFotoFor(lotto.id)}
                            aria-label={t("Foto del lotto")}
                            title={lotto.foto_url ? t("Cambia foto del lotto") : t("Aggiungi foto del lotto")}
                          >
                            <Camera className={`h-3.5 w-3.5 ${lotto.foto_url ? "text-emerald-600" : "text-muted-foreground"}`} />
                          </Button>
                        )}
                        {!readOnly && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => setAssignLottoId(lotto.id)}
                            aria-label={t("Assegna seriali al lotto")}
                            title={t("Assegna seriali al lotto")}
                          >
                            <ScanLine className="h-3.5 w-3.5 text-orange-600" />
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => setDrilldownLottoId(lotto.id)}
                          aria-label={t("Vedi seriali del lotto")}
                          title={t("Vedi seriali del lotto")}
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        {!readOnly && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => setDeleteTarget(lotto)}
                            aria-label={t("Elimina lotto {codice_lotto}", { codice_lotto: String(lotto.codice_lotto ?? "") })}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Card>
      )}

      {/* Create Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("Nuovo Lotto")}</DialogTitle>
            <DialogDescription>
              {t("Crea un nuovo lotto associandolo al catalogo articoli, fornitore e magazzino di destinazione.")}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Codice lotto */}
            <div className="space-y-1">
              <Label htmlFor="lotto-codice">
                {t("Codice lotto")} <span className="text-destructive">*</span>
              </Label>
              <Input
                id="lotto-codice"
                value={form.codice_lotto}
                onChange={(e) => setField("codice_lotto")(e.target.value)}
                placeholder={t("LOT-2026-001")}
                className="font-mono"
              />
            </div>

            {/* Articolo: catalogo o libero */}
            <div className="space-y-1">
              <Label>
                {t("Articolo")} <span className="text-destructive">*</span>
              </Label>
              {stockItems.length > 0 ? (
                <>
                  <div className="flex items-center gap-2">
                    <SceltaArticolo className="min-w-0 flex-1" lettura={articoliInLettura ? "in corso" : articoliNonLetti ? "fallita" : "pronta"} etichetta={t("Articolo")} articoli={articoliDaScegliere} valore={form.stock_item_id}
                      onScegli={(v) => { setField("stock_item_id")(v); const it = stockItems.find((s) => s.id === v); if (it) setField("articolo")(it.name); }} />
                    {form.stock_item_id && <Button type="button" variant="ghost" size="sm" onClick={() => setField("stock_item_id")("")}>{t("Scrivi a mano")}</Button>}
                  </div>
                  {!form.stock_item_id && (
                    <Input
                      value={form.articolo}
                      onChange={(e) => setField("articolo")(e.target.value)}
                      placeholder={t("Nome articolo (es. Cemento Portland)")}
                      className="mt-1"
                    />
                  )}
                  {selectedStockItem?.tracking_mode === "serialized" && (
                    <p className="text-[11px] text-orange-800 font-medium">
                      {t("Articolo serializzato: dopo aver creato il lotto potrai assegnare i singoli seriali via \"Gestisci seriali\" nell'inventario o nella commessa.")}
                    </p>
                  )}
                </>
              ) : (
                <Input
                  value={form.articolo}
                  onChange={(e) => setField("articolo")(e.target.value)}
                  placeholder={t("Nome articolo (es. Cemento Portland)")}
                />
              )}
            </div>

            {/* Fornitore: catalogo o libero */}
            <div className="space-y-1">
              <Label>{t("Fornitore")}</Label>
              {suppliers.length > 0 ? (
                <Select
                  value={form.supplier_id || "__free__"}
                  onValueChange={(v) => {
                    if (v === "__free__") {
                      setField("supplier_id")("");
                    } else {
                      setField("supplier_id")(v);
                    }
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("Scegli fornitore...")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__free__">{t("— Nessuno / Libero —")}</SelectItem>
                    {suppliers.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  value={form.fornitore_libero}
                  onChange={(e) => setField("fornitore_libero")(e.target.value)}
                  placeholder={t("Italcementi S.p.A.")}
                />
              )}
              {!form.supplier_id && suppliers.length > 0 && (
                <Input
                  value={form.fornitore_libero}
                  onChange={(e) => setField("fornitore_libero")(e.target.value)}
                  placeholder={t("Oppure inserisci manualmente")}
                  className="mt-1"
                />
              )}
            </div>

            {/* Magazzino destinazione */}
            <div className="space-y-1">
              <Label>{t("Magazzino destinazione")}</Label>
              <Select
                value={form.warehouse_id || "__none__"}
                onValueChange={(v) => setField("warehouse_id")(v === "__none__" ? "" : v)}
              >
                <SelectTrigger>
                  <SelectValue placeholder={t("Scegli magazzino...")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">{t("— Nessuno —")}</SelectItem>
                  {warehouses.map((w) => (
                    <SelectItem key={w.id} value={w.id}>
                      {w.name}
                      {w.is_default && <span className="ml-1 text-[9px] text-muted-foreground">{t("(default)")}</span>}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Quantità + UM */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>
                  {t("Quantità")} <span className="text-destructive">*</span>
                </Label>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.quantita}
                  onChange={(e) => setField("quantita")(e.target.value)}
                  placeholder="0"
                />
              </div>
              <div className="space-y-1">
                <Label>U.M.</Label>
                <Input
                  value={form.unita_misura}
                  onChange={(e) => setField("unita_misura")(e.target.value)}
                  placeholder={t("pz")}
                />
              </div>
            </div>

            {/* Scadenza + Posizione */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>{t("Data scadenza")}</Label>
                <Input
                  type="date"
                  value={form.data_scadenza}
                  onChange={(e) => setField("data_scadenza")(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>{t("Posizione fisica")}</Label>
                <Input
                  value={form.posizione}
                  onChange={(e) => setField("posizione")(e.target.value)}
                  placeholder={t("Scaffale A3 / Bay 12")}
                />
              </div>
            </div>

            {/* Note */}
            <div className="space-y-1">
              <Label>{t("Note")}</Label>
              <Input
                value={form.note}
                onChange={(e) => setField("note")(e.target.value)}
                placeholder={t("Opzionali...")}
              />
            </div>

            {/* Foto bancale/lotto (opzionale) — su mobile apre la fotocamera */}
            <div className="space-y-1">
              <Label>{t("Foto bancale (opzionale)")}</Label>
              {fotoPreview ? (
                <div className="relative w-fit">
                  <img src={fotoPreview} alt={t("Anteprima foto lotto")} className="h-24 w-24 rounded border object-cover" />
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    className="absolute -right-2 -top-2 h-6 w-6"
                    onClick={() => { setFotoFile(null); setFotoPreview(null); }}
                    aria-label={t("Rimuovi foto")}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              ) : (
                <label className={casellaCaricamento("flex items-center gap-2 p-3 text-sm")}>
                  <Camera className="h-4 w-4" />
                  {t("Scatta o carica una foto del bancale")}
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) { setFotoFile(f); setFotoPreview(URL.createObjectURL(f)); }
                    }}
                  />
                </label>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={isSaving}>
              {t("Annulla")}
            </Button>
            <Button onClick={handleCreate} disabled={isSaving}>
              {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
              <ListPlus className="h-4 w-4" />
              {isSaving ? t("Salvataggio...") : t("Crea lotto")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirm */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Elimina lotto")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Sei sicuro di voler eliminare il lotto")} <strong>{deleteTarget?.codice_lotto}</strong>{t("? Questa azione non è reversibile. I seriali assegnati al lotto resteranno ma perderanno il link.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? t("Eliminazione...") : t("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Drill-down seriali del lotto */}
      <StockUnitsDrilldownSheet
        open={!!drilldownLottoId}
        onOpenChange={(o) => !o && setDrilldownLottoId(null)}
        title={drilldownLotto ? t("Seriali del lotto {codice_lotto}", { codice_lotto: String(drilldownLotto.codice_lotto ?? "") }) : undefined}
        lotti={lotti.map((l) => ({ id: l.id, codice_lotto: l.codice_lotto }))}
        // Pre-filtra sul lotto aperto → mostra esattamente i suoi seriali
        // (l'utente può allargare a "Tutti i lotti" dal dropdown). stockItemId
        // resta per dare contesto articolo quando il lotto vi è collegato.
        lottoId={drilldownLottoId ?? undefined}
        stockItemId={drilldownLotto?.stock_item_id ?? undefined}
      />

      {/* Assegna nuovi seriali al lotto */}
      {!readOnly && assignLottoId && (
        <AssignSerialsToLottoDialog
          open={!!assignLottoId}
          onOpenChange={(o) => !o && setAssignLottoId(null)}
          lottoId={assignLottoId}
          lottoCode={assignLotto?.codice_lotto}
          articolo={assignLotto?.articolo}
        />
      )}

      {/* Input file riusabile: aggiungi/cambia foto di un lotto esistente */}
      <input
        ref={fotoInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={handleFotoInputChange}
      />

      {/* Lightbox foto lotto */}
      <Dialog open={!!fotoZoom} onOpenChange={(o) => !o && setFotoZoom(null)}>
        <DialogContent className="max-w-2xl p-2">
          <DialogHeader className="sr-only">
            <DialogTitle>{t("Foto lotto")}</DialogTitle>
            <DialogDescription>{t("Anteprima ingrandita della foto del lotto")}</DialogDescription>
          </DialogHeader>
          {fotoZoom && <img src={fotoZoom} alt={t("Foto lotto")} className="w-full rounded" />}
        </DialogContent>
      </Dialog>
    </>
  );
}
