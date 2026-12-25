import { UniformSelect } from "@/components/ui/uniform-select";
import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  FileText,
  ShoppingCart,
  Send,
  Truck,
  HardHat,
  ClipboardCheck,
  RotateCcw,
  Save,
  RefreshCw,
  CopyCheck,
  Check,
  CalendarDays,
  CalendarRange,
  Receipt,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useDocumentPdfTemplates } from "@/hooks/useDocumentPdfTemplates";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import {
  TIPI_MODELLI_PDF,
  NOMI_MODELLI_PDF,
  RAGGRUPPAMENTI_PERIODO,
  aspettoDelModello,
  modelloPdfStandard,
  normalizzaModelloPdf,
  type ModelloPdf,
  type RaggruppamentoPeriodo,
  type SceltaClausola,
  type TipoModelloPdf,
} from "@/lib/modelliPdf/catalogo";
import {
  clausoleStandard,
  type TipoDocumentoOperativo,
} from "@/lib/documentiOperativi/modello";
import type { ModelloPdfSalvato } from "@/lib/modelliPdf/repository";
import { anteprimaModello, type EsempioAnteprima } from "@/lib/modelliPdf/anteprima";
import { elencaDocumentiVeri, leggiDocumentoVero } from "@/lib/modelliPdf/documentiVeri";
import { coloreNelPdf, sfondoLeggibile } from "@/lib/modelliPdf/colori";
import { leggiModelliPerDocumento } from "@/lib/condizioni/perDocumento";
import { PAGINA_CONDIZIONI } from "@/lib/condizioni/indirizzi";
import { createPdfPreviewUrl } from "@/lib/pdfPreviewSource";
import { PdfBlobLivePreviewPanel } from "@/components/shared/PdfBlobLivePreviewPanel";
import { LogoSizeControl } from "@/components/shared/LogoSizeControl";
import { LogoAlignmentControl } from "@/components/shared/LogoAlignmentControl";
import { DocumentEditorWorkspace } from "@/components/shared/DocumentEditorWorkspace";
import { DiscardDocumentDraft } from "@/components/shared/DiscardDocumentDraft";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
const ICONE = {
  materiali: ShoppingCart,
  richiesta: Send,
  servizi: HardHat,
  trasporti: Truck,
  economia: FileText,
  rapportino: ClipboardCheck,
  fine_lavori: Check,
  rendiconto_giorno: CalendarDays,
  rendiconto_periodo: CalendarRange,
  rendiconto_appalto: Receipt,
};
const DESCRIZIONI: Record<TipoModelloPdf, string> = {
  materiali: "Materiali, fornitore e consegna",
  richiesta: "Articoli e richiesta di quotazione",
  servizi: "Prestazioni e condizioni di lavoro",
  trasporti: "Viaggi, mezzi e quantità",
  economia: "Ore, lavorazioni e riepiloghi",
  rapportino: "Attività, squadra e foto",
  fine_lavori: "Lavori eseguiti e firme",
  rendiconto_giorno: "Un giorno di cantiere per il committente",
  rendiconto_periodo: "I giorni confermati, con il raggruppamento scelto",
  rendiconto_appalto: "SAL: cantieri, ritenuta a garanzia e netto",
};
/** I documenti raggruppati per chi li riceve: undici schede grandi spingevano l'editor sotto la prima schermata. */
const GRUPPI: { titolo: string; tipi: TipoModelloPdf[] }[] = [
  { titolo: "Acquisti", tipi: ["richiesta", "materiali", "servizi"] },
  { titolo: "Cantiere", tipi: ["rapportino", "fine_lavori", "trasporti", "economia"] },
  { titolo: "Per il committente", tipi: ["rendiconto_giorno", "rendiconto_periodo", "rendiconto_appalto"] },
];
/** Le condizioni d'acquisto dell'archivio si stampano solo su questi. */
const CON_CONDIZIONI_ACQUISTO: TipoModelloPdf[] = ["richiesta", "materiali", "servizi"];
/** Personalizzato = esce diverso dallo standard. Il vecchio «nome del modello» non si stampava da nessuna parte: non conta. */
const personalizzato = (tipo: TipoModelloPdf, modello: ModelloPdf) =>
  JSON.stringify({ ...modello, nome: "" }) !== JSON.stringify({ ...modelloPdfStandard(tipo), nome: "" });
/**
 * Che documento è, davvero, il modello (08/12/2026). I due rendiconti al committente sono
 * documenti di tipo `economia`: le clausole da mostrare qui sono le sue. Il rendiconto d'appalto
 * non passa dalle clausole: stampa solo le condizioni scritte a mano.
 */
const DOCUMENTO_DEL_MODELLO: Partial<Record<TipoModelloPdf, TipoDocumentoOperativo>> = {
  rendiconto_giorno: "economia",
  rendiconto_periodo: "economia",
};
const RAGGRUPPAMENTO_ETICHETTE: Record<RaggruppamentoPeriodo, string> = {
  giorno: "Per giorno · un blocco per giornata, col numero del rendiconto",
  persona: "Per persona · le ore di ciascuno insieme, i mezzi a parte",
  voce: "Per voce · le righe con la stessa descrizione insieme",
};
export default function SettingsModelliPdf() {
  const { effectiveCompany } = useAuth();
  return effectiveCompany ? <Libreria key={effectiveCompany.id} /> : null;
}
function Libreria() {
  const t = useT();
  const permissions = usePermissions();
  const query = useDocumentPdfTemplates();
  const [params, setParams] = useSearchParams();
  const richiesto = params.get("modello");
  const selected: TipoModelloPdf = TIPI_MODELLI_PDF.includes(richiesto as TipoModelloPdf)
    ? (richiesto as TipoModelloPdf)
    : "materiali";
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const conferma = useSettingsDraftGuard(dirty);
  const canEdit = permissions.isAdmin || permissions.canEditSettingsOrders;
  const record = query.data?.find((r) => r.document_type === selected);
  const select = (tipo: TipoModelloPdf) => {
    if (saving || tipo === selected || !conferma()) return;
    setDirty(false);
    setParams({ modello: tipo }, { replace: true });
  };
  // I testi si scrivono in un posto solo (07/11/2026): la vecchia scheda «Contratti» di questa pagina porta lì.
  if (richiesto === "contratti" && permissions.canViewCondizioni) return <Navigate to={PAGINA_CONDIZIONI} replace />;
  return (
    <div className="min-w-0 space-y-4" data-testid="modelli-pdf-pagina">
      {/* Su telefono una tendina: dieci righe spingevano l'editor sotto la prima schermata. */}
      <div className="sm:hidden">
        <Label htmlFor="pdf-documento" className="sr-only">{t("Documento")}</Label>
        <UniformSelect id="pdf-documento" value={selected} disabled={saving} onChange={(e) => select(e.target.value as TipoModelloPdf)}
          className="h-10 w-full rounded-md border bg-background px-3 text-sm">
          {GRUPPI.flatMap((gruppo) => gruppo.tipi).map((tipo) => (
            <option key={tipo} value={tipo}>{t(NOMI_MODELLI_PDF[tipo])}</option>
          ))}
        </UniformSelect>
      </div>
      <section aria-label={t("Libreria modelli PDF")} className="hidden gap-x-4 gap-y-3 rounded-xl border bg-card p-3 sm:grid sm:grid-cols-[repeat(auto-fit,minmax(max(14rem,30%),1fr))]">
        {GRUPPI.map((gruppo) => (
          <div key={gruppo.titolo} className="min-w-0">
            <h2 className="px-2 pb-1 text-xs font-medium text-muted-foreground">{t(gruppo.titolo)}</h2>
            <ul>
              {gruppo.tipi.map((tipo) => {
                const Icon = ICONE[tipo];
                const salvato = query.data?.find((r) => r.document_type === tipo);
                const custom = !!salvato && personalizzato(tipo, normalizzaModelloPdf(tipo, salvato.config));
                return (
                  <li key={tipo}>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => select(tipo)}
                      aria-pressed={selected === tipo}
                      title={t(DESCRIZIONI[tipo])}
                      className={cn(
                        "flex min-h-9 w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-primary",
                        selected === tipo && "bg-primary/10 font-medium text-primary hover:bg-primary/10",
                      )}
                    >
                      <Icon className={cn("h-4 w-4 shrink-0", selected !== tipo && "text-muted-foreground")} aria-hidden="true" />
                      <span className="min-w-0 flex-1">{t(NOMI_MODELLI_PDF[tipo])}</span>{" "}
                      <span className={cn("shrink-0 text-xs font-normal", custom ? "text-foreground" : "text-muted-foreground/70")}>
                        {custom ? t("Personalizzato") : t("Standard")}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        <p className="px-2 text-xs text-muted-foreground sm:col-span-full">
          {t("Le modifiche salvate valgono per i nuovi PDF: quelli già creati non cambiano.")}{" "}
          {permissions.canViewCondizioni && <>
            {t("I testi dei contratti si scrivono in")}{" "}
            <Link to={PAGINA_CONDIZIONI} className="font-medium text-foreground underline underline-offset-2">{t("Contratti e condizioni")}</Link>.
          </>}
        </p>
      </section>
      {query.isLoading ? (
        <Card>
          <CardContent className="p-8 text-sm text-slate-600">
            {t("Caricamento dei modelli aziendali…")}
          </CardContent>
        </Card>
      ) : query.error && !query.data ? (
        <Card>
          <CardContent className="space-y-3 p-6">
            <p role="alert">{t(query.error.message)}</p>
            <Button onClick={() => query.refetch()}>{t("Riprova caricamento")}</Button>
          </CardContent>
        </Card>
      ) : (
        <EditorModello
          key={selected}
          tipo={selected}
          record={record}
          altriModelli={(query.data ?? []).filter((modello) => modello.document_type !== selected)}
          canEdit={canEdit}
          onDirty={setDirty}
          onSaving={setSaving}
          save={query.save}
          applicaATutti={query.applicaATutti}
          vedeCondizioni={permissions.canViewCondizioni}
          reload={async () => {
            if (!conferma()) return false;
            const esito = await query.refetch();
            if (esito.isError) throw esito.error;
            return true;
          }}
        />
      )}
    </div>
  );
}
function EditorModello({
  tipo,
  record,
  altriModelli,
  canEdit,
  onDirty,
  onSaving,
  save,
  applicaATutti,
  vedeCondizioni,
  reload,
}: {
  tipo: TipoModelloPdf;
  record?: ModelloPdfSalvato;
  altriModelli: ModelloPdfSalvato[];
  canEdit: boolean;
  onDirty: (v: boolean) => void;
  onSaving: (v: boolean) => void;
  save: ReturnType<typeof useDocumentPdfTemplates>["save"];
  applicaATutti: ReturnType<typeof useDocumentPdfTemplates>["applicaATutti"];
  vedeCondizioni: boolean;
  reload: () => Promise<boolean>;
}) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const savingGuard = useRef(false);
  const [base, setBase] = useState(() =>
    normalizzaModelloPdf(tipo, record?.config),
  );
  const [draft, setDraft] = useState(base);
  const [operazione, setOperazione] = useState<"salva" | "ricarica" | "tutti" | null>(null);
  const busy = operazione !== null;
  const [error, setError] = useState("");
  const [version, setVersion] = useState(record?.updated_at ?? null);
  const [sezione, setSezione] = useState("aspetto");
  const [esempio, setEsempio] = useState<EsempioAnteprima | "vero">("prezzi");
  const [documentoScelto, setDocumentoScelto] = useState("");
  const dirty = JSON.stringify(draft) !== JSON.stringify(base);
  // La versione nuova arriva dal server (ricarica, aspetto applicato a tutti) e l'editor la prende senza rimontarsi:
  // prima si rimontava a ogni salvataggio e riportava alla prima scheda. Una bozza aperta non si tocca mai; se nel
  // frattempo il modello è cambiato, il salvataggio lo dice.
  const versioneServer = record?.updated_at ?? null;
  const viste = useRef(new Set([versioneServer]));
  useEffect(() => {
    if (dirty || busy || versioneServer === version || viste.current.has(versioneServer)) return;
    viste.current.add(versioneServer);
    const nuovo = normalizzaModelloPdf(tipo, record?.config);
    setBase(nuovo);
    setDraft(nuovo);
    setVersion(versioneServer);
  }, [busy, dirty, record?.config, tipo, version, versioneServer]);
  const scarta = () => {
    setDraft(base);
    setError("");
    onDirty(false);
  };
  const ricarica = async () => {
    if (savingGuard.current) return;
    savingGuard.current = true;
    setOperazione("ricarica");
    onSaving(true);
    try {
      if (await reload()) scarta();
    } catch {
      setError(t("Ricarica non riuscita. La bozza è ancora aperta."));
    } finally {
      savingGuard.current = false;
      setOperazione(null);
      onSaving(false);
    }
  };
  const patch = (value: Partial<ModelloPdf>) => {
    const next = { ...draft, ...value };
    setDraft(next);
    setError("");
    onDirty(JSON.stringify(next) !== JSON.stringify(base));
  };
  const salva = async () => {
    if (busy || !canEdit || savingGuard.current) return false;
    savingGuard.current = true;
    setOperazione("salva");
    onSaving(true);
    setError("");
    try {
      const r = await save(tipo, draft, version);
      const next = normalizzaModelloPdf(tipo, r.config);
      setBase(next);
      setDraft(next);
      setVersion(r.updated_at);
      viste.current.add(r.updated_at);
      onDirty(false);
      toast.success(t("Modello salvato per questa azienda"));
      return true;
    } catch (e) {
      setError(e instanceof Error ? t(e.message) : t("Salvataggio non riuscito."));
      return false;
    } finally {
      savingGuard.current = false;
      setOperazione(null);
      onSaving(false);
    }
  };
  const suTutti = async () => {
    // Prima questo documento, coi suoi testi; poi il solo aspetto sugli altri nove.
    if (dirty && !(await salva())) return;
    savingGuard.current = true;
    setOperazione("tutti");
    onSaving(true);
    try {
      const { aggiornati, falliti } = await applicaATutti(tipo, draft);
      if (falliti.length)
        setError(t("Aspetto non applicato a: {elenco}. Riprova.", { elenco: falliti.map((f) => t(NOMI_MODELLI_PDF[f])).join(", ") }));
      else if (aggiornati.length) toast.success(t("Aspetto applicato a tutti i documenti"));
      else toast.info(t("Tutti i documenti hanno già questo aspetto"));
    } catch (e) {
      setError(e instanceof Error ? t(e.message) : t("Salvataggio non riuscito."));
    } finally {
      savingGuard.current = false;
      setOperazione(null);
      onSaving(false);
    }
  };
  // «Un tuo documento»: si leggono solo quando servono, l'ultimo per primo.
  const veri = useQuery({
    queryKey: ["modelli-pdf-documenti-veri", effectiveCompany?.id, tipo],
    queryFn: () => elencaDocumentiVeri(effectiveCompany!.id, tipo),
    enabled: esempio === "vero" && !!effectiveCompany,
    staleTime: 60_000,
  });
  const idVero = veri.data?.some((d) => d.id === documentoScelto) ? documentoScelto : veri.data?.[0]?.id ?? "";
  // Il raggruppamento in prova cambia le righe del rendiconto di periodo: gli altri campi solo l'aspetto.
  const raggruppamento = tipo === "rendiconto_periodo" ? draft.raggruppamentoPeriodo : "giorno";
  const contenuto = useQuery({
    queryKey: ["modelli-pdf-documento-vero", effectiveCompany?.id, tipo, idVero, raggruppamento],
    queryFn: () => leggiDocumentoVero(effectiveCompany!, tipo, idVero, raggruppamento),
    enabled: esempio === "vero" && !!effectiveCompany && !!idVero,
    staleTime: 60_000,
    retry: false,
  });
  const erroreVero = veri.error ?? contenuto.error;
  const pronto = esempio !== "vero" || !!contenuto.data;
  const render = async () =>
    createPdfPreviewUrl(await (esempio === "vero"
      ? anteprimaModello(tipo, draft, effectiveCompany!, "prezzi", contenuto.data)
      : anteprimaModello(tipo, draft, effectiveCompany!, esempio)));
  const isRapporto = tipo === "rapportino" || tipo === "fine_lavori";
  // Il rendiconto d'appalto ha un suo generatore e non stampa le clausole standard: solo le condizioni.
  const clausole = isRapporto || tipo === "rendiconto_appalto"
    ? []
    : clausoleStandard(DOCUMENTO_DEL_MODELLO[tipo] ?? (tipo as TipoDocumentoOperativo));
  // Il riquadro delle righe da compilare esiste solo dove il documento può partire senza prezzi.
  const haDaIndicare =
    tipo === "richiesta" || tipo === "materiali" || tipo === "servizi";
  const haSenzaPrezzi = tipo === "materiali" || tipo === "servizi";
  const colore = coloreNelPdf(draft.colore, effectiveCompany!);
  const patchClausola = (id: string, value: Partial<SceltaClausola>) => {
    const unite = { ...(draft.clausole[id] ?? {}), ...value };
    const pulita: SceltaClausola = {};
    if (unite.attiva === false) pulita.attiva = false;
    if (unite.testo) pulita.testo = unite.testo;
    const clausole = { ...draft.clausole };
    if (Object.keys(pulita).length) clausole[id] = pulita;
    else delete clausole[id];
    patch({ clausole });
  };
  return (
    <div className="min-w-0 space-y-4">
      {/* Resta in vista mentre si scorrono i campi: nome del documento, stato e salvataggio. */}
      <div className="sticky top-0 z-20 space-y-2 rounded-xl border bg-card px-4 py-2.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {/* Sotto i 14rem i pulsanti vanno a capo: con le due colonne di menu il nome finiva sotto «Ricarica». */}
          <div className="min-w-0 flex-[1_1_14rem]">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold">{t(NOMI_MODELLI_PDF[tipo])}</h2>
              <Badge aria-live="polite" variant={dirty ? "outline" : "secondary"}>
                {dirty
                  ? t("Modifiche da salvare")
                  : personalizzato(tipo, base)
                    ? t("Personalizzato")
                    : t("Standard")}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground max-sm:hidden">{t(DESCRIZIONI[tipo])}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={ricarica} aria-label={t("Ricarica")}>
              <RefreshCw className={cn("h-4 w-4 sm:mr-1.5", operazione === "ricarica" && "animate-spin")} aria-hidden="true" />
              <span className="max-sm:hidden">{operazione === "ricarica" ? t("Ricarico…") : t("Ricarica")}</span>
            </Button>
            {canEdit && <div className={cn(!dirty && "max-sm:hidden")}><DiscardDocumentDraft disabled={!dirty || busy} onDiscard={scarta} /></div>}
            <Button type="button" size="sm" onClick={salva} disabled={!canEdit || !dirty || busy}>
              <Save className="mr-1.5 h-4 w-4" aria-hidden="true" />
              {operazione === "salva" ? t("Salvataggio…") : t("Salva modello")}
            </Button>
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      </div>
      <DocumentEditorWorkspace colonne="xl:grid-cols-[minmax(0,.95fr)_minmax(0,1.05fr)]"
        previewClassName="xl:sticky xl:top-24"
        editor={<Card>
        <CardContent className="space-y-4 p-4 sm:p-5">
          {!canEdit && (
            <p
              role="status"
              className="rounded-lg bg-orange-50 p-3 text-sm text-orange-900"
            >
              {t("Puoi consultare i modelli. Per modificarli serve il permesso di modifica delle impostazioni cantieri.")}
            </p>
          )}
          <Tabs value={sezione} onValueChange={setSezione}>
            <TabsList className="mb-3 flex h-auto flex-wrap justify-start gap-1">
              <TabsTrigger value="aspetto">{t("Aspetto e logo")}</TabsTrigger>
              <TabsTrigger value="contenuti">{t("Testi e condizioni")}</TabsTrigger>
              <TabsTrigger value="chiusura">{isRapporto ? t("Piè di pagina") : t("Firma e piè di pagina")}</TabsTrigger>
            </TabsList>
            <TabsContent value="aspetto">
            <fieldset disabled={!canEdit || busy} className="min-w-0 space-y-5">
            <div className="space-y-2">
              <Label htmlFor="pdf-titolo">{t("Titolo nel PDF")}</Label>
              <Input
                id="pdf-titolo"
                placeholder={t("Titolo standard del documento")}
                maxLength={70}
                value={draft.titolo}
                onChange={(e) => patch({ titolo: e.target.value })}
              />
              <p className="text-xs text-slate-500">
                {t("Lascia vuoto per usare il titolo originale.")}
              </p>
            </div>
            <div className="space-y-3">
              <div>
                <h3 className="text-sm font-medium">{t("Stile di partenza")}</h3>
                <p className="text-xs text-muted-foreground">{t("Imposta colori, carattere e margini insieme. I testi già scritti restano tuoi.")}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    [
                      "Moderno",
                      {
                        colore: "#1f3a5d",
                        coloreRiquadri: "#eef3f8",
                        carattere: "helvetica",
                        margine: 14,
                        dimensioneTesto: 9,
                        righeAlternate: true,
                      },
                    ],
                    [
                      "Classico",
                      {
                        colore: "#343434",
                        coloreRiquadri: "#f3f1ed",
                        carattere: "times",
                        margine: 18,
                        dimensioneTesto: 10,
                        righeAlternate: false,
                      },
                    ],
                    [
                      "Tecnico",
                      {
                        colore: "#165c55",
                        coloreRiquadri: "#edf5f3",
                        carattere: "courier",
                        margine: 10,
                        dimensioneTesto: 8,
                        righeAlternate: true,
                      },
                    ],
                  ] as const
                ).map(([nome, stile]) => (
                  <Button
                    key={nome}
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => patch(stile)}
                  >
                    {t(nome)}
                  </Button>
                ))}
              </div>
              {altriModelli.length > 0 && (
                <div className="space-y-2 border-t pt-3">
                  <Label htmlFor="pdf-copia-aspetto">{t("Copia l’impaginazione da")}</Label>
                  <UniformSelect id="pdf-copia-aspetto" value="" onChange={(e) => {
                    const sorgente = altriModelli.find((modello) => modello.document_type === e.target.value);
                    if (sorgente) patch(aspettoDelModello(normalizzaModelloPdf(sorgente.document_type, sorgente.config)));
                  }} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
                    <option value="">{t("Scegli un modello salvato")}</option>
                    {altriModelli.map((modello) => <option key={modello.document_type} value={modello.document_type}>
                      {t(NOMI_MODELLI_PDF[modello.document_type])}
                    </option>)}
                  </UniformSelect>
                  <p className="text-xs text-muted-foreground">{t("Applica colori, carattere, margini, logo e numerazione alla bozza.")}</p>
                </div>
              )}
            </div>
            <div className="space-y-3 border-t pt-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="pdf-colore">{t("Colore principale")}</Label>
                  <div className="flex items-center gap-2">
                    <Input
                      id="pdf-colore"
                      type="color"
                      className="h-10 w-16 p-1"
                      value={(draft.colore || colore.effettivo).toLowerCase()}
                      onChange={(e) => patch({ colore: e.target.value })}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={!draft.colore}
                      onClick={() => patch({ colore: "" })}
                    >
                      {t("Colore dell’azienda")}
                    </Button>
                  </div>
                  {colore.motivo && (
                    <p role="status" className="text-xs text-orange-800">
                      {colore.motivo === "veste"
                        ? t("La tua azienda ha documenti con una grafica propria: il colore resta quello.")
                        : t("Troppo chiaro per leggersi sul bianco: nel PDF esce il colore standard.")}
                    </p>
                  )}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pdf-carattere">{t("Carattere")}</Label>
                  <UniformSelect
                    id="pdf-carattere"
                    className="h-10 w-full rounded-md border bg-white px-3 text-sm"
                    value={draft.carattere}
                    onChange={(e) =>
                      patch({
                        carattere: e.target.value as ModelloPdf["carattere"],
                      })
                    }
                  >
                    <option value="helvetica">{t("Helvetica · moderno")}</option>
                    <option value="times">{t("Times · classico")}</option>
                    <option value="courier">{t("Courier · tecnico")}</option>
                  </UniformSelect>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pdf-margini">{t("Margini laterali")}</Label>
                  <UniformSelect
                    id="pdf-margini"
                    className="h-10 w-full rounded-md border bg-white px-3 text-sm"
                    value={draft.margine}
                    onChange={(e) => patch({ margine: Number(e.target.value) })}
                  >
                    <option value={0}>{t("Standard")}</option>
                    <option value={10}>{t("Stretti · 10 mm")}</option>
                    <option value={14}>{t("Medi · 14 mm")}</option>
                    <option value={18}>{t("Ampi · 18 mm")}</option>
                  </UniformSelect>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pdf-dimensione">
                    {t("Dimensione testi liberi")}
                  </Label>
                  <UniformSelect
                    id="pdf-dimensione"
                    className="h-10 w-full rounded-md border bg-white px-3 text-sm"
                    value={draft.dimensioneTesto}
                    onChange={(e) =>
                      patch({ dimensioneTesto: Number(e.target.value) })
                    }
                  >
                    <option value={0}>{t("Standard")}</option>
                    <option value={8}>{t("Compatta · 8 pt")}</option>
                    <option value={9}>{t("Media · 9 pt")}</option>
                    <option value={10}>{t("Grande · 10 pt")}</option>
                  </UniformSelect>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pdf-riquadri">
                    {t("Sfondo riquadri e tabelle")}
                  </Label>
                  <div className="flex gap-2">
                    <Input
                      id="pdf-riquadri"
                      type="color"
                      className="h-10 w-16 p-1"
                      value={draft.coloreRiquadri || "#f1f4f8"}
                      onChange={(e) =>
                        patch({ coloreRiquadri: e.target.value })
                      }
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={!draft.coloreRiquadri}
                      onClick={() => patch({ coloreRiquadri: "" })}
                    >
                      {t("Standard")}
                    </Button>
                  </div>
                  {!sfondoLeggibile(draft.coloreRiquadri) && (
                    <p role="status" className="text-xs text-orange-800">
                      {t("Tinta troppo scura: le scritte nei riquadri non si leggono bene.")}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="pdf-righe">{t("Righe alternate nelle tabelle")}</Label>
                <Switch
                  id="pdf-righe"
                  checked={draft.righeAlternate}
                  onCheckedChange={(value) => patch({ righeAlternate: value })}
                />
              </div>
            </div>
            <div className="space-y-4 border-t pt-4">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="pdf-logo">{t("Mostra il logo aziendale")}</Label>
                <Switch id="pdf-logo" checked={draft.mostraLogo}
                  onCheckedChange={(mostraLogo) => patch({ mostraLogo })} />
              </div>
              {draft.mostraLogo && <>
                <LogoSizeControl value={draft.scalaLogo} onChange={(scalaLogo) => patch({ scalaLogo })} />
                <LogoAlignmentControl value={draft.allineamentoLogo} onChange={(allineamentoLogo) => patch({ allineamentoLogo })} />
              </>}
            </div>
            {tipo === "rendiconto_periodo" && (
              <div className="space-y-2 rounded-xl border bg-muted/40 p-4">
                <Label htmlFor="pdf-raggruppamento">{t("Come raggruppare le righe")}</Label>
                <UniformSelect
                  id="pdf-raggruppamento"
                  className="h-10 w-full rounded-md border bg-white px-3 text-sm"
                  value={draft.raggruppamentoPeriodo}
                  onChange={(e) => patch({ raggruppamentoPeriodo: e.target.value as RaggruppamentoPeriodo })}
                >
                  {RAGGRUPPAMENTI_PERIODO.map((r) => (
                    <option key={r} value={r}>{t(RAGGRUPPAMENTO_ETICHETTE[r])}</option>
                  ))}
                </UniformSelect>
                <p className="text-xs text-slate-500">
                  {t("Fuori dal raggruppamento per giorno la data del singolo giorno si legge in testa alla nota della riga.")}
                </p>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 border-t pt-4">
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button type="button" variant="outline" size="sm">
                    <CopyCheck className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    {operazione === "tutti" ? t("Salvataggio…") : t("Usa questo aspetto su tutti i documenti")}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{t("Usare questo aspetto su tutti i documenti?")}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {t("Colori, carattere, logo, margini e numeri di pagina diventano questi su tutti i documenti dell’elenco, anche su quelli già personalizzati. Titoli, testi e firme di ciascuno non cambiano.")}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
                    <AlertDialogAction onClick={() => void suTutti()}>{t("Applica a tutti")}</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
              <Button type="button" variant="ghost" size="sm" title={t("Riporta stile e testi ai valori iniziali nella bozza.")} onClick={() => patch(modelloPdfStandard(tipo))}>
                <RotateCcw className="mr-1.5 h-4 w-4" aria-hidden="true" />{t("Ripristina standard")}
              </Button>
            </div>
            </fieldset>
            </TabsContent>
            <TabsContent value="chiusura">
            <fieldset disabled={!canEdit || busy} className="min-w-0 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="pdf-numerazione">{t("Numeri di pagina")}</Label>
                <Switch
                  id="pdf-numerazione"
                  checked={draft.numerazione}
                  onCheckedChange={(value) => patch({ numerazione: value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="pdf-nota-pagina">{t("Nota su ogni pagina")}</Label>
                <Input
                  id="pdf-nota-pagina"
                  maxLength={100}
                  placeholder={t("Es. Ufficio acquisti · acquisti@azienda.it")}
                  value={draft.notaPagina}
                  onChange={(e) => patch({ notaPagina: e.target.value })}
                />
                <p className="text-xs text-slate-500">
                  {t("Una riga aggiuntiva sotto i dati aziendali, che restano nel piè di pagina.")}
                </p>
              </div>
            {!isRapporto && (
              <>
                <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
                  <Label htmlFor="pdf-firma">{t("Spazio per l’accettazione")}</Label>
                  <Switch id="pdf-firma" checked={draft.mostraFirma}
                    onCheckedChange={(mostraFirma) => patch({ mostraFirma })} />
                </div>
                {draft.mostraFirma && (
                  <div className="space-y-2">
                    <Label htmlFor="pdf-etichetta-firma">{t("Dicitura della firma")}</Label>
                    <Input id="pdf-etichetta-firma" maxLength={90} placeholder={t("Dicitura standard")}
                      value={draft.etichettaFirma} onChange={(e) => patch({ etichettaFirma: e.target.value })} />
                  </div>
                )}
              </>
            )}
            </fieldset>
            </TabsContent>
            <TabsContent value="contenuti">
            <fieldset disabled={!canEdit || busy} className="min-w-0 space-y-5">
            <div className="space-y-2">
              <Label htmlFor="pdf-introduzione">{t("Testo introduttivo")}</Label>
              <Textarea
                id="pdf-introduzione"
                rows={3}
                maxLength={1200}
                placeholder={t("Un messaggio prima dei dati del documento…")}
                value={draft.introduzione}
                onChange={(e) => patch({ introduzione: e.target.value })}
              />
            </div>
            {clausole.length > 0 && (
              <div className="space-y-3 rounded-xl border bg-slate-50/60 p-4">
                <div>
                  <h3 className="font-medium">{t("Condizioni stampate sul documento")}</h3>
                  <p className="text-xs text-slate-500">
                    {t("Spegni l’interruttore per non stamparle. Il testo si può riscrivere:")} <code>{"{riferimento}"}</code> {t("diventa «numero dell’ordine - Commessa …»,")} <code>{"{numero}"}</code> {t("e")}{" "}
                    <code>{"{commessa}"}</code> {t("solo l’uno o l’altra.")}
                  </p>
                </div>
                {draft.condizioni.trim() && (
                  <p role="status" className="text-xs text-orange-800">
                    {t("Ora non si stampano: al loro posto escono le condizioni scritte più sotto.")}
                  </p>
                )}
                {clausole.map((c) => {
                  // Le condizioni proprie prendono il posto di tutte, tranne la dicitura sui prezzi da confermare.
                  const sostituita = !!draft.condizioni.trim() && !c.soloSenzaPrezzi;
                  const scelta = draft.clausole[c.id] ?? {};
                  const attiva = scelta.attiva !== false;
                  return (
                    <div
                      key={c.id}
                      className={cn("space-y-2 rounded-lg border bg-white p-3", sostituita && "opacity-60")}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <Label
                          htmlFor={`pdf-clausola-${c.id}`}
                          className="text-sm"
                        >
                          {t(c.etichetta)}
                        </Label>
                        <Switch
                          id={`pdf-clausola-${c.id}`}
                          checked={attiva}
                          disabled={sostituita}
                          onCheckedChange={(value) =>
                            patchClausola(c.id, { attiva: value })
                          }
                        />
                      </div>
                      {attiva && (
                        <Textarea
                          aria-label={t("Testo della clausola {etichetta}", { etichetta: t(c.etichetta) })}
                          rows={2}
                          disabled={sostituita}
                          maxLength={600}
                          placeholder={c.testo}
                          value={scelta.testo ?? ""}
                          onChange={(e) =>
                            patchClausola(c.id, { testo: e.target.value })
                          }
                        />
                      )}
                      {c.soloSenzaPrezzi && (
                        <p className="text-xs text-slate-500">
                          {t("Compare solo sui documenti inviati senza prezzi.")}
                        </p>
                      )}
                    </div>
                  );
                })}
                {haDaIndicare && (
                  <div className="flex items-center justify-between gap-3 rounded-lg border bg-white p-3">
                    <div className="min-w-0">
                      <Label htmlFor="pdf-da-indicare" className="text-sm">
                        {tipo === "richiesta" ? t("Riquadro «Da indicare nella vostra offerta»") : t("Riquadro «Da indicare nella vostra conferma»")}
                      </Label>
                      <p className="mt-1 text-xs text-slate-500">
                        {t("Le righe vuote per tempi di consegna, validità dell’offerta e trasporto. Solo sui documenti senza prezzi.")}
                      </p>
                    </div>
                    <Switch
                      id="pdf-da-indicare"
                      checked={draft.mostraDaIndicare}
                      onCheckedChange={(value) =>
                        patch({ mostraDaIndicare: value })
                      }
                    />
                  </div>
                )}
              </div>
            )}
            {!isRapporto && (
              <div className="space-y-2">
                <Label htmlFor="pdf-condizioni">
                  {clausole.length ? t("Condizioni predefinite (sostituiscono le clausole)") : t("Condizioni stampate sul documento")}
                </Label>
                <Textarea
                  id="pdf-condizioni"
                  rows={5}
                  maxLength={4000}
                  placeholder={clausole.length ? t("Lascia vuoto per usare le clausole qui sopra…") : t("Lascia vuoto per non stamparle…")}
                  value={draft.condizioni}
                  onChange={(e) => patch({ condizioni: e.target.value })}
                />
                {clausole.length > 0 && <p className="text-xs text-slate-500">
                  {t("Se scrivi qui, questo testo prende il posto di tutte le clausole qui sopra. Le condizioni scritte sul singolo documento hanno comunque la precedenza.")}
                </p>}
              </div>
            )}
            {CON_CONDIZIONI_ACQUISTO.includes(tipo) && <CondizioniAcquisto companyId={effectiveCompany!.id} apribile={vedeCondizioni} />}
            <div className="space-y-2">
              <Label htmlFor="pdf-conclusione">{t("Testo conclusivo")}</Label>
              <Textarea
                id="pdf-conclusione"
                rows={3}
                maxLength={1200}
                placeholder={t("Ringraziamenti, istruzioni o indicazioni finali…")}
                value={draft.conclusione}
                onChange={(e) => patch({ conclusione: e.target.value })}
              />
            </div>
          </fieldset>
          <div className="rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
            {isRapporto
              ? t("Attività, foto e firme registrate restano collegate al rapportino originale. I dati aziendali sono riportati in basso, su massimo due righe.")
              : t("Fornitore, commessa, destinazione e importi vengono compilati dal documento. I dati aziendali sono riportati nel piè di pagina, su massimo due righe.")}
          </div>
          </TabsContent>
          </Tabs>
        </CardContent>
      </Card>}
        anteprima={<section aria-label={t("Anteprima del modello")} className="space-y-2">
        <div role="group" aria-label={t("Documento nell’anteprima")} className="flex flex-wrap gap-1">
          {([
            ["prezzi", haSenzaPrezzi ? "Con prezzi" : "Una pagina"],
            ...(haSenzaPrezzi ? [["senza_prezzi", "Senza prezzi"]] : []),
            ["lungo", "Più pagine"],
            ["vero", "Un tuo documento"],
          ] as [EsempioAnteprima | "vero", string][]).map(([valore, nome]) => (
            <Button key={valore} type="button" size="sm" variant={esempio === valore ? "secondary" : "ghost"}
              aria-pressed={esempio === valore} onClick={() => setEsempio(valore)}>{t(nome)}</Button>
          ))}
        </div>
        {esempio === "vero" && !!veri.data?.length && (
          <div className="space-y-1">
            <Label htmlFor="pdf-documento-vero" className="sr-only">{t("Scegli il documento")}</Label>
            <UniformSelect id="pdf-documento-vero" value={idVero} onChange={(e) => setDocumentoScelto(e.target.value)}
              className="h-9 w-full rounded-md border bg-background px-3 text-sm">
              {veri.data.map((d) => <option key={d.id} value={d.id}>{d.nome}</option>)}
            </UniformSelect>
            <p className="text-xs text-muted-foreground">
              {tipo === "trasporti"
                ? t("I rendiconti dei viaggi prendono solo l’aspetto: titolo e testi valgono per i rapporti compilati a mano.")
                : t("È una prova: il documento originale non cambia e non parte niente.")}
            </p>
          </div>
        )}
        <div className="h-[72dvh] min-h-[380px] overflow-hidden rounded-xl border bg-card">
          {pronto ? <PdfBlobLivePreviewPanel
            renderBlobUrl={render}
            depsKey={JSON.stringify([
              effectiveCompany?.id,
              effectiveCompany?.logo_url,
              tipo,
              // Il nome non si stampa: da solo non deve rigenerare il PDF.
              { ...draft, nome: "" },
              esempio,
              ...(esempio === "vero" ? [idVero, contenuto.dataUpdatedAt] : []),
            ])}
            downloadFileName={`anteprima-${tipo}.pdf`}
            showDownloadOnMobile
            headerLabel={esempio === "vero" ? t("PDF di prova con un tuo documento") : t("PDF con dati di esempio")}
            debounceMs={650}
          /> : (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground">
              {erroreVero ? <>
                <p role="alert">{t(erroreVero.message)}</p>
                <Button type="button" size="sm" variant="outline" onClick={() => void (veri.isError ? veri : contenuto).refetch()}>{t("Riprova")}</Button>
              </> : veri.data?.length === 0
                ? <p role="status">{t("Non ci sono ancora documenti di questo tipo da mostrare.")}</p>
                : <p role="status">{t("Lettura del documento…")}</p>}
            </div>
          )}
        </div>
      </section>}
      />
    </div>
  );
}
/** Quali condizioni d'acquisto finiscono in coda a ordini e richieste: si scrivono altrove, ma qui se ne vede l'effetto. */
function CondizioniAcquisto({ companyId, apribile }: { companyId: string; apribile: boolean }) {
  const t = useT();
  const { data, isError } = useQuery({
    queryKey: ["modelli-pdf-condizioni-acquisto", companyId],
    queryFn: async () => (await leggiModelliPerDocumento(companyId, "acquisto")).find((m) => m.predefinito)?.nome ?? null,
    staleTime: 60_000,
  });
  if (data === undefined && !isError) return null;
  return (
    <p className="text-xs text-muted-foreground">
      {isError
        ? t("Le condizioni d’acquisto non si leggono in questo momento.")
        : data
          ? t("In coda si stampano anche le condizioni d’acquisto «{nome}».", { nome: data })
          : t("Puoi aggiungere in coda le tue condizioni d’acquisto.")}{" "}
      {apribile && <Link to={PAGINA_CONDIZIONI} className="font-medium text-foreground underline underline-offset-2">{t("Apri Contratti e condizioni")}</Link>}
    </p>
  );
}
