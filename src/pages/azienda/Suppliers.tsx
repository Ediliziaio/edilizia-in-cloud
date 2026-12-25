import { NuovaAttivitaCollegata } from "@/components/attivita/NuovaAttivitaCollegata";
import { FornitoreEditor } from "@/components/suppliers/FornitoreEditor";
import { SchedaFornitore } from "@/components/suppliers/SchedaFornitore";
import { AccordoPagamentoFornitore } from "@/components/suppliers/AccordiPagamento";
import { FattureDebitiFornitore } from "@/components/suppliers/FattureDebitiFornitore";
import { SupplierWorkspacePanel } from "@/components/suppliers/SupplierWorkspacePanel";
import { confermaNavigazioneImpostazioni } from "@/hooks/useSettingsDraftGuard";
import {
  payloadFornitore,
  ricercaFornitore,
} from "@/lib/suppliers/anagraficaFornitore";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { useState, useMemo, useRef, useEffect } from "react";
import {
  Link,
  useNavigate,
  useParams,
  type NavigateFunction,
} from "react-router-dom";
import { format, subMonths } from "date-fns";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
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
import { useIsMobile } from "@/hooks/use-mobile";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { ListinoFornitoreTab } from "@/components/suppliers/ListinoFornitoreTab";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Truck,
  Star,
  ArrowLeft,
  ArrowUpDown,
  CreditCard,
  Package,
  CalendarClock,
  BookOpen,
  BarChart3,
  AlertTriangle,
  CheckCircle2,
  Pencil,
  ExternalLink,
  FileSignature,
  IdCard,
  Receipt,
  Tags,
} from "lucide-react";
import { ContenutoNumero } from "@/components/ui/riquadro-numero";
import { WorkspaceTabs } from "@/components/ui/workspace-tabs";
import {
  useOperationalSuppliers,
  useSupplierDetail,
} from "@/hooks/useOperationalSuppliers";
import type { SupplierWithStats } from "@/hooks/useOperationalSuppliers";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import { formatCurrency } from "@/lib/formatters";
import { categorieFornitore, fornitoreInCategoria } from "@/lib/fornitori/categorieFornitore";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

type DatiDettaglioFornitore = ReturnType<typeof useSupplierDetail>;
type OdaRiga = DatiDettaglioFornitore["oda"][number];
type ScadenzaRiga = DatiDettaglioFornitore["scadenze"][number];
type PrimaNotaRiga = DatiDettaglioFornitore["primaNota"][number];

function RatingStars({ rating }: { rating: number | null }) {
  if (!rating) return null;
  return (
    <div className="flex gap-0.5">
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          className={`h-3.5 w-3.5 ${i <= rating ? "text-amber-500 fill-amber-500" : "text-muted-foreground/30"}`}
        />
      ))}
    </div>
  );
}

// ========== LIST VIEW ==========
function SuppliersList({
  onSelectSupplier,
  incorporato = false,
  memoria,
}: {
  memoria?: MemoriaElenco;
  onSelectSupplier?: (id: string) => void;
  incorporato?: boolean;
}) {
  const t = useT();
  const navigate = useNavigate();
  const { suppliers, isLoading, isError, refetch } = useOperationalSuppliers();
  const [search, setSearch] = useRicordato(memoria, "cerca", "");
  const [stato, setStato] = useRicordato(memoria, "stato", "active");
  const [categoria, setCategoria] = useRicordato(memoria, "categoria", "all");
  const [ordine, setOrdine] = useRicordato(memoria, "ordine", "name");
  const [solo, setSolo] = useRicordato<"aperte" | "scadute" | null>(memoria, "solo", null);
  // Un debito va visto anche se il fornitore non è più attivo: premendo il numero si aprono tutti,
  // e le righe sommate danno proprio quel numero.
  const premi = (quale: "aperte" | "scadute") => {
    const acceso = solo !== quale;
    setSolo(acceso ? quale : null);
    setStato(acceso ? "all" : "active");
  };
  const apri = (id: string) =>
    onSelectSupplier
      ? onSelectSupplier(id)
      : navigate(`/azienda/impostazioni/fornitori?tab=operativo&fornitore=${encodeURIComponent(id)}`);
  const categorie = useMemo(
    () => [...new Set(suppliers.flatMap(categorieFornitore))].sort((a, b) => a.localeCompare(b, "it")),
    [suppliers],
  );

  const filtered = useMemo(() => {
    const list = suppliers.filter(
      (s) =>
        (stato === "all" || (stato === "active") === s.is_active) &&
        (categoria === "all" || fornitoreInCategoria(s, categoria)) &&
        (solo !== "aperte" || (s.scadenze_aperte ?? 0) > 0) &&
        (solo !== "scadute" || (s.scaduto_importo ?? 0) > 0) &&
        (!search.trim() || ricercaFornitore(s, search)),
    );
    const valore = (s: SupplierWithStats) =>
      ordine === "ordini" ? s.oda_total ?? 0
        : ordine === "residuo" ? s.scadenze_importo ?? 0
          : ordine === "scaduto" ? s.scaduto_importo ?? 0 : 0;
    return list.sort((a, b) => valore(b) - valore(a) || a.name.localeCompare(b.name, "it"));
  }, [suppliers, search, stato, categoria, solo, ordine]);

  // I numeri in alto parlano di tutti i fornitori: non cambiano mentre si cerca o si filtra.
  const somma = (campo: "oda_total" | "scadenze_importo" | "scaduto_importo") =>
    suppliers.reduce((s, f) => s + (f[campo] || 0), 0);
  const residuo = somma("scadenze_importo");
  const scaduto = somma("scaduto_importo");
  const conScadenze = suppliers.filter((f) => (f.scadenze_aperte ?? 0) > 0).length;
  const inattivi = suppliers.filter((f) => !f.is_active).length;
  const filtriAttivi = !!search.trim() || stato !== "active" || categoria !== "all" || !!solo;
  const togliFiltri = () => {
    setSearch("");
    setStato("active");
    setCategoria("all");
    setSolo(null);
  };
  const attesa = (v: string | number) => (isLoading ? "…" : v);

  if (isError)
    return (
      <Alert variant="destructive">
        <AlertTitle>{t("Ordini e pagamenti non disponibili")}</AlertTitle>
        <AlertDescription>
          {t("Non riesco a leggere i fornitori o i loro movimenti.")}
          <Button
            className="ml-3"
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
          >
            {t("Riprova")}
          </Button>
        </AlertDescription>
      </Alert>
    );

  return (
    <div className="space-y-3">
      {/* Dentro le impostazioni il titolo «Fornitori» c'è già (uno solo per pagina): qui niente titolo né contatore. */}
      {!incorporato && (
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Truck className="h-7 w-7 text-primary" />
            <h1 className="text-2xl font-bold">{t("Fornitori")}</h1>
            <Badge variant="secondary" className="ml-2">
              {filtered.length}
            </Badge>
          </div>
        </div>
      )}

      <RigaNumeri
        numeri={[
          { icon: Truck, valore: attesa(suppliers.filter((s) => s.is_active).length), etichetta: t("Fornitori attivi") },
          { icon: Package, valore: attesa(euro(somma("oda_total"))), etichetta: t("Totale OdA") },
          {
            icon: CreditCard, valore: attesa(euro(residuo)), etichetta: "Da pagare",
            nota: conScadenze ? `${conScadenze} ${conScadenze === 1 ? "fornitore" : "fornitori"}` : undefined,
            premuto: solo === "aperte", onClick: () => premi("aperte"),
          },
          {
            icon: AlertTriangle, etichetta: "Già scaduto",
            valore: scaduto > 0 && !isLoading ? <span className="text-red-700">{euro(scaduto)}</span> : attesa(euro(scaduto)),
            premuto: solo === "scadute", onClick: () => premi("scadute"),
          },
        ]}
      />

      <PannelloElenco
        titolo="Ordini e pagamenti per fornitore"
        ricerca={{
          valore: search,
          onCambia: setSearch,
          segnaposto: "Cerca nome, referente, P.IVA…",
          etichetta: t("Cerca un fornitore"),
        }}
        filtri={
          <>
            <Select value={stato} onValueChange={setStato}>
              <SelectTrigger className="max-md:hidden" aria-label={t("Filtra per stato")}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="active">{t("Solo attivi")}</SelectItem>
                <SelectItem value="inactive">{t("Solo inattivi")}</SelectItem>
                <SelectItem value="all">{t("Tutti gli stati")}</SelectItem>
              </SelectContent>
            </Select>
            <Select value={categoria} onValueChange={setCategoria}>
              <SelectTrigger aria-label={t("Filtra per categoria")}>
                <SelectValue>{categoria === "all" ? t("Categoria") : categoria}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("Tutte le categorie")}</SelectItem>
                {categorie.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={ordine} onValueChange={setOrdine}>
              <SelectTrigger aria-label={t("Ordina i fornitori")}>
                <ArrowUpDown className="mr-2 h-4 w-4 shrink-0" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="name">{t("Nome")}</SelectItem>
                <SelectItem value="ordini">Più ordinato</SelectItem>
                <SelectItem value="residuo">Più da pagare</SelectItem>
                <SelectItem value="scaduto">Più scaduto</SelectItem>
              </SelectContent>
            </Select>
          </>
        }
        conto={
          isLoading ? "Leggo ordini e pagamenti…" : (
            <>
              <strong className="text-foreground">{filtered.length}</strong>
              {filtered.length === suppliers.length ? (suppliers.length === 1 ? " fornitore" : " fornitori") : ` di ${suppliers.length} fornitori`}
              {filtriAttivi && (
                <button type="button" className="ml-2 underline underline-offset-2 hover:text-foreground" onClick={togliFiltri}>
                  Togli i filtri
                </button>
              )}
              {stato === "active" && inattivi > 0 && (
                <button type="button" className="ml-2 underline underline-offset-2 hover:text-foreground" onClick={() => setStato("all")}>
                  {inattivi === 1 ? "Mostra anche l’inattivo" : `Mostra anche i ${inattivi} inattivi`}
                </button>
              )}
            </>
          )
        }
        azioni={
          <Button variant="ghost" size="sm" onClick={() => navigate("/azienda/scadenzario")}>
            <CalendarClock className="h-4 w-4 sm:mr-1.5" /> <span className="max-sm:sr-only">{t("Vai a Scadenzario")}</span>
          </Button>
        }
      >
        {isLoading ? (
          <div className="space-y-2 p-3">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-11 w-full" />)}
          </div>
        ) : filtered.length === 0 ? (
          <ElencoVuoto
            titolo={t("Nessun fornitore trovato.")}
            testo={suppliers.length ? "Nessun fornitore corrisponde a questi filtri." : undefined}
            azione={filtriAttivi && <Button variant="outline" size="sm" onClick={togliFiltri}>Togli i filtri</Button>}
          />
        ) : (
          <TabellaMovimenti fornitori={filtered} onApri={apri} />
        )}
      </PannelloElenco>
    </div>
  );
}

const dataBreve = (iso: string) => iso.split("-").reverse().join("/");

/** Un fornitore per riga: quanto si è ordinato, quanto resta da pagare e quando. */
function TabellaMovimenti({ fornitori, onApri }: { fornitori: SupplierWithStats[]; onApri: (id: string) => void }) {
  const t = useT();
  const mobile = useIsMobile();
  const nome = (s: SupplierWithStats) => (
    <button
      type="button"
      className="min-w-0 max-w-full truncate text-left font-semibold text-primary hover:underline"
      title={s.name}
      onClick={() => onApri(s.id)}
    >
      {s.name}
    </button>
  );
  const referente = (s: SupplierWithStats) =>
    s.contact_name ? `${s.contact_name}${s.contact_role ? ` · ${s.contact_role}` : ""}` : t("Referente da aggiungere");
  const scaduto = (s: SupplierWithStats) =>
    (s.scaduto_importo ?? 0) > 0 ? <strong className="text-red-700">{formatCurrency(s.scaduto_importo ?? 0)}</strong> : "—";

  if (mobile)
    return (
      <div className="divide-y">
        {fornitori.map((s) => (
          <article key={s.id} className="space-y-1 px-3 py-2" onClick={suRiga(() => onApri(s.id))}>
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">{nome(s)}</div>
              {!s.is_active && <StatoFornitore attivo={false} testo={t("Inattivo")} />}
            </div>
            <dl className="grid grid-cols-3 gap-2 text-xs tabular-nums">
              <div><dt className="text-muted-foreground">Ordinato</dt><dd className="font-medium">{s.oda_count ? formatCurrency(s.oda_total ?? 0) : "—"}</dd></div>
              <div><dt className="text-muted-foreground">Da pagare</dt><dd className="font-medium">{s.scadenze_aperte ? formatCurrency(s.scadenze_importo ?? 0) : "—"}</dd></div>
              <div><dt className="text-muted-foreground">Scaduto</dt><dd>{scaduto(s)}</dd></div>
            </dl>
          </article>
        ))}
      </div>
    );

  return (
    <Table className={CLASSI_TABELLA}>
      <TableHeader>
        <TableRow>
          <TableHead>{t("Nome del fornitore")}</TableHead>
          <TableHead>{t("Referente")}</TableHead>
          <TableHead>{t("Categoria")}</TableHead>
          <TableHead>{t("Valutazione")}</TableHead>
          <TableHead className="text-right">{t("Ordini")}</TableHead>
          <TableHead className="text-right">{t("Ordinato")}</TableHead>
          <TableHead className="text-right">{t("Da pagare")}</TableHead>
          <TableHead className="text-right">{t("Scadenze")}</TableHead>
          <TableHead className="text-right">{t("Scaduto")}</TableHead>
          <TableHead className="text-right">{t("Prossima scadenza")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {fornitori.map((s) => (
          <TableRow key={s.id} className="cursor-pointer" onClick={suRiga(() => onApri(s.id))}>
            <TableCell>
              <span className="flex max-w-[20rem] items-center gap-2">
                {nome(s)}
                {!s.is_active && <StatoFornitore attivo={false} testo={t("Inattivo")} />}
              </span>
            </TableCell>
            <TableCell className="text-xs text-muted-foreground">{s.contact_name ? referente(s) : "—"}</TableCell>
            <TableCell className="max-w-[18rem] truncate text-xs">{categorieFornitore(s).join(" · ") || "—"}</TableCell>
            <TableCell><RatingStars rating={s.rating} /></TableCell>
            <TableCell className="text-right tabular-nums">{s.oda_count || "—"}</TableCell>
            <TableCell className="text-right tabular-nums">{s.oda_count ? formatCurrency(s.oda_total ?? 0) : "—"}</TableCell>
            <TableCell className="text-right font-semibold tabular-nums">{s.scadenze_aperte ? formatCurrency(s.scadenze_importo ?? 0) : "—"}</TableCell>
            <TableCell className="text-right tabular-nums">{s.scadenze_aperte || "—"}</TableCell>
            <TableCell className="text-right tabular-nums">{scaduto(s)}</TableCell>
            <TableCell className="text-right text-xs tabular-nums">{s.prossima_scadenza ? dataBreve(s.prossima_scadenza) : "—"}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** Ancora da pagare e con la data prima di oggi: la stessa regola dell'elenco (oggi non è scaduta). */
const scadenzaPassata = (s: { due_date: string; status: string }) =>
  (s.status === "da_pagare" || s.status === "parziale") && s.due_date.slice(0, 10) < format(new Date(), "yyyy-MM-dd");

// ========== DETAIL VIEW ==========
function SupplierDetail({
  supplierId,
  onBack,
  puoModificare = true,
  incorporato = false,
}: {
  supplierId: string;
  onBack?: () => void;
  /** Senza il permesso la scheda si legge soltanto: niente «Modifica». */
  puoModificare?: boolean;
  /** Dentro le impostazioni il titolo della pagina è già l'h1: il nome del fornitore è un titolo di secondo livello. */
  incorporato?: boolean;
}) {
  const t = useT();
  const navigate = useNavigate();
  const {
    suppliers,
    isLoading: isSupLoading,
    isError: isSupError,
    refetch: refetchSuppliers,
    update,
  } = useOperationalSuppliers();
  const supplier = suppliers.find((s) => s.id === supplierId);
  const {
    oda,
    isOdaLoading,
    isOdaError,
    scadenze,
    isScadenzeLoading,
    isScadenzeError,
    primaNota,
    isPrimaNotaLoading,
    isPrimaNotaError,
    refetch: refetchDettaglio,
  } = useSupplierDetail(supplierId);
  const [editing, setEditing] = useState(false);
  const [detailTab, setDetailTab] = useState("anagrafica");
  const dettaglioRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isSupLoading)
      dettaglioRef.current?.scrollIntoView?.({ block: "start" });
  }, [supplierId, isSupLoading, supplier?.id]);

  if (isSupLoading) {
    return (
      <div className="space-y-5">
        <div className="space-y-2">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-7 w-52" />
          <Skeleton className="h-4 w-32" />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-40 w-full rounded-xl" />
          <Skeleton className="h-40 w-full rounded-xl" />
        </div>
        <Skeleton className="h-56 w-full rounded-xl" />
      </div>
    );
  }

  if (isSupError)
    return (
      <Alert variant="destructive">
        <AlertTitle>{t("Fornitore non disponibile")}</AlertTitle>
        <AlertDescription>
          {t("Non riesco a leggere l’anagrafica.")}
          <Button
            className="ml-3"
            variant="outline"
            size="sm"
            onClick={() => void refetchSuppliers()}
          >
            {t("Riprova")}
          </Button>
        </AlertDescription>
      </Alert>
    );

  if (!supplier) {
    return (
      <div className="text-center py-12">
        <p className="text-muted-foreground mb-4">{t("Fornitore non trovato")}</p>
        <Button
          variant="outline"
          onClick={() => {
            if (confermaNavigazioneImpostazioni()) {
              if (onBack) onBack();
              else navigate("/azienda/fornitori");
            }
          }}
        >
          {t("Torna alla lista")}
        </Button>
      </div>
    );
  }

  const Titolo = incorporato ? "h2" : "h1";

  const startEdit = () => {
    if (puoModificare) setEditing(true);
  };
  const movimentiErrore = isOdaError || isScadenzeError || isPrimaNotaError;
  const movimentiCaricamento =
    isOdaLoading || isScadenzeLoading || isPrimaNotaLoading;

  // Stats computation
  // Come nell'elenco: un ordine annullato si vede nella sua scheda, ma non fa somma.
  const ordiniValidi = oda.filter((o) => o.status !== "annullato");
  const totalOda = ordiniValidi.reduce((s, o) => s + Number(o.total || 0), 0);
  const totalPagato = primaNota
    .filter((e) => e.direction === "uscita")
    .reduce((s: number, e) => s + Number(e.amount), 0);
  const scaduteCount = scadenze.filter(scadenzaPassata).length;
  const openScadenze = scadenze.filter(
    (s) => s.status !== "pagata" && s.status !== "annullata",
  );

  return (
    <div ref={dettaglioRef} className="scroll-mt-60 space-y-3">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 max-sm:gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            className="shrink-0"
            onClick={() => {
              if (!confermaNavigazioneImpostazioni()) return;
              if (onBack) onBack();
              else navigate("/azienda/fornitori");
            }}
          >
            <ArrowLeft className="h-4 w-4 sm:mr-1" /> <span className="max-sm:sr-only">{t("Fornitori")}</span>
          </Button>
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <Titolo className="min-w-0 break-words text-xl font-bold">{supplier.name}</Titolo>
            {categorieFornitore(supplier).length > 0 && (
              <Badge variant="outline">{categorieFornitore(supplier).join(" · ")}</Badge>
            )}
            <RatingStars rating={supplier.rating} />
            {!supplier.is_active && <Badge variant="secondary">{t("Inattivo")}</Badge>}
            {supplier.is_foreign && <Badge variant="outline">{t("Estero")}</Badge>}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <NuovaAttivitaCollegata kind="suppliers" id={supplier.is_active === false ? null : supplierId} />
          {puoModificare && (
            <Button variant="outline" size="sm" onClick={startEdit}>
              <Pencil className="h-4 w-4 sm:mr-1" />
              <span className="max-sm:sr-only">{t("Modifica")}</span>
            </Button>
          )}
        </div>
      </div>

      {/* KPI cards */}
      {movimentiErrore ? (
        <Alert variant="destructive">
          <AlertTitle>{t("Movimenti non disponibili")}</AlertTitle>
          <AlertDescription>
            {t("Nessun totale viene mostrato come zero.")}
            <Button
              className="ml-3"
              variant="outline"
              size="sm"
              onClick={() => void refetchDettaglio()}
            >
              {t("Riprova movimenti")}
            </Button>
          </AlertDescription>
        </Alert>
      ) : movimentiCaricamento ? (
        <p
          role="status"
          className="rounded-lg border p-4 text-sm text-muted-foreground"
        >
          {t("Caricamento ordini e pagamenti…")}
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4 max-lg:[&_.eic-numero-nota]:hidden md:[&_.eic-numero-testo>span]:truncate">
          <div className="eic-numero"><ContenutoNumero icon={Package} valore={euro(totalOda)} etichetta={t("Totale OdA")} nota={ordiniValidi.length === 1 ? "1 ordine" : t("{n} ordini", { n: ordiniValidi.length })} /></div>
          <div className="eic-numero"><ContenutoNumero icon={CreditCard} valore={euro(totalPagato)} etichetta={t("Totale pagato")} /></div>
          <div className="eic-numero"><ContenutoNumero icon={CalendarClock} valore={euro(supplier.scadenze_importo || 0)} etichetta="Da pagare" nota={`${openScadenze.length} ${openScadenze.length === 1 ? "scadenza" : "scadenze"}`} /></div>
          <div className="eic-numero"><ContenutoNumero icon={AlertTriangle} valore={scaduteCount > 0 ? <span className="text-red-700">{scaduteCount}</span> : scaduteCount} etichetta={t("Scadute")} /></div>
        </div>
      )}

      {/* Serve solo quando lo scadenzario è vuoto: è lì che uno zero può trarre in inganno. */}
      {!movimentiErrore && !movimentiCaricamento && openScadenze.length === 0 && (
        <p className="text-xs text-muted-foreground">
          Nessuna scadenza aperta nello scadenzario: le fatture ancora da pagare si vedono in «Fatture e debiti».
        </p>
      )}

      {/* Tabs */}
      <Tabs
        value={detailTab}
        activationMode="manual"
        onValueChange={(value) => {
          if (confermaNavigazioneImpostazioni()) setDetailTab(value);
        }}
      >
        <div className="eic-barra-fissa eic-barra-fitta">
          <WorkspaceTabs
            label={t("Fornitori")}
            selected={detailTab}
            items={[
              { id: "anagrafica", label: t("Anagrafica"), icon: IdCard },
              { id: "fatture", label: t("Fatture e debiti"), icon: Receipt },
              { id: "contratti", label: t("Contratti e ruoli"), icon: FileSignature },
              { id: "oda", label: ordiniValidi.length > 0 ? t("OdA ({n})", { n: ordiniValidi.length }) : "OdA", icon: Package },
              { id: "listino", label: t("Listino"), icon: Tags },
              { id: "scadenze", label: scadenze.length > 0 ? t("Scadenze ({n})", { n: scadenze.length }) : t("Scadenze"), icon: CalendarClock },
              { id: "prima-nota", label: primaNota.length > 0 ? t("Prima Nota ({n})", { n: primaNota.length }) : t("Prima Nota"), icon: BookOpen },
              { id: "stats", label: t("Statistiche"), icon: BarChart3 },
            ]}
            onCambia={(value) => { if (confermaNavigazioneImpostazioni()) setDetailTab(value); }}
          />
        </div>

        <TabsContent value="anagrafica" className="mt-3 space-y-3">
          {/* L'accordo di pagamento sta sopra la scheda solo quando c'è
              qualcosa da fare: manca, o ci sono rate aperte senza scadenza. */}
          <AccordoPagamentoFornitore
            companyId={supplier.company_id}
            supplierId={supplierId}
            puoModificare={puoModificare}
          />
          <SchedaFornitore
            supplier={supplier}
            onModifica={puoModificare ? startEdit : undefined}
          />
        </TabsContent>

        <TabsContent value="fatture" className="mt-3">
          <FattureDebitiFornitore supplierId={supplierId} partitaIva={supplier.vat_number ?? null} />
        </TabsContent>

        <TabsContent value="contratti" className="mt-3">
          <SupplierWorkspacePanel supplierId={supplierId} />
        </TabsContent>

        <TabsContent value="oda" className="mt-3">
          {isOdaError ? (
            <p role="alert">
              {t("Non riesco a leggere gli ordini. Usa «Riprova movimenti».")}
            </p>
          ) : (
            <OdaTab oda={oda} isLoading={isOdaLoading} navigate={navigate} />
          )}
        </TabsContent>

        <TabsContent value="listino" className="mt-3">
          <ListinoFornitoreTab supplierId={supplierId} />
        </TabsContent>

        <TabsContent value="scadenze" className="mt-3">
          {isScadenzeError ? (
            <p role="alert">
              {t("Non riesco a leggere le scadenze. Usa «Riprova movimenti».")}
            </p>
          ) : (
            <ScadenzeTab
              scadenze={scadenze}
              isLoading={isScadenzeLoading}
              navigate={navigate}
            />
          )}
        </TabsContent>

        <TabsContent value="prima-nota" className="mt-3">
          {isPrimaNotaError ? (
            <p role="alert">
              {t("Non riesco a leggere la prima nota. Usa «Riprova movimenti».")}
            </p>
          ) : (
            <PrimaNotaTab
              entries={primaNota}
              isLoading={isPrimaNotaLoading}
              navigate={navigate}
            />
          )}
        </TabsContent>

        <TabsContent value="stats" className="mt-3">
          {!movimentiErrore && !movimentiCaricamento && (
            <StatsTab primaNota={primaNota} />
          )}
        </TabsContent>
      </Tabs>
      <FornitoreEditor
        aperta={editing && puoModificare}
        fornitore={supplier}
        esteroIniziale={supplier.is_foreign}
        fornitori={suppliers}
        categorieEsistenti={[
          ...new Set(
            suppliers
              .flatMap(categorieFornitore)
              .filter((c): c is string => !!c),
          ),
        ]}
        salvataggio={update.isPending}
        onChiudi={() => setEditing(false)}
        onSalva={(dati) => {
          if (puoModificare)
            update.mutate(
              { id: supplier.id, updates: payloadFornitore(dati) },
              { onSuccess: () => setEditing(false) },
            );
        }}
      />
    </div>
  );
}

// ========== ODA TAB ==========
function OdaTab({
  oda,
  isLoading,
  navigate,
}: {
  oda: OdaRiga[];
  isLoading: boolean;
  navigate: NavigateFunction;
}) {
  const t = useT();
  if (isLoading)
    return (
      <div className="mt-4 space-y-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-14 w-full rounded-lg" />
        ))}
      </div>
    );
  if (oda.length === 0)
    return (
      <p className="text-center py-8 text-muted-foreground">
        {t("Nessun ordine d'acquisto.")}
      </p>
    );

  const STATUS_COLORS: Record<string, string> = {
    bozza: "bg-muted text-foreground",
    inviato: "bg-muted text-foreground",
    confermato: "bg-emerald-50 text-emerald-700",
    parziale: "bg-amber-50 text-amber-800",
    ricevuto: "bg-emerald-50 text-emerald-700",
    annullato: "bg-red-50 text-red-700",
  };
  /** «parzialmente_ricevuto» → «Parzialmente ricevuto». */
  const statoOrdine = (s: string) => (s.charAt(0).toUpperCase() + s.slice(1)).replace(/_/g, " ");

  return (
    <>
      <div className="sm:hidden elenco-telefono divide-y overflow-hidden rounded-xl border bg-card">
        {oda.map((o) => (
          <div
            key={o.id}
            className="flex items-center justify-between gap-3 px-4 py-3 cursor-pointer hover:bg-muted/50 active:bg-muted"
            onClick={() => navigate(`/azienda/ordini-acquisto/${o.id}`)}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Link to={`/azienda/ordini-acquisto/${o.id}`} className="font-mono text-xs font-medium" onClick={(e) => e.stopPropagation()}>
                  {o.oda_number}
                </Link>
                <Badge variant="outline" className={`border-transparent text-xs font-normal ${STATUS_COLORS[o.status] || "bg-muted text-foreground"}`}>
                  {statoOrdine(o.status)}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                {format(new Date(o.issue_date), "dd/MM/yyyy", { locale: dateFnsCampo() })}
                {o.expected_delivery_date
                  ? " · " + t("cons. {valore}", { valore: format(new Date(o.expected_delivery_date), "dd/MM/yyyy", { locale: dateFnsCampo() }) })
                  : ""}
              </p>
            </div>
            <span className="font-semibold text-sm shrink-0">
              {formatCurrency(Number(o.total))}
            </span>
          </div>
        ))}
      </div>
      <div className="hidden sm:block overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b">
              <th className="h-10 px-3 text-left text-xs font-medium text-muted-foreground">{t("N° OdA")}</th>
              <th className="h-10 px-3 text-left text-xs font-medium text-muted-foreground">{t("Data")}</th>
              <th className="h-10 px-3 text-left text-xs font-medium text-muted-foreground">{t("Stato")}</th>
              <th className="h-10 px-3 text-right text-xs font-medium text-muted-foreground">{t("Totale")}</th>
              <th className="h-10 px-3 text-left text-xs font-medium text-muted-foreground">{t("Consegna prevista")}</th>
              <th className="h-10 px-3 text-left text-xs font-medium text-muted-foreground w-10"></th>
            </tr>
          </thead>
          <tbody>
            {oda.map((o) => (
              <tr
                key={o.id}
                className="border-b hover:bg-muted/30 cursor-pointer"
                onClick={() => navigate(`/azienda/ordini-acquisto/${o.id}`)}
              >
                <td className="px-3 py-2.5 font-mono text-xs"><Link to={`/azienda/ordini-acquisto/${o.id}`} className="hover:underline" onClick={(e) => e.stopPropagation()}>{o.oda_number}</Link></td>
                <td className="px-3 py-2.5">
                  {format(new Date(o.issue_date), "dd/MM/yyyy", { locale: dateFnsCampo() })}
                </td>
                <td className="px-3 py-2.5">
                  <Badge variant="outline" className={`border-transparent text-xs font-normal ${STATUS_COLORS[o.status] || "bg-muted text-foreground"}`}>
                    {statoOrdine(o.status)}
                  </Badge>
                </td>
                <td className="px-3 py-2.5 text-right font-medium">
                  {formatCurrency(Number(o.total))}
                </td>
                <td className="px-3 py-2.5 text-sm text-muted-foreground">
                  {o.expected_delivery_date
                    ? format(new Date(o.expected_delivery_date), "dd/MM/yyyy", {
                        locale: dateFnsCampo(),
                      })
                    : "—"}
                </td>
                <td className="px-3 py-2.5">
                  <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ========== SCADENZE TAB ==========
function ScadenzeTab({
  scadenze,
  isLoading,
  navigate,
}: {
  scadenze: ScadenzaRiga[];
  isLoading: boolean;
  navigate: NavigateFunction;
}) {
  const t = useT();
  if (isLoading)
    return (
      <div className="mt-4 space-y-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-14 w-full rounded-lg" />
        ))}
      </div>
    );
  if (scadenze.length === 0)
    return (
      <p className="text-center py-8 text-muted-foreground">
        {t("Nessuna scadenza.")}
      </p>
    );

  return (
    <div className="space-y-3">
      <>
        <div className="sm:hidden elenco-telefono divide-y overflow-hidden rounded-xl border bg-card">
          {scadenze.map((s) => {
            const remaining = Number(s.amount) - Number(s.paid_amount);
            const isOverdue =
              scadenzaPassata(s);
            return (
              <div
                key={s.id}
                className={`flex items-center justify-between gap-3 px-4 py-3 ${isOverdue ? "bg-destructive/5" : ""}`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    {isOverdue && (
                      <AlertTriangle className="h-3.5 w-3.5 text-destructive shrink-0" />
                    )}
                    {s.status === "pagata" && (
                      <CheckCircle2 className="h-3.5 w-3.5 text-green-600 shrink-0" />
                    )}
                    <span
                      className={`text-sm font-medium ${isOverdue ? "text-red-700" : ""}`}
                    >
                      {format(new Date(s.due_date), "dd/MM/yyyy", {
                        locale: dateFnsCampo(),
                      })}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5 truncate">
                    {s.description}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <span className="font-semibold text-sm">
                    {formatCurrency(Number(s.amount))}
                  </span>
                  {s.status === "annullata" ? (
                    <p className="text-xs text-muted-foreground">Annullata</p>
                  ) : s.status !== "pagata" && (
                    <p className="text-xs text-muted-foreground">{t("{remaining} res.", { remaining: formatCurrency(remaining) })}</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div className="hidden sm:block overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b">
                <th className="h-10 px-3 text-left text-xs font-medium text-muted-foreground">{t("Scadenza")}</th>
                <th className="h-10 px-3 text-left text-xs font-medium text-muted-foreground">{t("Descrizione")}</th>
                <th className="h-10 px-3 text-right text-xs font-medium text-muted-foreground">{t("Importo")}</th>
                <th className="h-10 px-3 text-right text-xs font-medium text-muted-foreground">{t("Residuo")}</th>
                <th className="h-10 px-3 text-left text-xs font-medium text-muted-foreground">{t("Stato")}</th>
              </tr>
            </thead>
            <tbody>
              {scadenze.map((s) => {
                const remaining = Number(s.amount) - Number(s.paid_amount);
                const isOverdue =
                  scadenzaPassata(s);
                return (
                  <tr
                    key={s.id}
                    className={`border-b ${isOverdue ? "bg-destructive/5" : ""}`}
                  >
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-1.5">
                        {isOverdue && (
                          <AlertTriangle className="h-3.5 w-3.5 text-destructive" />
                        )}
                        {s.status === "pagata" && (
                          <CheckCircle2 className="h-3.5 w-3.5 text-green-600" />
                        )}
                        {format(new Date(s.due_date), "dd/MM/yyyy", {
                          locale: dateFnsCampo(),
                        })}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 truncate max-w-[200px]">
                      {s.description}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {formatCurrency(Number(s.amount))}
                    </td>
                    <td className="px-3 py-2.5 text-right font-medium">
                      {s.status === "pagata" ? (
                        <Badge
                          variant="secondary"
                          className="border-transparent bg-emerald-50 font-normal text-emerald-700"
                        >
                          {t("Saldato")}
                        </Badge>
                      ) : s.status === "annullata" ? "—" : (
                        formatCurrency(remaining)
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge
                        variant="outline"
                        className={`text-xs font-normal ${isOverdue ? "border-transparent bg-red-50 text-red-700" : s.status === "pagata" ? "border-transparent bg-emerald-50 text-emerald-700" : ""}`}
                      >
                        {s.status === "pagata"
                          ? t("Pagata")
                          : s.status === "annullata"
                            ? "Annullata"
                          : isOverdue
                            ? t("Scaduta")
                            : s.status === "parziale"
                              ? t("Parziale")
                              : t("Aperta")}
                      </Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </>
      <div className="flex justify-end">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate("/azienda/scadenzario")}
        >
          <CalendarClock className="h-4 w-4 mr-1" /> {t("Vai a Scadenzario")}
        </Button>
      </div>
    </div>
  );
}

// ========== PRIMA NOTA TAB ==========
function PrimaNotaTab({
  entries,
  isLoading,
  navigate,
}: {
  entries: PrimaNotaRiga[];
  isLoading: boolean;
  navigate: NavigateFunction;
}) {
  const t = useT();
  if (isLoading)
    return (
      <div className="mt-4 space-y-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-14 w-full rounded-lg" />
        ))}
      </div>
    );
  if (entries.length === 0)
    return (
      <p className="text-center py-8 text-muted-foreground">
        {t("Nessun movimento.")}
      </p>
    );

  return (
    <div className="space-y-3">
      <>
        <div className="sm:hidden elenco-telefono divide-y overflow-hidden rounded-xl border bg-card">
          {entries.map((e) => (
            <div
              key={e.id}
              className="flex items-center justify-between gap-3 px-4 py-3"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">{e.description}</p>
                <p className="text-xs text-muted-foreground">
                  {format(new Date(e.entry_date), "dd/MM/yyyy", { locale: dateFnsCampo() })}{" "}
                  · {e.account_label || "—"}
                </p>
              </div>
              <span
                className={`font-semibold text-sm shrink-0 tabular-nums ${e.direction === "entrata" ? "text-green-700 dark:text-green-400" : "text-red-700"}`}
              >
                {e.direction === "uscita" ? "-" : "+"}
                {formatCurrency(Number(e.amount))}
              </span>
            </div>
          ))}
        </div>
        <div className="hidden sm:block overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b">
                <th className="h-10 px-3 text-left text-xs font-medium text-muted-foreground">{t("Data")}</th>
                <th className="h-10 px-3 text-left text-xs font-medium text-muted-foreground">{t("Descrizione")}</th>
                <th className="h-10 px-3 text-left text-xs font-medium text-muted-foreground">{t("Conto")}</th>
                <th className="h-10 px-3 text-right text-xs font-medium text-muted-foreground">{t("Importo")}</th>
                <th className="h-10 px-3 text-left text-xs font-medium text-muted-foreground">{t("Metodo")}</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id} className="border-b">
                  <td className="px-3 py-2.5">
                    {format(new Date(e.entry_date), "dd/MM/yyyy", {
                      locale: dateFnsCampo(),
                    })}
                  </td>
                  <td className="px-3 py-2.5 truncate max-w-[250px]">
                    {e.description}
                  </td>
                  <td className="px-3 py-2.5 text-xs text-muted-foreground capitalize">
                    {e.account_label || "—"}
                  </td>
                  <td className="px-3 py-2.5 text-right font-medium tabular-nums">
                    <span
                      className={
                        e.direction === "entrata"
                          ? "text-green-700 dark:text-green-400"
                          : "text-red-700"
                      }
                    >
                      {e.direction === "uscita" ? "-" : "+"}
                      {formatCurrency(Number(e.amount))}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-xs text-muted-foreground capitalize">
                    {e.payment_method || "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>
      <div className="flex justify-end">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate("/azienda/prima-nota")}
        >
          <BookOpen className="h-4 w-4 mr-1" /> {t("Vai a Prima Nota")}
        </Button>
      </div>
    </div>
  );
}

// ========== STATS TAB (with chart) ==========
function StatsTab({ primaNota }: { primaNota: PrimaNotaRiga[] }) {
  const t = useT();
  // Monthly spending chart (last 6 months)
  const monthlyData = useMemo(() => {
    const now = new Date();
    const months: { month: string; totale: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = subMonths(now, i);
      const key = format(d, "yyyy-MM");
      const label = format(d, "MMM yy", { locale: dateFnsCampo() });
      const tot = primaNota
        .filter(
          (e) => e.direction === "uscita" && e.entry_date?.startsWith(key),
        )
        .reduce((s: number, e) => s + Number(e.amount), 0);
      months.push({ month: label, totale: tot });
    }
    return months;
  }, [primaNota]);

  const hasChartData = monthlyData.some((m) => m.totale > 0);

  return (
    <div className="space-y-3">
      {/* Monthly spending chart */}
      {!hasChartData && (
        <p className="rounded-xl border bg-card px-3 py-8 text-center text-sm text-muted-foreground">
          Nessun pagamento a questo fornitore negli ultimi 6 mesi.
        </p>
      )}
      {hasChartData && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold text-[color:var(--blu)]">
              <BarChart3 className="h-4 w-4 text-orange-600 dark:text-orange-400" strokeWidth={1.75} aria-hidden="true" /> {t("Spesa mensile (ultimi 6 mesi)")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyData}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    className="stroke-border"
                  />
                  <XAxis
                    dataKey="month"
                    tick={{ fontSize: 12 }}
                    className="fill-muted-foreground"
                  />
                  <YAxis
                    tick={{ fontSize: 11 }}
                    tickFormatter={(v: number) => `${v.toLocaleString("it-IT", { useGrouping: true })} €`}
                    width={64}
                    className="fill-muted-foreground"
                  />
                  <Tooltip
                    formatter={(value: number) => [
                      formatCurrency(value),
                      t("Spesa"),
                    ]}
                    contentStyle={{ fontSize: 12 }}
                  />
                  <Bar
                    dataKey="totale"
                    isAnimationActive={false}
                    fill="hsl(var(--primary))"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// ========== EMBEDDED EXPORT (for Settings page) ==========
export function SuppliersOperational({
  puoModificare = true,
  incorporato = false,
  fornitoreId,
  onSeleziona,
  memoria,
}: {
  /** Dove la pagina ricorda ricerca e filtri mentre si guarda un fornitore. */
  memoria?: MemoriaElenco;
  fornitoreId?: string | null;
  onSeleziona?: (id: string | null) => void;
  /** Senza il permesso la scheda del fornitore si legge soltanto. */
  puoModificare?: boolean;
  /** Dentro le impostazioni il titolo «Fornitori» c'è già: qui non si ripete (e non c'è un secondo h1). */
  incorporato?: boolean;
} = {}) {
  const [locale, setLocale] = useState<string | null>(null);
  const selectedId = fornitoreId === undefined ? locale : fornitoreId;
  const setSelectedId = onSeleziona ?? setLocale;

  if (selectedId) {
    return (
      <SupplierDetail
        supplierId={selectedId}
        onBack={() => setSelectedId(null)}
        puoModificare={puoModificare}
        incorporato={incorporato}
      />
    );
  }
  return (
    <SuppliersList
      onSelectSupplier={(id) => setSelectedId(id)}
      memoria={memoria}
      incorporato={incorporato}
    />
  );
}

// ========== MAIN EXPORT ==========
export default function Suppliers() {
  const { id } = useParams();
  if (id) return <SupplierDetail supplierId={id} />;
  return <SuppliersList />;
}
