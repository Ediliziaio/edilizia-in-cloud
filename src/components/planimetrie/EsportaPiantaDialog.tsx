import { stageCommercialUpload } from "@/lib/commercial/storage";
import { SceltaSoluzioneArredi } from "./SceltaSoluzioneArredi";
import { ElencoControlli } from "./ControlloPrimaDellUso";
import { controlloPrimaDellUso } from "../../../shared/planimetrie/verificaDocumento.ts";
import { percorsiPlanimetrie } from "@/lib/planimetrie/render/percorsi";
/**
 * Esporta la pianta (fase 1 del piano di completamento, 1/11/2026): DXF a layer per AutoCAD,
 * PDF in scala con cartiglio, SVG e PNG, in stile tecnico o da presentazione.
 *
 * Le funzioni c'erano (src/lib/planimetrie/esporta, fase 6) ma nessuna pagina le usava.
 * Il cartiglio prende nome, recapiti e logo dell'azienda; se il logo non si carica si va senza.
 */
import { serializzaProgettoModificabile } from "@/lib/planimetrie/progettoModificabile";
import { immaginePerPdf } from "@/lib/planimetrie/esporta/cartiglio";
import { Fragment, useEffect, useId, useMemo, useRef, useState, type Ref } from "react";
import { datiCartiglioDaCollegamenti } from "@/lib/planimetrie/collegamenti";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { BookOpen, Check, Download, FileImage, FileText, Loader2, Paperclip, PenTool } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { caricaFontiPrezzi } from "@/lib/planimetrie/fontiPrezzi";
import { useBranding } from "@/hooks/useBranding";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Switch } from "@/components/ui/switch";
import { disegniDellaTavola, pianiProspetto } from "@/lib/planimetrie/prospetti";
import { allegaSchedeTecniche } from "@/lib/quotes/allegatiPreventivo";
import { renderVisitaPerFascicolo } from "@/lib/planimetrie/renderVisitaArchivio";
import { PaginaPdfProgetto, SfogliaPdfProgetto } from "./AnteprimaPdfProgetto";
import {
  allegatoPreventivo,
  aziendaDelCartiglio, caricaLogo, ErroreImpaginazione, esportaDxfMigliore, esportaPdf, esportaPng, esportaSvg,
  SCALE_STANDARD, numeraLocali, pianificaPdf, vistaDaPlanimetria, type DatiCartiglio, type FormatoFoglio, type ModoVista, type Orientamento,
} from "@/lib/planimetrie/esporta";
import type { Planimetria } from "../../../shared/planimetrie/modello.ts";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

// Re-export conservato per chi usava il helper dalla finestra di esportazione.
export { disegniDellaTavola } from "@/lib/planimetrie/prospetti";

type Formato = "presentazione" | "confronto-arredi" | "computo-pdf" | "computo-csv" | "progetto" | "fascicolo" | "pdf" | "dxf" | "svg" | "png";
type Stile = "tecnico" | "presentazione";

const FORMATI: Array<{ id: Formato; nome: string; nota: string; icona: typeof FileText }> = [
  { id: "presentazione", nome: "Presentazione cliente PDF", nota: "Render, piante arredate, ambienti e schede materiali in una presentazione da condividere con il cliente.", icona: FileImage },
  { id: "fascicolo", nome: "Fascicolo completo PDF", nota: "Tutti i piani, 3D, materiali, schede ambiente, serramenti, impianti e render di questa versione", icona: FileText },
  { id: "confronto-arredi", nome: "Confronto bagni PDF", nota: "Tre proposte di arredo per lo stesso bagno, con viste 3D e dotazioni.", icona: FileImage },
  { id: "computo-pdf", nome: "Computo metrico PDF", nota: "Lavorazioni della proposta per capitolo, quantità da verificare e prezzi assegnati.", icona: FileText },
  { id: "computo-csv", nome: "Computo metrico CSV", nota: "Lavorazioni della proposta in un foglio per Excel, con quantità, criteri e riferimenti.", icona: FileText },
  { id: "pdf", nome: "PDF in scala", nota: "Da stampare: cartiglio, scala, tabella delle stanze", icona: FileText },
  { id: "dxf", nome: "DXF (AutoCAD)", nota: "Si apre in AutoCAD e nei CAD: muri, demolizioni, nuovo, aperture, quote su layer separati", icona: PenTool },
  { id: "svg", nome: "SVG", nota: "Disegno vettoriale in scala, per grafica e web", icona: FileImage },
  { id: "progetto", nome: "Progetto modificabile", nota: "File JSON con tutti i piani e le proposte. Riaprilo da Planimetrie con Importa progetto. Foto e allegati restano nel loro archivio.", icona: PenTool },
  { id: "png", nome: "Immagine PNG", nota: "Per WhatsApp, email e presentazioni", icona: FileImage },
];

/** Le stesse uscite, raccolte per chi le riceve. */
const GRUPPI_FORMATO: Array<{ nome: string; formati: Formato[] }> = [
  { nome: "Per il cliente", formati: ["presentazione", "confronto-arredi", "png"] },
  { nome: "Per il cantiere e il preventivo", formati: ["fascicolo", "pdf", "computo-pdf", "computo-csv"] },
  { nome: "Per il tecnico", formati: ["dxf", "svg", "progetto"] },
];
/** Quelle che si possono sfogliare qui prima di scaricarle. */
const SFOGLIABILI: readonly Formato[] = ["presentazione", "fascicolo", "confronto-arredi", "pdf", "computo-pdf"];

function scarica(nome: string, dati: Uint8Array | Blob | string, tipo: string) {
  // Copia in un ArrayBuffer vero: un Uint8Array su SharedArrayBuffer non è un BlobPart.
  const parte: BlobPart = dati instanceof Uint8Array ? new Uint8Array(dati).buffer as ArrayBuffer : dati;
  const url = URL.createObjectURL(new Blob([parte], { type: tipo }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Più PDF in uno, nell'ordine dato (i piani di un edificio). */
export async function unisciPdf(parti: Uint8Array[]): Promise<Uint8Array> {
  const { PDFDocument } = await import("pdf-lib");
  const out = await PDFDocument.create();
  for (const dati of parti) {
    const d = await PDFDocument.load(dati);
    for (const pagina of await out.copyPages(d, d.getPageIndices())) out.addPage(pagina);
  }
  return out.save();
}

const nomeFile = (t: string) => (t || "pianta").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "pianta";

interface FascicoloPronto {
  documento: Planimetria; preliminare: boolean;
  chiave: string; nome: string; file: Blob; pagine: number; vistePiano3D: number; immaginiRender: number; avvisi: number;
}

function AnteprimaFascicolo({ fascicolo, onSfoglia, bottone }: { fascicolo: FascicoloPronto; onSfoglia: () => void; bottone: Ref<HTMLButtonElement> }) {
  const t = useT();
  return <div className="overflow-hidden rounded-xl border bg-card motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-150">
    <div className="flex items-start gap-2.5 border-b bg-emerald-50/80 px-3 py-3 text-emerald-900 dark:bg-emerald-950/35 dark:text-emerald-100">
      <Check aria-hidden className="mt-0.5 size-4 shrink-0"/>
      <div role="status">
        <p className="text-sm font-semibold">{fascicolo.preliminare ? t("Bozza preliminare pronta") : t("Fascicolo pronto")}</p>
        <p className="text-xs">{t(fascicolo.pagine === 1 ? "{n} pagina" : "{n} pagine", { n: fascicolo.pagine })} {fascicolo.vistePiano3D > 0 && <> · {t(fascicolo.vistePiano3D === 1 ? "{n} vista 3D" : "{n} viste 3D", { n: fascicolo.vistePiano3D })}</>} {fascicolo.immaginiRender > 0 && <> · {t("{n} render in archivio", { n: fascicolo.immaginiRender })}</>} · {(fascicolo.file.size / 1_000_000).toLocaleString(intlCampo(),{maximumFractionDigits:2})} MB</p>
      </div>
    </div>
    <PaginaPdfProgetto file={fascicolo.file} pagina={1} copertina/>
    <div className="space-y-2 border-t p-3">
      {fascicolo.avvisi > 0 && <p className="rounded-md bg-orange-50 px-2 py-1.5 text-xs text-orange-900 dark:bg-orange-950/30 dark:text-orange-200">{t("Gli allegati da recuperare sono indicati nel PDF.")}</p>}
      <Button ref={bottone} type="button" size="sm" variant="outline" className="w-full gap-1.5" onClick={onSfoglia}><BookOpen className="size-4"/>{t("Sfoglia il PDF")}</Button>
    </div>
  </div>;
}

export function EsportaPiantaDialog({
  aperto, onChiudi, documento, titolo, versione, livelloId, propostaId, haProgetto, planimetriaId, ambitoIniziale, formatoIniziale = "fascicolo",
  modifiche3DNonSalvate = false, documentoOriginale, percorsoVerifiche, onSalvaLocale, onSoluzioneApplicata,
}: {
  aperto: boolean;
  /** Per allegare la pianta a un preventivo (fase 8): il file prende l'id e la versione. */
  planimetriaId?: string;
  onChiudi: () => void;
  documento: Planimetria;
  titolo: string;
  versione: number;
  livelloId: string;
  propostaId?: string;
  /** La pianta ha uno stato di progetto: si può scegliere progetto o confronto. */
  haProgetto: boolean;
  /** Stato scelto nella scheda, anche su un piano senza opere della proposta. */
  ambitoIniziale?: string;
  formatoIniziale?: Formato;
  modifiche3DNonSalvate?: boolean;
  /** Tavola di una bozza locale. Per le versioni archiviate si usa la sorgente aziendale. */
  documentoOriginale?: File;
  percorsoVerifiche?: string;
  onSalvaLocale?: (doc: Planimetria, versioneAttesa: number, nota: string) => Promise<number>;
  onSoluzioneApplicata?: (propostaId: string, versioneSalvata: number) => void;
}) {
  const tr = useT();
  const { effectiveCompany } = useAuth();
  const permessi = usePermissions();
  const { branding } = useBranding();
  const [formato, setFormato] = useState<Formato>(formatoIniziale);
  const fascicoloPdf = formato === "fascicolo" || formato === "presentazione";
  const confrontoArredi = formato === "confronto-arredi";
  const computo = formato === "computo-pdf" || formato === "computo-csv";
  const proposteComputo = useMemo(() => {
    const proposte = documento.livelli.flatMap(l => l.proposte);
    return [...new Map(proposte.map(p => [p.id, p.nome])).entries()];
  }, [documento]);
  const [varianteComputo, setVarianteComputo] = useState(propostaId ?? ambitoIniziale?.replace(/^progetto:/, "") ?? "");
  const selezioneComputo = proposteComputo.some(([id]) => id === varianteComputo) ? varianteComputo : proposteComputo[0]?.[0];
  const bagniConfronto = documento.livelli.flatMap(livello =>
    (livello.proposte.find(p => p.id === selezioneComputo)?.locali ?? [])
      .filter(l => l.destinazione === "bagno")
      .map(l => ({ id: livello.id + "/" + l.id, livelloId: livello.id, localeId: l.id, nome: l.nome + " · " + livello.nome })));
  const [bagnoConfronto, setBagnoConfronto] = useState("");
  const sceltaConfronto = bagniConfronto.find(b => b.id === bagnoConfronto) ?? bagniConfronto[0];
  const [modoReti, setModoReti] = useState<"integrazione" | "rifacimento">("integrazione");
  const notaFormatoId = useId();
  const formatoCorrente = FORMATI.find(f => f.id === formato) ?? FORMATI[0];
  const [modo, setModo] = useState<ModoVista>(ambitoIniziale ? ambitoIniziale.startsWith("progetto:") ? "progetto" : "fatto" : haProgetto ? "progetto" : "fatto");
  const [stile, setStile] = useState<Stile>("tecnico");
  const [foglio, setFoglio] = useState<FormatoFoglio>("A4");
  const [orientamento, setOrientamento] = useState<Orientamento>("orizzontale");
  const [scala, setScala] = useState<string>("auto");
  const [cliente, setCliente] = useState("");
  const [cantiere, setCantiere] = useState("");
  // Committente e cantiere dalle schede collegate: si riempiono solo se l'utente non ha già scritto.
  useEffect(() => {
    const companyId = effectiveCompany?.id;
    if (!aperto || !planimetriaId || !companyId) return;
    let attivo = true;
    void datiCartiglioDaCollegamenti(companyId, planimetriaId).then((d) => {
      if (!attivo) return;
      if (d.committente) setCliente((v) => v || d.committente!);
      if (d.cantiere) setCantiere((v) => v || d.cantiere!);
    }).catch((): undefined => undefined);
    return () => { attivo = false; };
  }, [aperto, planimetriaId, effectiveCompany?.id]);
  const [inCorso, setInCorso] = useState(false);
  const [faseFascicolo, setFaseFascicolo] = useState("");
  const [viste3DPreliminari, setViste3DPreliminari] = useState(true);
  const [renderDaIncludere, setRenderDaIncludere] = useState<"ultimi" | "tutti">("ultimi");
  const [fascicolo, setFascicolo] = useState<FascicoloPronto>();
  const [leggiFascicolo, setLeggiFascicolo] = useState(false);
  const apriLettura = useRef<HTMLButtonElement>(null);
  const [erroreEsportazione, setErroreEsportazione] = useState("");
  const [preventivoId, setPreventivoId] = useState<string>("");
  const [allegando, setAllegando] = useState(false);
  // Tavola completa: dopo la pianta, i fogli con prospetti e sezione.
  const [conProspetti, setConProspetti] = useState(false);
  // Con più piani: tutti nello stesso PDF, dal più basso, ognuno sulla sua pagina in scala.
  const [tuttiIPiani, setTuttiIPiani] = useState(false);
  const [tripla, setTripla] = useState(false);
  // Locali numerati («1. Soggiorno»), per i rimandi in capitolati e computi
  const [numera, setNumera] = useState(false);
  const piuPiani = documento.livelli.length > 1;
  const pianoAttivo = documento.livelli.find(l=>l.id===livelloId) ?? documento.livelli[0];
  const puoTavoleComparabili = haProgetto && (piuPiani && tuttiIPiani || pianoAttivo?.proposte.some(p=>!propostaId || p.id===propostaId));
  const tavoleComparabili = formato==="pdf" && tripla && puoTavoleComparabili;

  // Preventivi a cui si può allegare: quelli standard (i moduli fanno il PDF nel browser), non firmati.
  const preventivi = useQuery({
    queryKey: ["planimetria-preventivi-allegabili", effectiveCompany?.id],
    enabled: aperto && !!effectiveCompany?.id && !!planimetriaId && !!permessi.canViewPreventivi && (fascicoloPdf || formato === "pdf"),
    queryFn: async () => {
      const { data, error } = await supabase.from("quotes")
        .select("id, quote_number, title, client_name, status, source")
        .eq("company_id", effectiveCompany!.id).is("deleted_at", null).is("signed_at", null)
        .order("created_at", { ascending: false }).limit(60);
      if (error) throw error;
      return (data ?? []).filter((q) => !String(q.source ?? "").startsWith("modulo:"));
    },
  });

  // I dati dell'impresa per il cartiglio: si leggono solo quando serve.
  const azienda = useQuery({
    queryKey: ["planimetria-cartiglio-azienda", effectiveCompany?.id],
    enabled: aperto && !!effectiveCompany?.id,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("companies")
        .select("name, legal_address, legal_postal_code, legal_city, legal_province, vat_number, phone, email")
        .eq("id", effectiveCompany!.id).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  // Un ID locale serve anche all'archivio 3D offline: non implica che la
  // tavola originale sia già disponibile nell'archivio aziendale.
  const sorgenteLocale = planimetriaId && effectiveCompany?.id ? undefined : documentoOriginale;
  const controlloPdf = useMemo(() => controlloPrimaDellUso(documento, "pdf"), [documento]);
  const preliminare = fascicoloPdf && !controlloPdf.ok;
  const chiaveFascicolo = JSON.stringify([formato, !!permessi.canViewPreventivi, preliminare, preliminare && viste3DPreliminari,sorgenteLocale?.name, sorgenteLocale?.size, sorgenteLocale?.lastModified,effectiveCompany?.id, planimetriaId, versione, propostaId, modo, cliente, cantiere, renderDaIncludere, branding?.logo_url, azienda.data]);
  const pronto = fascicoloPdf && fascicolo?.chiave === chiaveFascicolo && fascicolo.documento === documento ? fascicolo : undefined;
  /** Il PDF guardato con «Vedi prima»: sta qui finché si legge, e «Scarica» dà proprio questo file. */
  const [visto, setVisto] = useState<{ nome: string; file: Blob; pagine: number }>();
  const inLettura = visto ?? (pronto && leggiFascicolo ? pronto : undefined);
  const sfogliando = !!inLettura;
  const chiudi = () => { setFascicolo(undefined); setLeggiFascicolo(false); setVisto(undefined); setErroreEsportazione(""); onChiudi(); };
  const tornaAlleOpzioni = () => {
    setLeggiFascicolo(false);
    setVisto(undefined);
    requestAnimationFrame(() => apriLettura.current?.focus({ preventScroll: true }));
  };

  const vista = useMemo(() => {
    try {
      const l = documento.livelli.find((l) => l.id === livelloId) ?? documento.livelli[0];
      const modoPiano = propostaId && !l?.proposte.some((p) => p.id === propostaId) ? "fatto" : haProgetto ? tavoleComparabili ? "confronto" : modo : "fatto";
      const v = vistaDaPlanimetria(documento, { modo: modoPiano, livelloId, propostaId });
      return numera ? numeraLocali(v) : v;
    } catch {
      return null;
    }
  }, [documento, modo, livelloId, propostaId, haProgetto, numera, tavoleComparabili]);

  // Lo stato disegnato nei prospetti: com'è oggi, oppure la proposta scelta.
  const statoDisegnato = useMemo(() => {
    const liv = documento.livelli.find((l) => l.id === livelloId) ?? documento.livelli[0];
    if (!liv) return null;
    if (!haProgetto || modo === "fatto") return liv.fatto;
    return propostaId ? liv.proposte.find((p) => p.id === propostaId) ?? liv.fatto : liv.proposte[0] ?? liv.fatto;
  }, [documento, livelloId, propostaId, haProgetto, modo]);

  const anteprima = useMemo(() => {
    if (!vista || !aperto) return null;
    try {
      const { svg } = esportaSvg(vista, { scala: 50, stile, sfondo: "bianco" });
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    } catch {
      return null;
    }
  }, [vista, stile, aperto]);

  const base = `${nomeFile(titolo)}-${haProgetto ? modo : "fatto"}`;

  const cartiglioPerOra = async (): Promise<DatiCartiglio | null> => {
    if (!vista) return null;
    const logo = await caricaLogo(branding?.logo_url ?? null).catch((): null => null);
    return {
      azienda: aziendaDelCartiglio(azienda.data ?? { name: effectiveCompany?.name ?? null }, branding ?? null, logo),
      cliente: cliente.trim() || undefined,
      indirizzoCantiere: cantiere.trim() || undefined,
      oggetto: vista.livello ?? undefined,
      data: new Date(),
      versione: `v${versione}`,
    };
  };

  const preparaFascicolo = async (cartiglio: DatiCartiglio, bozza = false) => {
    const { renderPerFascicolo, sorgentePerFascicolo, campioniPersonaliPerFascicolo, documentoOriginalePerFascicolo } = await import("@/lib/planimetrie/fascicoloDati");
    const { esportaFascicolo } = await import("@/lib/planimetrie/fascicoloPdf");
    setFaseFascicolo(tr("Leggo i render del progetto"));
    const proposta = propostaId ?? documento.livelli.flatMap((l) => l.proposte)[0]?.id;
    const ambito = modo !== "fatto" && proposta ? `progetto:${proposta}` : "fatto";
    const [renders, renderVisita, renderCasa, dettagliCasa] = await Promise.allSettled([
      planimetriaId && effectiveCompany?.id ? renderPerFascicolo(effectiveCompany.id, planimetriaId) : Promise.resolve([]),
      planimetriaId ? renderVisitaPerFascicolo({ planimetriaId, versione, ambito }) : Promise.resolve([]),
      planimetriaId ? renderVisitaPerFascicolo({ planimetriaId, versione, ambito, serie: "stanze" }) : Promise.resolve([]),
      planimetriaId ? renderVisitaPerFascicolo({ planimetriaId, versione, ambito, serie: "dettagli" }) : Promise.resolve([]),
    ]);
    const avvisiIniziali = [
      ...(renders.status === "rejected" ? ["Archivio Render AI"] : []),
      ...(dettagliCasa.status === "rejected" ? ["Archivio dei dettagli delle stanze in questo browser"] : []),
      ...(renderCasa.status === "rejected" ? ["Archivio dei render della casa in questo browser"] : []),
      ...(renderVisita.status === "rejected" ? ["Archivio dei render della visita in questo browser"] : []),
    ];
    const sorgenti = new Map<string, Promise<Uint8Array | null>>();
    const leggiSorgente = (render: { original_photo_url?: string | null }) => {
      const path = render.original_photo_url;
      if (!path || !effectiveCompany?.id) return Promise.resolve(null);
      if (!sorgenti.has(path)) sorgenti.set(path, sorgentePerFascicolo(effectiveCompany.id, path));
      return sorgenti.get(path)!;
    };
    // Importi e previsione entrano nel PDF solo per chi li può vedere.
    const fontiPrezzi = formato !== "presentazione" && permessi.canViewPreventivi && effectiveCompany?.id ? await caricaFontiPrezzi(effectiveCompany.id, ["nuovo_tramezzo"]) : undefined;
    return esportaFascicolo({
      documento, titolo, versione, ambito, cartiglio, fontiPrezzi,
      profilo: formato === "presentazione" ? "cliente" : "tecnico",
      modalita: bozza ? "preliminare" : "definitivo",
      viste3DPreliminari: bozza ? viste3DPreliminari : undefined,
      renders: renders.status === "fulfilled" ? renders.value : [],
      renderVisita: [
        ...(renderVisita.status === "fulfilled" ? renderVisita.value : []),
        ...(renderCasa.status === "fulfilled" ? renderCasa.value : []),
        ...(dettagliCasa.status === "fulfilled" ? dettagliCasa.value : []),
      ],
      avvisiIniziali, renderDaIncludere, progresso: setFaseFascicolo, leggiSorgente,
      originaleDiRiferimento: sorgenteLocale ? { nome: sorgenteLocale.name } : undefined,
      leggiDocumentoOriginale: async () => {
        if (sorgenteLocale) return (await immaginePerPdf(sorgenteLocale, 4096))?.dati ?? null;
        return effectiveCompany?.id ? documentoOriginalePerFascicolo(effectiveCompany.id, documento.letturaDocumento?.sorgente?.percorso) : null;
      },
      leggiCampioniPersonali: (render) => effectiveCompany?.id ? campioniPersonaliPerFascicolo(effectiveCompany.id, render.scelte) : Promise.resolve([]),
    });
  };

  const preparaPdf = async (cartiglio: DatiCartiglio) => {
    const opzioni = { formato:foglio, orientamento, scala:scala==="auto" ? "auto" as const : Number(scala), stile:tavoleComparabili ? "tecnico" as const : stile,
      quoteAutomatiche:tavoleComparabili ? "ingombri" as const : undefined };
    const piani = piuPiani && tuttiIPiani ? [...documento.livelli].sort((a,b)=>a.quota-b.quota) : [pianoAttivo];
    const selezione = propostaId ?? pianoAttivo?.proposte[0]?.id ?? documento.livelli.flatMap(l=>l.proposte)[0]?.id;
    let numeroLocale = 1;
    const viste = piani.flatMap(piano=>{
      const haVariante = haProgetto && piano.proposte.some(p=>p.id===selezione);
      const modi: ModoVista[] = tavoleComparabili && haVariante ? ["fatto","progetto","confronto"] : [haVariante ? modo : "fatto"];
      return modi.map(m=>{
        const v = vistaDaPlanimetria(documento,{livelloId:piano.id,propostaId:selezione,modo:m});
        if (tavoleComparabili) v.quote = v.quote.filter(q=>q.origine!=="da_documento");
        if (!numera) return v;
        const numerata = numeraLocali(v,tavoleComparabili ? 1 : numeroLocale);
        numeroLocale += v.locali.length;
        return numerata;
      });
    });
    const scalaComune = tavoleComparabili && opzioni.scala==="auto"
      ? Math.max(...viste.map(v=>pianificaPdf(v,opzioni).scala)) : opzioni.scala;
    const parti = [];
    for (const [indice,v] of viste.entries()) {
      parti.push(await esportaPdf(v,{...cartiglio,oggetto:v.livello ?? undefined,tavola:String(indice+1).padStart(2,"0")},
        {...opzioni,scala:scalaComune}));
    }
    const r = parti[0];
    const dati = parti.length===1 ? r.dati : await unisciPdf(parti.map(p=>p.dati));
    if (!conProspetti) return {...r,dati,fogli:parti.length};
    const ambito = haProgetto && (tavoleComparabili || modo!=="fatto") && selezione ? `progetto:${selezione}` : "fatto";
    const stato = tavoleComparabili ? pianoAttivo?.proposte.find(p=>p.id===selezione) ?? pianoAttivo?.fatto : statoDisegnato;
    const disegni = disegniDellaTavola(stato,pianoAttivo?.tetto,piuPiani ? pianiProspetto(documento,ambito) : undefined,{nord:documento.nord});
    if (!disegni.length) return {...r,dati,fogli:parti.length};
    const { accodaTavole, accodaFoglioImpianti } = await import("@/lib/planimetrie/tavole");
    const intestazione = [titolo,cartiglio.versione,tavoleComparabili ? "Progetto" : vista?.livello].filter(Boolean).join(" - ");
    const t = await accodaTavole(dati,disegni,{formato:foglio,intestazione,primoNumero:parti.length+1});
    const imp = stato ? await accodaFoglioImpianti(t.dati,stato,{formato:foglio,intestazione,numero:parti.length+1+t.fogli}) : null;
    return {...r,dati:imp?.dati ?? t.dati,fogli:parti.length+t.fogli+(imp ? 1 : 0)};
  };

  /** La pianta in A4 come scheda del preventivo: si accoda al PDF che parte al cliente. */
  const allega = async () => {
    if (!controlloPdf.ok) { toast.error(tr("Verifica il documento prima di allegare il PDF.")); return; }
    if (!vista || !planimetriaId || !preventivoId || !effectiveCompany?.id) return;
    setAllegando(true);
    try {
      const cartiglio = await cartiglioPerOra();
      if (!cartiglio) throw new Error(tr("La pianta non ha niente da disegnare."));
      const a = fascicoloPdf ? await preparaFascicolo(cartiglio) : tavoleComparabili ? await preparaPdf(cartiglio) : await allegatoPreventivo(vista, cartiglio, { stile });
      const percorso = `${effectiveCompany.id}/planimetrie/${planimetriaId}-v${versione}-${Date.now()}.pdf`;
      const corpo = new Uint8Array(a.dati).buffer as ArrayBuffer;
      await stageCommercialUpload({companyId:effectiveCompany.id,bucket:"quote-materials",path:percorso,sourceType:"quote",sourceId:preventivoId});
      const { error: errFile } = await supabase.storage.from("quote-materials").upload(percorso, new Blob([corpo], { type: "application/pdf" }), { contentType: "application/pdf" });
      if (errFile) throw new Error(tr("Il file della pianta non si è caricato: controlla di poter modificare i preventivi."));
      const { data: utente } = await supabase.auth.getUser();
      const { data: scheda, error: errScheda } = await supabase.from("quote_pdf_materials")
        .insert({ company_id: effectiveCompany.id, created_by: utente.user!.id, name: `${formato === "presentazione" ? "Presentazione cliente" : fascicoloPdf ? "Fascicolo completo" : "Pianta"} — ${titolo} (v${versione})`, storage_path: percorso, category: "planimetria", file_size_bytes: a.dati.byteLength })
        .select("id").single();
      if (errScheda || !scheda) throw new Error(tr("La scheda della pianta non si è creata."));
      const nonAllegate = await allegaSchedeTecniche(preventivoId, [{ material_id: scheda.id, sort_order: 0, nome: titolo }]);
      if (nonAllegate.length) throw new Error(tr("La pianta non si è allegata al preventivo."));
      const q = preventivi.data?.find((x) => x.id === preventivoId);
      toast.success(fascicoloPdf ? tr("Fascicolo completo allegato al preventivo") : tr("Pianta allegata al preventivo"), { description: tr("{numero} — esce in fondo al PDF del preventivo (se «schede tecniche» è acceso).", { numero: q?.quote_number ?? "" }) });
    } catch (e) {
      toast.error(tr("Allegato non riuscito"), { description: messaggioErrore(e) });
    } finally {
      setAllegando(false);
      setFaseFascicolo("");
    }
  };

  /** «Vedi prima»: lo stesso file che si scaricherebbe, aperto qui invece che salvato. */
  const mostra = async (nome: string, dati: Uint8Array) => {
    const { PDFDocument } = await import("pdf-lib");
    const pagine = (await PDFDocument.load(dati)).getPageCount();
    setVisto({ nome, pagine, file: new Blob([new Uint8Array(dati).buffer], { type: "application/pdf" }) });
  };

  const esporta = async (vediPrima = false) => {
    if (visto) { scarica(visto.nome, visto.file, "application/pdf"); return; }
    if (confrontoArredi) {
      if (!sceltaConfronto || !selezioneComputo) return;
      setErroreEsportazione("");
      setInCorso(true);
      try {
        const { confrontoArrediPdf } = await import("@/lib/planimetrie/confrontoArrediPdf");
        const dati = await confrontoArrediPdf(documento, { livelloId: sceltaConfronto.livelloId,
          propostaId: selezioneComputo, localeId: sceltaConfronto.localeId, versione });
        if (vediPrima) await mostra(nomeFile(titolo) + "-confronto-bagni.pdf", dati);
        else scarica(nomeFile(titolo) + "-confronto-bagni.pdf", dati, "application/pdf");
      } catch (e) { setErroreEsportazione(messaggioErrore(e)); }
      finally { setInCorso(false); }
      return;
    }
    if (computo) {
      if (!selezioneComputo) return;
      setInCorso(true);
      setErroreEsportazione("");
      try {
        const { scaricaComputoPlanimetria, preparaComputoPlanimetria, pdfComputoPlanimetria } = await import("@/lib/planimetrie/computoPlanimetriaExport");
        const fontiPrezzi = permessi.canViewPreventivi && effectiveCompany?.id ? await caricaFontiPrezzi(effectiveCompany.id, ["nuovo_tramezzo"]) : undefined;
        const scelte = { titolo, varianteId: selezioneComputo, versione, includiPrezzi: !!permessi.canViewPreventivi, modoImpianti: modoReti, fontiPrezzi };
        if (vediPrima) await mostra(`${nomeFile(titolo)}-computo-${selezioneComputo}-v${versione}.pdf`, await pdfComputoPlanimetria(preparaComputoPlanimetria(documento, scelte)));
        else await scaricaComputoPlanimetria(documento, scelte, formato === "computo-pdf" ? "pdf" : "csv");
      } catch (errore) {
        setErroreEsportazione(messaggioErrore(errore));
      } finally {
        setInCorso(false);
      }
      return;
    }
    if (formato === "progetto") {
      try {
        const json = serializzaProgettoModificabile(documento, titolo, !!permessi.canViewPreventivi);
        scarica(`${nomeFile(titolo)}-v${versione}.planimetria.json`, json, "application/json");
      } catch (e) {
        setErroreEsportazione(messaggioErrore(e));
      }
      return;
    }
    if (!controlloPdf.ok && !preliminare) { toast.error(tr("Verifica il documento prima di esportare la pianta.")); return; }
    if (!vista) { toast.error(tr("La pianta non ha niente da disegnare in questo stato.")); return; }
    if (pronto) { if (vediPrima) setLeggiFascicolo(true); else scarica(pronto.nome, pronto.file, "application/pdf"); return; }
    setErroreEsportazione("");
    setInCorso(true);
    try {
      if (fascicoloPdf) {
        const cartiglio = (await cartiglioPerOra())!;
        const r = await preparaFascicolo(cartiglio, preliminare);
        const nome = `${nomeFile(titolo)}-${formato === "presentazione" ? "presentazione-cliente" : "fascicolo-completo"}${preliminare ? "-bozza-preliminare" : ""}-v${versione}.pdf`;
        const file = new Blob([new Uint8Array(r.dati).buffer], { type: "application/pdf" });
        setFascicolo({ documento, preliminare, chiave: chiaveFascicolo, nome, file, pagine: r.pagine, immaginiRender: r.immaginiRender, vistePiano3D: r.vistePiano3D, avvisi: r.avvisi });
        if (vediPrima) setLeggiFascicolo(true);
        else scarica(nome, file, "application/pdf");
      } else if (formato === "pdf") {
        const cartiglio = (await cartiglioPerOra())!;
        const r = await preparaPdf(cartiglio);
        const variante = modo === "fatto" && !tavoleComparabili ? undefined : propostaId
          ? documento.livelli.flatMap(l => l.proposte).find(p => p.id === propostaId)
          : pianoAttivo?.proposte[0];
        const dettagli = tavoleComparabili ? "fatto-progetto-comparativa" : haProgetto ? modo : "fatto";
        const nomePdf = [nomeFile(titolo).slice(0,90), dettagli,
          variante && `${nomeFile(variante.nome).slice(0,55)}-${nomeFile(variante.id)}`, `v${versione}`].filter(Boolean).join("-");
        const nome = tavoleComparabili ? `${nomePdf}-${foglio}`
          : conProspetti ? `${nomePdf}-tavola-${foglio}` : `${nomePdf}${piuPiani && tuttiIPiani ? "-tutti-i-piani" : ""}-${foglio}-1-${r.scala}`;
        if (vediPrima) return await mostra(`${nome}.pdf`, r.dati);
        scarica(`${nome}.pdf`,r.dati,"application/pdf");
        toast.success(r.fogli>1 ? tr("PDF pronto · {n} fogli", { n: r.fogli }) : tr("PDF pronto in scala 1:{scala}", { scala: String(r.scala ?? "") }));
      } else if (formato === "dxf") {
        const r = await esportaDxfMigliore(vista, { unita: "cm", scala: 50, stile });
        scarica(`${base}.dxf`, r.dati, "application/dxf");
        toast.success(tr("DXF pronto"), { description: tr("Unità: centimetri. Layer MURI, DEMOLIZIONI, NUOVO, APERTURE, QUOTE, TESTI, ARREDI, LOCALI.") });
      } else if (formato === "svg") {
        const r = esportaSvg(vista, { scala: 50, stile, sfondo: "bianco" });
        scarica(`${base}.svg`, r.svg, "image/svg+xml");
        toast.success(tr("SVG pronto in scala 1:50"));
      } else {
        const r = await esportaPng(vista, { scala: 50, stile, sfondo: "bianco", dpi: 200 });
        scarica(`${base}.png`, r.blob, "image/png");
        toast.success(tr("Immagine pronta"));
      }
    } catch (e) {
      const messaggio = e instanceof ErroreImpaginazione || e instanceof Error ? e.message : tr("Esportazione non riuscita.");
      setErroreEsportazione(messaggio);
    } finally {
      setInCorso(false);
      setFaseFascicolo("");
    }
  };

  const fermo = inCorso || allegando || (confrontoArredi ? !sceltaConfronto : computo ? !selezioneComputo : formato !== "progetto" && (!vista || (!preliminare && !controlloPdf.ok)));

  return (
    <Dialog open={aperto} onOpenChange={(v) => { if (!v && !inCorso && !allegando) chiudi(); }}>
      <DialogContent className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl"
        onEscapeKeyDown={e => { if (sfogliando) { e.preventDefault(); tornaAlleOpzioni(); } }}>
        <DialogHeader className="shrink-0 border-b px-4 py-4 pr-12 text-left sm:px-6">
          <DialogTitle>{tr("Esporta il progetto")}</DialogTitle>
          <DialogDescription>{tr("Un fascicolo completo con disegni, informazioni e immagini, oppure una singola tavola in scala.")}</DialogDescription>
        </DialogHeader>
        <div key={sfogliando ? "fascicolo" : "opzioni"} className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
        {inLettura ? <SfogliaPdfProgetto file={inLettura.file} pagine={inLettura.pagine} torna={tornaAlleOpzioni}/> : <>
        {!confrontoArredi && !computo && formato !== "progetto" && !controlloPdf.ok && <details className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-950">
          <summary className="cursor-pointer font-medium">{tr("{n} controlli da completare", { n: controlloPdf.problemi.length + controlloPdf.daVerificare.length })}</summary>
          <ElencoControlli controllo={controlloPdf} modifica={percorsoVerifiche ?? (planimetriaId ? percorsiPlanimetrie.modifica(planimetriaId) : undefined)}/>
        </details>}
        {modifiche3DNonSalvate && <p className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-900 dark:border-orange-900 dark:bg-orange-950/35 dark:text-orange-100">{tr("Il PDF usa la versione {versione} salvata. Per includere le modifiche 3D in corso, salvale dal visore.", { versione: String(versione ?? "") })}</p>}

        <fieldset disabled={inCorso || allegando} className="grid gap-5 md:grid-cols-[1fr_1.1fr]">
          <div className="space-y-4">
            <div className="space-y-2">
            <ToggleGroup type="single" value={formato} aria-label={tr("Formato")} aria-describedby={notaFormatoId} className="grid grid-cols-2 items-stretch gap-1.5"
              onValueChange={v => {
                if (!v) return;
                setFormato(v as Formato); setErroreEsportazione("");
                if ((v === "fascicolo" || v === "presentazione") && modo === "confronto") setModo("progetto");
              }}>
              {GRUPPI_FORMATO.map(g => <Fragment key={g.nome}>
                <p className="col-span-2 pt-1.5 text-xs font-medium text-muted-foreground first:pt-0">{tr(g.nome)}</p>
                {FORMATI.filter(f => g.formati.includes(f.id)).map((f) => (
                <ToggleGroupItem key={f.id} value={f.id} className="h-auto min-h-10 justify-start gap-1.5 rounded-lg border px-2.5 py-2 text-left text-xs leading-snug
                  data-[state=on]:border-primary/50 data-[state=on]:bg-primary/10 data-[state=on]:text-primary motion-safe:active:scale-[.98]">
                  <f.icona className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>{tr(f.nome)}</span>
                </ToggleGroupItem>
              ))}</Fragment>)}
            </ToggleGroup>
            <p id={notaFormatoId} className="min-h-8 text-xs leading-snug text-muted-foreground">{tr(formatoCorrente.nota)}</p>
            </div>

            {!confrontoArredi && !computo && formato !== "progetto" && haProgetto && !tavoleComparabili && (
              <div className="space-y-1.5">
                <Label className="text-xs">{tr("Cosa disegnare")}</Label>
                <ToggleGroup type="single" value={modo} onValueChange={(v) => v && setModo(v as ModoVista)} variant="outline" size="sm" className="justify-start">
                  <ToggleGroupItem value="fatto">{tr("Com'è oggi")}</ToggleGroupItem>
                  <ToggleGroupItem value="progetto">{tr("Progetto")}</ToggleGroupItem>
                  {!fascicoloPdf && <ToggleGroupItem value="confronto">{tr("Confronto")}</ToggleGroupItem>}
                </ToggleGroup>
                {modo === "confronto" && <p className="text-[11px] text-muted-foreground">{tr("Giallo = da demolire, rosso = nuovo.")}</p>}
              </div>
            )}

            {!confrontoArredi && !computo && formato !== "progetto" && !fascicoloPdf && !tavoleComparabili && <div className="space-y-1.5">
              <Label className="text-xs">{tr("Stile")}</Label>
              <ToggleGroup type="single" value={stile} onValueChange={(v) => v && setStile(v as Stile)} variant="outline" size="sm" className="justify-start">
                <ToggleGroupItem value="tecnico">{tr("Tecnico")}</ToggleGroupItem>
                <ToggleGroupItem value="presentazione">{tr("Presentazione")}</ToggleGroupItem>
              </ToggleGroup>
              {stile === "presentazione" && <p className="text-[11px] text-muted-foreground">{tr("Pavimenti e arredi colorati: per il cliente.")}</p>}
            </div>}

            {(formato === "pdf" || fascicoloPdf) && (
              <div className="space-y-3 rounded-lg border p-3">
                {fascicoloPdf && <>
                  <p className="text-xs font-medium">{tr("Versione {versione} salvata · Indice cliccabile", { versione: String(versione ?? "") })}</p>
                  {preliminare && <div className="flex items-center gap-2">
                    <Switch id="viste-3d-preliminari" checked={viste3DPreliminari} onCheckedChange={setViste3DPreliminari}/>
                    <Label htmlFor="viste-3d-preliminari" className="text-xs">{tr("Includi anteprime 3D stimate, pianta arredata e spaccato")}</Label>
                  </div>}
                  {planimetriaId && <p className="text-xs text-muted-foreground">{tr("Le inquadrature contrassegnate con «Includi nel PDF» vengono aggiunte da questo browser.")}</p>}
                  <div className="space-y-1.5">
                    <Label htmlFor="fascicolo-render" className="text-xs">{tr("Render da includere")}</Label>
                    <Select value={renderDaIncludere} onValueChange={(v) => setRenderDaIncludere(v as "ultimi" | "tutti")}>
                      <SelectTrigger id="fascicolo-render" className="h-9"><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="ultimi">{tr("Ultimo render per stanza")}</SelectItem><SelectItem value="tutti">{tr("Tutte le varianti")}</SelectItem></SelectContent>
                    </Select>
                    <p className="text-[11px] text-muted-foreground">{renderDaIncludere === "ultimi" ? tr("Solo il render completato più recente di ogni stanza. Le altre varianti restano nello storico.") : tr("Tutti i render completati per ogni stanza, della versione e dello stato selezionati.")}</p>
                  </div>
                </>}
                {formato === "pdf" && <>
                {puoTavoleComparabili && <div className="flex items-start justify-between gap-3 border-t pt-3">
                  <div>
                    <Label htmlFor="tavole-comparabili" className="text-xs">{tr("Fatto, progetto e comparativa")}</Label>
                    <p className="text-[11px] text-muted-foreground">{tr("Tavole tecniche alla stessa scala, con quote d’ingombro, quote inserite a mano, cartiglio e legenda delle opere.")}</p>
                  </div>
                  <Switch id="tavole-comparabili" checked={tripla} onCheckedChange={setTripla}/>
                </div>}
                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <Label className="text-xs">{tr("Foglio")}</Label>
                    <Select value={foglio} onValueChange={(v) => setFoglio(v as FormatoFoglio)}>
                      <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="A4">A4</SelectItem><SelectItem value="A3">A3</SelectItem></SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{tr("Verso")}</Label>
                    <Select value={orientamento} onValueChange={(v) => setOrientamento(v as Orientamento)}>
                      <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="orizzontale">{tr("Orizzontale")}</SelectItem><SelectItem value="verticale">{tr("Verticale")}</SelectItem></SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{tr("Scala")}</Label>
                    <Select value={scala} onValueChange={setScala}>
                      <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto">{tr("Automatica")}</SelectItem>
                        {SCALE_STANDARD.map((s) => <SelectItem key={s} value={String(s)}>1:{s}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                </>}
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-xs" htmlFor="cartiglio-cliente">{tr("Committente (facoltativo)")}</Label>
                    <Input id="cartiglio-cliente" className="h-9" value={cliente} onChange={(e) => setCliente(e.target.value)} placeholder="Mario Rossi" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs" htmlFor="cartiglio-cantiere">{tr("Indirizzo del cantiere")}</Label>
                    <CampoIndirizzo id="cartiglio-cantiere" className="h-9" value={cantiere} onChange={setCantiere} placeholder="Via Roma 12, Torino" />
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground">{tr("Nel cartiglio: nome, recapiti e logo della tua azienda, data e versione {versione}.", { versione: String(versione ?? "") })}</p>
                {formato === "pdf" && <>
                <div className="flex items-start justify-between gap-3 border-t pt-3">
                  <div>
                    <Label htmlFor="numera-locali" className="text-xs">{tr("Numera i locali")}</Label>
                    <p className="text-[11px] text-muted-foreground">{tr("«1. Soggiorno», «2. Cucina»… nella pianta e nella tabella, per i rimandi nel capitolato.")}</p>
                  </div>
                  <Switch id="numera-locali" checked={numera} onCheckedChange={setNumera} />
                </div>
                {piuPiani && (
                  <div className="flex items-start justify-between gap-3 border-t pt-3">
                    <div>
                      <Label htmlFor="tutti-i-piani" className="text-xs">{tr("Tutti i piani ({n})", { n: documento.livelli.length })}</Label>
                      <p className="text-[11px] text-muted-foreground">{tr("Un foglio per piano, dal più basso al più alto, nello stesso PDF.")}</p>
                    </div>
                    <Switch id="tutti-i-piani" checked={tuttiIPiani} onCheckedChange={setTuttiIPiani} />
                  </div>
                )}
                <div className="flex items-start justify-between gap-3 border-t pt-3">
                  <div>
                    <Label htmlFor="tavola-completa" className="text-xs">{tr("Tavola completa")}</Label>
                    <p className="text-[11px] text-muted-foreground">{tr("Dopo la pianta, i quattro prospetti e una sezione, in scala, nello stesso PDF; se ci sono impianti, anche il foglio con punti e linee.")}</p>
                  </div>
                  <Switch id="tavola-completa" checked={conProspetti} onCheckedChange={setConProspetti} />
                </div>
                </>}
              </div>
            )}
          </div>

          <div className="space-y-3">
            {confrontoArredi ? <div className="space-y-3">
              <Label>{tr("Bagno da confrontare")}</Label>
              {bagniConfronto.length ? <Select value={sceltaConfronto?.id} onValueChange={setBagnoConfronto}>
                <SelectTrigger aria-label={tr("Bagno da confrontare")}><SelectValue/></SelectTrigger>
                <SelectContent>{bagniConfronto.map(b => <SelectItem key={b.id} value={b.id}>{b.nome}</SelectItem>)}</SelectContent>
              </Select> : <p>{tr("Aggiungi un bagno nella proposta per confrontare gli arredi.")}</p>}
              {proposteComputo.length > 1 && <Select value={selezioneComputo} onValueChange={setVarianteComputo}>
                <SelectTrigger aria-label={tr("Proposta da confrontare")}><SelectValue/></SelectTrigger>
                <SelectContent>{proposteComputo.map(([id,nome]) => <SelectItem key={id} value={id}>{nome}</SelectItem>)}</SelectContent>
              </Select>}
              <p className="text-xs text-muted-foreground">{tr("Il gestionale calcola tre proposte sulla geometria del bagno, conservando le finiture e le dotazioni esistenti.")}</p>
              {sceltaConfronto && selezioneComputo && <SceltaSoluzioneArredi documento={documento}
                livelloId={sceltaConfronto.livelloId} propostaId={selezioneComputo} localeId={sceltaConfronto.localeId}
                versione={versione} planimetriaId={planimetriaId}
                modificabile={!permessi.solaLettura && !modifiche3DNonSalvate && !inCorso}
                onSalvaLocale={onSalvaLocale} onApplicata={onSoluzioneApplicata}/>}
            </div> : computo ? <div className="space-y-3">
              <Label>{tr("Proposta da computare")}</Label>
              {proposteComputo.length ? <Select value={selezioneComputo} onValueChange={setVarianteComputo}>
                <SelectTrigger aria-label={tr("Proposta da computare")}><SelectValue/></SelectTrigger>
                <SelectContent>{proposteComputo.map(([id, nome]) => <SelectItem key={id} value={id}>{nome}</SelectItem>)}</SelectContent>
              </Select> : <p className="text-sm text-muted-foreground">{tr("Crea una proposta nella planimetria per esportare il computo delle opere.")}</p>}
              {!!proposteComputo.length && <Select value={modoReti} onValueChange={v => setModoReti(v === "rifacimento" ? "rifacimento" : "integrazione")}>
                <SelectTrigger aria-label={tr("Ambito del computo impianti")}><SelectValue/></SelectTrigger>
                <SelectContent><SelectItem value="integrazione">{tr("Solo integrazione delle reti")}</SelectItem><SelectItem value="rifacimento">{tr("Rifacimento delle reti rappresentate")}</SelectItem></SelectContent>
              </Select>}
            </div> : formato === "progetto" ? (
              <div className="space-y-2 rounded-lg border p-3 text-sm">
                <p>{tr("Piani inclusi: {n}", { n: documento.livelli.length })}</p>
                <p>{tr("Proposte incluse: {n}", { n: documento.livelli.reduce((n, livello) => n + livello.proposte.length, 0) })}</p>
                {!permessi.canViewPreventivi && <p className="text-xs text-muted-foreground">{tr("Listino e prezzi delle lavorazioni sono esclusi dal file.")}</p>}
              </div>
            ) : pronto ? <AnteprimaFascicolo key={pronto.chiave} fascicolo={pronto} onSfoglia={() => setLeggiFascicolo(true)} bottone={apriLettura}/> : <figure className="space-y-1.5">
              <figcaption className="text-xs font-medium">{tr("Anteprima della tavola")}</figcaption>
              <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-lg border bg-white">
                {anteprima ? <img src={anteprima} alt={tr("Anteprima della pianta da esportare")} className="h-full w-full object-contain" />
                  : <p className="p-4 text-center text-sm text-muted-foreground">{tr("Niente da disegnare in questo stato.")}</p>}
              </div>
            </figure>}
            {planimetriaId && (fascicoloPdf || formato === "pdf") && (
              <div className="space-y-2 rounded-lg border p-3">
                <Label className="text-xs">{tr("Allega a un preventivo")}</Label>
                <div className="flex gap-2">
                  <Select value={preventivoId} onValueChange={setPreventivoId}>
                    <SelectTrigger className="h-9 flex-1" aria-label={tr("Preventivo")}><SelectValue placeholder={preventivi.isLoading ? tr("Caricamento…") : tr("Scegli il preventivo")} /></SelectTrigger>
                    <SelectContent>
                      {(preventivi.data ?? []).map((q) => (
                        <SelectItem key={q.id} value={q.id}>{[q.quote_number, q.client_name || q.title].filter(Boolean).join(" — ")}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button size="sm" variant="outline" className="h-9" disabled={!preventivoId || allegando || !vista || !controlloPdf.ok} onClick={() => void allega()}>
                    {allegando ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Paperclip className="mr-1 h-4 w-4" />}{tr("Allega")}
                  </Button>
                </div>
                <p className="text-[11px] text-muted-foreground">{fascicoloPdf ? tr("Il fascicolo completo, con tutte le pagine e immagini, in fondo al PDF del preventivo.") : tr("Un foglio A4 in scala con il cartiglio, in fondo al PDF del preventivo.")} {tr("Per i preventivi standard; non firmati.")}</p>
              </div>
            )}
          </div>
        </fieldset>

        </>}
        </div>
        <div className="shrink-0 space-y-2 border-t bg-background px-4 py-3 sm:px-6">
        {(inCorso || allegando) && faseFascicolo && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 aria-hidden className="size-4 motion-safe:animate-spin"/>{faseFascicolo}…
        </p>}
        {preliminare && <p className="text-sm text-orange-800 dark:text-orange-200">{tr("Il fascicolo definitivo richiede il completamento delle verifiche. Puoi scaricare una bozza con le misure e i controlli ancora aperti.")}</p>}
        {erroreEsportazione && <p role="alert" className="rounded-lg border border-destructive/25 bg-destructive/5 px-3 py-2 text-sm text-destructive">{erroreEsportazione}</p>}
        <DialogFooter className="flex-row flex-wrap justify-end gap-2 sm:space-x-0">
          <Button variant="outline" onClick={chiudi} disabled={inCorso || allegando}>{tr("Chiudi")}</Button>
          {!sfogliando && SFOGLIABILI.includes(formato) && <Button variant="outline" onClick={() => void esporta(true)} disabled={fermo}>
            <BookOpen className="mr-1.5 h-4 w-4" />{tr("Vedi prima")}
          </Button>}
          <Button onClick={() => void esporta()} disabled={fermo}>
            {inCorso ? <Loader2 className="mr-1.5 h-4 w-4 motion-safe:animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}
            {inCorso ? tr("Esportazione in corso…") : formato === "progetto" ? tr("Scarica progetto modificabile") : preliminare ? tr("Scarica bozza preliminare PDF") : tr("Scarica {nome}", { nome: tr(formatoCorrente.nome) })}
          </Button>
        </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
