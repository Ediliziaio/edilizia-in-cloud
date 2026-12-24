/**
 * I clienti marketing nel mese (o nel periodo) scelto, una riga per cliente: semaforo e avvisi, lead e come sono
 * stati seguiti, quanto costa ogni lead, appuntamento e vendita, venduto e provvigione, cosa è collegato.
 * Il nome apre la scheda completa; il menu «⋯» porta ai costi, agli incassi, al contratto, alle soglie, a un
 * promemoria, dentro l'azienda, alle inserzioni, al referente e al report. Da telefono resta l'essenziale.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  BellPlus, ClipboardList, ExternalLink, Inbox, LineChart, Loader2, LogIn, Mail, Megaphone, MessageCircle, MoreHorizontal, Pencil, Printer, Receipt, SlidersHorizontal, Wallet,
} from "lucide-react";
import type { Metriche } from "./useMktConsole";
import { AvvisoInRiga } from "@/components/shared/AvvisoInRiga";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import {
  alProssimoScaglione, leggiMese, linkGestioneInserzioni, linkWhatsapp, scaglioneCorrente, variazione, type ClienteMarketing,
} from "./provvigioni";
import { dataBreve, eur, numero, ore } from "./formato";
import { Sparkline } from "./Sparkline";

const ROSSO = "text-rose-700 dark:text-rose-400";
const ARANCIO = "text-orange-700 dark:text-orange-300";
const VERDE = "text-emerald-700 dark:text-emerald-400";
const STATO: Record<string, string> = { attivo: "attivo", pausa: "in pausa", cessato: "cessato" };
const SEMAFORO: Record<string, { classe: string; testo: string }> = {
  V: { classe: "bg-emerald-500", testo: "verde" },
  G: { classe: "bg-orange-400", testo: "giallo" },
  R: { classe: "bg-rose-500", testo: "rosso" },
  N: { classe: "bg-slate-300 dark:bg-slate-600", testo: "senza dati" },
};
const COMPONENTE: Record<string, string> = { velocita: "velocità di risposta", flusso: "flusso di lead", costo: "costo del lead", qualita: "qualità del lead", tecnico: "tecnica", esecuzione: "esecuzione del cliente" };

export interface AzioniClienteMarketing {
  onEntra: (c: ClienteMarketing, pagina?: string) => void;
  onCosti: (c: ClienteMarketing) => void;
  onIncassi: (c: ClienteMarketing) => void;
  onModifica: (c: ClienteMarketing) => void;
  onPromemoria: (c: ClienteMarketing) => void;
  onSoglie: (c: ClienteMarketing) => void;
  onReport: (c: ClienteMarketing) => void;
  onScheda: (c: ClienteMarketing) => void;
}

interface Props extends AzioniClienteMarketing {
  righe: ClienteMarketing[];
  metriche: Map<string, Metriche> | undefined;
  meseCorrente: boolean;
  meseLeggibile: string;
  /** Vista a intervallo: «oggi», «ieri», «dal 21 al 27 set» al posto di «nel mese». Assente = vista mensile. */
  etichettaPeriodo?: string;
  oggi: Date;
  /** L'azienda in cui si sta entrando. */
  inCorso: string | null;
  puoEntrare: boolean;
}

/** Il pallino del semaforo: il colore peggiore dei sei componenti, che si leggono al passaggio del mouse. */
function Semaforo({ m }: { m: Metriche | null }) {
  const s = SEMAFORO[m?.semaforo ?? "N"];
  const dettaglio = m?.semaforo_componenti
    ? Object.entries(m.semaforo_componenti).map(([k, v]) => `${COMPONENTE[k] ?? k}: ${SEMAFORO[v]?.testo ?? v}`).join(" · ")
    : "il motore non ha ancora calcolato questo cliente";
  return <span role="img" className={cn("inline-block h-2.5 w-2.5 shrink-0 rounded-full", s.classe)} title={`Semaforo ${s.testo} — ${dettaglio}`} aria-label={`Semaforo ${s.testo}`} />;
}

function Delta({ adesso, prima }: { adesso: number; prima: number }) {
  const v = variazione(adesso, prima);
  return <span title={`Mese prima: ${numero(prima)}`} className={cn(v == null || v === 0 ? "text-muted-foreground" : v > 0 ? VERDE : ROSSO)}>{v == null ? "—" : `${v > 0 ? "+" : ""}${numero(v)}%`}</span>;
}

/** «ieri 3 · 2 giorni senza lead»: accanto alla linea dei 30 giorni. */
function testoUltimiGiorni(c: ClienteMarketing): string {
  const ieri = c.lead_giorni.length >= 2 ? c.lead_giorni[c.lead_giorni.length - 2] : 0;
  const g = c.giorni_senza_lead;
  return `ieri ${numero(ieri)} · ${g == null ? "mai un lead" : g === 0 ? "ultimo oggi" : g === 1 ? "ultimo ieri" : `${numero(g)} giorni senza lead`}`;
}

/** Tutto ciò che una riga mostra e che non è già un campo. */
function leggi(c: ClienteMarketing, m: Metriche | null, meseCorrente: boolean, oggi: Date) {
  const l = leggiMese(c, meseCorrente);
  // Spesa Meta divisa per obiettivo di campagna: la conversione (moduli lead, sito) tenuta separata da traffico,
  // video, interazioni, notorietà. Conta solo quando c'è spesa non di conversione: allora il costo per lead «vero»
  // va calcolato sulla sola spesa di conversione.
  const altra = c.spesa_meta_altro, nonCl = c.spesa_meta_non_classificata, conv = c.spesa_meta_conversione;
  const senzaDettaglio = Math.max(0, c.spesa_meta - (conv + altra + nonCl));
  const obiettivi = c.spesa_meta > 0 && (altra > 0.005 || nonCl > 0.005);
  const scaglione = scaglioneCorrente(l.venduto, l.scaglioni);
  const alProssimo = alProssimoScaglione(l.venduto, l.scaglioni);
  const g = `${oggi.getFullYear()}-${String(oggi.getMonth() + 1).padStart(2, "0")}-${String(oggi.getDate()).padStart(2, "0")}`;
  const scadenza = c.prossimo_promemoria?.scadenza;
  return {
    c, m, l, scaglione, alProssimo,
    prossimo: scaglione && alProssimo != null ? l.scaglioni[l.scaglioni.indexOf(scaglione) + 1] : null,
    canali: [c.lead_meta > 0 && `Meta ${numero(c.lead_meta)}`, c.lead_google > 0 && `Google ${numero(c.lead_google)}`, c.lead_form > 0 && `moduli ${numero(c.lead_form)}`, c.lead_altri > 0 && `altri ${numero(c.lead_altri)}`].filter(Boolean).join(" · "),
    fonti: [c.spesa_meta > 0 && `Meta ${eur(c.spesa_meta)}`, c.spesa_google > 0 && `Google ${eur(c.spesa_google)}`, c.spesa_manuale > 0 && `a mano ${eur(c.spesa_manuale)}`].filter(Boolean).join(" · "),
    obiettivi: obiettivi ? [`conversione ${eur(conv)}`, `traffico/interazioni ${eur(altra)}`, nonCl > 0.005 && `non classif. ${eur(nonCl)}`, senzaDettaglio > 0.5 && `senza dettaglio ${eur(senzaDettaglio)}`].filter(Boolean).join(" · ") : null,
    cplConversione: obiettivi && conv > 0 && c.lead_mese > 0 ? conv / c.lead_mese : null,
    promemoria: scadenza && scadenza < g ? "scaduto" as const : scadenza === g ? "oggi" as const : "futuro" as const,
  };
}
type Riga = ReturnType<typeof leggi>;

const vuoto = <span className="text-muted-foreground">—</span>;

function Avvisi({ avvisi }: { avvisi: Riga["l"]["avvisi"] }) {
  if (!avvisi.length) return vuoto;
  const grave = avvisi.some((a) => a.grave);
  return (
    <AvvisoInRiga className={cn("whitespace-nowrap", grave && ROSSO)} testo={avvisi.length === 1 ? "1 avviso" : `${avvisi.length} avvisi`}>
      <ul className="space-y-1.5">{avvisi.map((a) => <li key={a.tipo} className={a.grave ? ROSSO : ARANCIO}>{a.testo}</li>)}</ul>
    </AvvisoInRiga>
  );
}

function Promemoria({ r, oggi }: { r: Riga; oggi: Date }) {
  const p = r.c.prossimo_promemoria;
  if (!p) return vuoto;
  const quando = !p.scadenza ? "" : r.promemoria === "oggi" ? " · oggi" : ` · ${r.promemoria === "scaduto" ? "scaduto il" : "entro il"} ${dataBreve(p.scadenza, false, oggi)}`;
  const testo = `${p.titolo}${quando}${r.c.promemoria_aperti > 1 ? ` (+${numero(r.c.promemoria_aperti - 1)})` : ""}`;
  return <Link to="/admin/attivita?tab=oggi" title={testo} className={cn("block max-w-56 truncate underline-offset-2 hover:underline", r.promemoria === "scaduto" ? ROSSO : r.promemoria === "oggi" && ARANCIO)}>{testo}</Link>;
}

function meta(c: ClienteMarketing): { ok?: boolean; testo: string } {
  if (c.meta_stato === "connected") return c.meta_account_id ? { ok: true, testo: c.meta_account_nome ?? c.meta_account_id } : { ok: false, testo: "nessun account scelto" };
  if (c.meta_stato === "token_expired") return { ok: false, testo: "scaduto" };
  return c.meta_stato ? { ok: false, testo: c.meta_stato } : { testo: "non collegato" };
}

function cplTarget(m: Metriche | null): { testo: string; classe?: string; spiega?: string } {
  if (m?.cpl_target == null) return { testo: "—" };
  const stagione = m.fattore_stagionale != null && m.fattore_stagionale !== 1 ? `×${m.fattore_stagionale.toLocaleString("it-IT")} di stagione` : undefined;
  if (m.cpl_valido_7g == null) return { testo: `target ${eur(m.cpl_target, 2)}`, spiega: stagione };
  return {
    testo: `${eur(m.cpl_valido_7g, 2)} / ${eur(m.cpl_target, 2)}`, spiega: stagione,
    classe: m.cpl_rosso != null && m.cpl_valido_7g > m.cpl_rosso ? ROSSO : m.cpl_valido_7g > m.cpl_target ? ARANCIO : VERDE,
  };
}

/** Le colonne dopo il nome, nell'ordine in cui si legge un cliente: avvisi, lead, vendite, spesa, provvigione, collegamenti. */
function colonne({ meseCorrente, etichettaPeriodo, oggi }: Pick<Props, "meseCorrente" | "etichettaPeriodo" | "oggi">): { nome: string; spiega?: string; destra?: boolean; cella: (r: Riga) => ReactNode }[] {
  return [
    { nome: "Stato", cella: ({ c }) => STATO[c.stato] ?? c.stato },
    { nome: "Avvisi", cella: ({ l }) => <Avvisi avvisi={l.avvisi} /> },
    { nome: "Lead", destra: true, cella: ({ c }) => <span className={cn("font-semibold", meseCorrente && c.stato === "attivo" && (c.lead_mese === 0 || (c.giorni_senza_lead ?? 0) >= 5) && ROSSO)}>{numero(c.lead_mese)}</span> },
    { nome: "Rispetto a prima", destra: true, cella: ({ c }) => <Delta adesso={c.lead_mese} prima={c.lead_prec} /> },
    { nome: "Da dove", cella: ({ c, canali }) => <span title={c.lead_meta_dichiarati > 0 ? `Meta ne dichiara ${numero(c.lead_meta_dichiarati)}` : undefined}>{canali || (c.lead_mese > 0 ? "fonte non riconosciuta" : vuoto)}</span> },
    { nome: "Dichiarati da Meta", destra: true, cella: ({ c }) => c.lead_meta_dichiarati > 0 ? numero(c.lead_meta_dichiarati) : vuoto },
    { nome: "Ultimi 30 giorni", cella: ({ c }) => c.lead_giorni.length >= 2 ? <span className="flex items-center gap-2"><Sparkline valori={c.lead_giorni} larghezza={96} altezza={18} titolo="Lead al giorno negli ultimi 30 giorni" />{testoUltimiGiorni(c)}</span> : vuoto },
    { nome: "Seguiti", destra: true, cella: ({ c }) => c.lead_mese > 0 && c.lead_lavorati <= c.lead_mese ? `${numero(c.lead_lavorati)} / ${numero(c.lead_mese)}` : numero(c.lead_lavorati) },
    { nome: "Primo contatto", spiega: "Tempo mediano dall'arrivo del lead", destra: true, cella: ({ c }) => c.ore_mediane_primo_contatto != null ? ore(c.ore_mediane_primo_contatto) : <span className="text-muted-foreground">nessuna azione</span> },
    { nome: "Lead fermi", spiega: "Fermi da più di 2 giorni", destra: true, cella: ({ c }) => <span className={cn(c.lead_non_gestiti > 0 && cn("font-medium", ROSSO))}>{numero(c.lead_non_gestiti)}</span> },
    { nome: "Appuntamenti", destra: true, cella: ({ c }) => numero(c.appuntamenti_mese) },
    { nome: "Rispetto a prima", destra: true, cella: ({ c }) => <Delta adesso={c.appuntamenti_mese} prima={c.appuntamenti_prec} /> },
    { nome: "Costo appuntamento", destra: true, cella: ({ l }) => l.costoAppuntamento != null ? eur(l.costoAppuntamento) : vuoto },
    { nome: "Vendite", destra: true, cella: ({ c }) => numero(c.vinte_mese) },
    { nome: "Rispetto a prima", destra: true, cella: ({ c }) => <Delta adesso={c.vinte_mese} prima={c.vinte_prec} /> },
    { nome: "Valore vendite", spiega: "Vendite chiuse nel CRM", destra: true, cella: ({ c }) => c.valore_vinto_mese > 0 ? eur(c.valore_vinto_mese) : vuoto },
    { nome: "CPA", spiega: "Spesa per vendita", destra: true, cella: ({ l }) => l.cpa != null ? eur(l.cpa) : vuoto },
    { nome: "Spesa ads", destra: true, cella: ({ l }) => <span className="font-medium">{eur(l.spesa)}</span> },
    { nome: "Dove si spende", cella: ({ c, fonti }) => <span title={c.spesa_meta_al ? `Meta aggiornato ${dataBreve(c.spesa_meta_al, true, oggi)}` : undefined}>{fonti || <span className="text-muted-foreground">{c.meta_account_id ? (etichettaPeriodo ? "Meta: nessuna spesa" : "Meta: spesa non scaricata") : "nessun costo caricato"}</span>}</span> },
    { nome: "Obiettivi Meta", spiega: "Spesa di conversione separata da traffico, video, interazioni e notorietà", cella: ({ obiettivi }) => obiettivi ? <span className={ARANCIO}>{obiettivi}</span> : vuoto },
    { nome: "CPL", spiega: "Spesa per lead", destra: true, cella: ({ l, cplConversione }) => cplConversione != null ? <span title={l.cpl != null ? `Sulla sola spesa di conversione; sul totale ${eur(l.cpl, 2)}` : undefined}>{eur(cplConversione, 2)}</span> : l.cpl != null ? eur(l.cpl, 2) : vuoto },
    { nome: "CPL 7 giorni / target", destra: true, cella: ({ m }) => { const t = cplTarget(m); return <span className={t.classe} title={t.spiega}>{t.testo}</span>; } },
    { nome: "Spesi senza richieste", destra: true, cella: ({ m }) => m?.rapporto_zero != null && m.rapporto_zero >= 3 ? <span className={m.rapporto_zero >= 5 ? ROSSO : ARANCIO}>{eur(m.spesa_senza_lead)} ({m.rapporto_zero.toLocaleString("it-IT")}× il target)</span> : vuoto },
    { nome: "Ritorno", spiega: "Venduto diviso spesa", destra: true, cella: ({ l }) => l.roas != null ? `${l.roas.toLocaleString("it-IT")}×` : vuoto },
    { nome: "Venduto", destra: true, cella: ({ l }) => l.fonteVenduto === "nessuna" ? vuoto : <span title={l.fonteVenduto === "fatture" ? "Dalle fatture" : "Dalle vendite del CRM"}>{eur(l.venduto)} <span className="text-muted-foreground">{l.fonteVenduto === "fatture" ? "fatture" : "CRM"}</span></span> },
    { nome: "Scaglione", destra: true, cella: ({ l, scaglione }) => !l.scaglioni.length ? <span className="text-muted-foreground">si calcola alla chiusura</span> : scaglione ? `${scaglione.pct.toLocaleString("it-IT")}%` : vuoto },
    { nome: "Al prossimo", destra: true, cella: ({ c, prossimo, alProssimo }) => !c.mese_chiuso && prossimo && alProssimo ? `${eur(alProssimo)} al ${prossimo.pct.toLocaleString("it-IT")}%` : vuoto },
    { nome: "Provvigione", destra: true, cella: ({ l }) => <span className="font-semibold">{l.scaglioni.length ? eur(l.provvigione) : "—"}</span> },
    { nome: "Mese", cella: ({ c }) => c.mese_chiuso
      ? <span className={Number(c.mese_incassato ?? 0) >= Number(c.mese_dovuto ?? 0) ? VERDE : ARANCIO}>chiuso: {eur(c.mese_dovuto)} dovuti{Number(c.mese_incassato ?? 0) > 0 ? `, ${eur(c.mese_incassato)} incassati` : ", da incassare"}</span>
      : meseCorrente ? "aperto" : "da chiudere" },
    { nome: "Opportunità aperte", destra: true, cella: ({ c }) => c.pipeline_aperta > 0 ? numero(c.pipeline_aperta) : vuoto },
    { nome: "Valore aperto", destra: true, cella: ({ c }) => c.pipeline_aperta > 0 ? eur(c.valore_pipeline_aperta) : vuoto },
    { nome: "Indice di Esecuzione", destra: true, cella: ({ m }) => m?.indice_esecuzione == null ? vuoto : <span className={m.indice_esecuzione < 50 ? ROSSO : m.indice_esecuzione < 75 ? ARANCIO : VERDE} title={m.indice_componenti ? Object.entries(m.indice_componenti).map(([k, v]) => `${k}: ${Math.round(v * 100)}`).join(" · ") : undefined}>{m.indice_esecuzione}</span> },
    { nome: "Promemoria", cella: (r) => <Promemoria r={r} oggi={oggi} /> },
    { nome: "Meta", cella: ({ c }) => { const s = meta(c); return <span className={cn("block max-w-44 truncate", s.ok === false ? ROSSO : s.ok == null && "text-muted-foreground")} title={s.testo}>{s.testo}</span>; } },
    { nome: "Pagine Meta", cella: ({ c }) => c.meta_pagine ? <span className="block max-w-44 truncate" title={c.meta_pagine}>{c.meta_pagine}</span> : vuoto },
    { nome: "Google", cella: ({ c }) => c.google_account ? <span className="block max-w-40 truncate" title={c.google_account}>{c.google_account}</span> : <span className="text-muted-foreground">non collegato</span> },
    { nome: "Fatture", cella: ({ c }) => c.fatture_collegate ? "collegate" : <span className="text-muted-foreground">non collegate</span> },
    { nome: "Moduli attivi", destra: true, cella: ({ c }) => numero(c.form_attivi) },
    { nome: "Utenti", destra: true, cella: ({ c }) => numero(c.utenti) },
    { nome: "Ultimo accesso", cella: ({ c }) => c.ultimo_accesso ? dataBreve(c.ultimo_accesso, false, oggi) : c.utenti > 0 ? <span className={ARANCIO}>mai entrati</span> : vuoto },
    { nome: "Servizio", cella: ({ c }) => c.servizio ?? "Marketing" },
    { nome: "Dal", cella: ({ c }) => c.data_inizio ? dataBreve(c.data_inizio, false, oggi) : vuoto },
    { nome: "Commerciale", cella: ({ c }) => c.commerciale ?? vuoto },
    { nome: "Referente", cella: ({ c }) => c.referente_nome ?? vuoto },
  ];
}

function MenuCliente({ c, meseLeggibile, inCorso, puoEntrare, ...a }: { c: ClienteMarketing } & Pick<Props, "meseLeggibile" | "inCorso" | "puoEntrare"> & AzioniClienteMarketing) {
  const inserzioni = linkGestioneInserzioni(c.meta_account_id);
  const whatsapp = linkWhatsapp(c.referente_telefono);
  const chiuso = !puoEntrare || inCorso === c.company_id;
  const voce = (icona: typeof LogIn, testo: string, onSelect: () => void, disabled?: boolean) => {
    const Icona = icona;
    return <DropdownMenuItem className="gap-2" disabled={disabled} onSelect={onSelect}><Icona className="h-4 w-4" /> {testo}</DropdownMenuItem>;
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" aria-label={`Azioni per ${c.cliente_nome}`}>{inCorso === c.company_id ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreHorizontal className="h-4 w-4" />}</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        {voce(LineChart, "Apri la scheda", () => a.onScheda(c))}
        {voce(LogIn, "Entra nell'azienda", () => a.onEntra(c), chiuso)}
        <DropdownMenuSeparator />
        {voce(Receipt, "Costi del mese", () => a.onCosti(c))}
        {voce(Wallet, "Incassi", () => a.onIncassi(c))}
        {voce(Pencil, "Modifica contratto", () => a.onModifica(c))}
        {voce(BellPlus, "Promemoria", () => a.onPromemoria(c))}
        {voce(SlidersHorizontal, "Soglie: settore, budget, target", () => a.onSoglie(c))}
        {voce(Printer, `Report di ${meseLeggibile} per il cliente`, () => a.onReport(c))}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs text-muted-foreground">Scorciatoie</DropdownMenuLabel>
        {inserzioni && (
          <DropdownMenuItem asChild>
            <a href={inserzioni} target="_blank" rel="noopener noreferrer" className="gap-2"><Megaphone className="h-4 w-4" /> Gestione inserzioni Meta <ExternalLink className="ml-auto h-3 w-3 opacity-60" /></a>
          </DropdownMenuItem>
        )}
        {voce(Inbox, "Lead nel CRM del cliente", () => a.onEntra(c, "/azienda/marketing/opportunita"), !puoEntrare)}
        {voce(Megaphone, "Pubblicità e collegamento Meta", () => a.onEntra(c, "/azienda/marketing/pubblicita"), !puoEntrare)}
        {voce(ClipboardList, "Moduli lead Facebook", () => a.onEntra(c, "/azienda/marketing/facebook-forms"), !puoEntrare)}
        {whatsapp && (
          <DropdownMenuItem asChild>
            <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="gap-2"><MessageCircle className="h-4 w-4" /> WhatsApp a {c.referente_nome ?? "referente"} <ExternalLink className="ml-auto h-3 w-3 opacity-60" /></a>
          </DropdownMenuItem>
        )}
        {c.referente_email && (
          <DropdownMenuItem asChild>
            <a href={`mailto:${c.referente_email}`} className="gap-2"><Mail className="h-4 w-4" /> Email a {c.referente_nome ?? "referente"}</a>
          </DropdownMenuItem>
        )}
        {!whatsapp && !c.referente_email && voce(MessageCircle, "Nessun recapito del referente", () => undefined, true)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function TabellaClientiMarketing({ righe, metriche, meseCorrente, meseLeggibile, etichettaPeriodo, oggi, inCorso, puoEntrare, ...azioni }: Props) {
  // Con un periodo a giorni il mese non è né aperto né in ritardo: gli avvisi «di questo mese» non valgono.
  const lette = righe.map((c) => leggi(c, metriche?.get(c.service_client_id) ?? null, etichettaPeriodo ? false : meseCorrente, oggi));
  const cols = colonne({ meseCorrente: etichettaPeriodo ? false : meseCorrente, etichettaPeriodo, oggi });
  const menu = (c: ClienteMarketing) => <MenuCliente c={c} meseLeggibile={meseLeggibile} inCorso={inCorso} puoEntrare={puoEntrare} {...azioni} />;
  const nome = (c: ClienteMarketing, classe: string) => <button type="button" onClick={() => azioni.onScheda(c)} title={c.cliente_nome} className={cn("truncate text-left font-semibold underline-offset-4 hover:underline", classe)}>{c.cliente_nome}</button>;
  return (
    <Card className="overflow-hidden"><CardContent className="p-0">
      {/* Da telefono: lead, spesa e provvigione; tutto il resto nella scheda. */}
      <ul className="divide-y md:hidden">
        {lette.map((r) => (
          <li key={r.c.service_client_id} className={cn("px-3 py-2.5", r.c.stato === "cessato" && "opacity-60")}>
            <div className="flex items-center gap-2"><Semaforo m={r.m} />{nome(r.c, "min-w-0 flex-1 text-sm")}{menu(r.c)}</div>
            <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground"><span>Lead <b className="text-foreground">{numero(r.c.lead_mese)}</b></span><span>Spesa <b className="text-foreground">{eur(r.l.spesa)}</b></span><span>Provvigione <b className="text-foreground">{r.l.scaglioni.length ? eur(r.l.provvigione) : "—"}</b></span></p>
            {r.l.avvisi.length > 0 && <Avvisi avvisi={r.l.avvisi} />}
          </li>
        ))}
      </ul>
      <Table wrapperClassName="hidden md:block">
        <TableHeader>
          <TableRow className="whitespace-nowrap">
            <TableHead className="sticky left-0 z-10">Cliente</TableHead>
            {cols.map((k, i) => <TableHead key={i} title={k.spiega} className={cn(k.destra && "text-right")}>{k.nome}</TableHead>)}
          </TableRow>
        </TableHeader>
        <TableBody>
          {lette.map((r) => (
            <TableRow key={r.c.service_client_id} className={cn("whitespace-nowrap", r.c.stato === "cessato" && "opacity-60")}>
              <TableCell className="sticky left-0 z-10">
                <span className="flex w-56 items-center gap-2 lg:w-72">
                  <Semaforo m={r.m} />
                  <Avatar className="h-6 w-6 shrink-0 rounded">
                    {r.c.logo_url && <AvatarImage src={r.c.logo_url} alt="" className="object-contain" />}
                    <AvatarFallback className="rounded bg-muted text-[11px] font-semibold">{(r.c.cliente_nome || "?").charAt(0).toUpperCase()}</AvatarFallback>
                  </Avatar>
                  {nome(r.c, "min-w-0 flex-1")}
                  {menu(r.c)}
                </span>
              </TableCell>
              {cols.map((k, i) => <TableCell key={i} className={cn(k.destra && "text-right tabular-nums")}>{k.cella(r)}</TableCell>)}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </CardContent></Card>
  );
}
