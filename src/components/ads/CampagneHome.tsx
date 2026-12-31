/**
 * La prima schermata della Pubblicità (25/12/2026): quanto spendo, quanti contatti arrivano, quanto costa ognuno, cosa
 * devo fare adesso. Sotto, una riga per campagna. I numeri vengono da `useNumeriInserzioni` e valgono per il periodo scritto.
 */
import "@/components/orders/cost-workspace.css";
import { Link } from "react-router-dom";
import { useMemo, useState } from "react";
import { MoreHorizontal, Pause, Play, Search } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SceltaPeriodo } from "@/components/dashboard/SceltaPeriodo";
import { DaFareAdesso, type CosaDaFare } from "@/components/marketing/DaFareAdesso";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import { StatoPill, TabellaCommessa, type ColonnaTabella, type TonoStato } from "@/components/orders/TabellaCommessa";
import { AvvisoInRiga } from "@/components/shared/AvvisoInRiga";
import { ElencoTelefono, RigaElenco, StatoRiga, note } from "@/components/shared/ElencoTelefono";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { useIsMobile } from "@/hooks/use-mobile";
import type { useNumeriInserzioni } from "@/hooks/useNumeriInserzioni";
import { giudicaCosto, MINIMO_PER_GIUDICARE, spendeSenzaContatti, type NumeriCampagna, type NumeriInserzione } from "@/lib/ads/numeriInserzioni";
import { spiegaErroreFacebook } from "@/lib/ads/erroriFacebook";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { variazionePercentuale } from "@/lib/kpi/definizioniComuni";
import { ConfermaSpesa, type RichiestaSpesa } from "./ConfermaSpesa";
import { euroCent } from "./euroCent";

export type StatoCampagna = "draft" | "review" | "published" | "active" | "paused" | "error";
export interface CampagnaElenco {
  id: string;
  nome: string;
  piattaforma: "meta" | "google";
  stato: StatoCampagna;
  codice: string | null;
  budgetGiornoCent: number;
  obiettivoCostoCent: number;
  errore?: string | null;
  approvata?: boolean;
}

/** Come sta la campagna, in parole. Le stesse nel dettaglio. */
export const STATI_CAMPAGNA: Record<StatoCampagna, { nome: string; tono: TonoStato; telefono: "verde" | "arancio" | "rosso" | "blu" | "grigio" }> = {
  active: { nome: "In corso", tono: "verde", telefono: "verde" },
  paused: { nome: "In pausa", tono: "grigio", telefono: "grigio" },
  published: { nome: "Pronta, da avviare", tono: "blu", telefono: "blu" },
  review: { nome: "Aspetta l'ok", tono: "ambra", telefono: "arancio" },
  draft: { nome: "Bozza", tono: "grigio", telefono: "grigio" },
  error: { nome: "Non creata", tono: "rosso", telefono: "rosso" },
};
export const DOVE = { meta: "Facebook e Instagram", google: "Google" } as const;

export interface Collegamento { titolo: string; motivo: string; azione: { etichetta: string; onClick?: () => void; to?: string } }

/** La variazione sul periodo prima, solo se i due periodi si possono confrontare. */
export function Variazione({ ora, prima, meglioSeScende, periodo }: { ora: number | null; prima: number | null; meglioSeScende?: boolean; periodo?: boolean }) {
  const t = useT();
  const pct = variazionePercentuale(ora, prima);
  if (pct === null) return null;
  const tondo = Math.round(pct);
  const bene = meglioSeScende === undefined || tondo === 0 ? null : meglioSeScende ? tondo < 0 : tondo > 0;
  return (
    <span className={bene === null ? "text-muted-foreground" : bene ? "text-emerald-700 dark:text-emerald-300" : "text-red-700 dark:text-red-300"}
      title={t("Rispetto agli stessi giorni subito prima")}>
      {tondo > 0 ? "+" : ""}{tondo}%{periodo && <span className="font-normal"> {t("sul periodo prima")}</span>}
    </span>
  );
}

/** I tre numeri della Pubblicità, uguali per tutte le campagne insieme e per una sola. */
export function DatiSpesa({ n, inAttesa, motivoSpesa, motivoContatti, obiettivoCent }: {
  n: NumeriInserzione; inAttesa?: boolean; motivoSpesa: string; motivoContatti: string; obiettivoCent?: number;
}) {
  const t = useT();
  const giudizio = giudicaCosto(n, obiettivoCent);
  // Il confronto fra due costi medi vale solo se tutti e due poggiano su abbastanza contatti.
  const costoConfrontabile = (n.contatti ?? 0) >= MINIMO_PER_GIUDICARE && (n.contattiPrima ?? 0) >= MINIMO_PER_GIUDICARE;
  return <>
    <Dato nome={t("Speso")} valore={euroCent(n.spesaCent)} inAttesa={inAttesa} info={n.spesaCent === null ? motivoSpesa : undefined}
      extra={<Variazione ora={n.spesaCent} prima={n.spesaPrimaCent} />} spiega={n.spesaPrimaCent !== null ? t("prima: {v}", { v: euroCent(n.spesaPrimaCent) }) : undefined} />
    <Dato nome={t("Contatti arrivati")} valore={n.contatti ?? "—"} inAttesa={inAttesa} info={n.contatti === null ? motivoContatti : undefined}
      extra={(n.contattiPrima ?? 0) >= MINIMO_PER_GIUDICARE ? <Variazione ora={n.contatti} prima={n.contattiPrima} meglioSeScende={false} /> : undefined}
      spiega={n.contattiPrima !== null ? t("prima: {v}", { v: n.contattiPrima }) : undefined} />
    <Dato nome={t("Costo per contatto")} valore={euroCent(n.costoCent)} inAttesa={inAttesa}
      tono={giudizio === "alto" ? "fare" : undefined}
      extra={costoConfrontabile ? <Variazione ora={n.costoCent} prima={n.costoPrimaCent} meglioSeScende /> : undefined}
      info={n.costoCent === null
        ? n.spesaCent === null ? motivoSpesa : n.contatti === null ? motivoContatti : n.contatti > 0 ? t("Dati non disponibili") : t("Non è ancora arrivato nessun contatto: il costo si calcola dal primo.")
        : giudizio === "pochi" ? t("Con meno di {n} contatti la media cambia a ogni richiesta: aspetta prima di decidere.", { n: MINIMO_PER_GIUDICARE }) : undefined} />
  </>;
}

type Numeri = ReturnType<typeof useNumeriInserzioni>;

const TOTALE_IGNOTO: NumeriInserzione = { spesaCent: null, contatti: null, costoCent: null, spesaPrimaCent: null, contattiPrima: null, costoPrimaCent: null };

export function CampagneHome({ campagne, numeri, elencoInAttesa, elencoNonLetto, onRiprovaElenco, collegamento, conto, limiteMeseCent, puoDecidere, onCrea, onApri, onModifica, onElimina, onStato, onDecidi }: {
  campagne: CampagnaElenco[];
  numeri: Numeri;
  elencoInAttesa: boolean;
  elencoNonLetto?: boolean;
  onRiprovaElenco: () => void;
  /** Cosa manca per pubblicare: `null` se è tutto a posto. */
  collegamento: Collegamento | null;
  conto?: string | null;
  limiteMeseCent: number;
  /** Titolare: approva e avvia. Gli altri possono solo mettere in pausa. */
  puoDecidere: boolean;
  onCrea: () => void;
  onApri: (id: string) => void;
  onModifica: (id: string) => void;
  onElimina: (id: string) => Promise<void>;
  /** Restituiscono `true` se è andata: solo allora la conferma si chiude. */
  onStato: (id: string, azione: "avvia" | "pausa") => Promise<boolean>;
  onDecidi: (id: string, ok: boolean, motivo?: string) => Promise<boolean>;
}) {
  const t = useT();
  const telefono = useIsMobile();
  const tablet = useIsMobile(1100);
  const [cerca, setCerca] = useState("");
  const [stato, setStato] = useState("tutte");
  const [dove, setDove] = useState("ovunque");
  const [richiesta, setRichiesta] = useState<(RichiestaSpesa & { id: string }) | null>(null);
  const [daEliminare, setDaEliminare] = useState<CampagnaElenco | null>(null);
  const [daRimandare, setDaRimandare] = useState<CampagnaElenco | null>(null);
  const [motivo, setMotivo] = useState("");
  const [lavoro, setLavoro] = useState(false);
  const { perCampagna, inAttesa, speseNonLette, contattiNonLetti, contattiNonAbbinati, senzaSpesa } = numeri;
  // Manca una parte delle campagne: un totale su quelle rimaste sembrerebbe quello vero.
  const totale = elencoNonLetto ? TOTALE_IGNOTO : numeri.totale;
  const spesaDelMeseCent = elencoNonLetto ? null : numeri.spesaDelMeseCent;
  const nomeDi = (id: string) => campagne.find((c) => c.id === id)?.nome ?? "";

  const chiedi = (c: CampagnaElenco, azione: "avvia" | "pausa" | "approva") =>
    setRichiesta({ id: c.id, azione, nome: c.nome, budgetGiornoCent: c.budgetGiornoCent, conto: c.piattaforma === "meta" ? conto : null });

  /** Perché qui non si può avviare o fermare; `null` = si può. */
  const bloccoStato = (c: CampagnaElenco): string | null => {
    if (c.piattaforma === "google") return t("Le campagne Google si avviano e si fermano da Google Ads.");
    if (!c.codice) return t("Non è ancora su Facebook: aprila per completarla.");
    if (c.stato !== "active" && !puoDecidere) return t("Solo il titolare può avviare una campagna.");
    return null;
  };

  const cose = useMemo<CosaDaFare[]>(() => {
    const v: CosaDaFare[] = [];
    if (collegamento) v.push({ id: "collegamento", urgente: true, titolo: collegamento.titolo, motivo: collegamento.motivo, azione: collegamento.azione });
    if (limiteMeseCent > 0 && spesaDelMeseCent !== null && spesaDelMeseCent >= limiteMeseCent) v.push({
      id: "limite", urgente: true, titolo: t("Hai raggiunto il limite di spesa del mese"),
      motivo: t("Spesi {speso} su {limite}.", { speso: euroCent(spesaDelMeseCent), limite: euroCent(limiteMeseCent) }),
      azione: { etichetta: t("Vedi il limite"), to: "?tab=impostazioni" },
    });
    for (const c of campagne.filter((x) => x.stato === "error")) v.push({
      id: `errore-${c.id}`, urgente: true, titolo: t("«{nome}» non è stata creata", { nome: c.nome }),
      motivo: t(spiegaErroreFacebook(c.errore) ?? "") || c.errore || t("Facebook non ha detto il motivo: apri la campagna e riprova."), azione: { etichetta: t("Apri e correggi"), onClick: () => onApri(c.id) },
    });
    for (const c of campagne.filter((x) => x.stato === "draft" && x.piattaforma === "meta" && !x.codice)) {
      if (/^Rifiutata/.test(c.errore ?? "")) v.push({
        id: `rimandata-${c.id}`, titolo: t("«{nome}» è tornata indietro", { nome: c.nome }),
        motivo: c.errore!.replace(/^Rifiutata( dal titolare)?:?\s*/, "") || t("Il titolare non ha scritto il motivo."), azione: { etichetta: t("Modifica"), onClick: () => onModifica(c.id) },
      });
      else if (c.approvata) v.push({
        id: `approvata-${c.id}`, titolo: t("«{nome}» è approvata", { nome: c.nome }), motivo: t("Ora si può creare su Facebook: resta ferma finché non la avvii."), azione: { etichetta: t("Apri"), onClick: () => onApri(c.id) },
      });
    }
    for (const c of campagne.filter((x) => x.stato === "review" && x.piattaforma === "meta")) v.push(puoDecidere ? {
      id: `ok-${c.id}`, titolo: t("«{nome}» aspetta il tuo ok", { nome: c.nome }),
      motivo: t("Budget {giorno} al giorno, al massimo {mese} in 30 giorni.", { giorno: euroCent(c.budgetGiornoCent), mese: euroCent(c.budgetGiornoCent * 30) }),
      azione: { etichetta: t("Approva"), onClick: () => chiedi(c, "approva") }, altra: { etichetta: t("Rimanda indietro"), onClick: () => { setMotivo(""); setDaRimandare(c); } },
    } : {
      id: `ok-${c.id}`, titolo: t("«{nome}» aspetta l'ok del titolare", { nome: c.nome }), motivo: t("Finché non lo dà, non si può creare su Facebook."),
    });
    if (!inAttesa) for (const c of campagne.filter((x) => x.stato === "active")) {
      const n = perCampagna.get(c.id);
      if (!n || (c.piattaforma === "google" && numeri.googleSenzaCampagna > 0)) continue;
      if (spendeSenzaContatti(n, c.obiettivoCostoCent)) v.push({
        id: `vuota-${c.id}`, urgente: true, titolo: t("«{nome}» spende e non porta contatti", { nome: c.nome }),
        motivo: t("{speso} spesi nel periodo, nessun contatto arrivato. Controlla il modulo o mettila in pausa.", { speso: euroCent(n.spesaCent) }),
        azione: { etichetta: t("Guarda i risultati"), onClick: () => onApri(c.id) }, altra: bloccoStato(c) ? undefined : { etichetta: t("Metti in pausa"), onClick: () => chiedi(c, "pausa") },
      });
      else if (giudicaCosto(n, c.obiettivoCostoCent) === "alto") v.push({
        id: `cara-${c.id}`, titolo: t("Un contatto di «{nome}» costa più del previsto", { nome: c.nome }),
        motivo: t("{costo} l'uno su {n} contatti; l'obiettivo era {obiettivo}.", { costo: euroCent(n.costoCent), n: n.contatti ?? 0, obiettivo: euroCent(c.obiettivoCostoCent) }),
        azione: { etichetta: t("Guarda i risultati"), onClick: () => onApri(c.id) },
      });
    }
    for (const c of campagne.filter((x) => x.stato === "published" && x.piattaforma === "meta" && x.codice)) v.push({
      id: `ferma-${c.id}`, titolo: t("«{nome}» è pronta ma ferma", { nome: c.nome }), motivo: t("È già su Facebook e non spende finché non la avvii."),
      azione: bloccoStato(c) ? { etichetta: t("Apri"), onClick: () => onApri(c.id) } : { etichetta: t("Avvia"), onClick: () => chiedi(c, "avvia") },
    });
    // Prima ciò che fa perdere soldi o blocca, poi il resto nell'ordine in cui è nato.
    return v.sort((x, y) => Number(!!y.urgente) - Number(!!x.urgente));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- le azioni usano gli stessi dati elencati qui.
  }, [campagne, perCampagna, numeri.googleSenzaCampagna, inAttesa, collegamento, limiteMeseCent, spesaDelMeseCent, puoDecidere, t]);

  const filtrate = campagne.filter((c) => c.nome.toLowerCase().includes(cerca.trim().toLowerCase())
    && (stato === "tutte" || c.stato === stato) && (dove === "ovunque" || c.piattaforma === dove));

  const motivoParziale = t("Alcune campagne non si sono caricate: il totale non si può fare.");
  const motivoSpesa = elencoNonLetto ? motivoParziale : speseNonLette ? t("La spesa non si è caricata: riprova.")
    : numeri.googleSenzaCampagna > 0 && !numeri.clienteGoogle ? t("Manca la spesa di: {nomi}. Un totale parziale sembrerebbe quello vero.", { nomi: t("Google Ads") })
    : senzaSpesa.length ? t("Manca la spesa di: {nomi}. Un totale parziale sembrerebbe quello vero.", { nomi: senzaSpesa.map(nomeDi).join(", ") })
      : t("In questo periodo non c'è ancora nessuna spesa registrata.");
  const motivoContatti = elencoNonLetto ? motivoParziale : contattiNonLetti ? t("I contatti non si sono caricati: riprova.") : t("Nessuna campagna è ancora partita.");
  const mancaSpesa = (n?: NumeriCampagna) => n?.motivo === "non_pubblicata" ? t("Non è ancora partita") : speseNonLette ? t("Non caricata") : t("La piattaforma non ha ancora mandato la spesa di questi giorni");
  const trattino = (perche: string) => <span className="text-muted-foreground" title={perche}>—<span className="sr-only"> {perche}</span></span>;
  const cellaSpesa = (c: CampagnaElenco) => { const n = perCampagna.get(c.id); return n?.spesaCent == null ? trattino(mancaSpesa(n)) : euroCent(n.spesaCent, false); };
  const cellaContatti = (c: CampagnaElenco) => { const n = perCampagna.get(c.id); return n?.contatti == null ? trattino(contattiNonLetti ? t("Non caricati") : t("Non è ancora partita")) : n.contatti; };
  const cellaCosto = (c: CampagnaElenco) => {
    const n = perCampagna.get(c.id);
    if (n?.costoCent == null) return trattino(n?.spesaCent == null ? mancaSpesa(n) : t("Nessun contatto ancora"));
    const g = giudicaCosto(n, c.obiettivoCostoCent);
    return <span className={g === "alto" ? "font-semibold text-orange-800 dark:text-orange-300" : undefined}
      title={g === "pochi" ? t("Pochi contatti: media ancora poco affidabile") : g === "alto" ? t("Sopra l'obiettivo di {v}", { v: euroCent(c.obiettivoCostoCent) }) : undefined}>
      {euroCent(n.costoCent)}{g === "pochi" && <span className="ml-1 text-xs text-muted-foreground">{t("pochi casi")}</span>}
    </span>;
  };

  const azioni = (c: CampagnaElenco) => {
    const blocco = bloccoStato(c), attiva = c.stato === "active", Icona = attiva ? Pause : Play;
    return (
      <div className="flex items-center justify-end gap-1">
        {!telefono && c.codice && c.piattaforma === "meta" && (
          <Button size="sm" variant="outline" className="h-8 gap-1.5 px-2.5 text-xs" disabled={!!blocco} title={blocco ?? undefined} aria-label={`${attiva ? t("Pausa") : t("Avvia")}: ${c.nome}`} onClick={() => chiedi(c, attiva ? "pausa" : "avvia")}>
            <Icona aria-hidden="true" className="h-3.5 w-3.5" />{!tablet && (attiva ? t("Pausa") : t("Avvia"))}
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={t("Altre azioni per {nome}", { nome: c.nome })}><MoreHorizontal aria-hidden="true" className="h-4 w-4" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-w-72">
            <DropdownMenuItem onSelect={() => onApri(c.id)}>{t("Apri la campagna")}</DropdownMenuItem>
            {(telefono || blocco) && <DropdownMenuItem disabled={!!blocco} onSelect={() => chiedi(c, attiva ? "pausa" : "avvia")}>
              <span>{attiva ? t("Metti in pausa") : t("Avvia")}{blocco && <span className="block text-xs text-muted-foreground">{blocco}</span>}</span>
            </DropdownMenuItem>}
            <DropdownMenuItem disabled={!!c.codice && c.piattaforma === "meta"} onSelect={() => onModifica(c.id)}>
              <span>{t("Modifica")}{c.codice && c.piattaforma === "meta" && <span className="block text-xs text-muted-foreground">{t("È già su Facebook: si cambia da Gestione inserzioni.")}</span>}</span>
            </DropdownMenuItem>
            <DropdownMenuItem disabled={attiva} onSelect={() => setDaEliminare(c)}>
              <span>{t("Togli dall'elenco")}{attiva && <span className="block text-xs text-muted-foreground">{t("Prima mettila in pausa: altrimenti continua a spendere.")}</span>}</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  };

  const colonne: ColonnaTabella<CampagnaElenco>[] = [
    { titolo: t("Campagna"), chiave: "nome", principale: true, valore: (c) => c.nome, cella: (c) => <button type="button" className="block max-w-72 truncate text-left font-medium hover:underline" title={c.nome} onClick={() => onApri(c.id)}>{c.nome}</button> },
    // Tutte sullo stesso canale: la colonna non dice niente. Sul tablet parte spenta, o spinge fuori il costo per contatto.
    ...(new Set(campagne.map((c) => c.piattaforma)).size < 2 ? [] : [{ titolo: t("Dove"), chiave: "dove", spenta: tablet, valore: (c) => c.piattaforma, cella: (c) => <span className="whitespace-nowrap text-muted-foreground">{t(DOVE[c.piattaforma])}</span> } satisfies ColonnaTabella<CampagnaElenco>]),
    { titolo: t("Stato"), chiave: "stato", valore: (c) => t(STATI_CAMPAGNA[c.stato].nome), cella: (c) => <StatoPill tono={STATI_CAMPAGNA[c.stato].tono}>{t(STATI_CAMPAGNA[c.stato].nome)}</StatoPill> },
    { titolo: t("Budget al giorno"), intestazione: <span className="inline-block max-w-[4rem] whitespace-normal leading-tight xl:max-w-none">{t("Budget al giorno")}</span>, chiave: "budget", destra: true, valore: (c) => c.budgetGiornoCent, cella: (c) => c.budgetGiornoCent > 0 ? euroCent(c.budgetGiornoCent) : trattino(t("Non impostato")) },
    { titolo: t("Speso"), chiave: "speso", destra: true, valore: (c) => perCampagna.get(c.id)?.spesaCent ?? null, cella: cellaSpesa },
    { titolo: t("Contatti"), chiave: "contatti", destra: true, valore: (c) => perCampagna.get(c.id)?.contatti ?? null, cella: cellaContatti },
    { titolo: t("Costo per contatto"), chiave: "costo", destra: true, valore: (c) => perCampagna.get(c.id)?.costoCent ?? null, cella: cellaCosto },
    { titolo: t("Azioni"), chiave: "azioni", senzaEtichetta: true, fissa: true, inFondo: true, cella: azioni },
  ];

  const vuoto = campagne.length > 0
    ? <div className="flex flex-wrap items-center gap-2 px-3 py-4 text-sm text-muted-foreground">{t("Nessuna campagna con questi filtri.")}
      <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => { setCerca(""); setStato("tutte"); setDove("ovunque"); }}>{t("Togli i filtri")}</Button></div>
    : null;

  const filtri = <>
        <div className={RICERCA_ELENCO}>
          <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={cerca} onChange={(e) => setCerca(e.target.value)} className="h-8 pl-8 text-xs" placeholder={t("Cerca una campagna")} aria-label={t("Cerca una campagna")} />
        </div>
        <OfficeSelect label={t("Stato")} value={stato} onValueChange={setStato} className="h-8 text-xs max-sm:w-32 max-sm:shrink-0 sm:w-44"
          options={[{ value: "tutte", label: t("Tutte") }, ...(Object.keys(STATI_CAMPAGNA) as StatoCampagna[]).filter((s) => s === stato || campagne.some((c) => c.stato === s)).map((s) => ({ value: s, label: t(STATI_CAMPAGNA[s].nome) }))]} />
        {campagne.some((c) => c.piattaforma === "google") && !telefono && <OfficeSelect label={t("Dove")} value={dove} onValueChange={setDove} className="h-8 text-xs sm:w-44"
          options={[{ value: "ovunque", label: t("Ovunque") }, { value: "meta", label: t(DOVE.meta) }, { value: "google", label: t(DOVE.google) }]} />}
    {contattiNonAbbinati > 0 && 
        <AvvisoInRiga testo={contattiNonAbbinati === 1 ? t("1 contatto senza campagna") : t("{n} contatti senza campagna", { n: contattiNonAbbinati })}>
          <p>{t("Arrivano dalla pubblicità ma non dicono da quale campagna, quindi non sono contati qui sopra né sotto. Succede con le campagne create direttamente su Facebook o Google.")}</p>
        </AvvisoInRiga>}
  </>;

  const esegui = async () => {
    if (!richiesta) return;
    setLavoro(true);
    try {
      const fatto = richiesta.azione === "approva" ? await onDecidi(richiesta.id, true) : await onStato(richiesta.id, richiesta.azione as "avvia" | "pausa");
      if (fatto) setRichiesta(null);
    } finally { setLavoro(false); }
  };

  if (elencoNonLetto && !campagne.length) return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-4 text-sm">
      <p className="min-w-0 flex-1"><span className="font-semibold">{t("Le campagne non si sono caricate.")}</span> <span className="text-muted-foreground">{t("Non vuol dire che non ce ne siano: riprova tra poco.")}</span></p>
      <Button size="sm" variant="outline" className="h-8" onClick={onRiprovaElenco}>{t("Riprova")}</Button>
    </div>
  );
  if (!campagne.length && !elencoInAttesa && !numeri.clienteGoogle && !numeri.erroreGoogle && !inAttesa) return (
    <div className="space-y-3">
      <DaFareAdesso cose={cose} />
      <section className="rounded-xl border bg-card px-5 py-8 sm:px-8">
        <h2 className="text-lg font-semibold">{t("Fatti trovare da chi cerca un'impresa nella tua zona")}</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{t("Rispondi a poche domande: lavoro, zona e quanto vuoi spendere al giorno. La campagna resta ferma finché non la avvii tu, e prima vedi la spesa massima.")}</p>
        <Button className="mt-4" onClick={onCrea}>{t("Crea la prima campagna")}</Button>
      </section>
    </div>
  );

  return (
    <div className="space-y-3">
      <FasciaNumeri label={t("Numeri della pubblicità")} destra={<SceltaPeriodo />}>
        <DatiSpesa n={totale} inAttesa={inAttesa || elencoInAttesa} motivoSpesa={motivoSpesa} motivoContatti={motivoContatti} />
        {limiteMeseCent > 0 && <Dato nome={t("Limite di questo mese")} inAttesa={inAttesa}
          valore={spesaDelMeseCent === null ? "—" : `${Math.round((spesaDelMeseCent / limiteMeseCent) * 100)}%`}
          tono={spesaDelMeseCent === null ? undefined : spesaDelMeseCent >= limiteMeseCent ? "urgente" : spesaDelMeseCent >= limiteMeseCent * 0.8 ? "fare" : undefined}
          extra={spesaDelMeseCent === null ? undefined : t("{speso} su {limite}", { speso: euroCent(spesaDelMeseCent, false), limite: euroCent(limiteMeseCent, false) })}
          info={spesaDelMeseCent === null ? motivoSpesa : undefined} to="?tab=impostazioni" />}
      </FasciaNumeri>
      {numeri.googleSenzaCampagna > 0 && (
        <p className="text-sm text-muted-foreground">{t("Google Ads")} · {t("Contatti arrivati")} · {numeri.googleSenzaCampagna === 1
          ? t("1 contatto senza campagna") : t("{n} contatti senza campagna", { n: numeri.googleSenzaCampagna })}</p>
      )}
      {numeri.clienteGoogle && (
        <section aria-label={t("Google Ads")} className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border bg-card px-4 py-3 text-sm">
          <div>
            {telefono ? <span className="font-semibold">{t("Google Ads")}</span> :
              <Link className="font-semibold hover:underline" to={`/azienda/marketing/reportistica?tab=google-ads&dal=${numeri.periodo.da}&al=${numeri.periodo.a}`}>
                {t("Report Google Ads")} ↗
              </Link>}
            <p className="text-xs text-muted-foreground">{t("Conto numero {n}", { n: numeri.clienteGoogle })}</p>
          </div>
          {numeri.valutaNonEuro ? <p role="alert">{t("Valuta")} {numeri.valutaNonEuro} · {t("Dati non disponibili")} (EUR)</p>
            : numeri.riepilogoGoogle && !elencoNonLetto && !elencoInAttesa && (
              <dl className="flex flex-wrap gap-x-6 gap-y-1 tabular-nums">
                <div><dt className="text-xs text-muted-foreground">{t("Speso")}</dt><dd>{euroCent(numeri.riepilogoGoogle.spesaCent)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">{t("Contatti")}</dt><dd>{numeri.riepilogoGoogle.contatti ?? "—"}</dd></div>
                <div><dt className="text-xs text-muted-foreground">{t("Costo per contatto")}</dt><dd>{euroCent(numeri.riepilogoGoogle.costoCent)}</dd></div>
              </dl>
            )}
          {!numeri.erroreGoogle && <Button variant="outline" size="sm" className="ml-auto" onClick={numeri.riprova} disabled={numeri.aggiornamentoGoogle}>
            {numeri.aggiornamentoGoogle ? t("Aggiorno…") : t("Aggiorna")}
          </Button>}
        </section>
      )}
      {elencoNonLetto && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium text-red-700 dark:text-red-300">{motivoParziale}</span>
          <Button size="sm" variant="outline" className="h-8 text-xs" onClick={onRiprovaElenco}>{t("Riprova")}</Button>
        </div>
      )}
      {(speseNonLette || contattiNonLetti) && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium text-red-700 dark:text-red-300">{numeri.erroreGoogle && "Google Ads · "}{speseNonLette && contattiNonLetti ? t("Spesa e contatti non si sono caricati.") : speseNonLette ? t("La spesa non si è caricata.") : t("I contatti non si sono caricati.")}</span>
          <Button size="sm" variant="outline" className="h-8 text-xs" onClick={numeri.riprova}>{t("Riprova")}</Button>
        </div>
      )}
      <DaFareAdesso cose={cose} />
      {telefono && <BarraElenco label={t("Filtri delle campagne")}>{filtri}</BarraElenco>}
      {elencoInAttesa && !campagne.length
        ? <div role="status" className="h-40 animate-pulse rounded-xl border bg-muted/40"><span className="sr-only">{t("Carico le campagne…")}</span></div>
        : telefono
          ? filtrate.length ? <ElencoTelefono etichetta={t("Campagne")}>
            {filtrate.map((c) => { const n = perCampagna.get(c.id), s = STATI_CAMPAGNA[c.stato]; return (
              <RigaElenco key={c.id} titolo={c.nome} valore={cellaSpesa(c)} onApri={() => onApri(c.id)} azioni={azioni(c)} stato={<StatoRiga tono={s.telefono}>{t(s.nome)}</StatoRiga>}
                nota={n?.contatti == null ? t(DOVE[c.piattaforma]) : note(n.contatti === 1 ? t("1 contatto") : t("{n} contatti", { n: n.contatti }), n.costoCent !== null && t("{v} l'uno", { v: euroCent(n.costoCent) }))} />
            ); })}
          </ElencoTelefono> : vuoto
          : <section aria-label={t("Campagne")} className="rounded-xl border bg-card p-3">
            <TabellaCommessa nome="pubblicita" barra={filtri} etichetta={t("Campagne")} colonne={colonne} righe={filtrate} chiave={(c) => c.id} onRiga={(c) => onApri(c.id)} vuoto={vuoto} />
          </section>}

      <ConfermaSpesa richiesta={richiesta} limiteMeseCent={limiteMeseCent} inAttesa={lavoro} onConferma={() => void esegui()} onChiudi={() => setRichiesta(null)} />
      <AlertDialog open={!!daRimandare} onOpenChange={(si) => !si && !lavoro && setDaRimandare(null)}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader><AlertDialogTitle>{t("Rimandare indietro «{nome}»?", { nome: daRimandare?.nome ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>{t("Torna in bozza. Scrivi cosa va cambiato: lo legge chi l'ha preparata.")}</AlertDialogDescription></AlertDialogHeader>
          <Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} aria-label={t("Cosa va cambiato")} placeholder={t("Per esempio: budget troppo alto")} />
          <AlertDialogFooter><AlertDialogCancel disabled={lavoro}>{t("Annulla")}</AlertDialogCancel>
            <Button disabled={lavoro} onClick={async () => { setLavoro(true); try { if (await onDecidi(daRimandare!.id, false, motivo.trim() || undefined)) setDaRimandare(null); } finally { setLavoro(false); } }}>{t("Rimanda in bozza")}</Button></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={!!daEliminare} onOpenChange={(si) => !si && setDaEliminare(null)}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader><AlertDialogTitle>{t("Togliere «{nome}» dall'elenco?", { nome: daEliminare?.nome ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>{daEliminare?.codice ? t("Sparisce da qui ma resta su {dove}, ferma. I contatti già arrivati non si toccano.", { dove: daEliminare.piattaforma === "google" ? "Google Ads" : "Facebook" }) : t("La bozza non si può recuperare.")}</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (daEliminare) void onElimina(daEliminare.id); setDaEliminare(null); }}>{t("Togli")}</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
