/**
 * I risultati di una campagna sola (25/12/2026): i numeri col confronto sui giorni prima, cosa sono diventati i contatti,
 * l'andamento settimana per settimana e l'elenco delle persone. Prima erano due schede con conti diversi fra loro.
 */
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { format, parseISO } from "date-fns";
import { Button } from "@/components/ui/button";
import { SceltaPeriodo } from "@/components/dashboard/SceltaPeriodo";
import { TabellaCommessa, type ColonnaTabella } from "@/components/orders/TabellaCommessa";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { useEsitoContatti } from "@/hooks/useEsitoContatti";
import type { useNumeriInserzioni } from "@/hooks/useNumeriInserzioni";
import { calcolaNumeri, contattiDellaCampagna, giudicaCosto, settimane, spendeSenzaContatti, type CampagnaDaContare, type ContattoInserzione, type NumeriCampagna, type Periodo } from "@/lib/ads/numeriInserzioni";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { DatiSpesa } from "./CampagneHome";
import { euroCent } from "./euroCent";

type Numeri = ReturnType<typeof useNumeriInserzioni>;
const giorno = (g: string) => new Intl.DateTimeFormat(intlCampo(), { day: "numeric", month: "short" }).format(parseISO(g));

export function useContattiCampagna(numeri: Numeri, campagne: readonly CampagnaDaContare[], id: string): ContattoInserzione[] | null {
  return useMemo(() => numeri.contattiLetti ? contattiDellaCampagna(id, numeri.contattiLetti, campagne, numeri.periodo) : null, [numeri.contattiLetti, numeri.periodo, campagne, id]);
}

function Trattino({ perche }: { perche: string }) {
  return <span className="text-muted-foreground" title={perche}>—<span className="sr-only"> {perche}</span></span>;
}

export function RisultatiCampagna({ companyId, numeri, campagne, campagna, budgetGiornoCent, contatti, onAggiorna, aggiornamento }: {
  companyId?: string;
  numeri: Numeri;
  campagne: readonly CampagnaDaContare[];
  campagna: CampagnaDaContare;
  budgetGiornoCent: number;
  contatti: ContattoInserzione[] | null;
  /** Chiede a Facebook i numeri più recenti. */
  onAggiorna?: () => void;
  aggiornamento?: boolean;
}) {
  const t = useT();
  const n = numeri.perCampagna.get(campagna.id);
  const ids = useMemo(() => (contatti ?? []).map((c) => c.id), [contatti]);
  const esito = useEsitoContatti(companyId, ids);
  const righe = useMemo(() => settimane(numeri.periodo).slice(0, 12).map((p) => ({
    ...p, ...calcolaNumeri({ campagne, spese: numeri.spese, contatti: numeri.contattiLetti, periodo: p }).perCampagna.get(campagna.id)!,
  })), [numeri.periodo, numeri.spese, numeri.contattiLetti, campagne, campagna.id]);
  if (!n) return null;

  const nonPartita = !campagna.pubblicata;
  const motivoSpesa = numeri.speseNonLette ? t("La spesa non si è caricata: riprova.") : nonPartita ? t("La campagna non è ancora partita.") : t("La piattaforma non ha ancora mandato la spesa di questi giorni");
  const motivoContatti = numeri.contattiNonLetti ? t("I contatti non si sono caricati: riprova.") : t("La campagna non è ancora partita.");
  const giudizio = giudicaCosto(n, campagna.obiettivoCostoCent);
  const consiglio = spendeSenzaContatti(n, campagna.obiettivoCostoCent)
    ? t("Ha speso {speso} e non è arrivato nessuno. Prova tu il modulo, poi cambia la foto o il testo. Se non cambia in pochi giorni, mettila in pausa.", { speso: euroCent(n.spesaCent) })
    : giudizio === "alto" ? t("Un contatto costa più dei {obiettivo} previsti. Guarda quanti diventano appuntamenti prima di toccare il budget.", { obiettivo: euroCent(campagna.obiettivoCostoCent) })
      : giudizio === "pochi" ? t("I contatti sono ancora pochi per dire se va bene o male: lasciala lavorare.")
        : giudizio === "in_linea" ? t("Il costo per contatto è in linea con i {obiettivo} previsti.", { obiettivo: euroCent(campagna.obiettivoCostoCent) }) : null;
  const e = contatti?.length === 0 ? { conAppuntamento: new Set(), presi: new Set(), valoreCent: 0 } : esito.data ?? null;
  const motivoEsito = esito.isError ? t("Agenda e trattative non si sono caricate.") : motivoContatti;

  const colonne: ColonnaTabella<Periodo & NumeriCampagna>[] = [
    { titolo: t("Giorni"), principale: true, cella: (r) => <span className="whitespace-nowrap">{r.da === r.a ? giorno(r.da) : `${giorno(r.da)} – ${giorno(r.a)}`}</span> },
    { titolo: t("Speso"), destra: true, cella: (r) => r.spesaCent === null ? <Trattino perche={motivoSpesa} /> : euroCent(r.spesaCent, false) },
    { titolo: t("Contatti"), destra: true, cella: (r) => r.contatti === null ? <Trattino perche={motivoContatti} /> : r.contatti },
    { titolo: t("Costo per contatto"), intestazione: <span className="inline-block max-w-[5rem] whitespace-normal leading-tight sm:max-w-none">{t("Costo per contatto")}</span>, destra: true, cella: (r) => r.costoCent === null ? <Trattino perche={t("Nessun contatto in questi giorni")} /> : euroCent(r.costoCent) },
  ];

  return (
    <div className="space-y-3">
      <FasciaNumeri label={t("Risultati della campagna")} destra={<SceltaPeriodo />}>
        <DatiSpesa n={n} inAttesa={numeri.inAttesa} motivoSpesa={motivoSpesa} motivoContatti={motivoContatti} obiettivoCent={campagna.obiettivoCostoCent} />
        <Dato nome={t("Budget al giorno")} valore={budgetGiornoCent > 0 ? euroCent(budgetGiornoCent) : "—"} spiega={t("al massimo {v} in 30 giorni", { v: euroCent(budgetGiornoCent * 30) })} />
      </FasciaNumeri>
      {(numeri.speseNonLette || numeri.contattiNonLetti) && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium text-red-700 dark:text-red-300">{numeri.speseNonLette ? motivoSpesa : motivoContatti}</span>
        <Button size="sm" variant="outline" className="h-8 text-xs" onClick={numeri.riprova}>{t("Riprova")}</Button>
      </div>}
      {!numeri.inAttesa && consiglio && <p className="px-1 text-sm">{consiglio}</p>}
      {nonPartita
        ? <p className="rounded-xl border bg-card px-4 py-6 text-sm text-muted-foreground">{t("Qui vedrai spesa, contatti e lavori presi appena la campagna parte.")}</p>
        : <>
          <FasciaNumeri label={t("Cosa sono diventati i contatti")} titolo={t("Cosa sono diventati")}>
            <Dato nome={t("Con appuntamento")} valore={e ? e.conAppuntamento.size : "—"} inAttesa={esito.isLoading || numeri.inAttesa} info={e ? undefined : motivoEsito} />
            <Dato nome={t("Lavori presi")} valore={e ? e.presi.size : "—"} inAttesa={esito.isLoading || numeri.inAttesa} info={e ? undefined : motivoEsito} />
            <Dato nome={t("Valore dei lavori presi")} valore={e && e.presi.size ? euroCent(e.valoreCent, false) : "—"} inAttesa={esito.isLoading || numeri.inAttesa}
              info={e ? e.presi.size ? undefined : t("Nessun lavoro preso da questi contatti, per ora.") : motivoEsito} />
          </FasciaNumeri>
          <section aria-label={t("Andamento")} className="rounded-xl border bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
              <h2 className="text-sm font-semibold">{t("Settimana per settimana")}</h2>
              {onAggiorna && <Button size="sm" variant="ghost" className="h-8 text-xs" disabled={aggiornamento} onClick={onAggiorna}>{aggiornamento ? t("Aggiorno…") : t("Aggiorna da Facebook")}</Button>}
            </div>
            <TabellaCommessa etichetta={t("Andamento")} colonne={colonne} righe={righe} chiave={(r) => r.da} />
          </section>
        </>}
    </div>
  );
}

/** Le persone arrivate da questa campagna nel periodo: il nome apre la scheda del contatto. */
export function ContattiCampagna({ contatti, inAttesa, nonLetti, nonPartita, onRiprova }: {
  contatti: ContattoInserzione[] | null; inAttesa?: boolean; nonLetti?: boolean; nonPartita?: boolean; onRiprova: () => void;
}) {
  const t = useT();
  const nome = (c: ContattoInserzione) => [c.first_name, c.last_name].filter(Boolean).join(" ").trim() || t("Senza nome");
  const colonne: ColonnaTabella<ContattoInserzione>[] = [
    { titolo: t("Nome"), chiave: "nome", principale: true, valore: nome, cella: (c) => <Link className="font-medium hover:underline" to={`/azienda/marketing/contatti/${c.id}`}>{nome(c)}</Link> },
    { titolo: t("Arrivato il"), chiave: "arrivo", valore: (c) => c.created_at, cella: (c) => <span className="whitespace-nowrap">{format(new Date(c.created_at), "dd/MM/yyyy HH:mm")}</span> },
    { titolo: t("Telefono"), chiave: "telefono", cella: (c) => c.phone ? <a className="whitespace-nowrap hover:underline" href={`tel:${c.phone}`}>{c.phone}</a> : <Trattino perche={t("Non l'ha lasciato")} /> },
    { titolo: t("Email"), chiave: "email", cella: (c) => c.email ? <a className="hover:underline" href={`mailto:${c.email}`}>{c.email}</a> : <Trattino perche={t("Non l'ha lasciata")} /> },
  ];
  return (
    <section aria-label={t("Contatti arrivati")} className="rounded-xl border bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
        <h2 className="text-sm font-semibold">{t("Chi ha lasciato i suoi dati")}</h2><SceltaPeriodo />
      </div>
      {inAttesa ? <div role="status" className="h-24 animate-pulse rounded-lg bg-muted/40"><span className="sr-only">{t("Carico i contatti…")}</span></div>
        : nonLetti || !contatti ? <div role="alert" className="flex flex-wrap items-center gap-2 py-3 text-sm">{t("I contatti non si sono caricati.")}<Button size="sm" variant="outline" className="h-8 text-xs" onClick={onRiprova}>{t("Riprova")}</Button></div>
          : contatti.length === 0 ? <p className="py-4 text-sm text-muted-foreground">{nonPartita ? t("La campagna non è ancora partita.") : t("Nessun contatto in questo periodo. Allarga le date per vedere quelli più vecchi.")}</p>
            : <TabellaCommessa nome="pubblicita_contatti" etichetta={t("Contatti arrivati")} colonne={colonne} righe={contatti} chiave={(c) => c.id} ordinamentoIniziale={{ chiave: "arrivo", crescente: false }} />}
    </section>
  );
}
