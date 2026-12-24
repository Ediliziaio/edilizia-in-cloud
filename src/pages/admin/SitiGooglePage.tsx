import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate, useNavigationType, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  Globe, RefreshCw, Search, Settings2, CheckCircle2, XCircle, BarChart3, FileText, X,
} from "lucide-react";
import { format } from "date-fns";
import { toast } from "sonner";
import { ElencoTabella, TestoLungo, type ColonnaElenco } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Riquadro, Stato, Valori } from "@/components/admin/ai-shared/Pezzi";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { CampoRicerca, FILTRI_A_CAPO } from "@/components/admin/CampoRicerca";
import { DettaglioRiga, SCHEDA_ELENCO } from "@/components/admin/DettaglioRiga";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { TendinaBarra } from "@/components/admin/TendinaBarra";
import { BarraElenco, VisteElenco } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { useIsMobile } from "@/hooks/use-mobile";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { retryAuthorizedRead } from "@/lib/retryAuthorizedRead";
import {
  dominioSito, PERIODI_TRAFFICO, periodoTraffico, periodoConfrontoGoogle,
  useSitiGoogleMetriche, useConfrontoGoogle, type ConfrontoGoogle, type SitoGoogle as Sito,
} from "@/hooks/useSitiGoogleMetriche";

interface Scoperta {
  ok: boolean; configurato?: boolean; messaggio?: string; account?: string;
  proprieta_ga4?: Array<{ id: string; nome: string; account: string }>;
  siti_search_console?: string[];
  error?: string;
}

interface EsitoSincronizzazione {
  ok: boolean; configurato?: boolean; messaggio?: string; error?: string;
  siti?: Array<{ sito: string; giorni_metriche: number; righe_pagine: number; errore: string | null }>;
}

function crescita(ora: number, prima: number): string | null {
  if (!prima) return null;
  const d = Math.round(((ora - prima) / prima) * 100);
  return `${d > 0 ? "+" : ""}${d}%`;
}

/** «41s», «1m 25s». */
function durata(secondi: number | null): string {
  if (secondi === null || secondi === undefined) return "—";
  const tot = Math.round(Number(secondi));
  if (tot < 60) return `${tot}s`;
  const m = Math.floor(tot / 60);
  const s = tot % 60;
  return s ? `${m}m ${s}s` : `${m}m`;
}

/** Un giorno senza ora («2026-09-09») letto come giorno locale, non come mezzanotte UTC. */
function giorno(iso: string): string {
  return format(new Date(`${iso}T12:00:00`), "dd/MM/yyyy");
}

/**
 * Search Console restituisce l'indirizzo intero. Se è del sito stesso basta il
 * percorso; se è di un altro host (una proprietà «dominio» comprende anche i
 * sottodomini, app. e admin.) l'host resta, perché è proprio l'informazione.
 */
function percorsoLeggibile(indirizzo: string, dominio: string): string {
  const m = indirizzo.match(/^https?:\/\/([^/]+)(\/.*)?$/i);
  if (!m) return indirizzo;
  const host = m[1].toLowerCase();
  const percorso = m[2] || "/";
  if (host === dominio.toLowerCase()) return percorso;
  return percorso === "/" ? host : `${host}${percorso}`;
}

/** L'ora della raccolta (05:35 UTC) in quella di chi guarda: 07:35 d'estate, 06:35 d'inverno. */
function oraRaccolta(): string {
  const d = new Date();
  d.setUTCHours(5, 35, 0, 0);
  return orarioItalia.format(d);
}
const orarioItalia = new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });

/**
 * Cosa dire dopo «Sincronizza». Prima era sempre «Sincronizzazione
 * completata», anche quando la funzione rispondeva che non poteva partire.
 */
function esitoSincronizzazione(r: EsitoSincronizzazione, collegati: number): { tipo: "success" | "warning" | "error"; testo: string } {
  if (r.configurato === false) {
    return { tipo: "warning", testo: "Nessun dato scaricato: manca la chiave Google (istruzioni in alto)" };
  }
  if (!r.ok) return { tipo: "error", testo: r.error ?? "Sincronizzazione non riuscita" };
  const siti = r.siti ?? [];
  const inErrore = siti.filter((s) => s.errore);
  const conDati = siti.filter((s) => s.giorni_metriche > 0 || s.righe_pagine > 0);
  if (inErrore.length) {
    return {
      tipo: "warning",
      testo: `${inErrore.length} ${inErrore.length === 1 ? "sito" : "siti"} su ${siti.length} con errori: il motivo è nella colonna Stato`,
    };
  }
  if (!conDati.length) {
    return { tipo: "warning", testo: collegati
      ? "Google non ha restituito dati per il periodo richiesto."
      : "Nessun dato scaricato: nessun sito ha GA4 o Search Console collegati" };
  }
  return { tipo: "success", testo: `Dati scaricati per ${conDati.length} ${conDati.length === 1 ? "sito" : "siti"}` };
}

function Passo({ fatto, children }: { fatto: boolean; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      {fatto
        ? <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0 text-emerald-600" aria-label="fatto" />
        : <XCircle className="h-4 w-4 mt-0.5 shrink-0 text-orange-600" aria-label="da fare" />}
      <span>{children}</span>
    </li>
  );
}

function statoSito(s: Sito): string {
  if (s.ultimo_dato) return `dati fino al ${giorno(s.ultimo_dato)}`;
  if (s.ultimo_sync) return `ultimo tentativo ${format(new Date(s.ultimo_sync), "dd/MM HH:mm")} · nessun dato`;
  return "mai raccolto";
}

const numero = new Intl.NumberFormat("it-IT");
const ordineItaliano = new Intl.Collator("it-IT", { sensitivity: "base", numeric: true });

const STATI = {
  tutti: "Tutti gli stati",
  operativi: "Operativi",
  verifica: "Da verificare",
  errori: "Con errori",
  sospesi: "Sospesi",
};

const FONTI = {
  tutte: "Tutte le fonti",
  entrambe: "GA4 e Search Console",
  ga4: "Solo GA4",
  gsc: "Solo Search Console",
  nessuna: "Nessuna fonte",
};

const ORDINAMENTI = {
  nome: "Nome A–Z",
  clic: "Clic da Google",
  impressioni: "Impressioni",
  visite: "Visite GA4",
  viste: "Pagine viste",
  recente: "Dato più recente",
};

const ORDINAMENTI_ORGANICI = {
  nome: ORDINAMENTI.nome,
  clic: ORDINAMENTI.clic,
  impressioni: ORDINAMENTI.impressioni,
  visite: "Sessioni organiche GA4",
  recente: ORDINAMENTI.recente,
};

function ordineOrganico(dato: ConfrontoGoogle | undefined, ordine: keyof typeof ORDINAMENTI) {
  if (ordine === "nome") return 0;
  if (!dato) return -1;
  switch (ordine) {
    case "clic": return dato.clic;
    case "impressioni": return dato.impressioni;
    case "visite": return dato.sessioni;
    case "recente": return Date.parse(dato.al);
    default: return 0;
  }
}

function opzione<T extends Record<string, string>>(opzioni: T, valore: string | null, predefinita: keyof T & string): keyof T & string {
  return valore && Object.hasOwn(opzioni, valore) ? valore as keyof T & string : predefinita;
}

function testoRicerca(valore: string) {
  return valore.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

function necessitaVerifica(sito: Sito) {
  return sito.attivo && (!sito.ga4_property_id || !sito.gsc_site_url || !sito.ultimo_dato || !!sito.ultimo_errore);
}

function fonteSito(sito: Sito): keyof typeof FONTI {
  if (sito.ga4_property_id && sito.gsc_site_url) return "entrambe";
  if (sito.ga4_property_id) return "ga4";
  return sito.gsc_site_url ? "gsc" : "nessuna";
}

function verificaStato(sito: Sito, filtro: keyof typeof STATI) {
  switch (filtro) {
    case "operativi": return sito.attivo && !necessitaVerifica(sito);
    case "verifica": return necessitaVerifica(sito);
    case "errori": return !!sito.ultimo_errore;
    case "sospesi": return !sito.attivo;
    default: return true;
  }
}

function valoreOrdine(sito: Sito, ordine: keyof typeof ORDINAMENTI) {
  switch (ordine) {
    case "clic": return sito.gsc_site_url ? sito.clic : -1;
    case "impressioni": return sito.gsc_site_url ? sito.impressioni : -1;
    case "visite": return sito.ga4_property_id ? sito.sessioni : -1;
    case "viste": return sito.ga4_property_id ? sito.visualizzazioni : -1;
    case "recente": return sito.ultimo_dato ? Date.parse(sito.ultimo_dato) : -1;
    default: return 0;
  }
}

/** Una tendina della barra, dalle voci di un elenco di opzioni. */
function FiltroSiti({ label, value, options, onChange }: {
  label: string; value: string; options: Record<string, string>; onChange: (value: string) => void;
}) {
  return (
    <TendinaBarra etichetta={label} valore={value} onCambia={onChange}>
      {Object.entries(options).map(([key, nome]) => <option key={key} value={key}>{nome}</option>)}
    </TendinaBarra>
  );
}

const cifra = (valore: number | null | undefined, suffisso = "") => (valore == null ? "—" : `${numero.format(valore)}${suffisso}`);

/** Una cifra con la variazione sul periodo precedente. */
function conVariazione(valore: number | null, prima: number) {
  const confronto = valore === null ? null : crescita(valore, prima);
  if (!confronto) return cifra(valore);
  return <>{cifra(valore)} <span title="Variazione sul periodo precedente" className="text-[11px] text-muted-foreground">{confronto}</span></>;
}

function StatoSito({ sito }: { sito: Sito }) {
  return (
    <span className="inline-flex max-w-full items-center gap-2">
      {!sito.attivo && <Stato tono="spento">Sospeso</Stato>}
      {sito.ultimo_errore
        ? <TestoLungo testo={sito.ultimo_errore} className="text-xs text-destructive md:max-w-40 xl:max-w-48" />
        : sito.attivo && (!sito.ga4_property_id || !sito.gsc_site_url
          ? <Stato tono="attenzione">Fonti da completare</Stato>
          : <Stato tono={sito.ultimo_dato ? "buono" : "attenzione"}>{sito.ultimo_dato ? "Operativo" : "Senza dati"}</Stato>)}
    </span>
  );
}

const COLONNE_BASE: ColonnaElenco<Sito>[] = [
  { titolo: "Sito", cella: (s) => s.nome },
  { titolo: "Dominio", telefono: "intera", classe: "max-w-52 truncate text-muted-foreground", suggerimento: (s) => s.dominio, cella: (s) => s.dominio },
];

/** `largo`: CTR, posizione e durata si aggiungono dove c'è posto; altrove restano nel dettaglio. */
const colonneCanali = (largo: boolean): (ColonnaElenco<Sito> | false)[] => [
  ...COLONNE_BASE,
  { titolo: "Raccolta", telefono: "intera", classe: "max-w-40 truncate text-xs text-muted-foreground", suggerimento: statoSito, cella: statoSito },
  { titolo: "Stato", telefono: "intera", cella: (s) => <StatoSito sito={s} /> },
  { titolo: "Clic", numero: true, cella: (s) => conVariazione(s.gsc_site_url && s.ultimo_dato ? s.clic : null, s.clic_prima) },
  { titolo: "Impressioni", numero: true, cella: (s) => cifra(s.gsc_site_url && s.ultimo_dato ? s.impressioni : null) },
  largo && { titolo: "CTR", numero: true, telefono: "no", cella: (s) => cifra(s.ctr_pct, "%") },
  largo && { titolo: "Posizione", numero: true, telefono: "no", cella: (s) => cifra(s.posizione_media) },
  { titolo: "Visite", numero: true, cella: (s) => conVariazione(s.ga4_property_id && s.ultimo_dato ? s.sessioni : null, s.sessioni_prima) },
  { titolo: "Pagine viste", numero: true, cella: (s) => cifra(s.ga4_property_id && s.ultimo_dato ? s.visualizzazioni : null) },
  largo && { titolo: "Durata visita", numero: true, telefono: "no", cella: (s) => durata(s.durata_media_s) },
];

interface PaginaRicerca { percorso: string; impressioni: number; clic: number; posizione: number | null; ctr_pct: number | null }
interface PaginaVisite { percorso: string; visualizzazioni: number; utenti: number; durata_media_s: number | null }

const PERCORSO = "max-w-72 truncate font-mono text-xs";
const COLONNE_VISITE: ColonnaElenco<PaginaVisite>[] = [
  { titolo: "Pagina", classe: PERCORSO, suggerimento: (p) => p.percorso, cella: (p) => p.percorso },
  { titolo: "Viste", numero: true, cella: (p) => cifra(p.visualizzazioni) },
  { titolo: "Durata", numero: true, cella: (p) => durata(p.durata_media_s) },
];

export default function SitiGooglePage() {
  const [parametri, setParametri] = useSearchParams();
  const posizione = useLocation();
  const navigazione = useNavigationType();
  const ultimiParametri = useRef(parametri);
  useEffect(() => {
    if (navigazione === "POP" || posizione.state?.origine !== "siti-google") {
      ultimiParametri.current = parametri;
    }
  }, [navigazione, parametri, posizione]);
  const giorni = periodoTraffico(parametri.get("giorni"), 28);
  const [inModifica, setInModifica] = useState<Partial<Sito> | null>(null);
  const [scoperta, setScoperta] = useState<Scoperta | null>(null);
  const [ricercaProprieta, setRicercaProprieta] = useState("");
  const qc = useQueryClient();
  const vaiA = useNavigate();
  const stretto = useIsMobile(1024);

  const { data, isLoading, isFetching, error, refetch } = useSitiGoogleMetriche(giorni);
  const siti = data?.siti ?? [];
  const organico = parametri.get("traffico") === "organico";
  const confrontoGoogle = useConfrontoGoogle(giorni, organico && !!data);
  const confronti = confrontoGoogle.data;
  const opzioniOrdine = organico ? ORDINAMENTI_ORGANICI : ORDINAMENTI;
  const ricercaSiti = parametri.get("q") ?? "";
  const stato = opzione(STATI, parametri.get("stato"), "tutti");
  const fonte = opzione(FONTI, parametri.get("fonte"), "tutte");
  const ordineRichiesto = opzione(ORDINAMENTI, parametri.get("ordine"), "nome");
  const ordine = organico && ordineRichiesto === "viste" ? "nome" : ordineRichiesto;
  const valoreOrdinato = (sito: Sito) => organico
    ? ordineOrganico(confronti?.[sito.id], ordine)
    : valoreOrdine(sito, ordine);
  const filtriAttivi = !!ricercaSiti || stato !== "tutti" || fonte !== "tutte" || ordine !== "nome";
  const parole = testoRicerca(ricercaSiti.trim()).split(/\s+/).filter(Boolean);
  const sitiVisibili = siti.filter(sito => {
    const termine = testoRicerca(`${sito.nome} ${sito.dominio}`);
    return parole.every(parola => termine.includes(parola))
      && verificaStato(sito, stato)
      && (fonte === "tutte" || fonteSito(sito) === fonte);
  }).sort((a, b) => valoreOrdinato(b) - valoreOrdinato(a) || ordineItaliano.compare(a.nome, b.nome));
  const dominioRichiesto = dominioSito(parametri.get("sito") ?? "");
  const dettaglio = sitiVisibili.find(sito => dominioSito(sito.dominio) === dominioRichiesto)?.id;

  // React Router legge la query renderizzata, anche quando due filtri cambiano nello stesso evento.
  const aggiornaParametri = (modifica: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(ultimiParametri.current);
    modifica(next);
    ultimiParametri.current = next;
    setParametri(next, { replace: true, state: { origine: "siti-google" } });
  };
  const impostaParametro = (chiave: string, valore: string | null) => aggiornaParametri(next => {
    if (valore === null) next.delete(chiave);
    else next.set(chiave, valore);
  });
  const azzeraFiltri = () => aggiornaParametri(next => {
    for (const chiave of ["q", "stato", "fonte", "ordine"]) next.delete(chiave);
  });

  const { data: pagine, isLoading: caricaPagine, isError: errorePagine, refetch: ricaricaPagine } = useQuery({
    queryKey: ["admin-sito-pagine", dettaglio, giorni],
    enabled: !!dettaglio && !organico,
    retry: retryAuthorizedRead,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_sito_pagine_google" as never,
        { p_sito_id: dettaglio, p_giorni: giorni } as never);
      if (error) throw error;
      if (!data) throw new Error("Dettaglio Google non disponibile.");
      return data as unknown as {
        ricerca: PaginaRicerca[];
        visite: PaginaVisite[];
      };
    },
  });

  const salva = useMutation({
    mutationFn: async (s: Partial<Sito>) => {
      const { data, error } = await supabase.rpc("admin_sito_salva" as never, {
        p_id: s.id ?? null, p_nome: s.nome, p_dominio: s.dominio,
        p_ga4: s.ga4_property_id ?? null, p_gsc: s.gsc_site_url ?? null,
        p_attivo: s.attivo ?? true,
      } as never);
      if (error) throw error;
      const r = data as unknown as { error?: string };
      if (r?.error) throw new Error(r.error);
    },
    onSuccess: () => {
      toast.success("Sito salvato");
      setInModifica(null);
      qc.invalidateQueries({ queryKey: ["admin-siti-metriche"] });
      qc.invalidateQueries({ queryKey: ["admin-sito-pagine"] });
      qc.invalidateQueries({ queryKey: ["admin-siti-confronto-google"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const chiamaFunzione = useMutation({
    mutationFn: async (azione: "scopri" | "sincronizza") => {
      const { data, error } = await supabase.functions.invoke("siti-metriche-sync", {
        // Con il periodo a 90 giorni si scaricano 90 giorni: la raccolta
        // notturna ne riprende solo quattordici.
        body: { azione, giorni: Math.max(28, giorni) },
      });
      if (error) throw new Error(await edgeErrorMessage(error, "La funzione non ha risposto"));
      if (!data) throw new Error("Google non ha restituito un esito.");
      return { azione, risposta: data as Scoperta & EsitoSincronizzazione };
    },
    onSuccess: ({ azione, risposta }) => {
      if (azione === "scopri") {
        setScoperta(risposta);
        setRicercaProprieta("");
        if (risposta.configurato === false) toast.warning("Manca la chiave Google: vedi le istruzioni in alto");
        return;
      }
      const esito = esitoSincronizzazione(risposta, data?.siti_collegati ?? 0);
      toast[esito.tipo](esito.testo);
    },
    onError: (e) => toast.error((e as Error).message),
    // Anche quando va male i siti cambiano: la funzione scrive su ognuno perché è fermo.
    onSettled: async (_r, _e, azione) => {
      if (azione === "sincronizza") await Promise.all([
        qc.invalidateQueries({ queryKey: ["admin-siti-metriche"] }),
        qc.invalidateQueries({ queryKey: ["admin-sito-pagine"] }),
        qc.invalidateQueries({ queryKey: ["admin-siti-confronto-google"] }),
      ]);
    },
  });

  const tuttoPronto = !!data && data.chiave_google && data.siti_collegati > 0 && !!data.ultimo_dato;
  const ultimoTentativo = siti
    .map((s) => s.ultimo_sync)
    .filter((d): d is string => !!d)
    .sort()
    .at(-1);
  const inCorso = chiamaFunzione.isPending ? chiamaFunzione.variables : null;
  const proprietaGa4 = (scoperta?.proprieta_ga4 ?? []).filter(p => /^\d+$/.test(p.id));
  const proprietaGsc = (scoperta?.siti_search_console ?? []).filter(s => /^(sc-domain:|https?:\/\/)/i.test(s));
  const cercaProprieta = ricercaProprieta.trim().toLowerCase();
  const ga4Visibili = (scoperta?.proprieta_ga4 ?? []).filter(p =>
    [p.nome, p.id, p.account].some(v => v?.toLowerCase().includes(cercaProprieta)));
  const gscVisibili = (scoperta?.siti_search_console ?? []).filter(s => s.toLowerCase().includes(cercaProprieta));
  const daVerificare = siti.filter(necessitaVerifica).length;
  const totali = siti.reduce((tot, sito) => {
    if (!sito.attivo || !sito.ultimo_dato) return tot;
    if (sito.gsc_site_url) {
      tot.clic += sito.clic;
      tot.impressioni += sito.impressioni;
    }
    if (sito.ga4_property_id) {
      tot.visite += sito.sessioni;
      tot.viste += sito.visualizzazioni;
    }
    return tot;
  }, { clic: 0, impressioni: 0, visite: 0, viste: 0 });
  const totaliOrganici = siti.reduce((tot, sito) => {
    const confronto = confronti?.[sito.id];
    if (sito.attivo && confronto) {
      tot.siti++;
      tot.clic += confronto.clic;
      tot.sessioni += confronto.sessioni;
    }
    return tot;
  }, { siti: 0, clic: 0, sessioni: 0 });

  const configuraGsc = (proprieta: string) => {
    const host = proprieta.match(/^(?:sc-domain:|https?:\/\/)([^/]+)/i)?.[1];
    if (!host) return;
    const esistente = siti.find(s => dominioSito(s.dominio) === dominioSito(host));
    setInModifica(esistente ? { ...esistente, gsc_site_url: proprieta } : {
      nome: dominioSito(host), dominio: host, gsc_site_url: proprieta, attivo: true,
    });
  };

  const periodoConfrontato = (sito: Sito) => {
    const confronto = confronti?.[sito.id];
    if (confronto) return periodoConfrontoGoogle(confronto);
    return confrontoGoogle.isFetching || confrontoGoogle.isError ? "—" : "Nessun giorno in comune disponibile";
  };
  const colonneOrganico: ColonnaElenco<Sito>[] = [
    ...COLONNE_BASE,
    { titolo: "Giorni confrontati", telefono: "intera", classe: "text-xs text-muted-foreground", cella: periodoConfrontato },
    { titolo: "Stato", telefono: "intera", cella: (s) => <StatoSito sito={s} /> },
    { titolo: "Clic", numero: true, cella: (s) => cifra(confronti?.[s.id]?.clic) },
    { titolo: "Impressioni", numero: true, cella: (s) => cifra(confronti?.[s.id]?.impressioni) },
    { titolo: "Sessioni organiche", numero: true, cella: (s) => cifra(confronti?.[s.id]?.sessioni) },
  ];

  const dettaglioSito = (s: Sito) => organico ? (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <p className="text-muted-foreground">Per vedere le pagine e le metriche complete del sito, apri «Tutti i canali».</p>
      <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => impostaParametro("traffico", null)}>Apri tutti i canali</Button>
    </div>
  ) : (
    <DettaglioRiga>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="min-w-0 rounded-lg border bg-card p-3 text-xs [overflow-wrap:anywhere]">
          <p className="font-semibold">Search Console</p>
          <p className="text-muted-foreground">{s.gsc_site_url ?? "Proprietà da associare"}</p>
          {!!s.gsc_site_url && <Valori className="mt-1" voci={[
            { nome: "CTR", valore: cifra(s.ctr_pct, "%") }, { nome: "Posizione", valore: cifra(s.posizione_media) }, { nome: "Pagine su Google", valore: cifra(s.pagine_viste_da_google) },
          ]} />}
        </div>
        <div className="min-w-0 rounded-lg border bg-card p-3 text-xs [overflow-wrap:anywhere]">
          <p className="font-semibold">GA4</p>
          <p className="text-muted-foreground">{s.ga4_property_id ?? "Proprietà da associare"}</p>
          {!!s.ga4_property_id && s.durata_media_s != null && <Valori className="mt-1" voci={[{ nome: "Durata media della visita", valore: durata(s.durata_media_s) }]} />}
        </div>
      </div>
      {caricaPagine && <Skeleton className="h-24 w-full" />}
      {errorePagine && <Avviso critico azioni={<Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => void ricaricaPagine()}>Riprova dettaglio</Button>}>Impossibile aggiornare il dettaglio Google.</Avviso>}
      {((!caricaPagine && !errorePagine) || pagine) && (
        <div className="grid items-start gap-3 xl:grid-cols-2">
          <Riquadro titolo="Pagine che Google mostra" icona={Search} pieno nota={(pagine?.ricerca?.length ?? 0) === 0 && "Nessun dato di ricerca nel periodo."}>
            {!!pagine?.ricerca?.length && <ElencoTabella nome="Pagine che Google mostra" righe={pagine.ricerca.slice(0, 12)} chiave={(p) => p.percorso} colonne={[
              { titolo: "Pagina", classe: PERCORSO, suggerimento: (p) => p.percorso, cella: (p) => percorsoLeggibile(p.percorso, s.dominio) },
              { titolo: "Impressioni", numero: true, cella: (p) => cifra(p.impressioni) },
              { titolo: "Clic", numero: true, cella: (p) => cifra(p.clic) },
              { titolo: "Posizione", numero: true, cella: (p) => cifra(p.posizione) },
            ]} />}
          </Riquadro>
          <Riquadro titolo="Pagine più aperte" icona={FileText} pieno nota={(pagine?.visite?.length ?? 0) === 0 && "Nessun dato GA4 nel periodo."}>
            {!!pagine?.visite?.length && <ElencoTabella nome="Pagine più aperte" righe={pagine.visite.slice(0, 12)} chiave={(p) => p.percorso} colonne={COLONNE_VISITE} />}
          </Riquadro>
        </div>
      )}
    </DettaglioRiga>
  );

  return (
    <PaginaAzienda titolo="Siti e Google" icona={Globe}
      azioni={<>
        <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} aria-label="Scopri proprietà" title="Scopri proprietà" disabled={chiamaFunzione.isPending} onClick={() => chiamaFunzione.mutate("scopri")}>
          <Search aria-hidden="true" className={inCorso === "scopri" ? "animate-pulse" : ""} /><span className="max-sm:hidden">{inCorso === "scopri" ? "Ricerca…" : "Scopri proprietà"}</span>
        </Button>
        <BottoneAggiorna etichetta={inCorso === "sincronizza" ? "Sincronizzazione…" : "Sincronizza"} inCorso={inCorso === "sincronizza"} disabled={chiamaFunzione.isPending} onClick={() => chiamaFunzione.mutate("sincronizza")} />
      </>}
      altre={[
        { etichetta: "Ricarica", icona: RefreshCw, disabled: isFetching || confrontoGoogle.isFetching, onSelect: () => {
          void refetch();
          if (organico) void confrontoGoogle.refetch();
        } },
        { etichetta: "Traffico sito", icona: BarChart3, onSelect: () => vaiA(`/admin/sito?giorni=${giorni}${organico ? "&scheda=google" : ""}`) },
      ]}
      nuovo={{ etichetta: "Aggiungi sito", breve: "Sito", onClick: () => setInModifica({ attivo: true }) }}>
      {error && (
        <Avviso critico azioni={<Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} disabled={isFetching} onClick={() => void refetch()}>Riprova</Button>}>
          {data ? "Aggiornamento non riuscito. Sono mostrati gli ultimi dati disponibili." : "Impossibile caricare i siti e le metriche Google."}
        </Avviso>
      )}

      {data && !tuttoPronto && (
        <Avviso className="items-start">
          <p className="font-semibold">Il collegamento a Google non è completo</p>
          <ul className="mt-1 flex flex-wrap gap-x-5 gap-y-1">
            <Passo fatto={data.chiave_google}>
              {data.chiave_google
                ? "Chiave Google caricata"
                : <>Chiave Google: <strong>non caricata</strong> (nel Vault non c'è «google_service_account»)</>}
            </Passo>
            <Passo fatto={data.siti_collegati > 0}>
              Siti collegati a GA4 o Search Console: {data.siti_collegati} su {siti.length}
            </Passo>
            <Passo fatto={!!data.ultimo_dato}>
              {data.ultimo_dato
                ? `Dati scaricati fino al ${giorno(data.ultimo_dato)}`
                : "Dati scaricati: ancora nessuno"}
            </Passo>
          </ul>
          {!data.chiave_google && (
            <details className="mt-1.5">
              <summary className="cursor-pointer font-medium">Configura l’accesso a Google</summary>
              <ol className="mt-1.5 list-decimal space-y-1 pl-5">
                <li>Nel progetto Google Cloud della piattaforma: abilitare <strong>Google Analytics Data API</strong>,
                  <strong> Google Analytics Admin API</strong> e <strong>Search Console API</strong></li>
                <li>Creare un <strong>service account</strong> e scaricarne la chiave in formato JSON</li>
                <li>In Supabase → Vault: nuovo segreto chiamato <code>google_service_account</code>,
                  con dentro il JSON intero</li>
                <li>In GA4 → Amministrazione → Gestione accessi: aggiungere l'email del service account
                  come <em>Visualizzatore</em></li>
                <li>In Search Console → Impostazioni → Utenti: aggiungere la stessa email, per ogni sito</li>
                <li>Premere <strong>Scopri proprietà</strong> e associare i siti.</li>
              </ol>
            </details>
          )}
          {data.chiave_google && data.siti_collegati === 0 && (
            <p className="mt-1.5">Premi <strong>Scopri proprietà</strong> per vedere i siti disponibili su Google e associarli.</p>
          )}
          {data.chiave_google && data.siti_collegati > 0 && !data.ultimo_dato && (
            <p className="mt-1.5">Premi <strong>Sincronizza</strong>: se un sito non riceve dati, il motivo compare nella colonna Stato.</p>
          )}
        </Avviso>
      )}

      {scoperta && !inModifica && (
        <Riquadro titolo="Proprietà disponibili su Google" icona={Search} nota={scoperta.account && <span className="break-all">{scoperta.account}</span>}
          azioni={<Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => setScoperta(null)}>Chiudi</Button>}>
          {scoperta.configurato === false ? (
            <Avviso>Configura l’account di servizio Google per trovare le proprietà accessibili.</Avviso>
          ) : scoperta.messaggio && <Avviso>{scoperta.messaggio}</Avviso>}
          {scoperta.error && <Avviso critico>{scoperta.error}</Avviso>}
          {scoperta.ok && !proprietaGa4.length && !proprietaGsc.length && (
            <p className="text-sm">Nessuna proprietà selezionabile con l’accesso configurato.</p>
          )}
          {(proprietaGa4.length > 0 || proprietaGsc.length > 0) && (
            <CampoRicerca etichetta="Cerca proprietà Google" placeholder="Cerca per dominio, nome o ID" valore={ricercaProprieta} onCambia={setRicercaProprieta} />
          )}
          {cercaProprieta && !ga4Visibili.length && !gscVisibili.length && (
            <p className="text-sm text-muted-foreground">Nessuna proprietà corrispondente.</p>
          )}
          <div className="grid items-start gap-3 empty:hidden xl:grid-cols-2">
            {ga4Visibili.length > 0 && (
              <section aria-label="Proprietà GA4" className="max-h-72 overflow-y-auto rounded-lg border">
                <ElencoTabella nome="Proprietà GA4" righe={ga4Visibili} chiave={(p) => p.id || p.nome} colonne={[
                  { titolo: "Proprietà GA4", cella: (p) => p.nome },
                  { titolo: "ID", cella: (p) => <code className="text-xs">{p.id || "—"}</code> },
                  { titolo: "Account", cella: (p) => p.account || "—" },
                ]} />
              </section>
            )}
            {gscVisibili.length > 0 && (
              <section aria-label="Proprietà Search Console" className="max-h-72 overflow-y-auto rounded-lg border">
                <ElencoTabella nome="Proprietà Search Console" righe={gscVisibili} chiave={(p) => p}
                  colonne={[{ titolo: "Proprietà Search Console", classe: "max-w-md truncate", suggerimento: (p) => p, cella: (p) => <code className="text-xs max-md:break-all">{p}</code> }]}
                  comandi={(p) => siti.some((sito) => sito.gsc_site_url === p) ? <Stato tono="buono">Associato</Stato> : proprietaGsc.includes(p) && (
                    <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => configuraGsc(p)} aria-label={`Configura ${p}`}>Configura sito</Button>
                  )} />
              </section>
            )}
          </div>
        </Riquadro>
      )}

      {organico && confrontoGoogle.isError && (
        <Avviso critico azioni={<Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => void confrontoGoogle.refetch()}>Riprova confronto</Button>}>Impossibile caricare il confronto Google organico.</Avviso>
      )}

      {(isLoading || data) && (
        <NumeriPagina titolo="Siti del gruppo" inAttesa={isLoading || (organico && confrontoGoogle.isLoading)}
          destra={<VisteElenco label="Periodo delle metriche Google" valore={String(giorni)} onCambia={(g) => impostaParametro("giorni", g)}
            viste={PERIODI_TRAFFICO.map((g) => ({ id: String(g), nome: `${g} giorni` }))} />}
          numeri={[
            { nome: "Siti collegati", valore: `${data?.siti_collegati ?? 0} su ${siti.length}`, spiega: data?.ultimo_dato ? `Dati fino al ${giorno(data.ultimo_dato)}` : "Importazione in attesa" },
            ...(organico ? [
              { nome: "Siti confrontati", valore: totaliOrganici.siti, spiega: "Siti attivi con giorni in comune" },
              { nome: "Clic da Google", valore: totaliOrganici.siti > 0 ? cifra(totaliOrganici.clic) : "—", spiega: "Nei giorni in comune" },
              { nome: "Sessioni organiche GA4", valore: totaliOrganici.siti > 0 ? cifra(totaliOrganici.sessioni) : "—", spiega: "Google organico · stessi giorni dei clic" },
            ] : [
              { nome: "Clic da Google", valore: totali.impressioni || totali.clic ? cifra(totali.clic) : "—" },
              { nome: "Impressioni", valore: cifra(totali.impressioni) },
              { nome: "Visite GA4", valore: totali.visite || totali.viste ? cifra(totali.visite) : "—" },
              { nome: "Pagine viste", valore: cifra(totali.viste) },
            ]),
            { nome: "Da verificare", valore: daVerificare, spiega: daVerificare ? "Errori o fonti da completare: tocca per vederli" : "Nessun sito attivo da verificare",
              tono: daVerificare ? "attenzione" as const : undefined, attivo: stato === "verifica", onClick: () => impostaParametro("stato", stato === "verifica" ? null : "verifica") },
          ]} />
      )}

      {data && <>
        <BarraElenco label="Filtri dei siti" classeFiltri={FILTRI_A_CAPO}
          destra={<VisteElenco label="Traffico GA4" valore={organico ? "organico" : "tutti"} onCambia={(v) => impostaParametro("traffico", v === "organico" ? v : null)}
            viste={[{ id: "tutti", nome: "Tutti i canali" }, { id: "organico", nome: "Google organico" }]} />}
          sotto={<p aria-live="polite" className="mt-2 text-xs text-muted-foreground">
            {sitiVisibili.length} di {siti.length} siti · Ultimi {giorni} giorni{organico && " · Ogni riga confronta clic e sessioni solo nei giorni disponibili in entrambe le fonti."}
          </p>}>
          <CampoRicerca etichetta="Cerca sito" placeholder="Nome o dominio" valore={ricercaSiti} onCambia={(v) => impostaParametro("q", v || null)} rigaIntera />
          <FiltroSiti label="Stato" value={stato} options={STATI}
            onChange={v => impostaParametro("stato", v === "tutti" ? null : v)} />
          <FiltroSiti label="Fonti collegate" value={fonte} options={FONTI}
            onChange={v => impostaParametro("fonte", v === "tutte" ? null : v)} />
          <FiltroSiti label="Ordina per" value={ordine} options={opzioniOrdine}
            onChange={v => impostaParametro("ordine", v === "nome" ? null : v)} />
          {filtriAttivi && <Button type="button" size="sm" variant="ghost" className="h-8 shrink-0 px-2 text-xs" onClick={azzeraFiltri}><X aria-hidden="true" className="size-3.5" />Azzera</Button>}
        </BarraElenco>
        <Card className={SCHEDA_ELENCO}>
          {sitiVisibili.length === 0 ? (
            <StatoVuoto icona={Globe} titolo={siti.length ? "Nessun sito corrispondente" : "Nessun sito monitorato"}
              testo={siti.length ? undefined : "Usa «Scopri proprietà» o «Aggiungi sito»."}
              azione={siti.length > 0 && <Button size="sm" variant="outline" onClick={azzeraFiltri}>Azzera i filtri</Button>} />
          ) : (
            <ElencoTabella nome="Prestazioni per sito e fonte Google" colonne={organico ? colonneOrganico : colonneCanali(!stretto)} righe={sitiVisibili} chiave={(s) => s.id}
              dettaglio={dettaglioSito} aperte={new Set(dettaglio ? [dettaglio] : [])}
              onApri={(id) => { const sito = siti.find((s) => s.id === id); impostaParametro("sito", !sito || dettaglio === id ? null : dominioSito(sito.dominio)); }}
              comandi={(s) => <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Modifica ${s.nome}`} title="Modifica" onClick={() => setInModifica(s)}><Settings2 className="size-4" /></Button>} />
          )}
        </Card>
      </>}

      <Dialog open={!!inModifica} onOpenChange={(o) => !o && setInModifica(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{inModifica?.id ? "Modifica sito" : "Nuovo sito"}</DialogTitle>
            <DialogDescription>Associa le proprietà Google a questo dominio.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label htmlFor="nome">Nome</Label>
              <Input id="nome" value={inModifica?.nome ?? ""}
                     onChange={(e) => setInModifica({ ...inModifica, nome: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="dominio">Dominio</Label>
              <Input id="dominio" placeholder="www.esempio.it" value={inModifica?.dominio ?? ""}
                     onChange={(e) => setInModifica({ ...inModifica, dominio: e.target.value })} />
            </div>
            <div>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" disabled={chiamaFunzione.isPending} onClick={() => chiamaFunzione.mutate("scopri")}>
                  <Search className="size-4" /> {inCorso === "scopri" ? "Ricerca…" : "Scopri proprietà"}
                </Button>
                {scoperta?.configurato === false && <span className="text-xs text-muted-foreground">Accesso Google da configurare.</span>}
              </div>
              <Label htmlFor="ga4">Proprietà GA4</Label>
              <Input id="ga4" placeholder="123456789" value={inModifica?.ga4_property_id ?? ""}
                     onChange={(e) => setInModifica({ ...inModifica, ga4_property_id: e.target.value })} />
              <p className="text-[11px] text-muted-foreground mt-1">
                Usa l’ID numerico della proprietà GA4.
              </p>
              {proprietaGa4.length > 0 && (
                <Select value={proprietaGa4.some(p => p.id === inModifica?.ga4_property_id) ? inModifica?.ga4_property_id : ""}
                  onValueChange={v => setInModifica(s => s && { ...s, ga4_property_id: v })}>
                  <SelectTrigger aria-label="Scegli proprietà GA4" className="mt-2 min-w-0 [&>span]:truncate"><SelectValue placeholder="Scegli tra le proprietà visibili" /></SelectTrigger>
                  <SelectContent>
                    {proprietaGa4.map(p => <SelectItem key={p.id} value={p.id}>{p.nome || "GA4"} · {p.id}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
              {scoperta?.proprieta_ga4?.filter(p => !p.id).map(p => <p key={p.nome} className="break-words text-xs text-destructive">{p.nome}</p>)}
            </div>
            <div>
              <Label htmlFor="gsc">Sito in Search Console</Label>
              <Input id="gsc" placeholder="sc-domain:esempio.it oppure https://www.esempio.it/"
                     value={inModifica?.gsc_site_url ?? ""}
                     onChange={(e) => setInModifica({ ...inModifica, gsc_site_url: e.target.value })} />
              <p className="text-[11px] text-muted-foreground mt-1">
                Usa l’identificativo esatto mostrato in Search Console.
              </p>
              {proprietaGsc.length > 0 && (
                <Select value={proprietaGsc.includes(inModifica?.gsc_site_url ?? "") ? inModifica?.gsc_site_url ?? "" : ""}
                  onValueChange={v => setInModifica(s => s && { ...s, gsc_site_url: v })}>
                  <SelectTrigger aria-label="Scegli proprietà Search Console" className="mt-2 min-w-0 [&>span]:truncate"><SelectValue placeholder="Scegli tra i siti visibili" /></SelectTrigger>
                  <SelectContent>
                    {proprietaGsc.map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
              {scoperta?.siti_search_console?.filter(p => /^errore:/i.test(p)).map(p => <p key={p} className="break-words text-xs text-destructive">{p}</p>)}
            </div>
            <div className="flex items-center justify-between gap-3 rounded-md border p-3">
              <div>
                <Label htmlFor="sito-google-attivo">Raccolta attiva</Label>
                <p className="text-xs text-muted-foreground">Include il sito nelle sincronizzazioni Google.</p>
              </div>
              <Switch id="sito-google-attivo" checked={inModifica?.attivo ?? true}
                onCheckedChange={attivo => setInModifica(s => s && { ...s, attivo })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInModifica(null)}>Annulla</Button>
            <Button onClick={() => inModifica && salva.mutate(inModifica)}
              disabled={salva.isPending || !inModifica?.nome?.trim() || !inModifica?.dominio?.trim()}>
              Salva
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {data && (
        <p className="text-xs text-muted-foreground">
          {ultimoTentativo
            ? `Ultima raccolta tentata ${format(new Date(ultimoTentativo), "dd/MM HH:mm")}`
            : "Nessuna raccolta registrata"}
          {" · "}Raccolta automatica alle {oraRaccolta()} (Roma) sugli ultimi 14 giorni.
        </p>
      )}
    </PaginaAzienda>
  );
}
