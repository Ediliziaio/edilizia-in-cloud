import { moduleSourceTag } from "@/lib/moduli/quoteBridge";
import { parseQuoteVersionSnapshot } from "@/lib/quotes/versionSnapshot";
import { lazy, Suspense, useState, useEffect, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import {
  AlertTriangle, ArrowUpRight, Briefcase, CheckCircle2, ChevronDown, FileSignature, Handshake, Mail, Phone, Target, XCircle,
} from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency as eur } from "@/lib/formatters";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { FaseCommerciale } from "./FaseCommerciale";
import type { ModuloCommessa } from "@/lib/moduli/convertiInCommessa";
import { Button } from "@/components/ui/button";
import { CronologiaInvii } from "./CronologiaInvii";
import { LinkedTasks } from "@/components/tasks/LinkedTasks";
import { useAuth } from "@/contexts/AuthContext";
import type { PreventivoTipo, UnifiedRow, UnifiedStato } from "./UnifiedPreventiviList";
import { pianoSpostamentoPreventivo } from "@/lib/preventivi/spostamentoPipeline";
import { salvaNotaInterna, useCommessaDelPreventivo, useDatiProgetto } from "./datiAnteprimaHub";

const FirmatoSuCartaDialog = lazy(() => import("./FirmatoSuCarta").then((m) => ({ default: m.FirmatoSuCartaDialog })));

function Pdf({ path }: { path: string }) {
  const [url, set] = useState<string>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    let active = true,
      href = "";
    void (async () => {
      try {
        const { data, error } = await supabase.storage.from("quote-pdfs").download(path);
        if (error || !data || (await data.slice(0, 5).text()) !== "%PDF-") throw Error();
        if (active) {
          href = URL.createObjectURL(new Blob([data], { type: "application/pdf" }));
          set(href);
        }
      } catch {
        if (active) fail(true);
      }
    })();
    return () => {
      active = false;
      if (href) URL.revokeObjectURL(href);
    };
  }, [path]);
  const t = useT();
  if (!url) return <p role="status">{failed ? t("PDF non disponibile") : t("Caricamento…")}</p>;
  return (
    <>
      <a href={url} target="_blank" rel="noopener noreferrer" className="underline">
        {t("Apri PDF")}
      </a>
      <iframe title={t("Anteprima PDF")} className="mt-2 h-[50vh] w-full rounded-lg border" src={url} />
    </>
  );
}
const moduli: Record<string, string> = {
  serramenti: "sr",
  ristrutturazione: "rst",
  bagni: "bagni",
  tetti: "tetti",
  climatizzazione: "clm",
  elettrico: "ele",
  termoidraulico: "idr",
  pavimenti: "pav",
  piscine: "pis",
  computo: "computo",
};
function Confronto({ company, id, total }: { company: string; id: string; total: number | null }) {
  const t = useT();
  const [open, show] = useState(false);
  const versions = useQuery({
    queryKey: ["hub-versioni", company, id],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("quote_versions")
        .select("id,version_num,snapshot,created_at")
        .eq("company_id", company)
        .eq("quote_id", id)
        .order("version_num", { ascending: false });
      if (error) throw error;
      return data.map((r) => ({
        id: r.id,
        n: r.version_num,
        date: r.created_at,
        total: parseQuoteVersionSnapshot(r.snapshot).quote.total,
      }));
    },
  });
  return (
    <div>
      <Button variant="outline" aria-expanded={open} onClick={() => show(!open)}>
        {t("Confronta versioni")}
      </Button>
      {open && (
        <div className="mt-2 space-y-2 rounded-lg border p-3">
          <p className="text-xs text-muted-foreground">
            {t("Totale precedente")} → {t("Totale")}
          </p>
          {versions.isError
            ? t("Errore nel caricamento dei dati")
            : versions.isLoading
              ? t("Caricamento…")
              : !versions.data?.length
                ? "—"
                : versions.data.map((v) => (
                    <div
                      key={v.id}
                      className="flex flex-wrap justify-between gap-1 border-t pt-2 tabular-nums"
                    >
                      <span>
                        v{v.n} · {new Date(v.date).toLocaleDateString("it-IT")}
                      </span>
                      <b>
                        {v.total != null ? eur(v.total) : "—"} → {total != null ? eur(total) : "—"}
                      </b>
                      {total != null && v.total != null && <span>Δ {eur(total - v.total)}</span>}
                    </div>
                  ))}
        </div>
      )}
    </div>
  );
}

/** Il modulo dietro a ogni tipo di preventivo: stato commerciale e «Firmato su carta». */
const moduloCommessa: Partial<Record<PreventivoTipo, ModuloCommessa>> = {
  serramenti: "sr",
  fotovoltaico: "fv",
  ristrutturazione: "rst",
  bagni: "bagni",
  tetti: "tetti",
  climatizzazione: "clm",
  elettrico: "ele",
  termoidraulico: "idr",
  pavimenti: "pav",
  piscine: "pis",
};
type Targa = { label: string; className: string };
const giorno = (d?: string | null) => (d ? new Date(d).toLocaleDateString("it-IT") : null);
const momento = (d?: string | null) =>
  d ? new Date(d).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" }) : null;
const DESTINAZIONI: UnifiedStato[] = ["bozza", "in_corso", "perso", "altro"];

function Sezione({ titolo, azione, children, className }: { titolo: string; azione?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("space-y-2", className)}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{titolo}</h3>
        {azione}
      </div>
      {children}
    </section>
  );
}

function Numero({ label, valore, nota, tono }: { label: string; valore: ReactNode; nota?: ReactNode; tono?: "attenzione" }) {
  return (
    <div className="min-w-0 px-4 py-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 truncate text-lg font-semibold tabular-nums">{valore}</dd>
      {nota && <dd className={cn("text-xs", tono === "attenzione" ? "text-amber-700" : "text-muted-foreground")}>{nota}</dd>}
    </div>
  );
}

/**
 * «Segna come vinto»: due strade, dette chiaramente. Il vinto senza firma è una scelta voluta
 * (accordo a voce, contratto fuori dall'app) e resta riconoscibile; con un foglio firmato si usa
 * «Firmato su carta», che lo rende un contratto vero.
 */
function SegnaVinto({
  r, aperto, chiudi, senzaFirma, conCarta, conferma,
}: {
  r: UnifiedRow;
  aperto: boolean;
  chiudi: () => void;
  senzaFirma: boolean;
  conCarta: boolean;
  conferma: (modo: "senza-firma" | "carta") => Promise<void>;
}) {
  const t = useT();
  const [salva, inCorso] = useState(false);
  const modulo = r.tipo !== "classico";
  return (
    <Dialog open={aperto} onOpenChange={(v) => !v && !salva && chiudi()}>
      <DialogContent ampiezza="conferma">
        <DialogHeader>
          <DialogTitle>{t("Segna come vinto")}</DialogTitle>
          <DialogDescription>{t("{numero} · {cliente}. Come l'hai chiuso?", { numero: r.numero, cliente: r.cliente })}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          {senzaFirma && (
            <button
              type="button"
              disabled={salva}
              className="flex gap-3 rounded-lg border p-4 text-left transition hover:border-emerald-400 hover:bg-emerald-50/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
              onClick={async () => {
                inCorso(true);
                try {
                  await conferma("senza-firma");
                } finally {
                  inCorso(false);
                }
              }}
            >
              <Handshake className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
              <span>
                <span className="block font-semibold">{salva ? t("Salvataggio…") : t("Vinto senza firma nel sistema")}</span>
                <span className="mt-1 block text-sm text-muted-foreground">
                  {t("Accordo a voce o contratto firmato fuori dall'app. Il preventivo passa in «Vinto» e resta scritto che non c'è la firma del cliente.")}
                </span>
                {!modulo && (
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {t("Partono le automazioni che l'azienda ha impostato per i preventivi accettati. Se poi arriva il contratto firmato, lo registri da «Cambia stato».")}
                  </span>
                )}
                {modulo && (
                  <span className="mt-1 block text-xs text-amber-700">
                    {t("Per creare la commessa da questo preventivo servirà comunque il contratto firmato, anche su carta.")}
                  </span>
                )}
              </span>
            </button>
          )}
          {conCarta && (
            <button
              type="button"
              disabled={salva}
              className="flex gap-3 rounded-lg border p-4 text-left transition hover:border-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
              onClick={() => void conferma("carta")}
            >
              <FileSignature className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
              <span>
                <span className="block font-semibold">{t("Ho il contratto firmato su carta")}</span>
                <span className="mt-1 block text-sm text-muted-foreground">
                  {t("Carichi la scansione, il giorno e chi ha firmato: vale come la firma digitale.")}
                </span>
              </span>
            </button>
          )}
          {!senzaFirma && !conCarta && (
            <p className="text-sm text-muted-foreground">{t("Per questo preventivo apri il documento e segui il suo flusso.")}</p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={salva} onClick={chiudi}>
            {t("Annulla")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Riepilogo di un preventivo aperto dall'elenco. Dal 22/12/2026 è un popup largo al centro (richiesta del
 * founder): in alto chi e quanto, sotto una sola riga per lo stato, poi i dati a sinistra e le attività a destra.
 */
export function AnteprimaHub({
  r,
  company,
  chiudi,
  duplica,
  correlati,
  sposta,
  targaTipo,
  targaStato,
}: {
  r: UnifiedRow;
  company: string;
  chiudi: () => void;
  duplica?: () => void;
  correlati?: () => void;
  sposta?: (r: UnifiedRow, a: UnifiedStato) => Promise<void>;
  targaTipo?: Targa;
  targaStato?: Targa;
}) {
  const t = useT(),
    perm = usePermissions();
  const { user } = useAuth();
  const client = useQueryClient();
  const [pdf, mostra] = useState(false);
  const [vinto, apriVinto] = useState(false);
  const [carta, apriCarta] = useState(false);
  const [mossa, scegliMossa] = useState<UnifiedStato | null>(null);
  const [adesso, aggiornaOra] = useState(() => Date.now());
  useEffect(() => {
    if (!r.scadenza) return;
    const timer = window.setInterval(() => aggiornaOra(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [r.scadenza]);
  const [spostando, avviaSpostamento] = useState(false);
  const modifica = perm.canEditPreventivi && !perm.solaLettura;
  const { data: q, isError, isLoading: caricaQuote } = useQuery({
    queryKey: ["hub-documento", company, r.tipo, r.id, user?.id],
    enabled: !!company && !!(r.tipo === "classico" || moduli[r.tipo]),
    queryFn: async () => {
      const base = supabase
        .from("quotes")
        .select(
          "id,status,created_at,total,pdf_storage_path,internal_notes,sent_at,viewed_at,signed_at,revision_number,totale_costo_interno,margine_totale_percentuale,opportunity_id",
        )
        .eq("company_id", company)
        .is("deleted_at", null);
      const { data, error } = await (
        r.tipo === "classico" ? base.eq("id", r.id) : base.eq("source", moduleSourceTag(moduli[r.tipo], r.id))
      ).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const progetto = useDatiProgetto(r, company, r.tipo !== "classico", perm.canViewCosts || perm.canViewMargins);
  const p = progetto.data;
  const commessaQuote = useCommessaDelPreventivo(company, q?.id);
  const commessa = p?.ordineId ?? commessaQuote.data ?? null;
  const opportunita = q?.opportunity_id ?? p?.opportunitaId ?? null;

  const totale = q?.total ?? r.totale;
  // Costo e margine: dalla riga ombra se c'è e li sa, altrimenti dal progetto.
  // Per un preventivatore conta il progetto: la riga ombra ha il costo a 0 di partenza, non scritto.
  const costoQuote = q?.totale_costo_interno || null;
  const costo = r.tipo === "classico" || r.tipo === "computo" ? (q?.totale_costo_interno ?? null) : (p?.costo ?? costoQuote);
  const marginePct =
    r.tipo === "classico" || r.tipo === "computo" || p?.costo == null
      ? (costoQuote && q?.total && q.margine_totale_percentuale != null ? q.margine_totale_percentuale : (p?.marginePct ?? null))
      : (p?.marginePct ?? null);
  const caricaCosti = caricaQuote || progetto.isLoading;
  const giorniAllaScadenza = r.scadenza ? Math.ceil((new Date(r.scadenza).getTime() - adesso) / 86_400_000) : null;
  const notaScadenza =
    giorniAllaScadenza == null || ["vinto", "perso"].includes(r.stato_unif)
      ? undefined
      : giorniAllaScadenza < 0
        ? t("Scaduto")
        : giorniAllaScadenza === 0
          ? t("Scade oggi")
          : t("Mancano {n} giorni", { n: giorniAllaScadenza });

  // Stato: la fase commerciale finché è aperto; le mosse della pipeline; il vinto con le sue due strade.
  const statoBase = r.statoBase ?? r.stato_unif;
  const modulo = moduloCommessa[r.tipo];
  const firmato = !!(q?.signed_at || p?.firmatoIl);
  // «Senza firma» solo quando entrambe le letture sono riuscite: un errore non deve far sembrare non firmato un contratto.
  const letture = !caricaQuote && !isError && (r.tipo === "classico" || (!progetto.isLoading && !progetto.isError));
  const vintoSenzaFirma = r.stato_unif === "vinto" && (r.senzaFirma || (letture && !firmato));
  const riga = vintoSenzaFirma ? { ...r, senzaFirma: true } : r;
  const statoPerFase =
    r.tipo === "classico" ? q?.status : r.tipo === "computo" ? r.stato_raw : statoBase === "in_corso" ? "inviata" : "bozza";
  const puoiCambiareFase =
    modifica && ["bozza", "in_corso"].includes(statoBase) && !q?.signed_at && !!statoPerFase &&
    (r.tipo === "classico" || r.tipo === "computo" || !!modulo);
  const mosse = sposta && modifica
    ? DESTINAZIONI.flatMap((d) => {
        const piano = pianoSpostamentoPreventivo(riga, d);
        return piano ? [{ d, piano }] : [];
      })
    : [];
  const pianoVinto = sposta && modifica ? pianoSpostamentoPreventivo(riga, "vinto") : null;
  const cartaPossibile = modifica && ["bozza", "in_corso"].includes(r.stato_unif) && (r.tipo === "classico" || !!modulo) && !q?.signed_at;
  const puoiVincere = !!pianoVinto || cartaPossibile;
  // Vinto senza firma: il contratto su carta si registra anche dopo (anche se è già commessa, per il classico).
  const cartaDopoVinto =
    modifica && vintoSenzaFirma &&
    (r.tipo === "classico" ? ["accettata", "convertita"].includes(r.stato_raw) : !!modulo && r.tipo !== "fotovoltaico" && !p?.ordineId);
  const mossaScelta = mosse.find((m) => m.d === mossa);
  const esegui = async (d: UnifiedStato) => {
    if (!sposta) return;
    avviaSpostamento(true);
    try {
      await sposta(riga, d);
      chiudi();
    } catch {
      /* L'errore lo mostra chi salva. */
    } finally {
      avviaSpostamento(false);
    }
  };

  // Note interne: si scrivono qui, dove le tiene il preventivo.
  const notaDelDocumento = r.tipo === "classico" || r.tipo === "computo";
  const notaSalvata = (notaDelDocumento ? q?.internal_notes : p?.nota) ?? "";
  // La nota scritta sul documento inviato di un preventivatore resta visibile, in sola lettura.
  const notaOmbra = !notaDelDocumento && q?.internal_notes && q.internal_notes !== notaSalvata ? q.internal_notes : null;
  const doveNota =
    notaDelDocumento && q
      ? { tabella: "quotes", colonna: "internal_notes", id: q.id }
      : p?.colonnaNota
        ? { tabella: p.tabella, colonna: p.colonnaNota, id: r.id }
        : null;
  const [nota, scriviNota] = useState<string | null>(null);
  const [salvaNota, salvataggioNota] = useState(false);
  const notaCambiata = nota != null && nota !== notaSalvata;

  const cliente = [r.referente, r.clienteTipo && r.clienteTipo !== "privato" ? r.fiscale : null].filter(Boolean).join(" · ");
  const creato = q?.created_at ?? p?.creato ?? null;
  const andamento = [
    [t("Creato"), momento(creato)],
    [t("Inviato"), momento(q?.sent_at)],
    [t("Aperto dal cliente"), momento(q?.viewed_at ?? r.apertoIl)],
    [t("Firmato"), momento(q?.signed_at) ?? giorno(p?.firmatoIl)],
    [t("Ultima modifica"), momento(r.data)],
  ].filter(([, v]) => v);

  return (
    <>
      <Dialog
        open
        onOpenChange={(v) => {
          if (v) return;
          if (notaCambiata && !window.confirm(t("Hai una nota non salvata. Chiudere senza salvarla?"))) return;
          chiudi();
        }}
      >
        <DialogContent struttura="scorrevole" className="sm:w-[94vw] sm:max-w-6xl">
          <DialogHeader className="pr-8 text-left">
            <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  {targaTipo && (
                    <Badge variant="outline" className={cn("font-medium", targaTipo.className)}>
                      {t(targaTipo.label)}
                    </Badge>
                  )}
                  <span className="font-mono text-xs text-muted-foreground">{r.numero}</span>
                  {r.commerciale_nome && <span className="text-xs text-muted-foreground">· {r.commerciale_nome}</span>}
                </div>
                <DialogTitle className="text-2xl leading-tight">{r.cliente}</DialogTitle>
                <DialogDescription className="line-clamp-2">{r.titolo || t("Preventivo")}</DialogDescription>
              </div>
              <div className="text-left sm:text-right">
                <p className="text-xs text-muted-foreground">{t("Totale IVA inclusa")}</p>
                <p className="text-3xl font-semibold tabular-nums tracking-tight">{totale == null ? "—" : eur(totale)}</p>
                {r.scadenza && (
                  <p className={cn("text-xs", giorniAllaScadenza != null && giorniAllaScadenza <= 7 && notaScadenza ? "text-amber-700" : "text-muted-foreground")}>
                    {t("Valido fino al {data}", { data: giorno(r.scadenza) ?? "" })}
                    {notaScadenza ? ` · ${notaScadenza}` : ""}
                  </p>
                )}
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-6 break-words text-sm">
            {/* Lo stato in una riga: dove sta, la fase, e il menu per spostarlo. */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border bg-muted/30 px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground">{t("Stato")}</span>
                {targaStato && (
                  <Badge variant="outline" className={cn("font-medium", targaStato.className)}>
                    {t(targaStato.label)}
                  </Badge>
                )}
                {vintoSenzaFirma && !r.senzaFirma && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                    <AlertTriangle className="h-3 w-3" />
                    {t("Senza firma nel sistema")}
                  </span>
                )}
              </div>
              {puoiCambiareFase && (
                <FaseCommerciale
                  compatto
                  companyId={company}
                  id={r.id}
                  computo={r.tipo === "computo"}
                  modulo={r.tipo === "classico" || r.tipo === "computo" ? undefined : modulo}
                  status={statoPerFase!}
                />
              )}
              <div className="ml-auto flex flex-wrap items-center gap-2">
                {mossaScelta ? (
                  <>
                    <span>{t("Confermi «{azione}»?", { azione: t(mossaScelta.piano.descrizione) })}</span>
                    <Button size="sm" variant="ghost" disabled={spostando} onClick={() => scegliMossa(null)}>
                      {t("Annulla")}
                    </Button>
                    <Button size="sm" autoFocus disabled={spostando} onClick={() => void esegui(mossaScelta.d)}>
                      {spostando ? t("Salvataggio…") : t("Conferma")}
                    </Button>
                  </>
                ) : (
                  (mosse.length > 0 || puoiVincere || cartaDopoVinto) && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="sm" variant="outline">
                          {t("Cambia stato")} <ChevronDown className="ml-1 h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-64">
                        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                          {t("Cambiare stato non manda niente al cliente dal popup.")}
                        </DropdownMenuLabel>
                        {puoiVincere && (
                          <DropdownMenuItem onSelect={() => apriVinto(true)}>
                            <CheckCircle2 className="mr-2 h-4 w-4 text-emerald-600" />
                            {t("Segna come vinto…")}
                          </DropdownMenuItem>
                        )}
                        {cartaDopoVinto && (
                          <DropdownMenuItem onSelect={() => apriCarta(true)}>
                            <FileSignature className="mr-2 h-4 w-4 text-primary" />
                            {t("Registra il contratto firmato su carta…")}
                          </DropdownMenuItem>
                        )}
                        {mosse.length > 0 && (puoiVincere || cartaDopoVinto) && <DropdownMenuSeparator />}
                        {mosse.map(({ d, piano }) => (
                          <DropdownMenuItem key={d} onSelect={() => scegliMossa(d)}>
                            {d === "perso" && <XCircle className="mr-2 h-4 w-4 text-red-600" />}
                            {t(piano.descrizione)}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )
                )}
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
              <div className="min-w-0 space-y-6">
                <dl className="grid grid-cols-2 rounded-lg border sm:grid-cols-4 [&>div:nth-child(n+2)]:border-l max-sm:[&>div:nth-child(3)]:border-l-0 max-sm:[&>div:nth-child(n+3)]:border-t">
                  <Numero
                    label={t("Costo")}
                    valore={!perm.canViewCosts || caricaCosti ? "—" : costo == null ? "—" : eur(costo)}
                    nota={
                      !perm.canViewCosts
                        ? t("Non visibile per il tuo ruolo")
                        : caricaCosti
                          ? t("Caricamento…")
                          : costo == null
                            ? t("Costi delle voci non scritti")
                            : costo === 0
                              ? t("Da verificare")
                              : p?.vociSenzaCosto
                                ? t("Parziale: {n} voci senza costo", { n: p.vociSenzaCosto })
                                : undefined
                    }
                    tono={costo === 0 || !!p?.vociSenzaCosto ? "attenzione" : undefined}
                  />
                  <Numero
                    label={t("Margine")}
                    valore={!perm.canViewMargins || marginePct == null ? "—" : marginePct.toLocaleString("it-IT") + "%"}
                    nota={p?.imponibile != null && perm.canViewMargins && marginePct != null ? t("sull'imponibile") : undefined}
                  />
                  <Numero label={t("Versione")} valore={q?.revision_number ?? "—"} />
                  <Numero label={t("Scadenza")} valore={giorno(r.scadenza) ?? "—"} nota={notaScadenza} />
                </dl>

                <div className="grid gap-6 sm:grid-cols-2">
                  <Sezione titolo={t("Cliente")}>
                    <div className="space-y-1.5">
                      <p className="font-medium">{r.cliente}</p>
                      {cliente && <p className="text-muted-foreground">{cliente}</p>}
                      {r.telefono && (
                        <a className="flex items-center gap-2 text-primary hover:underline" href={`tel:${r.telefono}`}>
                          <Phone className="h-3.5 w-3.5" /> {r.telefono}
                        </a>
                      )}
                      {r.email && (
                        <a className="flex items-center gap-2 break-all text-primary hover:underline" href={`mailto:${r.email}`}>
                          <Mail className="h-3.5 w-3.5 shrink-0" /> {r.email}
                        </a>
                      )}
                      {!r.telefono && !r.email && <p className="text-muted-foreground">{t("Nessun contatto salvato")}</p>}
                    </div>
                  </Sezione>
                  <Sezione titolo={t("Collegamenti")}>
                    <div className="space-y-1.5">
                      {caricaQuote || progetto.isLoading ? (
                        <p className="text-muted-foreground">{t("Caricamento…")}</p>
                      ) : opportunita ? (
                        <Link className="flex items-center gap-2 text-primary hover:underline" to={`/azienda/marketing/opportunita?apri=${encodeURIComponent(opportunita)}`}>
                          <Target className="h-3.5 w-3.5" /> {t("Apri l'opportunità")} <ArrowUpRight className="h-3 w-3" />
                        </Link>
                      ) : (
                        <p className="flex items-center gap-2 text-muted-foreground">
                          <Target className="h-3.5 w-3.5" /> {t("Nessuna opportunità collegata")}
                        </p>
                      )}
                      {caricaQuote || progetto.isLoading || commessaQuote.isLoading ? null : commessa ? (
                        <Link className="flex items-center gap-2 text-primary hover:underline" to={`/azienda/ordini/${commessa}`}>
                          <Briefcase className="h-3.5 w-3.5" /> {t("Apri la commessa")} <ArrowUpRight className="h-3 w-3" />
                        </Link>
                      ) : (
                        <p className="flex items-center gap-2 text-muted-foreground">
                          <Briefcase className="h-3.5 w-3.5" /> {t("Nessuna commessa")}
                        </p>
                      )}
                    </div>
                  </Sezione>
                </div>

                {(doveNota || notaSalvata || notaOmbra) && (
                  <Sezione
                    titolo={t("Note interne")}
                    azione={
                      notaCambiata && doveNota ? (
                        <div className="flex gap-2">
                          <Button size="sm" variant="ghost" disabled={salvaNota} onClick={() => scriviNota(null)}>
                            {t("Annulla")}
                          </Button>
                          <Button
                            size="sm"
                            disabled={salvaNota}
                            onClick={async () => {
                              salvataggioNota(true);
                              try {
                                await salvaNotaInterna(company, doveNota, nota ?? "");
                                await client.invalidateQueries({ queryKey: [notaDelDocumento ? "hub-documento" : "hub-progetto", company, r.tipo, r.id] });
                                scriviNota(null);
                                toast.success(t("Nota salvata"));
                              } catch (e) {
                                toast.error(t("Nota non salvata"), { description: e instanceof Error ? t(e.message) : undefined });
                              } finally {
                                salvataggioNota(false);
                              }
                            }}
                          >
                            {salvaNota ? t("Salvataggio…") : t("Salva nota")}
                          </Button>
                        </div>
                      ) : undefined
                    }
                  >
                    {doveNota && modifica ? (
                      <Textarea
                        aria-label={t("Note interne")}
                        rows={3}
                        placeholder={t("Solo per l'ufficio: il cliente non la vede.")}
                        value={nota ?? notaSalvata}
                        onChange={(e) => scriviNota(e.target.value)}
                      />
                    ) : (
                      <p className="whitespace-pre-line">{notaSalvata || "—"}</p>
                    )}
                    {notaOmbra && (
                      <p className="whitespace-pre-line rounded-md bg-muted/50 p-2 text-muted-foreground">
                        <span className="block text-xs font-medium">{t("Sul documento inviato")}</span>
                        {notaOmbra}
                      </p>
                    )}
                  </Sezione>
                )}

                {q && (
                  <Sezione titolo={t("Documento")}>
                    <div className="flex flex-wrap items-start gap-2">
                      {q.pdf_storage_path ? (
                        <Button variant="outline" size="sm" aria-expanded={pdf} onClick={() => mostra(!pdf)}>
                          {pdf ? t("Nascondi PDF") : t("Anteprima PDF")}
                        </Button>
                      ) : (
                        <p className="self-center text-muted-foreground">{t("Nessun PDF salvato")}</p>
                      )}
                      <Confronto company={company} id={q.id} total={q.total} />
                    </div>
                    {pdf && q.pdf_storage_path && <Pdf key={q.pdf_storage_path} path={q.pdf_storage_path} />}
                  </Sezione>
                )}
              </div>

              <aside className="min-w-0 space-y-6 lg:border-l lg:pl-6">
                <Sezione titolo={t("Attività")}>
                  {opportunita ? (
                    <LinkedTasks embedded compatta editable={modifica} opportunityId={opportunita} category="opportunita" companyId={company} />
                  ) : (
                    <p className="text-muted-foreground">
                      {t("Le attività si seguono sull'opportunità: collegane una al preventivo per vederle e crearle qui.")}
                    </p>
                  )}
                </Sezione>
                <Sezione titolo={t("Andamento")}>
                  <ol className="space-y-1.5">
                    {andamento.map(([k, v]) => (
                      <li key={k} className="flex justify-between gap-3">
                        <span className="text-muted-foreground">{k}</span>
                        <span className="text-right tabular-nums">{v}</span>
                      </li>
                    ))}
                  </ol>
                </Sezione>
                {q ? (
                  <CronologiaInvii company={company} q={q} commerciale={r.commerciale_nome} />
                ) : (
                  <Sezione titolo={t("Invii e firma")}>
                    <p className="text-muted-foreground">
                      {t("Questo preventivo non è ancora stato preparato per l'invio: invii, aperture e firma compaiono qui dopo il primo invio.")}
                    </p>
                  </Sezione>
                )}
                {(isError || progetto.isError) && <p role="alert" className="text-red-700">{t("Errore nel caricamento dei dati")}</p>}
              </aside>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:justify-between">
            <div className="flex flex-wrap gap-2">
              {duplica && (
                <Button variant="outline" onClick={duplica}>
                  {t("Duplica")}
                </Button>
              )}
              {correlati && (
                <Button variant="outline" onClick={correlati}>
                  {t("Altri preventivi del cliente")}
                </Button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {perm.canEditPreventivi && r.tipo === "classico" && q && ["bozza", "inviata"].includes(q.status ?? "") && (
                <Button asChild variant="outline">
                  <Link to={r.href} state={{ apriInvioFirma: true }}>
                    {q.status === "inviata" ? t("Reinvia per firma") : t("Invia per firma")}
                  </Link>
                </Button>
              )}
              <Button asChild>
                <Link to={r.href}>{t("Apri preventivo")}</Link>
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <SegnaVinto
        r={r}
        aperto={vinto}
        chiudi={() => apriVinto(false)}
        senzaFirma={!!pianoVinto}
        conCarta={cartaPossibile}
        conferma={async (modo) => {
          if (modo === "carta") {
            apriVinto(false);
            apriCarta(true);
            return;
          }
          await esegui("vinto");
          apriVinto(false);
        }}
      />
      {carta && (
        <Suspense fallback={null}>
          <FirmatoSuCartaDialog
            open
            onOpenChange={(v) => !v && apriCarta(false)}
            quote={{ id: r.id, company_id: company, client_name: r.cliente, quote_number: r.numero }}
            modulo={r.tipo === "classico" ? undefined : modulo}
            onFirmato={() => {
              apriCarta(false);
              void client.invalidateQueries({ predicate: (x) => String(x.queryKey[0]).startsWith("unified-prev") });
              chiudi();
            }}
          />
        </Suspense>
      )}
    </>
  );
}
