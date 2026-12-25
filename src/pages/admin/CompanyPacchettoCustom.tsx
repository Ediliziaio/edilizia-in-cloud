/**
 * /admin/companies/:id/pacchetto-custom — v8.6.55
 *
 * Pagina super_admin per creare/applicare un pacchetto custom di feature
 * a una singola company. UX:
 *  - Preset rapidi (FeatureBundle) in alto: 1 click applica
 *  - Catalogo feature raggruppato per categoria con switch + prezzo
 *  - Footer fisso con totale mensile e bottone "Applica"
 *  - Salva configurazione come nuovo bundle riutilizzabile
 *
 * Persistenza: upsert batch su company_feature_overrides.
 */
import { useMemo, useState } from "react";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useParams, Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ArrowLeft, Save, Package, Search, Loader2, Download, ShieldAlert } from "lucide-react";
import { useFeatureBundles, useApplyFeatureBundle, useApplyCustomFeatures, useCreateFeatureBundle, type FeatureBundle } from "@/hooks/useFeatureBundles";
import type { OfferFeature } from "@/lib/pacchetto-custom/exportOfferPdf";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { BOTTONE_NUOVO, BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface FlagRow {
  id: string;
  key: string;
  name: string;
  category: string | null;
  description: string | null;
  is_beta: boolean | null;
  default_value: boolean | null;
  plans_included: string[] | null;
  price_per_month: number | null;
  sort_order: number | null;
}

interface OverrideRow {
  feature_key: string;
  is_enabled: boolean | null;
  expires_at: string | null;
  price_override: number | null;
  notes: string | null;
}

interface CompanyRow {
  id: string;
  name: string;
  email: string;
}

type Selezione = Record<string, { enabled: boolean; price?: number | null }>;

const CATEGORIE: Record<string, string> = {
  addon: "Extra AI",
  modulo_vendita: "Moduli di vendita",
  core: "Funzioni di base",
  marketing: "Marketing",
  other: "Altro",
};

export default function CompanyPacchettoCustom() {
  const { id: companyId } = useParams<{ id: string }>();
  const { user } = useAuth();
  const confirm = useConfirm();

  const [search, setSearch] = useState("");
  const [scelte, setScelte] = useState<Selezione>({});
  const [expiresAt, setExpiresAt] = useState<string>("");
  const [saveBundleOpen, setSaveBundleOpen] = useState(false);
  const [bundleName, setBundleName] = useState("");
  const [bundleDescription, setBundleDescription] = useState("");
  // v8.6.56 — Toggle modalità esclusiva: disabilita TUTTE le altre feature
  // non incluse nella selezione, oltre ad abilitare quelle scelte.
  const [exclusiveMode, setExclusiveMode] = useState(false);
  const [confirmExclusiveOpen, setConfirmExclusiveOpen] = useState(false);

  // ── Company info ──
  const { data: company } = useQuery<CompanyRow | null>({
    queryKey: ["admin-company-detail-pacchetto", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("companies")
        .select("id, name, email")
        .eq("id", companyId!)
        .maybeSingle();
      if (error) throw error;
      return (data as CompanyRow) ?? null;
    },
  });

  // ── Feature catalog ──
  const { data: flags = [], isLoading: flagsLoading } = useQuery<FlagRow[]>({
    queryKey: ["pacchetto-custom-flags"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("platform_feature_flags")
        .select("id, key, name, category, description, is_beta, default_value, plans_included, price_per_month, sort_order")
        .order("sort_order");
      if (error) throw error;
      return (data ?? []) as FlagRow[];
    },
    staleTime: 5 * 60 * 1000,
  });

  // ── Override correnti per questa company ──
  const { data: currentOverrides = [] } = useQuery<OverrideRow[]>({
    queryKey: ["pacchetto-custom-overrides", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("company_feature_overrides")
        .select("feature_key, is_enabled, expires_at, price_override, notes")
        .eq("company_id", companyId!);
      if (error) throw error;
      return (data ?? []) as OverrideRow[];
    },
  });

  // ── Bundle presets ──
  const { data: bundles = [] } = useFeatureBundles({ onlyTemplates: true });
  const applyBundle = useApplyFeatureBundle();
  const applyCustom = useApplyCustomFeatures();
  const createBundle = useCreateFeatureBundle();

  // Si parte dagli override dell'azienda; ciò che si tocca qui vince.
  const dallAzienda = useMemo(
    () => Object.fromEntries(currentOverrides.map((o) => [o.feature_key, { enabled: o.is_enabled === true, price: o.price_override }])) as Selezione,
    [currentOverrides],
  );
  const selectedFeatures = useMemo<Selezione>(() => ({ ...dallAzienda, ...scelte }), [dallAzienda, scelte]);

  // Raggruppa flags per categoria
  const flagsByCategory = useMemo(() => {
    const groups: Record<string, FlagRow[]> = {};
    const q = search.trim().toLowerCase();
    for (const f of flags) {
      if (q && !f.name.toLowerCase().includes(q) && !f.key.toLowerCase().includes(q)) continue;
      const cat = f.category ?? "other";
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(f);
    }
    return groups;
  }, [flags, search]);

  // Totale mensile
  const totals = useMemo(() => {
    let monthly = 0;
    let enabledCount = 0;
    for (const f of flags) {
      const sel = selectedFeatures[f.key];
      if (sel?.enabled) {
        enabledCount++;
        const p = sel.price ?? f.price_per_month ?? 0;
        monthly += Number(p) || 0;
      }
    }
    return { monthly, yearly: monthly * 12, enabledCount };
  }, [selectedFeatures, flags]);

  const toggleFeature = (key: string, enabled: boolean) => {
    setScelte((prev) => ({
      ...prev,
      [key]: { enabled, price: (prev[key] ?? dallAzienda[key])?.price },
    }));
  };

  const setFeaturePrice = (key: string, price: number | null) => {
    setScelte((prev) => ({
      ...prev,
      [key]: { enabled: (prev[key] ?? dallAzienda[key])?.enabled ?? false, price },
    }));
  };

  const handleApplyBundle = async (bundle: FeatureBundle) => {
    if (!companyId) return;
    if (!(await confirm({
      title: `Dare «${bundle.name}» a ${company?.name ?? "questa azienda"}?`,
      description: `Accende subito ${bundle.feature_keys.length === 1 ? "1 funzione" : `${bundle.feature_keys.length} funzioni`}; le altre restano come sono. Se per queste funzioni c'era un prezzo concordato, torna quello di listino.`,
      confirmLabel: "Accendi",
    }))) return;
    // Aggiorna anche local state per riflettere subito
    setScelte((prev) => {
      const next = { ...prev };
      for (const fk of bundle.feature_keys) {
        next[fk] = { enabled: true, price: (prev[fk] ?? dallAzienda[fk])?.price };
      }
      return next;
    });
    applyBundle.mutate({
      companyId,
      bundle,
      userEmail: user?.email,
    });
  };

  const handleApplyCustom = async (force = false) => {
    if (!companyId) return;

    // v8.6.56 — Modalità esclusiva: disabilita TUTTE le feature non incluse
    // nella selezione (oltre ad abilitare quelle scelte). Confirm distruttivo
    // tramite dialog dedicato.
    if (exclusiveMode && !force) {
      setConfirmExclusiveOpen(true);
      return;
    }

    const enabledKeys = new Set(
      Object.entries(selectedFeatures).filter(([, v]) => v.enabled).map(([k]) => k),
    );

    // Lista finale: include selezionate esplicite + tutte le altre come disable
    // (se modalità esclusiva) o solo le selezionate (se modalità normale).
    const featureKeys = exclusiveMode
      ? flags.map((f) => ({
          key: f.key,
          enabled: enabledKeys.has(f.key),
          price: selectedFeatures[f.key]?.price ?? null,
        }))
      : Object.entries(selectedFeatures).map(([key, val]) => ({
          key,
          enabled: val.enabled,
          price: val.price ?? null,
        }));

    if (featureKeys.length === 0) {
      toast.error("Nessuna funzione scelta");
      return;
    }
    if (!exclusiveMode) {
      const spente = featureKeys.filter((f) => !f.enabled).length;
      const perdonoScadenza = !expiresAt && currentOverrides.some((o) => o.expires_at);
      if (!(await confirm({
        title: `Salvare il pacchetto di ${company?.name ?? "questa azienda"}?`,
        description: `Vale subito: ${enabledKeys.size === 1 ? "1 funzione accesa" : `${enabledKeys.size} funzioni accese`}${spente ? `, ${spente} spente` : ""}, ${expiresAt ? `fino al ${new Date(expiresAt).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" })}` : "senza scadenza"}.${perdonoScadenza ? " Alcune oggi hanno una scadenza: la perdono." : ""} Le funzioni che non hai toccato seguono il piano.`,
        confirmLabel: "Salva pacchetto",
      }))) return;
    }
    applyCustom.mutate({
      companyId,
      featureKeys,
      userEmail: user?.email,
      notes: exclusiveMode ? "Pacchetto custom (modalità esclusiva)" : "Pacchetto custom",
      expiresAt: expiresAt || null,
    }, {
      onSuccess: () => setConfirmExclusiveOpen(false),
    });
  };

  // v8.6.56 — Export PDF offerta commerciale
  const handleExportPdf = async () => {
    if (!company) {
      toast.error("Dati azienda non disponibili");
      return;
    }
    const offerFeatures: OfferFeature[] = flags
      .filter((f) => selectedFeatures[f.key]?.enabled)
      .map((f) => ({
        key: f.key,
        name: f.name,
        price: selectedFeatures[f.key]?.price ?? f.price_per_month ?? null,
        description: f.description,
        category: f.category,
      }));
    if (offerFeatures.length === 0) {
      toast.error("Accendi almeno una funzione per fare l'offerta");
      return;
    }
    try {
      const { exportOfferPdf } = await import("@/lib/pacchetto-custom/exportOfferPdf");
      exportOfferPdf({
        companyName: company.name,
        companyEmail: company.email,
        features: offerFeatures,
        totals,
        expiresAt: expiresAt || null,
      });
      toast.success("Offerta PDF generata");
    } catch (e) {
      toast.error("Offerta non creata", {
        description: e instanceof Error ? e.message : "Errore sconosciuto",
      });
    }
  };

  const handleSaveAsBundle = () => {
    const enabledKeys = Object.entries(selectedFeatures)
      .filter(([, v]) => v.enabled)
      .map(([k]) => k);
    if (enabledKeys.length === 0) {
      toast.error("Accendi almeno una funzione");
      return;
    }
    if (!bundleName.trim()) {
      toast.error("Scrivi il nome del pacchetto");
      return;
    }
    createBundle.mutate(
      {
        name: bundleName.trim(),
        description: bundleDescription.trim() || null,
        feature_keys: enabledKeys,
        price_monthly: totals.monthly,
        price_yearly: totals.yearly,
        category: "custom",
        is_template: true,
      },
      {
        onSuccess: () => {
          setSaveBundleOpen(false);
          setBundleName("");
          setBundleDescription("");
        },
      },
    );
  };

  const formatEuro = (n: number) =>
    new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);

  if (!companyId) {
    return <div className="p-6">ID azienda mancante</div>;
  }

  const campoPrezzo = (f: FlagRow) => {
    const sel = selectedFeatures[f.key];
    return (
      <Input
        type="number" step="0.01" min="0" inputMode="decimal"
        aria-label={`Prezzo al mese di ${f.name}`}
        value={sel?.price ?? f.price_per_month ?? ""}
        onChange={(e) => setFeaturePrice(f.key, e.target.value === "" ? null : Number(e.target.value))}
        disabled={!sel?.enabled}
        placeholder={f.price_per_month ? String(f.price_per_month) : "0"}
        className="h-8 w-24 text-right text-sm tabular-nums"
      />
    );
  };
  const interruttore = (f: FlagRow) => <Switch aria-label={`Attiva ${f.name}`} checked={selectedFeatures[f.key]?.enabled ?? false} onCheckedChange={(v) => toggleFeature(f.key, v)} />;
  const nome = (f: FlagRow) => <>{f.name}{f.is_beta && <span className="font-normal text-orange-700 dark:text-orange-300"> · beta</span>}</>;
  const gruppi = Object.entries(flagsByCategory);

  return (
    <PaginaAzienda titolo={`Pacchetto su misura · ${company?.name ?? "…"}`} icona={Package}
      azioni={<>
        <Button variant="ghost" size="sm" className={BOTTONE_SECONDARIO} asChild><Link to={`/admin/aziende/${companyId}`}><ArrowLeft />Torna a {company?.name ?? "azienda"}</Link></Button>
        <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} asChild><Link to="/admin/feature-bundles">Gestisci i pacchetti</Link></Button>
      </>}>
      <Card className="overflow-hidden"><CardContent className="p-0">
        <h2 className="border-b px-3 py-2 text-sm font-semibold">Pacchetti pronti</h2>
        {bundles.length === 0 ? (
          <StatoVuoto icona={Package} titolo="Nessun pacchetto pronto" testo="Accendi le funzioni qui sotto e salvale come pacchetto: lo ritrovi per i prossimi clienti." />
        ) : (
          <Table>
            <TableHeader><TableRow className="whitespace-nowrap">
              <TableHead>Pacchetto</TableHead><TableHead className="max-md:hidden">Descrizione</TableHead>
              <TableHead className="text-right max-md:hidden">Funzioni</TableHead><TableHead className="text-right">Al mese</TableHead><TableHead><span className="sr-only">Azioni</span></TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {bundles.map((b) => (
                <TableRow key={b.id} className="whitespace-nowrap">
                  <TableCell className="max-w-64 truncate font-medium max-lg:max-w-44 max-md:max-w-36" title={b.name}>{b.name}</TableCell>
                  <TableCell className="max-w-[34rem] truncate max-2xl:max-w-[24rem] text-muted-foreground max-lg:max-w-40 max-md:hidden" title={b.description ?? undefined}>{b.description || "—"}</TableCell>
                  <TableCell className="text-right tabular-nums max-md:hidden">{b.feature_keys.length}</TableCell>
                  <TableCell className="text-right tabular-nums">{b.price_monthly ? formatEuro(b.price_monthly) : "—"}</TableCell>
                  <TableCell className="py-1 text-right">
                    <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => handleApplyBundle(b)} disabled={applyBundle.isPending} aria-label={`Applica ${b.name}`}>
                      {applyBundle.isPending && <Loader2 className="animate-spin" />}Applica
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent></Card>

      <BarraElenco label="Cerca tra le funzioni">
        <div className={RICERCA_ELENCO}>
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cerca funzione…" aria-label="Cerca funzione" className="h-8 pl-8 text-xs" />
        </div>
      </BarraElenco>

      <Card className="overflow-hidden"><CardContent className="p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
          <h2 className="text-sm font-semibold">Funzioni <span className="font-normal text-muted-foreground">· quelle accese qui valgono più del piano</span></h2>
          <div className="flex items-center gap-2" title="Alla data scelta le funzioni accese qui si spengono da sole.">
            <Label htmlFor="expires-at" className="shrink-0 text-xs">Fino al</Label>
            <Input id="expires-at" type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} className="h-8 w-48 text-xs" />
          </div>
        </div>
        {flagsLoading ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Caricamento…</p>
        ) : gruppi.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Nessuna funzione con questo nome.</p>
        ) : (
          <>
            <div className="md:hidden">
              {gruppi.map(([cat, items]) => (
                <section key={cat}>
                  <h3 className="bg-muted/50 px-3 py-1.5 text-xs font-semibold">{CATEGORIE[cat] ?? CATEGORIE.other} · {items.length}</h3>
                  <ul className="divide-y">
                    {items.map((f) => (
                      <li key={f.key} className="flex items-center gap-2 px-3 py-2">
                        {interruttore(f)}
                        <div className="min-w-0 flex-1"><p className="text-sm font-medium">{nome(f)}</p>{f.description && <p className="line-clamp-2 text-xs text-muted-foreground">{f.description}</p>}</div>
                        {campoPrezzo(f)}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
            <Table wrapperClassName="hidden md:block">
              <TableHeader><TableRow className="whitespace-nowrap">
                <TableHead>Attiva</TableHead><TableHead>Funzione</TableHead><TableHead>Descrizione</TableHead><TableHead className="text-right">€ al mese</TableHead>
              </TableRow></TableHeader>
              {gruppi.map(([cat, items]) => (
                <TableBody key={cat}>
                  <TableRow className="bg-muted/40 hover:bg-muted/40"><TableCell colSpan={4} className="py-1.5 text-xs font-semibold">{CATEGORIE[cat] ?? CATEGORIE.other} · {items.length}</TableCell></TableRow>
                  {items.map((f) => (
                    <TableRow key={f.key} className="whitespace-nowrap">
                      <TableCell>{interruttore(f)}</TableCell>
                      <TableCell className="max-w-72 truncate font-medium max-lg:max-w-48" title={`${f.name} (${f.key})`}>{nome(f)}</TableCell>
                      <TableCell className="max-w-[34rem] truncate max-2xl:max-w-[24rem] text-muted-foreground max-lg:max-w-40" title={f.description ?? undefined}>{f.description || "—"}</TableCell>
                      <TableCell className="py-1"><div className="flex justify-end">{campoPrezzo(f)}</div></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              ))}
            </Table>
          </>
        )}
      </CardContent></Card>


      {/* Totale e comandi restano in vista mentre si scorre il catalogo. */}
      <div className="sticky bottom-3 z-20 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-card px-3 py-2 shadow-lg max-sm:gap-x-3 max-md:bottom-24 md:pr-16">
        <p className="text-sm">Totale mensile <b className="tabular-nums">{formatEuro(totals.monthly)}</b></p>
        <p className="text-sm text-muted-foreground">Annuale <b className="tabular-nums text-foreground">{formatEuro(totals.yearly)}</b></p>
        <p className="text-sm text-muted-foreground"><b className="tabular-nums text-foreground">{totals.enabledCount}</b> attive</p>
        <div className="flex items-center gap-2">
          <Switch checked={exclusiveMode} onCheckedChange={setExclusiveMode} id="exclusive-mode" />
          <Label htmlFor="exclusive-mode" className={cn("cursor-pointer text-xs", exclusiveMode && "text-orange-700 dark:text-orange-300")} title="Spegne anche le funzioni comprese nel piano, se qui non sono accese">
            Solo queste<span className="font-normal max-sm:hidden"> · spegne tutte le altre</span>
          </Label>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "max-sm:hidden")} onClick={handleExportPdf} disabled={totals.enabledCount === 0} title="PDF da mandare al cliente"><Download />Offerta PDF</Button>
          <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => setSaveBundleOpen(true)} disabled={totals.enabledCount === 0}><Save />Salva come pacchetto</Button>
          <Button size="sm" className={BOTTONE_NUOVO} onClick={() => handleApplyCustom()} disabled={applyCustom.isPending || Object.keys(selectedFeatures).length === 0}>
            {applyCustom.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Salva pacchetto
          </Button>
        </div>
      </div>

      {/* AlertDialog conferma modalità esclusiva (distruttiva) */}
      <Dialog open={confirmExclusiveOpen} onOpenChange={setConfirmExclusiveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-orange-700">
              <ShieldAlert className="h-5 w-5" />
              Lasciare solo queste {totals.enabledCount} funzioni?
            </DialogTitle>
            <DialogDescription className="space-y-2 text-sm">
              <span className="block">
                {company?.name ?? "L'azienda"} perde subito tutte le altre funzioni, <strong>anche quelle comprese nel piano che paga</strong>.
              </span>
              <span className="block">I dati restano. Per tornare indietro riaccendi le funzioni da questa pagina.</span>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmExclusiveOpen(false)}>Annulla</Button>
            <Button
              variant="destructive"
              onClick={() => handleApplyCustom(true)}
              disabled={applyCustom.isPending}
            >
              {applyCustom.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : null}
              Spegni tutte le altre
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog "Salva come bundle" */}
      <Dialog open={saveBundleOpen} onOpenChange={setSaveBundleOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Salva come pacchetto</DialogTitle>
            <DialogDescription>
              Le {totals.enabledCount} funzioni accese ({formatEuro(totals.monthly)} al mese) diventano un pacchetto pronto anche per le altre aziende.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="b-name">Nome *</Label>
              <Input
                id="b-name"
                value={bundleName}
                onChange={(e) => setBundleName(e.target.value)}
                placeholder="es. Pacchetto Serramentista Light"
                maxLength={100}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="b-desc">Descrizione (opzionale)</Label>
              <Textarea
                id="b-desc"
                value={bundleDescription}
                onChange={(e) => setBundleDescription(e.target.value)}
                placeholder="Cosa contiene e per quali clienti"
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSaveBundleOpen(false)}>Annulla</Button>
            <Button onClick={handleSaveAsBundle} disabled={createBundle.isPending || !bundleName.trim()}>
              {createBundle.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : null}
              Salva pacchetto
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PaginaAzienda>
  );
}
