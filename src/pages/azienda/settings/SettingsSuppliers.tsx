import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { NuovoInTestata } from "@/components/orders/TestataScheda";
import { FornitoreEditor } from "@/components/suppliers/FornitoreEditor";
import { FornitoriDalleFatture } from "@/components/suppliers/FornitoriDalleFatture";
import {
  payloadFornitore,
  type Supplier,
  type SupplierFormData,
} from "@/lib/suppliers/anagraficaFornitore";
import { invalidaFornitori } from "@/lib/suppliers/cacheFornitori";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import { useEffect, useMemo, useState, useCallback, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { exportToCSV, exportToXLSX } from "@/lib/csvExport";
import { categorieFornitore } from "@/lib/fornitori/categorieFornitore";
import { format } from "date-fns";
import { SuppliersConfig } from "@/components/settings/SuppliersConfig";
import { SuppliersOperational } from "@/pages/azienda/Suppliers";
import { AccordiPagamentoPanel } from "@/components/suppliers/AccordiPagamento";
import { useOperationalSuppliers } from "@/hooks/useOperationalSuppliers";
import { RigaNumeri, type MemoriaElenco } from "@/components/suppliers/ElencoFornitoriPezzi";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { WorkspaceTabs } from "@/components/ui/workspace-tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useConfigurazioneFornitoriAuthorization } from "@/hooks/useConfigurazioneFornitoriAuthorization";
import { AvvisoSolaLetturaImpostazioni } from "@/components/impostazioni/AvvisoSolaLetturaImpostazioni";
import { userErrorMessage } from "@/lib/userErrorMessage";
import { confermaNavigazioneImpostazioni, useConfermaIndietro } from "@/hooks/useSettingsDraftGuard";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertCircle,
  BarChart3,
  CalendarClock,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  HandCoins,
  History,
  IdCard,
  Merge,
  Package,
  Pencil,
  Plus,
  ShoppingCart,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const formatMoney = (value: number) =>
  new Intl.NumberFormat(intlCampo(), {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
    useGrouping: true,
  }).format(value || 0);

export function SupplierReportsPanel() {
  const t = useT();
  const { suppliers, isLoading, isError, refetch } = useOperationalSuppliers();

  const report = useMemo(() => {
    const active = suppliers.filter((supplier) => supplier.is_active).length;
    const inactive = suppliers.length - active;
    const totalOda = suppliers.reduce(
      (sum, supplier) => sum + (supplier.oda_total ?? 0),
      0,
    );
    const openPayments = suppliers.reduce(
      (sum, supplier) => sum + (supplier.scadenze_importo ?? 0),
      0,
    );
    const totalOrders = suppliers.reduce(
      (sum, supplier) => sum + (supplier.oda_count ?? 0),
      0,
    );
    const topBySpend = suppliers
      .filter((supplier) => (supplier.oda_count ?? 0) > 0)
      .sort((a, b) => (b.oda_total ?? 0) - (a.oda_total ?? 0))
      .slice(0, 8);
    const withOpenPayments = [...suppliers]
      .filter((supplier) => (supplier.scadenze_importo ?? 0) > 0)
      .sort((a, b) => (b.scadenze_importo ?? 0) - (a.scadenze_importo ?? 0))
      .slice(0, 8);
    const byCategory = suppliers.reduce<
      Record<string, { count: number; spend: number }>
    >((acc, supplier) => {
      const key = categorieFornitore(supplier).join(" + ") || "Senza categoria";
      acc[key] = acc[key] ?? { count: 0, spend: 0 };
      acc[key].count += 1;
      acc[key].spend += supplier.oda_total ?? 0;
      return acc;
    }, {});

    return {
      active,
      inactive,
      totalOda,
      openPayments,
      totalOrders,
      avgOrder: totalOrders > 0 ? totalOda / totalOrders : 0,
      topBySpend,
      withOpenPayments,
      byCategory: Object.entries(byCategory)
        .map(([category, data]) => ({ category, ...data }))
        .sort((a, b) => b.spend - a.spend)
        .slice(0, 6),
    };
  }, [suppliers]);

  if (isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>{t("Report fornitori non disponibile")}</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center gap-3">
          {t("Non è stato possibile leggere acquisti e scadenze. Nessun totale viene mostrato come zero.")}
          <Button size="sm" variant="outline" onClick={() => refetch()}>
            {t("Riprova")}
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  const attesa = (v: string | number) => (isLoading ? "…" : v);

  return (
    <div className="space-y-3">
      {isLoading && <p role="status" className="sr-only">{t("Caricamento report fornitori...")}</p>}
      <RigaNumeri
        numeri={[
          { icon: ShoppingCart, valore: attesa(formatMoney(report.totalOda)), etichetta: t("Acquisti OdA") },
          { icon: CalendarClock, valore: attesa(formatMoney(report.openPayments)), etichetta: t("Scadenze aperte"), attenzione: report.openPayments > 0 },
          { icon: Package, valore: attesa(report.totalOrders), etichetta: t("Ordini acquisto") },
          { icon: BarChart3, valore: attesa(formatMoney(report.avgOrder)), etichetta: t("Valore medio OdA") },
        ]}
      />

      <div className="grid min-w-0 gap-3 xl:grid-cols-2">
        <Riquadro
          titolo={t("Chi compriamo di più")}
          testo={t("I fornitori con più ordini d'acquisto: utile per trattare i prezzi.")}
          lettura={isLoading}
          vuoto={report.topBySpend.length === 0 && t("Nessun ordine di acquisto collegato ai fornitori.")}
        >
          {report.topBySpend.map((supplier, index) => (
            <RigaReport
              key={supplier.id}
              numero={index + 1}
              nome={supplier.name}
              dettaglio={`${categorieFornitore(supplier).join(" · ") || t("Senza categoria")} · ${supplier.oda_count ?? 0} ${t("OdA")}`}
              valore={supplier.oda_total ?? 0}
              totale={report.totalOda}
            />
          ))}
        </Riquadro>
        <Riquadro
          titolo={t("Scadenze aperte")}
          testo={t("Fornitori con pagamenti ancora da chiudere.")}
          lettura={isLoading}
          vuoto={report.withOpenPayments.length === 0 && t("Nessuna scadenza fornitore aperta.")}
        >
          {report.withOpenPayments.map((supplier, index) => (
            <RigaReport
              key={supplier.id}
              numero={index + 1}
              nome={supplier.name}
              dettaglio={`${supplier.scadenze_aperte ?? 0} ${t("scadenze")}`}
              valore={supplier.scadenze_importo ?? 0}
              totale={report.openPayments}
            />
          ))}
        </Riquadro>
      </div>

      <Riquadro
        titolo={t("Categorie fornitore")}
        testo={t("Distribuzione per categoria, con valore OdA aggregato.")}
        lettura={isLoading}
        vuoto={report.byCategory.length === 0 && "Nessun fornitore in rubrica."}
      >
        {report.byCategory.map((category, index) => (
          <RigaReport
            key={category.category}
            numero={index + 1}
            nome={category.category === "Senza categoria" ? t("Senza categoria") : category.category}
            dettaglio={category.count === 1 ? "1 fornitore" : t("{n} fornitori", { n: String(category.count) })}
            valore={category.spend}
            totale={report.totalOda}
          />
        ))}
      </Riquadro>
    </div>
  );
}

/** Il posto delle righe mentre si leggono: quando arrivano, la pagina non salta. */
const RigheInArrivo = () => (
  <div className="space-y-2 p-3">
    {[0, 1, 2].map((i) => <Skeleton key={i} className="h-9 w-full" />)}
  </div>
);

/** Riquadro dei report: titolo di secondo livello (il primo è quello della pagina), una frase e le righe. */
function Riquadro({ titolo, testo, vuoto, lettura, children }: { titolo: string; testo: string; vuoto?: string | false; lettura?: boolean; children: ReactNode }) {
  return (
    <section className="min-w-0 overflow-hidden rounded-xl border bg-card">
      <header className="border-b px-3 py-2.5">
        <h2 className="text-sm font-semibold">{titolo}</h2>
        <p className="text-xs text-muted-foreground">{testo}</p>
      </header>
      {lettura ? (
        <RigheInArrivo />
      ) : vuoto ? (
        <p className="px-3 py-6 text-center text-sm text-muted-foreground">{vuoto}</p>
      ) : (
        <div className="divide-y">{children}</div>
      )}
    </section>
  );
}

/** Una riga dei report: posizione, nome, quota sul totale (barra e percentuale) e importo a destra. */
function RigaReport({ numero, nome, dettaglio, valore, totale }: { numero: number; nome: string; dettaglio: string; valore: number; totale: number }) {
  const quota = totale > 0 ? Math.round((valore / totale) * 100) : 0;
  return (
    <div className="grid min-w-0 grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-x-2 px-3 py-2">
      <span className="text-xs tabular-nums text-muted-foreground">{numero}</span>
      <div className="min-w-0">
        <p className="truncate text-sm font-medium" title={nome}>{nome}</p>
        <p className="truncate text-xs text-muted-foreground">{dettaglio}</p>
        {quota > 0 && (
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <div className="h-full rounded-full bg-primary/70" style={{ width: `${Math.min(quota, 100)}%` }} />
          </div>
        )}
      </div>
      <div className="text-right text-sm font-semibold tabular-nums">
        {formatMoney(valore)}
        {quota > 0 && <p className="text-xs font-normal text-muted-foreground">{quota}%</p>}
      </div>
    </div>
  );
}

/**
 * Come si legge l'azione nel registro. Il database la scrive in inglese e in più modi
 * (`supplier.updated`, `create_supplier`, `merge`): qui diventa una parola italiana.
 * Un'azione che non si riconosce si legge «altro», mai l'inglese così com'è.
 */
function etichettaAzioneFornitore(azione: string): string {
  const a = azione.toLowerCase();
  if (a.includes("merge")) return "unito";
  if (/creat|insert/.test(a)) return "creato";
  if (/delet|remov|elimin/.test(a)) return "eliminato";
  if (/updat|edit|modific/.test(a)) return "modificato";
  return "altro";
}

/** Le schede della pagina, tutte con la loro icona. */
const SCHEDE = [
  { id: "anagrafica", label: "Anagrafica", icon: IdCard },
  { id: "operativo", label: "Ordini e pagamenti", icon: Package },
  { id: "accordi", label: "Accordi di pagamento", icon: HandCoins },
  { id: "report", label: "Acquisti", icon: BarChart3 },
  { id: "audit", label: "Cosa è cambiato", icon: History },
];

const LIMITE_REGISTRO = 80;

function SupplierAuditPanel({ companyId }: { companyId?: string }) {
  const t = useT();
  const [filtro, setFiltro] = useState<string | null>(null);
  const {
    data: logs = [],
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["supplier-audit-log", companyId],
    queryFn: async () => {
      if (!companyId) return [];
      // «suppliers» (plurale) è come scrive il database oggi; «supplier» è come scriveva prima e come scrive l'unione
      // dei fornitori. Leggendo solo «supplier» il registro mostrava soltanto le righe più vecchie
      // (il 10/10/2026: 13 su 373).
      const { data, error } = await supabase
        .from("company_activity_log")
        .select(
          "id, action, target_id, target_type, target_label, details, created_at, user_id, actor_name",
        )
        .eq("company_id", companyId)
        .in("target_type", ["suppliers", "supplier"])
        .order("created_at", { ascending: false })
        .limit(LIMITE_REGISTRO);
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!companyId,
    staleTime: 60 * 1000,
  });

  if (isError) {
    return (
      <Alert variant="destructive">
        <AlertCircle className="h-4 w-4" />
        <AlertTitle>{t("Registro non disponibile")}</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center gap-3">
          {t("Non sono riuscito a leggere le modifiche ai fornitori.")}
          <Button size="sm" variant="outline" onClick={() => void refetch()}>
            {t("Riprova")}
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  const conAzione = logs.map((log) => ({ log, azione: etichettaAzioneFornitore(log.action) }));
  const quanti = (azione: string) => conAzione.filter((r) => r.azione === azione).length;
  const visibili = filtro ? conAzione.filter((r) => r.azione === filtro) : conAzione;
  const numero = (icon: LucideIcon, etichetta: string, azione: string) => ({
    icon,
    etichetta,
    valore: isLoading ? "…" : quanti(azione),
    premuto: filtro === azione,
    onClick: () => setFiltro((f) => (f === azione ? null : azione)),
  });

  return (
    <div className="space-y-3">
      <RigaNumeri
        numeri={[
          numero(Plus, "Creati", "creato"),
          numero(Pencil, "Modificati", "modificato"),
          numero(Trash2, "Eliminati", "eliminato"),
          numero(Merge, "Uniti", "unito"),
        ]}
      />
      <section className="overflow-hidden rounded-xl border bg-card">
        <header className="flex flex-wrap items-end justify-between gap-x-3 border-b px-3 py-2.5">
          <div>
            <h2 className="text-sm font-semibold">{t("Cosa è cambiato")}</h2>
            <p className="text-xs text-muted-foreground">
              {t("Creazioni, modifiche, eliminazioni e unioni dei fornitori, con la data.")}
            </p>
          </div>
          <p className="text-xs text-muted-foreground">
            {isLoading ? t("Caricamento registro…") : logs.length >= LIMITE_REGISTRO ? `Ultimi ${LIMITE_REGISTRO} cambiamenti` : `${logs.length} ${logs.length === 1 ? "cambiamento" : "cambiamenti"}`}
          </p>
        </header>
        {isLoading ? (
          <RigheInArrivo />
        ) : visibili.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-muted-foreground">
            {logs.length === 0 ? t("Nessuna attività fornitore registrata.") : "Nessun cambiamento di questo tipo."}
          </p>
        ) : (
          <div className="divide-y">
            {visibili.map(({ log, azione }) => {
              const details = (log.details ?? {}) as Record<string, unknown>;
              // Il nome del fornitore sta nel registro stesso: il codice interno (target_id) non serve a chi legge.
              const supplierName = String(
                details.name ??
                  details.target_name ??
                  log.target_label ??
                  details.source_name ??
                  "Fornitore",
              );
              return (
                <div
                  key={log.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-3 py-2 md:grid-cols-[8.5rem_6.5rem_minmax(0,1fr)_minmax(0,14rem)]"
                >
                  <p className="text-xs tabular-nums text-muted-foreground max-md:order-3">
                    {format(new Date(log.created_at), "dd/MM/yyyy HH:mm")}
                  </p>
                  <div className="max-md:order-2">
                    <Badge variant="outline" className="font-normal">{t(azione)}</Badge>
                  </div>
                  <div className="min-w-0 max-md:order-1">
                    <p className="truncate text-sm font-medium" title={supplierName}>{supplierName}</p>
                    {azione === "unito" && (
                      <p className="text-xs text-muted-foreground">{t("Il doppione «{valore}» è passato a questo fornitore.", { valore: String(details.source_name ?? "senza nome") })}</p>
                    )}
                  </div>
                  <div className="min-w-0 text-right max-md:order-4">
                    {log.actor_name && (
                      <p className="truncate text-xs text-muted-foreground">{t("da {nome}", { nome: String(log.actor_name ?? "") })}</p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

/**
 * Wrapper Fornitori — header + export cross-tab.
 *
 * L'export avviene SEMPRE sul catalogo completo fornitori (non sui
 * filtri interni alle tab Anagrafica/Operativo) perché i filtri sono
 * stato locale del componente figlio e non rilevanti per un export
 * massivo.
 *
 * Formati: CSV, Excel (XLSX), PDF. PDF è una tabella landscape A4
 * ordinata per nome con tutti i campi principali.
 */
export default function SettingsSuppliers() {
  const t = useT();
  const telefono = useIsMobile();
  const { role, effectiveCompany } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const permissions = usePermissions();
  // 13/7/2026: la pagina rispetta il permesso Impostazioni dedicato (prima solo ruolo admin,
  // e il toggle dato dall'admin non apriva nulla). Modifica ⇒ tutte le azioni; Visualizza ⇒ accesso.
  // Chi può solo guardare vede l'elenco, gli ordini e i report, ma nessun comando che scrive
  // (il database li rifiuterebbe: la policy di `suppliers` chiede can_edit_settings_suppliers).
  // Boolean(): i componenti sotto hanno `true` come valore di partenza, e un permesso mancante (undefined) non deve
  // diventare «sì».
  // Sopra il permesso, i «nega» della Configurazione fornitori (20290914160000).
  const configurazione = useConfigurazioneFornitoriAuthorization();
  const puoModificare = Boolean(
    role === "company_admin" ||
    role === "super_admin" ||
    permissions.canEditSettingsSuppliers,
  ) && configurazione.modifica;
  const canView =
    (puoModificare || Boolean(role === "company_admin" || role === "super_admin" || permissions.canEditSettingsSuppliers || permissions.canViewSettingsSuppliers))
    && configurazione.read;
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = ["anagrafica", "operativo", "accordi", "report", "audit"].includes(
    searchParams.get("tab") ?? "",
  )
    ? searchParams.get("tab")!
    : "anagrafica";
  const setTab = (value: string) =>
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set("tab", value);
      next.delete("fornitore");
      next.delete("da");
      return next;
    });
  // Listino e ruoli non salvati: si chiede prima di lasciarli, da qualunque parte si esca.
  useConfermaIndietro();
  const cambiaScheda = (value: string) => {
    if (confermaNavigazioneImpostazioni()) setTab(value);
  };
  // Sul telefono le schede scorrono di lato: quella aperta deve restare in vista.
  useEffect(() => {
    document
      .querySelector('.eic-workspace-tab[data-state="active"]')
      ?.scrollIntoView?.({ block: "nearest", inline: "center" });
  }, [tab]);
  const vaiFornitore = (id: string | null) =>
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (id) {
        // Chi apre un fornitore dall'Anagrafica, chiudendolo, torna in Anagrafica.
        if (tab !== "operativo") next.set("da", tab);
        next.set("tab", "operativo");
        next.set("fornitore", id);
      } else {
        next.set("tab", next.get("da") === "anagrafica" ? "anagrafica" : "operativo");
        next.delete("fornitore");
        next.delete("da");
      }
      return next;
    });
  // Ricerca e filtri dei due elenchi, per azienda: restano finché si sta in questa pagina.
  const [memorie] = useState(() => new Map<string, MemoriaElenco>());
  const memoria = (elenco: string) => {
    const chiave = `${effectiveCompany?.id}:${elenco}`;
    const nota = memorie.get(chiave) ?? new Map<string, unknown>();
    memorie.set(chiave, nota);
    return nota;
  };
  const [nuovoAperto, setNuovoAperto] = useState(false);
  const queryClient = useQueryClient();
  const crea = useMutation({
    mutationFn: async (dati: SupplierFormData) => {
      if (!puoModificare || !effectiveCompany?.id)
        throw new Error(t("Non puoi aggiungere fornitori."));
      const { data: created, error } = await supabase
        .from("suppliers")
        .insert({ ...payloadFornitore(dati), company_id: effectiveCompany.id })
        .select("id")
        .single();
      if (error) throw error;
      return created.id;
    },
    onSuccess: async (id) => {
      await invalidaFornitori(queryClient);
      setNuovoAperto(false);
      toast({ title: t("Fornitore creato") });
      vaiFornitore(id);
    },
    onError: (error) =>
      toast({
        title: t("Fornitore non creato"),
        description: userErrorMessage(
          error,
          t("Non sono riuscito a salvare il fornitore. Riprova."),
        ),
        variant: "destructive",
      }),
  });

  useEffect(() => {
    if (!permissions.isLoading && !configurazione.loading && !canView)
      navigate("/azienda", { replace: true });
  }, [canView, configurazione.loading, navigate, permissions.isLoading]);

  // Supplier list per l'export + KPI header (separata dal componente figlio
  // per evitare coupling con il suo stato interno di filtri).
  // Bug fix: rimossi `payment_terms_days` e `default_payment_method` che
  // non esistono su suppliers (lo schema ha solo `payment_method`).
  // Prima la query falliva silenziosamente e i KPI mostravano tutti 0
  // mentre la tabella interna (che seleziona *) mostrava i dati.
  const {
    data: suppliers = [],
    isLoading: suppliersExportIsLoading,
    isError: suppliersExportIsError,
    error: suppliersExportError,
    refetch: refetchExport,
  } = useQuery({
    queryKey: ["suppliers-export", effectiveCompany?.id],
    queryFn: async () => {
      if (!effectiveCompany?.id) return [];
      return loadCatalogPages<Supplier>((from, to) =>
        supabase
          .from("suppliers")
          .select("*")
          .eq("company_id", effectiveCompany.id)
          .order("name")
          .order("id")
          .range(from, to),
      );
    },
    enabled: canView && !!effectiveCompany?.id,
    staleTime: 2 * 60 * 1000,
  });

  const buildExportRows = useCallback(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return suppliers.map((s: any) => ({
      name: s.name ?? "",
      tipo: s.is_foreign ? "Estero" : "Italiano",
      attivo: s.is_active ? "Sì" : "No",
      product_category: categorieFornitore(s).join("; "),
      vat_number: s.vat_number ?? "",
      fiscal_code: s.fiscal_code ?? "",
      email: s.email ?? "",
      phone: s.phone ?? "",
      contact_name: s.contact_name ?? "",
      contact_role: s.contact_role ?? "",
      contact_email: s.contact_email ?? "",
      contact_phone: s.contact_phone ?? "",
      iban: s.iban ?? "",
      bank_name: s.bank_name ?? "",
      lead_time_days: s.lead_time_days ?? "",
      min_order_amount: s.min_order_amount ?? "",
      credit_limit: s.credit_limit ?? "",
      rating: s.rating ?? "",
      website: s.website ?? "",

      address: s.address ?? "",
      postal_code: s.postal_code ?? "",
      city: s.city ?? "",
      province: s.province ?? "",
      country: s.country ?? "IT",
      payment_method: s.payment_method ?? "",
      notes: (s.notes ?? "").replace(/\n/g, " / "),
      created_at: s.created_at
        ? format(new Date(s.created_at), "dd/MM/yyyy")
        : "",
    }));
  }, [suppliers]);

  const exportColumns = useMemo(
    () => [
      { key: "name", label: "Ragione Sociale" },
      { key: "tipo", label: "Tipo" },
      { key: "attivo", label: "Attivo" },
      { key: "product_category", label: "Categoria" },
      { key: "vat_number", label: "P.IVA" },
      { key: "fiscal_code", label: "CF" },
      { key: "email", label: "Email" },
      { key: "phone", label: "Telefono" },
      { key: "contact_name", label: "Referente" },
      { key: "contact_role", label: "Ruolo referente" },
      { key: "contact_email", label: "Email referente" },
      { key: "contact_phone", label: "Telefono referente" },
      { key: "iban", label: "IBAN" },
      { key: "bank_name", label: "Banca" },
      { key: "lead_time_days", label: "Consegna indicativa (giorni)" },
      { key: "min_order_amount", label: "Ordine minimo" },
      { key: "credit_limit", label: "Fido concordato" },
      { key: "rating", label: "Valutazione" },
      { key: "website", label: "Sito web" },

      { key: "address", label: "Indirizzo" },
      { key: "postal_code", label: "CAP" },
      { key: "city", label: "Città" },
      { key: "province", label: "Prov." },
      { key: "country", label: "Paese" },
      { key: "payment_method", label: "Metodo pagamento" },
      { key: "notes", label: "Note" },
      { key: "created_at", label: "Data inserimento" },
    ],
    [],
  );

  const exportCSV = useCallback(() => {
    const rows = buildExportRows();
    if (rows.length === 0) {
      toast({ title: t("Nessun fornitore"), variant: "destructive" });
      return;
    }
    exportToCSV(
      rows,
      exportColumns,
      `fornitori-${format(new Date(), "yyyy-MM-dd")}.csv`,
    );
    toast({ title: t("CSV esportato — {n} fornitori", { n: rows.length }) });
  }, [buildExportRows, exportColumns, toast]);

  const exportXLSX = useCallback(async () => {
    const rows = buildExportRows();
    if (rows.length === 0) {
      toast({ title: t("Nessun fornitore"), variant: "destructive" });
      return;
    }
    await exportToXLSX(
      rows,
      exportColumns,
      `fornitori-${format(new Date(), "yyyy-MM-dd")}.xlsx`,
    );
    toast({ title: t("Excel esportato — {n} fornitori", { n: rows.length }) });
  }, [buildExportRows, exportColumns, toast]);

  const exportPDF = useCallback(async () => {
    const rows = buildExportRows();
    if (rows.length === 0) {
      toast({ title: t("Nessun fornitore"), variant: "destructive" });
      return;
    }
    try {
      const jsPDFModule = await import("jspdf");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const jsPDF = jsPDFModule.default ?? (jsPDFModule as any).jsPDF;
      const doc = new jsPDF({
        orientation: "landscape",
        unit: "pt",
        format: "a4",
      });
      doc.setFontSize(14);
      doc.text(`${effectiveCompany?.name ?? "Azienda"} — Fornitori`, 40, 40);
      doc.setFontSize(9);
      doc.text(
        `Esportato il ${format(new Date(), "dd/MM/yyyy HH:mm")} — ${rows.length} fornitori`,
        40,
        56,
      );

      const cols = [
        { key: "name", label: "Fornitore", w: 160 },
        { key: "product_category", label: "Categoria", w: 75 },
        { key: "contact_name", label: "Referente", w: 115 },
        { key: "contact_email", label: "Email referente", w: 150 },
        { key: "contact_phone", label: "Telefono referente", w: 95 },
        { key: "city", label: "Città", w: 85 },
        { key: "attivo", label: "Attivo", w: 45 },
      ];
      let y = 80;
      let x = 40;
      doc.setFont("helvetica", "bold");
      doc.setFillColor(240, 240, 240);
      doc.rect(
        40,
        y - 12,
        cols.reduce((a, c) => a + c.w, 0),
        18,
        "F",
      );
      cols.forEach((c) => {
        doc.text(c.label, x + 4, y);
        x += c.w;
      });
      y += 14;
      doc.setFont("helvetica", "normal");

      rows.forEach((r, i) => {
        if (y > 540) {
          doc.addPage();
          y = 40;
        }
        x = 40;
        if (i % 2 === 1) {
          doc.setFillColor(250, 250, 250);
          doc.rect(
            40,
            y - 10,
            cols.reduce((a, c) => a + c.w, 0),
            14,
            "F",
          );
        }
        cols.forEach((c) => {
          const val = String(r[c.key as keyof typeof r] ?? "");
          const maxLen = Math.floor(c.w / 5);
          const trimmed =
            val.length > maxLen ? val.slice(0, maxLen - 1) + "…" : val;
          doc.text(trimmed, x + 4, y);
          x += c.w;
        });
        y += 13;
      });

      doc.save(`fornitori-${format(new Date(), "yyyy-MM-dd")}.pdf`);
      toast({ title: t("PDF esportato — {n} fornitori", { n: rows.length }) });
    } catch (e) {
      toast({
        title: t("Errore export PDF"),
        description: e instanceof Error ? e.message : t("Generazione PDF fallita"),
        variant: "destructive",
      });
    }
  }, [buildExportRows, effectiveCompany, toast]);

  if (!canView) return null;

  const nuovoFornitore = () => {
    // Creato il fornitore si passa alla sua scheda: un listino aperto e non salvato si perderebbe.
    if (confermaNavigazioneImpostazioni()) setNuovoAperto(true);
  };
  const menuEsporta = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          aria-label={t("Esporta fornitori")}
          disabled={suppliersExportIsLoading || suppliersExportIsError}
        >
          <Download className="h-4 w-4 xl:mr-1.5" />
          <span className="hidden xl:inline">{t("Esporta")}</span>
          <ChevronDown className="ml-1 hidden h-3.5 w-3.5 xl:block" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="text-[11px]">{t("Tutti i fornitori ({n})", { n: suppliers.length })}</DropdownMenuLabel>
        <DropdownMenuItem onClick={exportCSV}>
          <FileText className="h-4 w-4 mr-2" /> CSV
        </DropdownMenuItem>
        <DropdownMenuItem onClick={exportXLSX}>
          <FileSpreadsheet className="h-4 w-4 mr-2" /> Excel
        </DropdownMenuItem>
        <DropdownMenuItem onClick={exportPDF}>
          <FileText className="h-4 w-4 mr-2" /> PDF
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className={cn("flex flex-col gap-3", telefono && "eic-workspace")}>
      {!puoModificare && <AvvisoSolaLetturaImpostazioni permesso={t("Fornitori")} />}
      {/* «manual»: con quella automatica Radix chiede il cambio due volte (pressione e fuoco) e la conferma si ripete. */}
      <Tabs value={tab} onValueChange={cambiaScheda} activationMode="manual">
        {/* Schede e comandi stanno sempre qui, uguali in ogni scheda: numeri, avvisi ed elenchi
            vengono dopo, così passando da una scheda all'altra non si sposta niente. */}
        <div
          className={cn("flex min-w-0 items-center justify-between gap-2", telefono && "eic-barra-fissa")}
          onClick={(e) => {
            // Con un fornitore aperto, ripremere la scheda già scelta riporta al suo elenco.
            const scheda = (e.target as HTMLElement).closest('[role="tab"][data-state="active"]');
            if (scheda && searchParams.get("fornitore")) cambiaScheda(tab);
          }}
        >
          <WorkspaceTabs
            label={t("Fornitori")}
            selected={tab}
            items={SCHEDE.map((s) => ({ ...s, label: t(s.label) }))}
            onCambia={cambiaScheda}
            className="min-w-0 md:w-auto md:flex-nowrap md:max-[1359px]:[&_svg]:hidden"
          />
          <div className="flex shrink-0 items-center gap-2 max-md:hidden">
            <div>{menuEsporta}</div>
            {puoModificare && (
              <NuovoInTestata dati={{ etichetta: t("Nuovo fornitore"), onClick: nuovoFornitore, disabled: suppliersExportIsLoading || suppliersExportIsError }}>
                <Button
                  size="sm"
                  className="max-xl:px-2.5"
                  disabled={suppliersExportIsLoading || suppliersExportIsError}
                  onClick={nuovoFornitore}
                >
                  <Plus className="h-4 w-4 xl:mr-1" />
                  <span className="max-xl:sr-only">{t("Nuovo fornitore")}</span>
                </Button>
              </NuovoInTestata>
            )}
          </div>
        </div>
        <TabsContent value="anagrafica" className="mt-3 space-y-3">
          {suppliersExportIsError && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>{t("Statistiche fornitori non disponibili")}</AlertTitle>
              <AlertDescription className="flex flex-wrap items-center gap-3 text-xs">
                {userErrorMessage(
                  suppliersExportError,
                  t("Non è stato possibile caricare i numeri e i dati da esportare."),
                )}
                <Button size="sm" variant="outline" onClick={() => void refetchExport()}>
                  {t("Riprova")}
                </Button>
              </AlertDescription>
            </Alert>
          )}
          <SuppliersConfig
            /* Fornitori che in rubrica non ci sono ma hanno fatture ricevute: si creano da qui, scegliendoli. */
            avviso={puoModificare && effectiveCompany?.id && <FornitoriDalleFatture companyId={effectiveCompany.id} />}
            memoria={memoria("anagrafica")}
            puoModificare={puoModificare}
            onApriFornitore={vaiFornitore}
            nuovoDallaPagina
          />
        </TabsContent>
        <TabsContent value="operativo" className="mt-3">
          <SuppliersOperational
            puoModificare={puoModificare}
            incorporato
            fornitoreId={searchParams.get("fornitore")}
            onSeleziona={vaiFornitore}
            memoria={memoria("operativo")}
          />
        </TabsContent>
        <TabsContent value="accordi" className="mt-3">
          <AccordiPagamentoPanel
            companyId={effectiveCompany?.id}
            puoModificare={puoModificare}
          />
        </TabsContent>
        <TabsContent value="report" className="mt-3">
          <SupplierReportsPanel />
        </TabsContent>
        <TabsContent value="audit" className="mt-3">
          <SupplierAuditPanel companyId={effectiveCompany?.id} />
        </TabsContent>
      </Tabs>
      <FornitoreEditor
        aperta={nuovoAperto && puoModificare}
        fornitore={null}
        esteroIniziale={false}
        fornitori={suppliers}
        categorieEsistenti={[
          ...new Set(
            suppliers
              .flatMap(categorieFornitore)
              .filter((c): c is string => !!c),
          ),
        ]}
        salvataggio={crea.isPending}
        onChiudi={() => setNuovoAperto(false)}
        onSalva={(dati) => crea.mutate(dati)}
      />
    </div>
  );
}
