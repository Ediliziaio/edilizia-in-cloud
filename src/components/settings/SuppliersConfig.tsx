import { apriServizio } from "@/modules/servizi/apriServizio";
import { usePulsantePagina } from "@/modules/servizi/PulsanteServizio";
import { collegamentoDa } from "@/modules/servizi/posizioni";
import { INFO_TIPO_FORNITORE, isTipoFornitore, type TipoFornitore } from "@/lib/fornitori/tipiFornitore";
import { categorieFornitore, fornitoreInCategoria, normalizzaCategorie } from "@/lib/fornitori/categorieFornitore";
import { Link } from "react-router-dom";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import { useIsMobile } from "@/hooks/use-mobile";
import { invalidaFornitori } from "@/lib/suppliers/cacheFornitori";
import { FornitoreEditor } from "@/components/suppliers/FornitoreEditor";
import {
  normalizeSupplierName,
  supplierNameKey,
  normalizeVatNumber,
  payloadFornitore,
  contattiPerUnione,
  ricercaFornitore,
  type Supplier,
  type SupplierFormData,
} from "@/lib/suppliers/anagraficaFornitore";
import { useState, useMemo, type ReactNode } from "react";
import { etichettaPagamentoFornitore } from "@/lib/impostazioni/pagamentiFornitori";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Truck,
  Plus,
  Pencil,
  Trash2,
  Loader2,
  AlertCircle,
  Merge,
  ArrowUpDown,
  MapPin,
  PhoneOff,
  Tags,
} from "lucide-react";

import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { useOperationalSuppliers, type SupplierWithStats } from "@/hooks/useOperationalSuppliers";
import {
  CLASSI_TABELLA,
  euro,
  useRicordato,
  type MemoriaElenco,
  ElencoVuoto,
  PannelloElenco,
  RigaNumeri,
  StatoFornitore,
  suRiga,
} from "@/components/suppliers/ElencoFornitoriPezzi";
import { logger } from "@/utils/logger";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { testoTecnico, userErrorMessage } from "@/lib/userErrorMessage";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useFornitoriAuthorization } from "@/hooks/useFornitoriAuthorization";

interface SupplierUsageCounts {
  articleTemplates: number;
  companyCosts: number;
  orderItems: number;
  purchaseOrders: number;
  scadenze: number;
  primaNota: number;
  warehouseStock: number;
  fiscalPartners: number;
  contracts: number;
  relations: number;
  receivedInvoices: number;
  receiptHistory: number;
}

const emptyUsageCounts: SupplierUsageCounts = {
  articleTemplates: 0,
  companyCosts: 0,
  orderItems: 0,
  purchaseOrders: 0,
  scadenze: 0,
  primaNota: 0,
  warehouseStock: 0,
  fiscalPartners: 0,
  contracts: 0,
  relations: 0,
  receivedInvoices: 0,
  receiptHistory: 0,
};

const supplierUsageLabels: Record<keyof SupplierUsageCounts, string> = {
  articleTemplates: "Articoli/listino",
  companyCosts: "Costi aziendali",
  orderItems: "Righe ordine",
  purchaseOrders: "Ordini di acquisto",
  scadenze: "Scadenze/pagamenti",
  primaNota: "Prima nota",
  warehouseStock: "Magazzino",
  fiscalPartners: "Anagrafiche fiscali collegate",
  contracts: "Contratti e incarichi",
  relations: "Ruoli e collegamenti dedicati",
  receivedInvoices: "Fatture ricevute collegate",
  receiptHistory: "Storico collegamenti ricevute",
};

function getUsageTotal(usage: SupplierUsageCounts | undefined) {
  if (!usage) return 0;
  return Object.values(usage).reduce((sum, value) => sum + value, 0);
}

async function getSupplierUsageCounts(
  companyId: string,
  supplierId: string,
): Promise<SupplierUsageCounts> {
  const [
    articleTemplates,
    companyCosts,
    orderItems,
    purchaseOrders,
    scadenze,
    primaNota,
    warehouseStock,
    fiscalPartners,
    contracts,
    relations,
    receivedInvoices,
    receiptHistory,
  ] = await Promise.all([
    supabase
      .from("article_templates")
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId)
      .eq("supplier_id", supplierId),
    supabase
      .from("company_costs")
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId)
      .eq("supplier_id", supplierId),
    supabase
      .from("order_items")
      .select("id", { count: "exact", head: true })
      .eq("supplier_id", supplierId),
    supabase
      .from("purchase_orders")
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId)
      .eq("supplier_id", supplierId),
    supabase
      .from("scadenze")
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId)
      .eq("supplier_id", supplierId),
    supabase
      .from("prima_nota_entries")
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId)
      .eq("supplier_id", supplierId),
    supabase
      .from("warehouse_stock")
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId)
      .eq("supplier_id", supplierId),
    supabase
      .from("anagrafiche_native" as never)
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId)
      .eq("fornitore_id", supplierId),
    supabase
      .from("supplier_contracts" as never)
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId)
      .eq("supplier_id", supplierId),
    supabase
      .from("supplier_relations" as never)
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId)
      .eq("supplier_id", supplierId),
    supabase
      .from("fatture_ricevute" as never)
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId)
      .eq("fornitore_id", supplierId),
    supabase
      .from("supplier_receipt_links_log" as never)
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId)
      .or(`supplier_id.eq.${supplierId},previous_supplier_id.eq.${supplierId}`),
  ]);

  const errors = [
    articleTemplates,
    companyCosts,
    orderItems,
    purchaseOrders,
    scadenze,
    primaNota,
    warehouseStock,
    fiscalPartners,
    contracts,
    relations,
    receivedInvoices,
    receiptHistory,
  ]
    .map((result) => result.error)
    .filter(Boolean);
  if (errors.length > 0) {
    throw errors[0];
  }

  return {
    articleTemplates: articleTemplates.count ?? 0,
    companyCosts: companyCosts.count ?? 0,
    orderItems: orderItems.count ?? 0,
    purchaseOrders: purchaseOrders.count ?? 0,
    scadenze: scadenze.count ?? 0,
    primaNota: primaNota.count ?? 0,
    warehouseStock: warehouseStock.count ?? 0,
    fiscalPartners: fiscalPartners.count ?? 0,
    contracts: contracts.count ?? 0,
    relations: relations.count ?? 0,
    receivedInvoices: receivedInvoices.count ?? 0,
    receiptHistory: receiptHistory.count ?? 0,
  };
}

const getPaymentMethodLabel = (value: string | null) => {
  return etichettaPagamentoFornitore(value);
};

/** Un errore che la pagina ha già scritto in italiano: si mostra com'è. Tutto il resto passa da userErrorMessage. */
class ErroreFornitore extends Error {}

/** Il testo di un errore per chi usa la pagina: mai il messaggio del database così com'è. */
function descrizioneErrore(error: unknown, ripiego: string, t: (s: string) => string = (s) => s): string {
  if (error instanceof ErroreFornitore) return error.message;
  if (/duplicate|unique|already exists/i.test(testoTecnico(error)))
    return t("Esiste già un fornitore con questa ragione sociale.");
  return userErrorMessage(error, ripiego);
}

/** Un fornitore a cui non si può scrivere né telefonare: né recapiti aziendali né del referente. */
const senzaContatti = (s: Supplier) =>
  !s.email && !s.phone && !s.contact_email && !s.contact_phone;
const tipoDaScegliere = (s: Supplier) =>
  !isTipoFornitore((s as { tipo?: string | null }).tipo);

function TipoDelFornitore({ supplier }: { supplier: Supplier }) {
  const t = useT();
  const tipo = (supplier as { tipo?: string | null }).tipo;
  // Lo stesso tipo di «Tipi dei fornitori»: decide dove vanno i costi delle sue fatture.
  return isTipoFornitore(tipo) ? (
    <span className="text-xs">{t(INFO_TIPO_FORNITORE[tipo as TipoFornitore].etichetta)}</span>
  ) : (
    <Link
      to="/azienda/documenti/tipi-fornitori"
      className="text-xs underline decoration-dotted underline-offset-2 hover:text-foreground"
    >
      {t("Da scegliere")}
    </Link>
  );
}

function Contatti({ s, dita }: { s: Supplier; /** Sul telefono i due recapiti sono più alti, da toccare col dito. */ dita?: boolean }) {
  const email = s.contact_email || s.email;
  const telefono = s.contact_phone || s.phone;
  if (!email && !telefono) return <>Nessun contatto</>;
  if (dita)
    return (
      <span className="-my-1.5 flex min-w-0 gap-3">
        {telefono && <a className="shrink-0 py-2" href={`tel:${telefono.replace(/\s+/g, "")}`}>{telefono}</a>}
        {email && <a className="min-w-0 truncate py-2" href={`mailto:${email}`}>{email}</a>}
      </span>
    );
  return (
    <>
      {telefono && <a className="hover:underline" href={`tel:${telefono.replace(/\s+/g, "")}`}>{telefono}</a>}
      {/* Sul tablet e fra 1280 e 1360 px la colonna è stretta: col telefono presente, l'email sta nella scheda. */}
      {email && (
        <span className={telefono ? "max-lg:hidden xl:max-[1359px]:hidden" : undefined}>
          {telefono && " · "}
          <a className="hover:underline" href={`mailto:${email}`} title={email}>{email}</a>
        </span>
      )}
    </>
  );
}

const Vuoto = () => <span className="text-muted-foreground">—</span>;

/** Ordine alfabetico, con chi non ha il dato sempre in fondo. */
const vuotiInFondo = (a?: string | null, b?: string | null) =>
  Number(!a) - Number(!b) || (a ?? "").localeCompare(b ?? "", "it");

function SupplierTable({
  suppliers,
  movimenti,
  onEdit,
  onDelete,
  onApri,
  productCounts = {},
}: {
  suppliers: Supplier[];
  /** Ordini e pagamenti per fornitore; vuoto finché non sono letti (si mostra «—», mai uno zero inventato). */
  movimenti: Map<string, SupplierWithStats>;
  onEdit?: (s: Supplier) => void;
  onDelete?: (s: Supplier) => void;
  onApri?: (id: string) => void;
  productCounts?: Record<string, number>;
}) {
  const t = useT();
  const mobile = useIsMobile();
  const haComandi = !!onEdit || !!onDelete;
  const {effectiveCompany,user,role} = useAuth();
  const regola = usePulsantePagina(effectiveCompany?.id || "",user?.id || "",role==="company_admin" && location.pathname==="/azienda/impostazioni/fornitori" && !new URLSearchParams(location.search).has("commercialistaMode") ? "fornitori":undefined);
  const servizio = (s:Supplier) => regola && s.is_active && <button type="button" aria-haspopup="dialog" className="block w-fit text-xs font-medium text-orange-700 hover:underline" onClick={e=>{e.stopPropagation();apriServizio(collegamentoDa(regola,"fornitori",s.id))}}>{regola.titolo} →</button>;

  const nome = (s: Supplier, className = "") =>
    onApri ? (
      <button
        type="button"
        className={cn("max-w-full text-left font-semibold text-primary hover:underline", className)}
        title={s.name}
        onClick={() => onApri(s.id)}
      >
        {s.name}
      </button>
    ) : (
      <span className={cn("font-semibold", className)}>{s.name}</span>
    );
  const comandi = (s: Supplier) => (
    <div className="flex items-center justify-end">
      {onEdit && (
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          onClick={() => onEdit(s)}
          aria-label={t("Modifica {name}", { name: String(s.name ?? "") })}
        >
          <Pencil className="h-4 w-4" />
        </Button>
      )}
      {onDelete && (
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-muted-foreground hover:text-destructive"
          onClick={() => onDelete(s)}
          aria-label={t("Elimina {name}", { name: String(s.name ?? "") })}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      )}
    </div>
  );

  if (mobile)
    return (
      <div className="divide-y">
        {suppliers.map((s) => {
          const m = movimenti.get(s.id);
          return (
            <article key={s.id} className="px-3 py-1.5" onClick={onApri ? suRiga(() => onApri(s.id)) : undefined}>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">{nome(s, "block truncate")}{servizio(s)}</div>
                {!s.is_active && <StatoFornitore attivo={false} testo={t("Inattivo")} />}
                {haComandi && comandi(s)}
              </div>
              <p className="truncate text-xs text-muted-foreground">
                {[s.contact_name, categorieFornitore(s).join(" · "), s.city].filter(Boolean).join(" · ") ||
                  t("Categoria e città non indicate")}
              </p>
              <div className="mt-1 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0 text-muted-foreground"><Contatti s={s} dita /></div>
                {(m?.scadenze_importo ?? 0) > 0 && (
                  <p className="shrink-0 tabular-nums">
                    Da pagare <strong>{euro(m?.scadenze_importo ?? 0)}</strong>
                  </p>
                )}
              </div>
            </article>
          );
        })}
      </div>
    );

  return (
    <Table className={CLASSI_TABELLA}>
      <TableHeader>
        <TableRow>
          <TableHead>{t("Nome del fornitore")}</TableHead>
          <TableHead>{t("Città")}</TableHead>
          <TableHead>{t("P.IVA")}</TableHead>
          <TableHead>{t("Referente")}</TableHead>
          <TableHead>{t("Telefono")}</TableHead>
          <TableHead>Email</TableHead>
          <TableHead>{t("Categoria")}</TableHead>
          <TableHead>{t("Tipo")}</TableHead>
          <TableHead>{t("Pagamento")}</TableHead>
          <TableHead className="text-right">{t("Prodotti")}</TableHead>
          <TableHead className="text-right">{t("Ordini")}</TableHead>
          <TableHead className="text-right">{t("Ordinato")}</TableHead>
          <TableHead className="text-right">{t("Da pagare")}</TableHead>
          <TableHead className="text-right">{t("Scaduto")}</TableHead>
          {haComandi && <TableHead className="text-right">{t("Azioni")}</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {suppliers.map((supplier) => {
          const m = movimenti.get(supplier.id);
          const prodotti = productCounts[supplier.id] ?? 0;
          const telefono = supplier.contact_phone || supplier.phone, email = supplier.contact_email || supplier.email;
          return (
            <TableRow
              key={supplier.id}
              className={cn(onApri && "cursor-pointer")}
              onClick={onApri ? suRiga(() => onApri(supplier.id)) : undefined}
            >
              <TableCell>
                <span className="flex max-w-[20rem] items-center gap-2">
                  {nome(supplier, "min-w-0 truncate")}
                  {!supplier.is_active && <StatoFornitore attivo={false} testo={t("Inattivo")} />}
                </span>
                {servizio(supplier)}
              </TableCell>
              <TableCell>{supplier.city || <Vuoto />}</TableCell>
              <TableCell className="text-xs tabular-nums">{supplier.vat_number || <Vuoto />}</TableCell>
              <TableCell>
                {supplier.contact_name ? (
                  <>
                    {supplier.contact_name}
                    {supplier.contact_role && <span className="text-muted-foreground"> · {supplier.contact_role}</span>}
                  </>
                ) : <Vuoto />}
              </TableCell>
              <TableCell className="text-xs">
                {telefono ? <a className="hover:underline" href={`tel:${telefono.replace(/\s+/g, "")}`}>{telefono}</a> : <Vuoto />}
              </TableCell>
              <TableCell className="text-xs">
                {email ? <a className="hover:underline" href={`mailto:${email}`}>{email}</a> : <Vuoto />}
              </TableCell>
              <TableCell className="max-w-[16rem] truncate text-xs" title={categorieFornitore(supplier).join(" · ") || undefined}>
                {categorieFornitore(supplier).join(" · ") || <Vuoto />}
              </TableCell>
              <TableCell><TipoDelFornitore supplier={supplier} /></TableCell>
              <TableCell className="text-xs">{getPaymentMethodLabel(supplier.payment_method)}</TableCell>
              <TableCell className="text-right text-xs tabular-nums" title={t("Prodotti del listino collegati a questo fornitore")}>
                {prodotti || "—"}
              </TableCell>
              <TableCell className="text-right tabular-nums">{m?.oda_count || <Vuoto />}</TableCell>
              <TableCell className="text-right tabular-nums">{m?.oda_count ? euro(m.oda_total ?? 0) : <Vuoto />}</TableCell>
              <TableCell className="text-right font-semibold tabular-nums">{m?.scadenze_aperte ? euro(m.scadenze_importo ?? 0) : <Vuoto />}</TableCell>
              <TableCell className="text-right tabular-nums">
                {(m?.scaduto_importo ?? 0) > 0 ? <span className="text-red-700 dark:text-red-400">{euro(m?.scaduto_importo ?? 0)}</span> : <Vuoto />}
              </TableCell>
              {haComandi && <TableCell>{comandi(supplier)}</TableCell>}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

// ─── Finestra «Unisci due fornitori» ────────────────────────────────────────

interface UnisciDialogProps {
  fornitori: Supplier[];
  /** Quelli che sembrano doppioni (stesso nome o stessa partita IVA): solo un suggerimento. */
  candidati: Supplier[];
  salvataggio: boolean;
  onChiudi: () => void;
  onUnisci: (doppioneId: string, principaleId: string) => void;
}

/** Si monta solo da aperta: ogni apertura riparte con le due scelte vuote. */
function UnisciFornitoriDialog({
  aperta,
  ...resto
}: UnisciDialogProps & { aperta: boolean }) {
  if (!aperta) return null;
  return <UnisciFornitoriDialogAperta {...resto} />;
}

function UnisciFornitoriDialogAperta({
  fornitori,
  candidati,
  salvataggio,
  onChiudi,
  onUnisci,
}: UnisciDialogProps) {
  const t = useT();
  const [doppioneId, setDoppioneId] = useState("");
  const [principaleId, setPrincipaleId] = useState("");
  // Chi ha già scelto qualcosa non lo perde con Esc o un clic fuori.
  const conferma = useSettingsDraftGuard(
    salvataggio || !!doppioneId || !!principaleId,
  );
  const chiudi = () => {
    if (!salvataggio && conferma()) onChiudi();
  };

  return (
    <Dialog
      open
      onOpenChange={(aperta) => {
        if (!aperta) chiudi();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Unisci due fornitori")}</DialogTitle>
          <DialogDescription>
            {t("Sposta ordini, costi, scadenze, prima nota, listino e magazzino dal doppione al fornitore principale, poi elimina il doppione.")}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {candidati.length > 0 && (
            <div className="rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
              {t("Possibili doppioni:")}{" "}
              {candidati.map((supplier) => supplier.name).join(", ")}
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="unisci-doppione">{t("Doppione da eliminare")}</Label>
            <Select value={doppioneId} onValueChange={setDoppioneId}>
              <SelectTrigger id="unisci-doppione">
                <SelectValue placeholder={t("Scegli il doppione...")} />
              </SelectTrigger>
              <SelectContent>
                {fornitori.map((supplier) => (
                  <SelectItem key={supplier.id} value={supplier.id}>
                    {supplier.name}
                    {supplier.vat_number ? ` · ${supplier.vat_number}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="unisci-principale">{t("Fornitore da tenere")}</Label>
            <Select value={principaleId} onValueChange={setPrincipaleId}>
              <SelectTrigger id="unisci-principale">
                <SelectValue placeholder={t("Scegli il fornitore da tenere...")} />
              </SelectTrigger>
              <SelectContent>
                {fornitori
                  .filter((supplier) => supplier.id !== doppioneId)
                  .map((supplier) => (
                    <SelectItem key={supplier.id} value={supplier.id}>
                      {supplier.name}
                      {supplier.vat_number ? ` · ${supplier.vat_number}` : ""}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
          <Alert>
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>{t("Non si può annullare")}</AlertTitle>
            <AlertDescription className="text-xs">
              {t("Controlla bene quale tenere e quale eliminare prima di andare avanti.")}
            </AlertDescription>
          </Alert>
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={salvataggio}
            onClick={chiudi}
          >
            {t("Annulla")}
          </Button>
          <Button
            type="button"
            disabled={
              !doppioneId ||
              !principaleId ||
              doppioneId === principaleId ||
              salvataggio
            }
            onClick={() => onUnisci(doppioneId, principaleId)}
          >
            {salvataggio && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {t("Unisci i fornitori")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── La scheda «Anagrafica» ─────────────────────────────────────────────────

export function SuppliersConfig({
  puoModificare = true,
  onApriFornitore,
  nuovoDallaPagina = false,
  avviso,
  memoria,
}: {
  /** Quello che la pagina deve segnalare: sta nella riga del conteggio, così niente si sposta. */
  avviso?: ReactNode;
  memoria?: MemoriaElenco;
  puoModificare?: boolean;
  /** La pagina ha già «Nuovo fornitore» accanto alle schede: qui non si ripete. */
  nuovoDallaPagina?: boolean;
  onApriFornitore?: (id: string) => void;
}) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();
  // Azioni della Gestione Fornitori (20300131023500): contano solo i «nega».
  const azioniFornitori = useFornitoriAuthorization();
  const puoCreare = puoModificare && azioniFornitori.crea;
  const puoCambiare = puoModificare && azioniFornitori.modifica;
  const puoArchiviare = puoModificare && azioniFornitori.archivia;

  const [paese, setPaese] = useRicordato(memoria, "paese", "tutti");
  const [daSistemare, setDaSistemare] = useRicordato<"tipo" | "contatti" | null>(memoria, "daSistemare", null);
  const { suppliers: conMovimenti, isError: movimentiErrore } = useOperationalSuppliers();
  const movimenti = useMemo(
    () => new Map((movimentiErrore ? [] : conMovimenti).map((s) => [s.id, s])),
    [conMovimenti, movimentiErrore],
  );
  const [searchQuery, setSearchQuery] = useRicordato(memoria, "cerca", "");
  const [statusFilter, setStatusFilter] = useRicordato(memoria, "stato", "all");
  const [categoryFilter, setCategoryFilter] = useRicordato(memoria, "categoria", "all");
  const [provinceFilter, setProvinceFilter] = useRicordato(memoria, "provincia", "all");
  const [sortBy, setSortBy] = useRicordato(memoria, "ordine", "name");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [mergeDialogOpen, setMergeDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [deletingSupplier, setDeletingSupplier] = useState<Supplier | null>(
    null,
  );

  const {
    data: suppliers,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["suppliers-config", companyId],
    queryFn: async () => {
      if (!companyId) return [];
      return loadCatalogPages<Supplier>((from, to) =>
        supabase
          .from("suppliers")
          .select("*")
          .eq("company_id", companyId)
          .order("name")
          .order("id")
          .range(from, to),
      );
    },
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
  });

  // Conteggio prodotti del listino collegati a ciascun fornitore (correlazione
  // article_families.supplier_id → suppliers.id). Mostrato in colonna "Prodotti".
  const { data: productCounts = {} } = useQuery({
    queryKey: ["supplier-product-counts", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("article_families")
        .select("supplier_id")
        .eq("company_id", companyId)
        .is("deleted_at", null)
        .not("supplier_id", "is", null);
      if (error) throw error;
      const m: Record<string, number> = {};
      for (const r of (data ?? []) as Array<{ supplier_id: string | null }>) {
        if (r.supplier_id) m[r.supplier_id] = (m[r.supplier_id] ?? 0) + 1;
      }
      return m;
    },
  });

  const existingCategories = useMemo(() => {
    if (!suppliers) return [];
    return normalizzaCategorie(suppliers.flatMap(categorieFornitore)).sort((a, b) => a.localeCompare(b, "it"));
  }, [suppliers]);

  const existingProvinces = useMemo(() => {
    if (!suppliers) return [];
    const provinces = new Set(
      suppliers
        .map((s) => s.province?.toUpperCase())
        .filter(Boolean) as string[],
    );
    return Array.from(provinces).sort();
  }, [suppliers]);

  const duplicateCandidates = useMemo(() => {
    const list = suppliers ?? [];
    return list.filter((supplier) => {
      const nameKey = supplierNameKey(supplier.name);
      const vatKey = normalizeVatNumber(supplier.vat_number || "");
      return list.some(
        (other) =>
          other.id !== supplier.id &&
          (supplierNameKey(other.name) === nameKey ||
            (!!vatKey &&
              normalizeVatNumber(other.vat_number || "") === vatKey)),
      );
    });
  }, [suppliers]);

  const applyFilters = (list: Supplier[]) => {
    const q = searchQuery.toLowerCase();
    const filtered = list.filter((s) => {
      const matchesSearch = ricercaFornitore(s, q);
      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "active" && s.is_active) ||
        (statusFilter === "inactive" && !s.is_active);
      const matchesCategory =
        categoryFilter === "all" || fornitoreInCategoria(s, categoryFilter);
      const matchesProvince =
        provinceFilter === "all" ||
        s.province?.toUpperCase() === provinceFilter;
      const matchesPaese =
        paese === "tutti" || (paese === "esteri") === !!s.is_foreign;
      const matchesDaSistemare =
        !daSistemare ||
        (daSistemare === "tipo" ? tipoDaScegliere(s) : senzaContatti(s));
      return (
        matchesSearch && matchesStatus && matchesCategory && matchesProvince &&
        matchesPaese && matchesDaSistemare
      );
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === "category")
        return (
          vuotiInFondo(categorieFornitore(a).join(" · "), categorieFornitore(b).join(" · ")) ||
          a.name.localeCompare(b.name)
        );
      if (sortBy === "city")
        return (
          vuotiInFondo(a.city, b.city) ||
          a.name.localeCompare(b.name)
        );
      if (sortBy === "status")
        return (
          Number(b.is_active) - Number(a.is_active) ||
          a.name.localeCompare(b.name)
        );
      return a.name.localeCompare(b.name);
    });
  };

  const tutti = suppliers ?? [];
  const elenco = applyFilters(tutti);
  const filtriAttivi =
    !!searchQuery || !!daSistemare || paese !== "tutti" ||
    [statusFilter, categoryFilter, provinceFilter].some((f) => f !== "all");
  const togliFiltri = () => {
    setSearchQuery("");
    setDaSistemare(null);
    setPaese("tutti");
    setStatusFilter("all");
    setCategoryFilter("all");
    setProvinceFilter("all");
  };
  const conta = (prova: (s: Supplier) => boolean): number | string =>
    suppliers ? tutti.filter(prova).length : "…";
  const daSistemareNumeri = {
    tipo: conta(tipoDaScegliere),
    contatti: conta(senzaContatti),
  };

  const {
    data: deletingUsage = emptyUsageCounts,
    isFetching: deletingUsageLoading,
    isError: deletingUsageIsError,
  } = useQuery({
    queryKey: ["supplier-delete-usage", companyId, deletingSupplier?.id],
    queryFn: async () => {
      if (!companyId || !deletingSupplier?.id) return emptyUsageCounts;
      return getSupplierUsageCounts(companyId, deletingSupplier.id);
    },
    enabled: !!companyId && !!deletingSupplier?.id && deleteDialogOpen,
  });

  const deletingUsageTotal = getUsageTotal(deletingUsage);

  const invalidateSuppliers = () => invalidaFornitori(queryClient);

  const createMutation = useMutation({
    mutationFn: async (data: SupplierFormData) => {
      if (!puoCreare)
        throw new ErroreFornitore(
          t("Per creare un fornitore serve il permesso «Fornitori» in modifica."),
        );
      if (!companyId) throw new ErroreFornitore(t("Azienda non selezionata"));
      const safeName = normalizeSupplierName(data.name);
      if (!safeName)
        throw new ErroreFornitore(t("La ragione sociale è obbligatoria."));
      const { data: created, error } = await supabase
        .from("suppliers")
        .insert({
          ...payloadFornitore(data),
          company_id: companyId,
        })
        .select("id")
        .single();
      if (error) throw error;
      return created.id;
    },
    onSuccess: async (id) => {
      await invalidateSuppliers();
      toast.success(t("Fornitore creato"), {
        description: t("Il fornitore è stato aggiunto con successo."),
      });
      handleCloseDialog();
      onApriFornitore?.(id);
    },
    onError: (error) => {
      toast.error(t("Errore"), {
        description: descrizioneErrore(
          error,
          t("Impossibile creare il fornitore."), t
        ),
      });
      logger.error("Errore creazione fornitore", error);
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, ...data }: SupplierFormData & { id: string }) => {
      if (!puoCambiare)
        throw new ErroreFornitore(
          t("Per modificare un fornitore serve il permesso «Fornitori» in modifica."),
        );
      if (!companyId) throw new ErroreFornitore(t("Azienda non selezionata"));
      const safeName = normalizeSupplierName(data.name);
      if (!safeName)
        throw new ErroreFornitore(t("La ragione sociale è obbligatoria."));
      const { error } = await supabase
        .from("suppliers")
        .update({
          ...payloadFornitore(data),
        })
        .eq("id", id)
        .eq("company_id", companyId!)
        .select("id")
        .single();
      if (error) throw error;
    },
    onSuccess: async () => {
      await invalidateSuppliers();
      toast.success(t("Fornitore aggiornato"), {
        description: t("Le modifiche sono state salvate."),
      });
      handleCloseDialog();
    },
    onError: (error) => {
      toast.error(t("Errore"), {
        description: descrizioneErrore(
          error,
          t("Impossibile aggiornare il fornitore."), t
        ),
      });
      logger.error("Errore aggiornamento fornitore", error);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!puoArchiviare)
        throw new ErroreFornitore(
          t("Per eliminare un fornitore serve il permesso «Fornitori» in modifica."),
        );
      if (!companyId) throw new ErroreFornitore(t("Azienda non selezionata"));
      const usage = await getSupplierUsageCounts(companyId, id);
      if (getUsageTotal(usage) > 0) {
        throw new ErroreFornitore(
          t("Fornitore già collegato a dati operativi: eliminazione bloccata per proteggere ordini, costi, pagamenti, magazzino e report."),
        );
      }
      const { error } = await supabase
        .from("suppliers")
        .delete()
        .eq("id", id)
        .eq("company_id", companyId!);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateSuppliers();
      toast.success(t("Fornitore eliminato"), {
        description: t("Il fornitore è stato rimosso."),
      });
      setDeleteDialogOpen(false);
      setDeletingSupplier(null);
    },
    onError: (error: Error) => {
      if (
        (error as { code?: string }).code === "23503" ||
        testoTecnico(error).includes("foreign key")
      ) {
        toast.error(t("Impossibile eliminare"), {
          description:
            t("Il fornitore è associato a dati operativi e non può essere eliminato."),
        });
      } else {
        toast.error(t("Errore"), {
          description: descrizioneErrore(
            error,
            t("Impossibile eliminare il fornitore."), t
          ),
        });
      }
      logger.error("Errore eliminazione fornitore", error);
    },
  });

  const mergeMutation = useMutation({
    mutationFn: async ({
      sourceId,
      targetId,
    }: {
      sourceId: string;
      targetId: string;
    }) => {
      if (!puoModificare)
        throw new ErroreFornitore(
          t("Per unire due fornitori serve il permesso «Fornitori» in modifica."),
        );
      if (!companyId) throw new ErroreFornitore(t("Azienda non selezionata"));
      if (!sourceId || !targetId || sourceId === targetId) {
        throw new ErroreFornitore(t("Scegli due fornitori diversi."));
      }
      const source = suppliers?.find((supplier) => supplier.id === sourceId);
      const target = suppliers?.find((supplier) => supplier.id === targetId);
      if (!source || !target)
        throw new ErroreFornitore(
          t("Non trovo uno dei due fornitori: ricarica la pagina e riprova."),
        );

      // L'unione storica procede per più scritture: non iniziarla quando ci
      // sono fascicoli o collegamenti che non sa trasferire atomicamente.
      const sourceUsage = await getSupplierUsageCounts(companyId, sourceId);
      if (
        sourceUsage.fiscalPartners ||
        sourceUsage.contracts ||
        sourceUsage.relations ||
        sourceUsage.receivedInvoices ||
        sourceUsage.receiptHistory
      )
        throw new ErroreFornitore(
          t("Il doppione ha collegamenti fiscali, ruoli o contratti. L’unione automatica non è disponibile: conserva le schede e verifica i collegamenti senza perdere documenti."),
        );

      let contatti: ReturnType<typeof contattiPerUnione>;
      try {
        contatti = contattiPerUnione(source, target);
      } catch (error) {
        throw new ErroreFornitore((error as Error).message);
      }
      if (Object.keys(contatti).length) {
        const { error } = await supabase
          .from("suppliers")
          .update(contatti)
          .eq("id", targetId)
          .eq("company_id", companyId)
          .select("id")
          .single();
        if (error) throw error;
      }

      const operations = [
        supabase
          .from("article_templates")
          .update({ supplier_id: targetId })
          .eq("company_id", companyId)
          .eq("supplier_id", sourceId),
        supabase
          .from("company_costs")
          .update({ supplier_id: targetId })
          .eq("company_id", companyId)
          .eq("supplier_id", sourceId),
        supabase
          .from("order_items")
          .update({ supplier_id: targetId })
          .eq("supplier_id", sourceId),
        supabase
          .from("purchase_orders")
          .update({ supplier_id: targetId })
          .eq("company_id", companyId)
          .eq("supplier_id", sourceId),
        supabase
          .from("scadenze")
          .update({ supplier_id: targetId })
          .eq("company_id", companyId)
          .eq("supplier_id", sourceId),
        supabase
          .from("prima_nota_entries")
          .update({ supplier_id: targetId })
          .eq("company_id", companyId)
          .eq("supplier_id", sourceId),
        supabase
          .from("warehouse_stock")
          .update({ supplier_id: targetId })
          .eq("company_id", companyId)
          .eq("supplier_id", sourceId),
      ];

      const results = await Promise.all(operations);
      const failed = results.find((result) => result.error);
      if (failed?.error) throw failed.error;

      const { error: deleteError } = await supabase
        .from("suppliers")
        .delete()
        .eq("id", sourceId)
        .eq("company_id", companyId);
      if (deleteError) throw deleteError;

      const user = (await supabase.auth.getUser()).data.user;
      if (user?.id) {
        await supabase.from("company_activity_log").insert({
          company_id: companyId,
          user_id: user.id,
          action: "merge",
          target_type: "supplier",
          target_id: targetId,
          details: {
            source_id: sourceId,
            source_name: source.name,
            target_name: target.name,
          },
        });
      }
    },
    onSuccess: () => {
      invalidateSuppliers();
      setMergeDialogOpen(false);
      toast.success(t("Fornitori uniti"), {
        description:
          t("Storico, costi, ordini e pagamenti sono passati al fornitore da tenere."),
      });
    },
    onError: (error: Error) => {
      toast.error(t("Non sono riuscito a unire i fornitori."), {
        description: descrizioneErrore(error, t("Riprova tra poco."), t),
      });
      logger.error("Errore unione fornitori", error);
    },
  });

  const handleOpenCreate = () => {
    if (!puoCreare) return;
    setEditingSupplier(null);
    setDialogOpen(true);
  };

  const handleOpenEdit = (supplier: Supplier) => {
    if (!puoCambiare) return;
    setEditingSupplier(supplier);
    setDialogOpen(true);
  };

  const handleCloseDialog = () => {
    setDialogOpen(false);
    setEditingSupplier(null);
  };

  const handleOpenDelete = (supplier: Supplier) => {
    if (!puoArchiviare) return;
    setDeletingSupplier(supplier);
    setDeleteDialogOpen(true);
  };

  const handleConfirmDelete = () => {
    if (deletingSupplier) deleteMutation.mutate(deletingSupplier.id);
  };

  const isSaving = createMutation.isPending || updateMutation.isPending;

  const lettura = isLoading || isError;
  const testoDoppioni = (
    <>{duplicateCandidates.length}<span className="max-sm:sr-only"> possibili</span> doppioni</>
  );

  return (
    <div className="space-y-3">
      {!isError && (
        <RigaNumeri
          numeri={[
            { icon: Truck, valore: conta(() => true), etichetta: "Fornitori", nota: suppliers ? `${conta((s) => s.is_active)} ${conta((s) => s.is_active) === 1 ? "attivo" : "attivi"}` : undefined },
            { icon: MapPin, valore: conta((s) => !s.is_foreign), etichetta: "Italiani", nota: suppliers ? `${conta((s) => s.is_foreign)} ${conta((s) => s.is_foreign) === 1 ? "estero" : "esteri"}` : undefined },
            {
              icon: Tags, valore: daSistemareNumeri.tipo, etichetta: "Tipo da scegliere",
              attenzione: Number(daSistemareNumeri.tipo) > 0, premuto: daSistemare === "tipo",
              onClick: () => setDaSistemare(daSistemare === "tipo" ? null : "tipo"),
            },
            {
              icon: PhoneOff, valore: daSistemareNumeri.contatti, etichetta: "Senza contatti",
              attenzione: Number(daSistemareNumeri.contatti) > 0, premuto: daSistemare === "contatti",
              onClick: () => setDaSistemare(daSistemare === "contatti" ? null : "contatti"),
            },
          ]}
        />
      )}
      {isError ? (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>{t("Impossibile caricare i fornitori")}</AlertTitle>
            <AlertDescription className="space-y-3">
              <p className="text-xs">
                {userErrorMessage(
                  error,
                  t("Errore durante il caricamento dell'anagrafica fornitori."),
                )}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void refetch()}
              >
                {t("Riprova")}
              </Button>
            </AlertDescription>
          </Alert>
      ) : (
        <PannelloElenco
          titolo="Elenco dei fornitori"
          ricerca={{
            valore: searchQuery,
            onCambia: setSearchQuery,
            segnaposto: "Cerca nome, referente, P.IVA…",
            etichetta: t("Cerca un fornitore"),
          }}
          filtri={
            <>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="max-md:hidden" aria-label={t("Filtra per stato")}>
                  <SelectValue placeholder={t("Stato")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("Tutti gli stati")}</SelectItem>
                  <SelectItem value="active">{t("Solo attivi")}</SelectItem>
                  <SelectItem value="inactive">{t("Solo inattivi")}</SelectItem>
                </SelectContent>
              </Select>
              <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                <SelectTrigger aria-label={t("Filtra per categoria")}>
                  <SelectValue placeholder={t("Categoria")}>
                    {categoryFilter === "all" ? t("Categoria") : categoryFilter}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("Tutte le categorie")}</SelectItem>
                  {existingCategories.map((category) => (
                    <SelectItem key={category} value={category}>
                      {category}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {/* Un filtro senza niente da scegliere è solo ingombro. */}
              {(existingProvinces.length > 1 || provinceFilter !== "all") && <Select value={provinceFilter} onValueChange={setProvinceFilter}>
                <SelectTrigger className="max-md:hidden" aria-label={t("Filtra per provincia")}>
                  <SelectValue placeholder={t("Provincia")}>
                    {provinceFilter === "all" ? t("Provincia") : provinceFilter}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("Tutte le province")}</SelectItem>
                  {existingProvinces.map((province) => (
                    <SelectItem key={province} value={province}>
                      {province}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>}
              {(tutti.some((s) => s.is_foreign) || paese !== "tutti") && <Select value={paese} onValueChange={setPaese}>
                <SelectTrigger className="max-md:hidden" aria-label="Filtra per paese">
                  <SelectValue>{paese === "tutti" ? "Paese" : paese === "italiani" ? t("Italiani") : t("Esteri")}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="tutti">Italiani ed esteri</SelectItem>
                  <SelectItem value="italiani">{t("Italiani")}</SelectItem>
                  <SelectItem value="esteri">{t("Esteri")}</SelectItem>
                </SelectContent>
              </Select>}
              <Select value={sortBy} onValueChange={setSortBy}>
                <SelectTrigger aria-label={t("Ordina i fornitori")}>
                  <ArrowUpDown className="mr-2 h-4 w-4" />
                  <SelectValue placeholder={t("Ordina")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="name">{t("Nome")}</SelectItem>
                  <SelectItem value="category">{t("Categoria")}</SelectItem>
                  <SelectItem value="city">{t("Città")}</SelectItem>
                  <SelectItem value="status">{t("Stato")}</SelectItem>
                </SelectContent>
              </Select>
            </>
          }
          conto={
            isLoading ? "Leggo i fornitori…" : (
              <>
                <strong className="text-foreground">{elenco.length}</strong>
                {elenco.length === tutti.length ? (tutti.length === 1 ? " fornitore" : " fornitori") : ` di ${tutti.length} fornitori`}
                {filtriAttivi && (
                  <button type="button" className="tap-compact -my-2 ml-2 py-2 underline underline-offset-2 hover:text-foreground" onClick={togliFiltri}>
                    Togli i filtri
                  </button>
                )}
                {duplicateCandidates.length > 0 && (
                  puoModificare ? (
                    <button
                      type="button"
                      /* Con un filtro acceso, sul telefono la riga è già piena: i doppioni tornano togliendolo. */
                      className={cn("tap-compact -my-2 ml-2 py-2 font-medium segno-avviso text-orange-800 underline underline-offset-2", filtriAttivi && "max-sm:hidden")}
                      aria-label={`${duplicateCandidates.length} possibili doppioni`}
                      disabled={isSaving}
                      onClick={() => setMergeDialogOpen(true)}
                    >
                      {testoDoppioni}
                    </button>
                  ) : <span className="ml-2 font-medium text-orange-800">{testoDoppioni}</span>
                )}
                {avviso}
                {movimentiErrore && <span className="ml-2 text-red-700">Ordini e pagamenti non letti</span>}
              </>
            )
          }
          azioni={
            puoModificare && (
              <>
                <Button variant="ghost" size="sm" asChild className="max-sm:h-8 max-sm:!min-h-8">
                  <Link to="/azienda/documenti/tipi-fornitori">
                    <Tags className="mr-1.5 h-4 w-4 max-sm:hidden" />
                    {t("Tipi dei fornitori")}
                  </Link>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  /* Sul telefono, quando c'è «N doppioni» accanto al conteggio, apre già la stessa finestra. */
                  className={duplicateCandidates.length > 0 ? "max-sm:hidden" : "max-sm:h-8 max-sm:!min-h-8"}
                  title={t("Unisci doppioni")}
                  disabled={lettura || isSaving}
                  onClick={() => setMergeDialogOpen(true)}
                >
                  <Merge className="h-4 w-4 sm:mr-1.5" />
                  <span className="max-sm:sr-only">{t("Unisci doppioni")}</span>
                </Button>
                {!nuovoDallaPagina && (
                  <Button size="sm" disabled={lettura || isSaving} onClick={handleOpenCreate}>
                    <Plus className="mr-1.5 h-4 w-4" />
                    {t("Nuovo fornitore")}
                  </Button>
                )}
              </>
            )
          }
        >
          {isLoading ? (
            <div className="space-y-2 p-3">
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
            </div>
          ) : elenco.length === 0 ? (
            <ElencoVuoto
              titolo={t("Nessun fornitore trovato")}
              testo={
                tutti.length > 0
                  ? "Nessun fornitore corrisponde a questi filtri."
                  : puoModificare
                    ? "Aggiungi il primo con «Nuovo fornitore»."
                    : undefined
              }
              azione={filtriAttivi && <Button variant="outline" size="sm" onClick={togliFiltri}>Togli i filtri</Button>}
            />
          ) : (
            <SupplierTable
              onApri={onApriFornitore}
              suppliers={elenco}
              movimenti={movimenti}
              onEdit={puoCambiare ? handleOpenEdit : undefined}
              onDelete={puoArchiviare ? handleOpenDelete : undefined}
              productCounts={productCounts}
            />
          )}
        </PannelloElenco>
      )}

      <FornitoreEditor
        aperta={puoModificare && dialogOpen}
        fornitore={editingSupplier}
        esteroIniziale={paese === "esteri"}
        fornitori={suppliers ?? []}
        categorieEsistenti={existingCategories}
        salvataggio={isSaving}
        onChiudi={handleCloseDialog}
        onSalva={(dati) => {
          if (editingSupplier)
            updateMutation.mutate({ id: editingSupplier.id, ...dati });
          else createMutation.mutate(dati);
        }}
      />

      <UnisciFornitoriDialog
        aperta={puoModificare && mergeDialogOpen}
        fornitori={suppliers ?? []}
        candidati={duplicateCandidates}
        salvataggio={mergeMutation.isPending}
        onChiudi={() => setMergeDialogOpen(false)}
        onUnisci={(sourceId, targetId) =>
          mergeMutation.mutate({ sourceId, targetId })
        }
      />

      {/* Delete Confirmation Dialog */}
      <AlertDialog
        open={puoModificare && deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Eliminare il fornitore?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Stai per eliminare il fornitore \"{nome}\".", { nome: deletingSupplier?.name ?? "" })}
              {deletingUsageLoading ? (
                <>
                  {" "}
                  {t("Verifico i collegamenti operativi prima di consentire l'eliminazione.")}
                </>
              ) : deletingUsageTotal > 0 ? (
                <>
                  {" "}
                  {t("Il fornitore è collegato a dati operativi e non può essere eliminato senza proteggere lo storico. Usa lo stato inattivo se non deve essere più usato nei nuovi acquisti.")}
                </>
              ) : deletingUsageIsError ? (
                <>
                  {" "}
                  {t("Non è stato possibile verificare tutti i collegamenti: l'eliminazione resta bloccata per sicurezza.")}
                </>
              ) : (
                <> {t("Questa azione non può essere annullata.")}</>
              )}
            </AlertDialogDescription>
            {(deletingUsageTotal > 0 || deletingUsageIsError) && (
              <div className="mt-3 rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground space-y-1">
                {(
                  Object.entries(deletingUsage) as Array<
                    [keyof SupplierUsageCounts, number]
                  >
                ).map(([key, value]) =>
                  value > 0 ? (
                    <p key={key}>{t("{valore} collegati: {value}", { valore: t(supplierUsageLabels[key]), value: String(value ?? "") })}</p>
                  ) : null,
                )}
                {deletingUsageIsError && (
                  <p>{t("Verifica collegamenti non riuscita.")}</p>
                )}
              </div>
            )}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              disabled={
                deletingUsageLoading ||
                deletingUsageTotal > 0 ||
                deletingUsageIsError ||
                deleteMutation.isPending
              }
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteMutation.isPending && (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              )}
              {deletingUsageTotal > 0 || deletingUsageIsError
                ? t("Bloccata")
                : t("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
