import { moduleSourceTag } from "@/lib/moduli/quoteBridge";
import { parseQuoteVersionSnapshot } from "@/lib/quotes/versionSnapshot";
import { useCallback, useState, useEffect, useRef, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import {
  ArrowUpRight, Briefcase, Building2, ClipboardList, FileSignature, Handshake, Mail, MapPin, Pencil, Phone, Target, UserRound, type LucideIcon,
} from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency as eur } from "@/lib/formatters";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { MenuStatoCommerciale } from "@/components/moduli/MenuStatoCommerciale";
import { useFasiCommerciali, useSalvaFaseCommerciale } from "./FaseCommerciale";
import type { ModuloCommessa } from "@/lib/moduli/convertiInCommessa";
import { Button } from "@/components/ui/button";
import { AzioniPreventivoClassico } from "./AzioniPreventivoClassico";
import { OffertaPreventivoClassico } from "./OffertaPreventivoClassico";
import { PreventivoDaAggiornare } from "./PreventivoDaAggiornare";
import { PlanimetrieAssociate } from "@/components/planimetrie/PlanimetrieAssociate";
import { BloccaPrezzoCard } from "@/components/orders/BloccaPrezzoCard";
import { NuovaAttivitaCollegata } from "@/components/attivita/NuovaAttivitaCollegata";
import { CronologiaInvii } from "./CronologiaInvii";
import { LinkedTasks } from "@/components/tasks/LinkedTasks";
import { AllegatiInterni } from "./AllegatiInterni";
import { NuovaVersioneDialog, useSeriePreventivo, VersioniSerie } from "./VersioniSerie";
import { esitoOffertaModulo } from "@/lib/moduli/esitoOffertaModulo";
import { preventivoModificabile } from "@/lib/quoteStatus";
import { tipoDocumento, versioneGiaInCommessa } from "@/lib/preventivi/versioniPreventivo";
import { AppuntiPreventivo } from "./AppuntiPreventivo";
import { useAccessoAppunti } from "./useAccessoAppunti";
import { useAuth } from "@/contexts/AuthContext";
import { ContrattoFirmatoCard, FirmatoSuCartaDialog } from "./FirmatoSuCarta";
import { numeroFv, SchedaFotovoltaico, useImpiantoFotovoltaico } from "./SchedaFotovoltaico";
import { ChiediSeInviato } from "@/components/moduli/ChiediSeInviato";
import { StampaPdf, type DocumentoFirmato } from "./StampaPdf";
import { openAttachmentInTab } from "@/components/orders/filePreviewUtils";
import { statoDocumentoModulo } from "@/lib/preventivi/faseCommerciale";
import { useIsMobile } from "@/hooks/use-mobile";
import { statoDocumentoFv } from "@/hooks/useFirmeFvRichieste";
import { conFirmaDigitale, documentoFirmato, modoFirma, NOME_VINTA } from "@/lib/preventivi/contrattoFirmato";
import type { PreventivoTipo, UnifiedRow, UnifiedStato } from "./UnifiedPreventiviList";
import type { Perdita } from "@/lib/preventivi/motivoPerdita";
import { MotivoPersoDialog, MotivoPersoTesto } from "./MotivoPerso";
import { pianoRiaperturaComputo, pianoSpostamentoPreventivo, type SpostamentoPreventivo } from "@/lib/preventivi/spostamentoPipeline";
import { salvaNotaInterna, useCollegamentiComputo, useCommessaDelPreventivo, useCostoDalleVoci, useDatiProgetto, useSchedeCollegate } from "./datiAnteprimaHub";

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
/** Chi firma dal link lascia la copia firmata nel documento del cliente. */
const MODULI_CON_COPIA = new Set<PreventivoTipo>(["ristrutturazione", "bagni", "tetti", "climatizzazione", "elettrico", "termoidraulico", "pavimenti", "piscine"]);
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
      <Button variant="outline" size="sm" aria-expanded={open} onClick={() => show(!open)}>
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
const conUnita = (v: string | null, unita: string) => (v == null ? null : `${v} ${unita}`);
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

/** Sul telefono i numeri stanno su una riga sola; la versione (`soloLargo`) resta al computer. */
function Numero({ label, valore, nota, tono, soloLargo }: { label: string; valore: ReactNode; nota?: ReactNode; tono?: "attenzione"; soloLargo?: boolean }) {
  return (
    <div className={cn("min-w-0 bg-background px-4 py-3 max-sm:flex-[1_1_30%] max-sm:px-3 max-sm:py-2", (soloLargo || valore === "—") && "max-sm:hidden")}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 truncate text-lg font-semibold tabular-nums max-sm:text-base">{valore}</dd>
      {nota && <dd className={cn("text-xs", tono === "attenzione" ? "text-orange-700 dark:text-orange-300" : "text-muted-foreground")}>{nota}</dd>}
    </div>
  );
}

/** Una scheda collegata: nome e, sotto, a che punto è. Si clicca solo se chi guarda può aprirla. */
function Collegamento({ icona: Icona, etichetta, nome, vai, nota, vuoto }: {
  icona: LucideIcon; etichetta: string; nome?: string | null; vai?: string | null; nota?: string; vuoto?: string;
}) {
  if (!nome) return vuoto ? <p className="flex items-center gap-2 text-muted-foreground"><Icona className="h-3.5 w-3.5 shrink-0" /> {vuoto}</p> : null;
  return (
    <div className="flex items-start gap-2">
      <Icona className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      <div className="min-w-0">
        {vai ? (
          <Link className="text-primary hover:underline" to={vai} title={etichetta}>
            {nome} <ArrowUpRight className="inline h-3 w-3" />
          </Link>
        ) : <span title={etichetta}>{nome}</span>}
        <p className="text-xs text-muted-foreground">{[etichetta, nota].filter(Boolean).join(" · ")}</p>
      </div>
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
                <span className="block font-semibold">{salva ? t("Salvataggio…") : t("Vinta (Senza Firma digitale)")}</span>
                <span className="mt-1 block text-sm text-muted-foreground">
                  {t("Accordo a voce o contratto firmato fuori dall'app. Il preventivo passa in «Vinto» e resta scritto che non c'è la firma del cliente.")}
                </span>
                {!modulo && (
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {t("Partono le automazioni che l'azienda ha impostato per i preventivi accettati. Se poi arriva il contratto firmato, lo registri da «Cambia stato».")}
                  </span>
                )}
                {modulo && (
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {t("Si può creare subito la commessa. Il contratto firmato si può caricare dopo, se c'è: non è obbligatorio.")}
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
                  {t("Carichi la scansione, il giorno e chi ha firmato: il contratto resta salvato nel preventivo e si riapre quando vuoi.")}
                </span>
              </span>
            </button>
          )}
          {(senzaFirma || conCarta) && (
            <p className="text-xs text-muted-foreground">{t("«Vinta con Firma digitale» si segna da sola quando il cliente firma dal link.")}</p>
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

const COLONNE_DOCUMENTO =
  "id,quote_number,status,created_at,total,subtotal,pdf_storage_path,internal_notes,sent_at,viewed_at,signed_at,refused_at,revision_number,totale_costo_interno,margine_totale_percentuale,opportunity_id,contact_id,customer_id,indirizzo_lavori,firma_modo,signed_by_name,contratto_firmato";
/** Chi non vede costi né margini non li riceve nemmeno: nasconderli solo a schermo non basta. */
const COLONNE_DOCUMENTO_SENZA_COSTI = COLONNE_DOCUMENTO.replace("totale_costo_interno,margine_totale_percentuale,", "") as typeof COLONNE_DOCUMENTO;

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
  apriInvio,
  trova,
  apri,
}: {
  r: UnifiedRow;
  company: string;
  chiudi: () => void;
  duplica?: () => void;
  correlati?: () => void;
  sposta?: (r: UnifiedRow, a: UnifiedStato, piano?: SpostamentoPreventivo, perdita?: Perdita) => Promise<void>;
  targaTipo?: Targa;
  targaStato?: Targa;
  /** Aperto da un link «invia»: per il preventivo classico la finestra d'invio è già lì. */
  apriInvio?: boolean;
  /** La riga di un altro preventivo dell'elenco, per mostrare e aprire le altre versioni. */
  trova?: (id: string) => UnifiedRow | null;
  apri?: (r: UnifiedRow) => void;
}) {
  const t = useT(),
    perm = usePermissions();
  const { user } = useAuth();
  const client = useQueryClient();
  const [pdf, mostra] = useState(false);
  const [scaricato, setScaricato] = useState(0);
  // Il popup si apre dall'elenco, senza un suo bottone: chi l'ha aperto si ricorda qui, per ridargli il cursore alla chiusura.
  const [apertoDa] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));
  const [vinto, apriVinto] = useState(false);
  const [carta, apriCarta] = useState(false);
  const [mossa, scegliMossa] = useState<UnifiedStato | null>(null);
  const [vinciDalComputo, chiediComputo] = useState(false);
  const [spostando, avviaSpostamento] = useState(false);
  const modifica = perm.canEditPreventivi && !perm.solaLettura;
  const vedeCosti = perm.canViewCosts || perm.canViewMargins;
  const { data: q, isError, isLoading: caricaQuote, refetch: rileggiQuote } = useQuery({
    queryKey: ["hub-documento", company, r.tipo, r.id, user?.id, vedeCosti],
    enabled: !!company && !!(r.tipo === "classico" || moduli[r.tipo]),
    queryFn: async () => {
      const base = supabase
        .from("quotes")
        .select(vedeCosti ? COLONNE_DOCUMENTO : COLONNE_DOCUMENTO_SENZA_COSTI)
        .eq("company_id", company)
        .is("deleted_at", null);
      const { data, error } = await (
        r.tipo === "classico" ? base.eq("id", r.id) : base.eq("source", moduleSourceTag(moduli[r.tipo], r.id))
      ).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const progetto = useDatiProgetto(r, company, r.tipo !== "classico", vedeCosti);
  const p = progetto.data;
  const fotovoltaico = r.tipo === "fotovoltaico";
  const impianto = useImpiantoFotovoltaico(company, r.id, r.data ?? null, fotovoltaico);
  // Una bozza si apre direttamente nella modifica: il bottone lo dice.
  const apriInModifica = modifica && ((r.stato_unif === "bozza" && r.href.endsWith("/modifica")) || (r.tipo === "computo" && ["bozza", "in_corso"].includes(r.stato_unif)));
  const commessaQuote = useCommessaDelPreventivo(company, q?.id);
  const commessa = p?.ordineId ?? (commessaQuote.data && !commessaQuote.data.nelCestino ? commessaQuote.data.id : null);
  const commessaNelCestino = !commessa && commessaQuote.data?.nelCestino ? commessaQuote.data : null;
  const computo = useCollegamentiComputo(company, r.id, r.tipo === "computo");
  const opportunita = q?.opportunity_id || p?.opportunitaId || computo.data?.opportunita || null;
  // Le schede vere dietro al preventivo: contatto, cliente, opportunità, sopralluogo.
  const caricaIds = caricaQuote || progetto.isLoading || computo.isLoading;
  const chi = [...new Set([q?.contact_id, q?.customer_id, p?.clienteId, computo.data?.contatto, computo.data?.cliente].filter((x): x is string => !!x))];
  const schede = useSchedeCollegate(company, {
    chi, opportunita, sopralluogo: p?.sopralluogoId ?? null,
  }, !caricaIds);
  const { contatto, cliente: anagrafica, opportunita: trattativa, sopralluoghi = [] } = schede.data ?? {};
  // Il collegamento c'è ma chi guarda non può leggerlo (o la scheda è nel cestino): non si dice «nessuno».
  const contattoNascosto = chi.length > 0 && !contatto && !anagrafica;
  const opportunitaNascosta = !!opportunita && !trattativa;
  // Un amministratore vede tutto: se la scheda non si trova, non è un permesso che manca, è stata eliminata.
  const eliminate = perm.isAdmin && !schede.isError;
  const linkContatto = contatto && perm.canViewMarketingContacts ? `/azienda/marketing/contatti/${contatto.id}` : null;
  const linkCliente = anagrafica && perm.canViewCustomers ? `/azienda/clienti/${anagrafica.id}` : null;
  const telefono = r.telefono || contatto?.telefono || anagrafica?.telefono;
  const email = r.email || contatto?.email || anagrafica?.email;
  const cantiere = (typeof q?.indirizzo_lavori === "string" && q.indirizzo_lavori.trim()) || p?.indirizzo || computo.data?.indirizzo || null;

  // Un computo cambiato dopo l'invio: importi e costi si leggono da lui, non dal documento di prima.
  const cambiato = !!r.computoCambiato;
  const totale = cambiato ? r.totale : (q?.total ?? r.totale);
  // Costo e margine: dalla riga ombra se c'è e li sa, altrimenti dal progetto.
  // Per un preventivatore conta il progetto: la riga ombra ha il costo a 0 di partenza, non scritto.
  // Uno 0 in testata vuol dire «non scritto» anche per un classico: si sommano le sue righe.
  const costoQuote = (cambiato ? null : q?.totale_costo_interno) || null;
  const costoVoci = useCostoDalleVoci(company, r, cambiato ? null : q, user?.id, vedeCosti && !caricaQuote && !isError && !costoQuote);
  const costo = r.tipo === "classico" || r.tipo === "computo" ? (costoQuote ?? costoVoci.data?.costo ?? null) : (p?.costo ?? costoQuote);
  const vociSenzaCosto = p?.vociSenzaCosto || (costoVoci.data?.costo != null ? costoVoci.data.vociSenzaCosto : 0);
  const marginePct =
    r.tipo === "classico" || r.tipo === "computo" || p?.costo == null
      ? (costoQuote && q?.total && q.margine_totale_percentuale != null ? q.margine_totale_percentuale : (p?.marginePct ?? costoVoci.data?.marginePct ?? null))
      : (p?.marginePct ?? null);
  const caricaCosti = caricaQuote || progetto.isLoading || costoVoci.isLoading;
  const telefonino = useIsMobile(640);
  // L'ora di apertura del popup, letta una volta: il calcolo dei giorni resta stabile fra un disegno e l'altro.
  const [aperturaMs] = useState(() => Date.now());
  const giorniAllaScadenza = r.scadenza ? Math.ceil((new Date(r.scadenza).getTime() - aperturaMs) / 86_400_000) : null;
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
  // La firma: nel documento del cliente, o nel progetto per il fotovoltaico.
  const firma = r.tipo !== "fotovoltaico" || !p?.firma.signed_at ? q : { ...p.firma, signed_by_ip: null as string | null };
  const firmaDigitale = conFirmaDigitale(firma);
  const contratto = documentoFirmato(firma?.contratto_firmato);
  const firmati: DocumentoFirmato[] = [
    ...(contratto ? [{ nome: t("Contratto firmato"), nota: contratto.name, apri: () => { void openAttachmentInTab(contratto.path, contratto.bucket, contratto.name); } }] : []),
    // Serramenti, fotovoltaico e storico danno già la copia firmata come «Preventivo completo».
    ...(q && firmaDigitale && (r.tipo === "computo" || MODULI_CON_COPIA.has(r.tipo))
      ? [{ nome: t("Copia firmata"), apri: async () => {
          const { documentoPreventivoOrigine } = await import("@/lib/orders/preventivoOrigineDocumento");
          return documentoPreventivoOrigine({ ...q, company_id: company });
        } }]
      : []),
  ];
  // L'esito di un computo sta nel documento del cliente: senza quello, vinto e perso si segnano dal preventivo.
  const riga: UnifiedRow = {
    ...r, ...(vintoSenzaFirma ? { senzaFirma: true } : {}),
    ...(r.tipo === "computo" && q ? { id: q.id, tipo: "classico" as const, stato_raw: q.status ?? "bozza" } : {}),
  };
  const pianoPer = (d: UnifiedStato) =>
    r.tipo === "computo" && ["vinto", "perso"].includes(r.stato_unif)
      ? (d === "in_corso" ? pianoRiaperturaComputo(q?.status ? { status: q.status, signed_at: q.signed_at, refused_at: q.refused_at } : null) : null)
      : pianoSpostamentoPreventivo(riga, d);
  const statoPerFase =
    r.tipo === "classico" ? q?.status : r.tipo === "computo" ? r.stato_raw : r.tipo === "fotovoltaico" ? statoDocumentoFv(r.stato_raw, r.inviatoIl, !!r.firmaIgnota) : statoDocumentoModulo(r.stato_raw, q);
  const puoiCambiareFase =
    modifica && ["bozza", "in_corso"].includes(statoBase) && !q?.signed_at && !!statoPerFase &&
    (r.tipo === "classico" || r.tipo === "computo" || !!modulo);
  const mosse = sposta && modifica
    ? DESTINAZIONI.flatMap((d) => {
        const piano = pianoPer(d);
        return piano ? [{ d, piano }] : [];
      })
    : [];
  const pianoVinto = sposta && modifica ? pianoPer("vinto") : null;
  const cartaPossibile = modifica && ["bozza", "in_corso"].includes(r.stato_unif) && (r.tipo === "classico" || !!modulo) && !q?.signed_at;
  const puoiVincere = !!pianoVinto || cartaPossibile;
  // Vinto senza firma: il contratto su carta si registra anche dopo (anche se è già commessa, per il classico).
  const cartaDopoVinto =
    modifica && vintoSenzaFirma &&
    (r.tipo === "classico" ? ["accettata", "convertita"].includes(r.stato_raw) : !!modulo && r.tipo !== "fotovoltaico" && !p?.ordineId);
  const fasiSalvate = useFasiCommerciali(company, r.id);
  const salvaFase = useSalvaFaseCommerciale({
    companyId: company, id: r.id, computo: r.tipo === "computo", modulo: r.tipo === "classico" || r.tipo === "computo" ? undefined : modulo,
  });
  const chiuso = ["vinto", "perso"].includes(r.stato_unif);
  // Vinto, o rifiutato dal cliente: non si riscrive, «Modifica» apre una nuova versione. Uno scaduto si modifica e si rimanda.
  const daRifare = modifica && letture && (r.stato_unif === "vinto" || firmato || (r.stato_unif === "perso" && !!esitoOffertaModulo(q)))
    && !(r.tipo === "classico" && preventivoModificabile(q?.status ?? r.stato_raw));
  const [nuovaVersione, chiediVersione] = useState(false);
  const serie = useSeriePreventivo(company, r.tipo, r.id);
  const versioni = serie.data?.versioni ?? [];
  const versione = versioni.find((v) => v.id === r.id)?.numero ?? 1;
  const commessaDiSerie = !commessa && serie.data?.commessa ? serie.data.commessa : null;
  // Accettata una versione nuova con la commessa già aperta: ci va solo la differenza.
  const portaDifferenza = commessaDiSerie && q?.status === "accettata" && !!perm.canEditOrders && !!perm.canViewOrders && !perm.solaLettura
    && serie.data && !serie.data.quotes.find((x) => x.id === q.id)?.commessa && versioneGiaInCommessa(serie.data, q.id)
    ? `/azienda/ordini/${commessaDiSerie.id}?lavoro_extra_da=${q.id}` : null;
  const perdi = mosse.find((m) => m.d === "perso");
  const riapri = chiuso ? mosse.find((m) => m.d === "in_corso") : undefined;
  const altreMosse = mosse.filter((m) => m !== perdi && m !== riapri);
  const menuStato = modifica && (puoiCambiareFase || puoiVincere || cartaDopoVinto || mosse.length > 0);
  const mossaScelta = mosse.find((m) => m.d === mossa);
  const esegui = async (d: UnifiedStato, perdita?: Perdita) => {
    if (!sposta || !possoUscire()) return;
    avviaSpostamento(true);
    try {
      await sposta(riga, d, pianoPer(d) ?? undefined, ...(perdita ? [perdita] : []));
      // Senza, riaprendo il popup si leggerebbe ancora lo stato di prima.
      void client.invalidateQueries({ queryKey: ["hub-documento", company, r.tipo, r.id] });
      void client.invalidateQueries({ queryKey: ["module-quote", company] });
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
  const [notaAperta, apriNota] = useState(false);
  const [erroreNota, segnaErroreNota] = useState<string | null>(null);
  const bottoneNota = useRef<HTMLButtonElement>(null);
  const campoNota = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const campo = campoNota.current;
    if (notaAperta && campo) campo.setSelectionRange(campo.value.length, campo.value.length);
  }, [notaAperta]);
  const chiudiNota = () => {
    scriviNota(null);
    segnaErroreNota(null);
    apriNota(false);
    // Il cursore torna su «Modifica», non si perde nella pagina.
    setTimeout(() => bottoneNota.current?.focus(), 0);
  };

  // Appunti condivisi con l'opportunità (o col contatto). Il testo sta qui per la conferma di chiusura.
  const [appunto, scriviAppunto] = useState("");
  const contattoAppunti = trattativa ? trattativa.contattoId : (contatto?.id ?? null);
  const caricaSchede = caricaIds || schede.isLoading;
  const erroreSchede = isError || progetto.isError || computo.isError || schede.isError;
  const mostraAppunti =
    !!(perm.isAdmin || perm.canViewMarketingContacts) && (caricaSchede || erroreSchede || !!trattativa || !!contattoAppunti);
  // Un campo vuoto solo: dove si scrivono gli appunti, la nota interna resta se c'è già scritto qualcosa.
  const accessoAppunti = useAccessoAppunti({
    company, opportunitaId: trattativa?.id ?? null, pipelineId: trattativa?.pipelineId ?? null, contattoId: contattoAppunti,
    pronto: !caricaSchede && !erroreSchede,
  });
  const scriveAppunti = mostraAppunti && !erroreSchede && (accessoAppunti.puoAnnotare || accessoAppunti.inVerifica);
  const mostraCampoNota = !scriveAppunti || !!notaSalvata.trim() || notaCambiata;

  // Tutto quello che chiude il popup passa da qui: un testo non salvato non si perde senza chiederlo.
  const correzioni = useRef(new Set<string>());
  const segnaCorrezione = useCallback((id: string, daSalvare: boolean) => {
    if (daSalvare) correzioni.current.add(id);
    else correzioni.current.delete(id);
  }, []);
  function possoUscire() {
    const daSalvare = notaCambiata || !!appunto.trim() || correzioni.current.size > 0;
    return !daSalvare || window.confirm(t("Hai una nota non salvata. Chiudere senza salvarla?"));
  }

  const cliente = [r.referente, r.clienteTipo && r.clienteTipo !== "privato" ? r.fiscale : null].filter(Boolean).join(" · ");
  const creato = q?.created_at ?? p?.creato ?? null;
  // Lo stesso menu a colori della testata dei preventivatori.
  const statoVista = menuStato ? (
      <MenuStatoCommerciale
        stato={r.stato_unif}
        firmaDigitale={letture ? firmaDigitale : r.firmaDigitale}
        statoDocumento={r.scaduto ? "inviata" : statoPerFase ?? "bozza"}
        fase={fasiSalvate.data?.get(r.id)}
        caricamento={caricaQuote}
        occupato={spostando || salvaFase.isPending || fasiSalvate.isLoading}
        onFase={puoiCambiareFase && !fasiSalvate.isError ? (f) => salvaFase.mutate(f) : undefined}
        onVinto={puoiVincere ? () => (cambiato ? chiediComputo(true) : apriVinto(true)) : undefined}
        nomeVinto={pianoVinto ? undefined : t("Segna come vinto")}
        onPerso={perdi ? () => scegliMossa("perso") : undefined}
        onRiapri={riapri ? () => scegliMossa("in_corso") : undefined}
        motivo={r.stato_unif === "perso" && <MotivoPersoTesto companyId={company} documentoId={riga.id} />}
        nota={r.tipo === "computo" && !chiuso && !q ? t("Per segnarlo vinto o perso apri il preventivo.") : undefined}
        altre={[
          ...(cartaDopoVinto
            ? [{ chiave: "carta", nome: t("Registra il contratto firmato su carta…"), icona: <FileSignature className="size-4 text-primary" />, onSelect: () => possoUscire() && apriCarta(true) }]
            : []),
          ...altreMosse.map(({ d, piano }) => ({ chiave: d, nome: t(piano.descrizione), onSelect: () => scegliMossa(d) })),
        ]}
      />
    ) : targaStato && (
      <Badge variant="outline" className={cn("font-medium", targaStato.className)}>
        {r.stato_unif === "vinto" && letture ? t(firmaDigitale ? NOME_VINTA.digitale : NOME_VINTA.senza) : t(targaStato.label)}
      </Badge>
    );

  const costoEMargine = (
    <>
      <Numero
        label={t("Costo")}
        valore={!perm.canViewCosts || caricaCosti ? "—" : costo == null ? "—" : eur(costo)}
        nota={
          !perm.canViewCosts
            ? t("Non visibile per il tuo ruolo")
            : caricaCosti
              ? t("Caricamento…")
              : costo == null
                ? t(costoVoci.isError ? "Lettura non disponibile" : "Costi delle voci non scritti")
                : costo === 0
                  ? t("Da verificare")
                  : vociSenzaCosto
                    ? t("Parziale: {n} voci senza costo", { n: vociSenzaCosto })
                    : undefined
        }
        tono={costo === 0 || vociSenzaCosto > 0 ? "attenzione" : undefined}
      />
      <Numero
        label={t("Margine")}
        valore={!perm.canViewMargins || marginePct == null ? "—" : marginePct.toLocaleString("it-IT") + "%"}
        nota={(p?.imponibile != null || (r.tipo === "computo" && costoVoci.data?.marginePct != null)) && perm.canViewMargins && marginePct != null ? t("sull'imponibile") : undefined}
      />
    </>
  );
  const attesaFv = impianto.isLoading ? <Skeleton className="mt-1 h-5 w-16" /> : "—";
  const numeriFv = (
    <>
      <Numero label={t("Potenza")} valore={conUnita(numeroFv(impianto.data?.potenza_kwp), "kWp") ?? attesaFv} />
      <Numero label={t("Rientro")} valore={conUnita(numeroFv(impianto.data?.payback_anni, 1), t("anni")) ?? attesaFv} />
      <Numero label={t("Risparmio anno 1")} valore={impianto.data?.risparmio_anno1 != null ? eur(impianto.data.risparmio_anno1) : attesaFv} />
    </>
  );

  const andamento = [
    [t("Creato"), momento(creato)],
    [t("Inviato"), momento(q?.sent_at ?? r.inviatoIl)],
    [t("Aperto dal cliente"), momento(q?.viewed_at ?? r.apertoIl)],
    [t("Firmato"), momento(q?.signed_at) ?? giorno(p?.firmatoIl)],
    [t("Ultima modifica"), momento(r.data)],
  ].filter(([, v]) => v);

  return (
    <>
      <Dialog
        open
        onOpenChange={(v) => {
          if (!v && possoUscire()) chiudi();
        }}
      >
        <DialogContent
          struttura="scorrevole"
          // Altezza fissa da tablet in su: mentre arrivano i dati i bottoni non si spostano.
          className={cn("!outline-none !ring-0 sm:h-[min(44rem,92dvh)] sm:w-[94vw] sm:max-w-6xl [&>button]:right-2 [&>button]:top-2 [&>button]:flex [&>button]:size-11 [&>button]:items-center [&>button]:justify-center max-sm:[&>button]:right-0")}
          // Il cursore va sul popup, non sul primo bottone già pronto in mezzo al contenuto.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement | null)?.focus();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (apertoDa?.isConnected) apertoDa.focus();
          }}
          // Esc mentre si corregge un appunto annulla la correzione, non chiude il popup.
          onEscapeKeyDown={(e) => {
            if (e.target instanceof Element && e.target.closest("[data-nota-in-modifica]")) e.preventDefault();
          }}
          onClickCapture={(e) => {
            const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
            const restaQui = !link || link.getAttribute("target") === "_blank" || /^(tel|mailto):/.test(link.getAttribute("href") ?? "") || e.metaKey || e.ctrlKey;
            if (!restaQui && !possoUscire()) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
        >
          <DialogHeader className="pr-8 text-left [overflow-wrap:anywhere]">
            <div className="flex items-start justify-between gap-x-8 max-sm:flex-wrap max-sm:gap-x-3 max-sm:gap-y-1.5">
              <div className="min-w-0 space-y-1 max-sm:w-full">
                <div className="flex flex-wrap items-center gap-2">
                  {targaTipo && (
                    <Badge variant="outline" className={cn("font-medium", targaTipo.className)}>
                      {t(targaTipo.label)}
                    </Badge>
                  )}
                  <span className="font-mono text-xs text-muted-foreground">{r.numero}</span>
                  {r.commerciale_nome && <span className="text-xs text-muted-foreground max-sm:hidden">· {r.commerciale_nome}</span>}
                  {!telefonino && statoVista}
                </div>
                <DialogTitle className="text-2xl leading-tight max-sm:text-lg">{r.cliente}</DialogTitle>
                <DialogDescription className={cn("line-clamp-2 max-sm:line-clamp-1", !r.titolo && "max-sm:sr-only")}>{r.titolo || t("Preventivo")}</DialogDescription>
              </div>
              {/* Sul telefono stato e totale stanno sulla stessa riga: resta più spazio per il contenuto. */}
              {telefonino && statoVista}
              <div className={cn("shrink-0 text-right max-sm:-mr-8 max-sm:ml-auto", totale == null && "max-sm:sr-only")}>
                <p className="text-xs text-muted-foreground max-sm:sr-only">{t("Totale IVA inclusa")}</p>
                <p className="text-3xl font-semibold tabular-nums tracking-tight max-sm:text-lg max-sm:leading-tight">{totale == null ? "—" : eur(totale)}</p>
                {r.scadenza && (
                  <p className={cn("text-xs max-sm:hidden", giorniAllaScadenza != null && giorniAllaScadenza <= 7 && notaScadenza ? "text-orange-700 dark:text-orange-300" : "text-muted-foreground")}>
                    {t("Valido fino al {data}", { data: giorno(r.scadenza) ?? "" })}
                    {notaScadenza ? ` · ${notaScadenza}` : ""}
                  </p>
                )}
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-6 text-sm [overflow-wrap:anywhere] max-sm:space-y-4">
            {vinciDalComputo && (
              <div role="alert" className="flex flex-wrap items-center justify-end gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-orange-950 dark:border-orange-500/40 dark:bg-orange-500/10 dark:text-orange-200">
                <span className="mr-auto min-w-0 flex-1 basis-60">{t("Il computo è cambiato dopo l'ultimo documento preparato per il cliente. Aprilo e segnalo vinto da lì: sconto, voci e rate di adesso passano alla commessa.")}</span>
                <Button size="sm" variant="ghost" onClick={() => chiediComputo(false)}>{t("Annulla")}</Button>
                <Button size="sm" asChild><Link to={r.href}>{t("Apri il computo")}</Link></Button>
              </div>
            )}
            {mossaScelta?.d === "perso" && <MotivoPersoDialog occupato={spostando} onAnnulla={() => scegliMossa(null)} onConferma={(perdita) => void esegui("perso", perdita)} />}
            {mossaScelta && mossaScelta.d !== "perso" && (
              <div className="flex flex-wrap items-center justify-end gap-2 rounded-lg border bg-muted/30 px-3 py-2">
                <span className="mr-auto">{t("Confermi «{azione}»?", { azione: t(mossaScelta.piano.descrizione) })}</span>
                <Button size="sm" variant="ghost" disabled={spostando} onClick={() => scegliMossa(null)}>
                  {t("Annulla")}
                </Button>
                <Button size="sm" autoFocus disabled={spostando} onClick={() => void esegui(mossaScelta.d)}>
                  {spostando ? t("Salvataggio…") : t("Conferma")}
                </Button>
              </div>
            )}

            <div className="grid gap-6 max-sm:gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
              <div className="min-w-0 space-y-6 max-sm:space-y-4">
                {/* Sul telefono si vedono solo i numeri che ci sono: gli appunti restano più vicini. */}
                <dl className={cn("gap-px overflow-hidden rounded-lg border bg-border max-sm:flex max-sm:flex-wrap sm:grid sm:grid-cols-4",
                  // Cinque numeri sulla stessa riga: un po' più stretti, così non si tagliano.
                  fotovoltaico && "sm:grid-cols-5 [&>div]:sm:px-3 [&_dd]:text-base [&_dd+dd]:text-xs",
                  !fotovoltaico && !caricaCosti && (costo == null || !perm.canViewCosts) && (marginePct == null || !perm.canViewMargins) && !r.scadenza && "max-sm:hidden")}>
                  {fotovoltaico ? numeriFv : costoEMargine}
                  {fotovoltaico ? costoEMargine : (
                    <>
                      <Numero label={t("Versione")} valore={serie.isError ? "—" : versione} soloLargo />
                      <Numero label={t("Scadenza")} valore={giorno(r.scadenza) ?? "—"} nota={notaScadenza} />
                    </>
                  )}
                </dl>

                <div className="grid gap-6 max-sm:gap-4 sm:grid-cols-2">
                  <Sezione titolo={t("Cliente")}>
                    <div className="space-y-1.5">
                      {linkContatto || linkCliente ? (
                        <Link className="inline-flex items-center gap-1 font-medium text-primary hover:underline" to={(linkContatto ?? linkCliente)!}>
                          {r.cliente} <ArrowUpRight className="h-3 w-3 shrink-0" />
                        </Link>
                      ) : (
                        <p className="font-medium">{r.cliente}</p>
                      )}
                      {cliente && <p className="text-muted-foreground">{cliente}</p>}
                      {telefono && (
                        <a className="flex items-center gap-2 text-primary hover:underline" href={`tel:${telefono}`}>
                          <Phone className="h-3.5 w-3.5" /> {telefono}
                        </a>
                      )}
                      {email && (
                        <a className="flex items-center gap-2 break-all text-primary hover:underline" href={`mailto:${email}`}>
                          <Mail className="h-3.5 w-3.5 shrink-0" /> {email}
                        </a>
                      )}
                      {!telefono && !email && !schede.isLoading && <p className="text-muted-foreground">{t("Nessun contatto salvato")}</p>}
                      {cantiere && (
                        <a className="flex items-start gap-2 text-primary hover:underline" target="_blank" rel="noopener noreferrer"
                          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cantiere)}`}>
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {cantiere}
                        </a>
                      )}
                    </div>
                  </Sezione>
                  <Sezione titolo={t("Collegamenti")}>
                    <div className="space-y-1.5">
                      {caricaIds || schede.isLoading ? (
                        <div role="status" aria-label={t("Caricamento…")} className="space-y-2">
                          {["w-3/4", "w-full", "w-1/2", "w-2/3"].map((w) => <Skeleton key={w} className={cn("h-4", w)} />)}
                        </div>
                      ) : (
                        <>
                          <Collegamento icona={UserRound} etichetta={t("Contatto")} nome={contatto?.nome || (contatto ? r.cliente : null)} vai={linkContatto} vuoto={contattoNascosto ? t(eliminate ? "La scheda del contatto non esiste più" : "Contatto collegato, ma non visibile da qui") : t("Nessun contatto collegato")} />
                          {anagrafica && <Collegamento icona={Building2} etichetta={t("Cliente")} nome={anagrafica.nome || r.cliente} vai={linkCliente} />}
                          <Collegamento
                            icona={Target}
                            etichetta={t("Opportunità")}
                            nome={trattativa ? trattativa.nome || t("Apri l'opportunità") : null}
                            vai={trattativa && perm.canViewMarketingOpportunities ? `/azienda/marketing/opportunita?apri=${encodeURIComponent(trattativa.id)}` : null}
                            nota={trattativa ? [trattativa.fase, trattativa.valore ? eur(trattativa.valore) : null, trattativa.prossima].filter(Boolean).join(" · ") : undefined}
                            vuoto={opportunitaNascosta ? t(eliminate ? "L'opportunità collegata non esiste più" : "Opportunità collegata, ma non visibile da qui") : t("Nessuna opportunità collegata")}
                          />
                          {perm.canViewSopralluoghi && sopralluoghi.map((x) => (
                            <Collegamento key={x.id} icona={ClipboardList} etichetta={t("Sopralluogo")} nome={x.codice || t("Sopralluogo")} vai={`/azienda/sopralluoghi/${x.id}`} />
                          ))}
                          {!commessaQuote.isLoading && (
                            <Collegamento icona={Briefcase} etichetta={t("Commessa")} nome={commessa ? t("Apri la commessa") : null} vai={commessa && perm.canViewOrders ? `/azienda/ordini/${commessa}` : null} vuoto={!perm.canViewOrders ? undefined : commessaNelCestino ? [t("Commessa nel cestino"), commessaNelCestino.codice].filter(Boolean).join(": ") : commessaQuote.isError ? t("Errore nel caricamento dei dati") : t("Nessuna commessa")} />
                          )}
                          {modifica && !firmato && !schede.isError && (!chi.length || !opportunita || (eliminate && (contattoNascosto || opportunitaNascosta))) && (
                            <Link className="inline-block text-xs text-muted-foreground underline hover:text-foreground" to={r.href}>
                              {t("Collega quello che manca dal preventivo")}
                            </Link>
                          )}
                          {schede.isError && <p role="alert" className="text-red-700">{t("Errore nel caricamento dei dati")}</p>}
                        </>
                      )}
                    </div>
                  </Sezione>
                </div>

                {impianto.data && <SchedaFotovoltaico impianto={impianto.data} />}

                {r.tipo === "classico" && (
                  <>
                    {/* Pianta o computo cambiati dopo il preventivo: quantità da aggiornare (o revisione). */}
                    <PreventivoDaAggiornare quoteId={r.id} companyId={company} bozza={r.stato_raw === "bozza" && !q?.signed_at} />
                    <OffertaPreventivoClassico id={r.id} companyId={company} />
                    <PlanimetrieAssociate companyId={company} tipo="preventivo" schedaId={r.id} nascondiSeVuoto />
                    {/* Blocca prezzo versato alla firma, prima che la commessa esista: poi la segue. */}
                    <BloccaPrezzoCard quoteId={r.id} />
                  </>
                )}

                {mostraAppunti && (
                  <AppuntiPreventivo
                    opportunitaId={trattativa?.id ?? null}
                    accesso={accessoAppunti}
                    onBozza={segnaCorrezione}
                    contattoId={contattoAppunti}
                    inCaricamento={caricaSchede}
                    errore={erroreSchede}
                    riprova={() => {
                      if (isError) void rileggiQuote();
                      if (progetto.isError) void progetto.refetch();
                      if (computo.isError) void computo.refetch();
                      if (schede.isError) void schede.refetch();
                    }}
                    testo={appunto}
                    scriviTesto={scriviAppunto}
                  />
                )}

                {((mostraCampoNota && (doveNota || notaSalvata)) || notaOmbra) && (
                  <Sezione
                    titolo={t("Note interne")}
                    azione={
                      (notaCambiata || notaAperta) && doveNota ? (
                        <div className="flex gap-2">
                          <Button size="sm" variant="ghost" disabled={salvaNota} onClick={chiudiNota}>
                            {t("Annulla")}
                          </Button>
                          <Button
                            size="sm"
                            disabled={salvaNota || !notaCambiata}
                            onClick={async () => {
                              salvataggioNota(true);
                              segnaErroreNota(null);
                              try {
                                await salvaNotaInterna(company, doveNota, nota ?? "");
                                await client.invalidateQueries({ queryKey: [notaDelDocumento ? "hub-documento" : "hub-progetto", company, r.tipo, r.id] });
                                chiudiNota();
                                toast.success(t("Nota salvata"));
                              } catch (e) {
                                segnaErroreNota(e instanceof Error ? t(e.message) : t("Nota non salvata"));
                              } finally {
                                salvataggioNota(false);
                              }
                            }}
                          >
                            {salvaNota ? t("Salvataggio…") : t("Salva nota")}
                          </Button>
                        </div>
                      ) : scriveAppunti && !notaAperta && doveNota && modifica ? (
                        <Button ref={bottoneNota} size="sm" variant="ghost" onClick={() => apriNota(true)}>{t("Modifica")}</Button>
                      ) : undefined
                    }
                  >
                    {!mostraCampoNota ? null : doveNota && modifica && (!scriveAppunti || notaAperta || notaCambiata) ? (
                      <Textarea
                        aria-label={t("Note interne")}
                        autoFocus={notaAperta}
                        // Aperta con «Modifica»: si riprende dalla fine, ed Esc annulla la correzione.
                        data-nota-in-modifica={notaAperta || undefined}
                        ref={campoNota}
                        onKeyDown={(e) => { if (e.key === "Escape" && notaAperta && !salvaNota) chiudiNota(); }}
                        rows={3}
                        placeholder={t("Solo per l'ufficio: il cliente non la vede.")}
                        value={nota ?? notaSalvata}
                        onChange={(e) => scriviNota(e.target.value)}
                      />
                    ) : (
                      <p className="whitespace-pre-line">{notaSalvata || "—"}</p>
                    )}
                    {erroreNota && <p role="alert" className="text-xs text-destructive">{erroreNota}</p>}
                    {notaOmbra && (
                      <p className="whitespace-pre-line rounded-md bg-muted/50 p-2 text-muted-foreground">
                        <span className="block text-xs font-medium">{t("Sul documento inviato")}</span>
                        {notaOmbra}
                      </p>
                    )}
                  </Sezione>
                )}

                {(contratto || (firma && modoFirma(firma)) || cartaDopoVinto) && (
                  <Sezione titolo={t("Firma e contratto")}>
                    {firma && <ContrattoFirmatoCard quote={firma} />}
                    {cartaDopoVinto && !contratto && (
                      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed p-3">
                        <p className="min-w-0 flex-1 max-sm:basis-full text-muted-foreground">{t("Se hai il contratto firmato su carta puoi caricarlo: resta salvato qui. Non è obbligatorio.")}</p>
                        <Button size="sm" variant="outline" onClick={() => possoUscire() && apriCarta(true)}>
                          <FileSignature className="mr-1.5 size-4" />{t("Carica il contratto firmato")}
                        </Button>
                      </div>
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

                <AllegatiInterni company={company} tipo={tipoDocumento(r.tipo)} id={r.id} modifica={modifica} />
              </div>

              <aside className="min-w-0 space-y-6 lg:border-l lg:pl-6">
                {/* Il titolo «Attività» lo scrive già l'elenco. */}
                {opportunita ? (
                  <LinkedTasks embedded compatta editable={modifica} opportunityId={opportunita} category="opportunita" companyId={company} />
                ) : !caricaSchede && contatto ? (
                  <LinkedTasks embedded compatta editable={modifica} contactId={contatto.id} category="contatti" companyId={company} />
                ) : (
                  <Sezione titolo={t("Attività")}>
                    {caricaSchede ? (
                      <p className="text-muted-foreground">{t("Caricamento…")}</p>
                    ) : (
                      <>
                        <p className="text-muted-foreground">{t("Per seguire le attività serve un contatto o un'opportunità.")}</p>
                        {r.tipo === "classico" && <NuovaAttivitaCollegata kind="quotes" id={r.id} className="-ml-2" />}
                        {modifica && (
                          <Link className="inline-block text-xs text-muted-foreground underline hover:text-foreground" to={r.href}>
                            {t("Collega quello che manca dal preventivo")}
                          </Link>
                        )}
                      </>
                    )}
                  </Sezione>
                )}
                {versioni.length > 1 && (
                  <VersioniSerie versioni={versioni} corrente={r.id} trova={(id) => (id === r.id ? r : trova?.(id) ?? null)}
                    apri={(altra) => { if (possoUscire()) apri?.(altra); }} />
                )}
                {commessaDiSerie && (
                  <p className="text-muted-foreground">
                    {t("Un'altra versione è già la commessa {codice}. I suoi importi non cambiano da soli.", { codice: commessaDiSerie.codice ?? "" })}
                  </p>
                )}
                {serie.isError && <p role="alert" className="text-destructive">{t("Versioni non disponibili.")}</p>}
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
                      {r.firmaIgnota ? t("Da qui non si vede se la firma è già stata chiesta al cliente.") : r.inviatoIl ? t("Firma chiesta al cliente il {data}.", { data: giorno(r.inviatoIl) ?? "" }) : t("Questo preventivo non è ancora stato preparato per l'invio: invii, aperture e firma compaiono qui dopo il primo invio.")}
                    </p>
                  </Sezione>
                )}
                {(isError || progetto.isError || impianto.isError) && <p role="alert" className="text-red-700">{t("Errore nel caricamento dei dati")}</p>}
              </aside>
            </div>
          </div>

          {/* Sul telefono i bottoni stanno in fila e vanno a capo solo se non ci stanno: più spazio al contenuto. */}
          <DialogFooter className="gap-2 max-sm:!flex max-sm:!flex-row max-sm:flex-wrap max-sm:!gap-1.5 max-sm:space-x-0 sm:justify-between">
            <div className="flex flex-wrap gap-2 max-sm:contents [&>*]:max-sm:min-h-11 [&>*]:max-sm:flex-auto [&>*]:max-sm:px-2">
              <StampaPdf r={r} firmati={firmati} onScaricato={() => setScaricato((n) => n + 1)} />
              {scaricato > 0 && puoiCambiareFase && !r.scaduto && (
                <ChiediSeInviato companyId={company} id={r.id} computo={r.tipo === "computo"} modulo={r.tipo === "classico" || r.tipo === "computo" ? undefined : modulo}
                  documentoId={r.tipo === "computo" ? q?.id ?? null : r.id} statoDocumento={statoPerFase!} cliente={r.cliente} titolo={`Preventivo ${r.numero}`.trim()} scaricato={scaricato} />
              )}
              {duplica && (
                <Button variant="outline" onClick={() => possoUscire() && duplica()}>
                  {t("Duplica")}
                </Button>
              )}
              {correlati && (
                <Button variant="outline" onClick={() => possoUscire() && correlati()}>
                  {t(telefonino ? "Altri preventivi" : "Altri preventivi del cliente")}
                </Button>
              )}
            </div>
            <div className="flex flex-wrap gap-2 max-sm:contents [&>*]:max-sm:min-h-11 [&>*]:max-sm:flex-auto [&>*]:max-sm:px-2">
              {r.tipo === "classico" ? (
                <AzioniPreventivoClassico id={r.id} statoElenco={r.stato_raw} apriInvio={apriInvio} possoUscire={possoUscire} chiudi={chiudi} serieInCommessa={!serie.isSuccess || !!commessaDiSerie} />
              ) : (
                <Button asChild variant={daRifare ? "outline" : "brand"}>
                  <Link to={r.href} aria-label={t(apriInModifica ? "Modifica preventivo" : "Apri preventivo")}>
                    {t(apriInModifica ? (telefonino ? "Modifica" : "Modifica preventivo") : telefonino ? "Apri" : "Apri preventivo")}
                  </Link>
                </Button>
              )}
              {daRifare && (
                <Button variant={r.tipo === "classico" || portaDifferenza ? "outline" : "brand"} onClick={() => possoUscire() && chiediVersione(true)}>
                  <Pencil className="mr-1.5 size-4" />{t("Modifica")}
                </Button>
              )}
              {portaDifferenza && (
                <Button asChild variant="brand">
                  <Link to={portaDifferenza}><Briefcase className="mr-1.5 size-4" />{t("Porta la differenza in commessa")}</Link>
                </Button>
              )}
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
            if (!possoUscire()) return;
            apriVinto(false);
            apriCarta(true);
            return;
          }
          await esegui("vinto");
          apriVinto(false);
        }}
      />
      {nuovaVersione && <NuovaVersioneDialog company={company} tipo={r.tipo} id={r.id} numero={r.numero} conCommessa={!!(commessa || commessaDiSerie)} chiudi={() => chiediVersione(false)} />}
      {carta && (
          <FirmatoSuCartaDialog
            open
            onOpenChange={(v) => !v && apriCarta(false)}
            quote={{ id: r.id, company_id: company, client_name: r.cliente, quote_number: r.numero }}
            modulo={r.tipo === "classico" ? undefined : modulo}
            onFirmato={() => {
              apriCarta(false);
              // Il popup riaperto deve trovare subito il contratto appena caricato.
              void client.invalidateQueries({ predicate: (x) => ["hub-documento", "hub-progetto", "module-quote"].includes(String(x.queryKey[0])) || String(x.queryKey[0]).startsWith("unified-prev") });
              chiudi();
            }}
          />
      )}
    </>
  );
}
