/** Chiusura del mese passo per passo: che cosa manca, a chi, e come si sistema. In fondo si chiude e si scarica per il consulente. */
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, ChevronDown, Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { AssegnaOrario } from "@/components/hr/AssegnaOrario";
import { DatiConsulente } from "@/components/hr/DatiConsulente";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { ApprovaPerSettimana } from "@/components/orders/ApprovaPerSettimana";
import { OreDiverseMese } from "@/components/personale/OreDiverseMese";
import { HrMonthClosure } from "@/components/personale/HrMonthClosure";
import { useChiusuraMese, type CorrezioneMese } from "@/hooks/useChiusuraMese";
import { useHrMonthClosure } from "@/hooks/useHrMonthClosure";
import { useAllHrProfili } from "@/hooks/useOrganigramma";
import { passiChiusura, vociDaCantiere, type GruppoOstacoli, type StatoPasso, type TipoOstacolo } from "@/lib/personale/chiusuraMese";
import { cn } from "@/lib/utils";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const TITOLO: Record<TipoOstacolo, string> = {
  calendario: "Senza data di assunzione o giorni di lavoro", profilo_ambiguo: "Persone con due schede",
  richiesta: "Richieste senza risposta",
  timbratura_orfana: "Timbrature con le ore ancora da calcolare", giornata_hr: "Giorni da controllare",
  rapportino_attesa: "Rapportini da approvare", rapportino_senza_persona: "Rapportini con ore senza nome",
  rapportino_da_consolidare: "Ore approvate da riportare nelle presenze", assenza_rapportino: "Ore di cantiere in un giorno di assenza",
  giornata_mancante: "Chi non ha né presenza né assenza",
};
const PRIME = 8;
const q = encodeURIComponent;
type Riga = GruppoOstacoli["righe"][number];
const idPersone = (righe: Riga[]) => righe.map((r) => r.profilo_id).filter((id): id is string => !!id);

function percorso(tipo: TipoOstacolo, mese: string, r: Riga): string {
  if (tipo === "calendario" || tipo === "profilo_ambiguo") return `/azienda/personale?tab=profili${r.profilo_id ? `&hr_profilo=${q(r.profilo_id)}` : ""}`;
  if (tipo === "richiesta") return `/azienda/personale?tab=richieste${r.n === 1 && r.record_id ? `&hr_richiesta=${q(r.record_id)}` : ""}`;
  if (tipo === "rapportino_attesa" || tipo === "rapportino_senza_persona")
    return `/azienda/ordini?tab=rapportini&rap_periodo=mese&rap_mese=${mese}${r.n === 1 && r.record_id ? `&rap_id=${q(r.record_id)}` : ""}`;
  return `/azienda/personale?tab=presenze&vista_presenze=hr&periodo_presenze=giorno&mese=${mese}&presenze_giorno=${r.dal ?? `${mese}-01`}`;
}

export function ChiudiMeseDialog({ mese, onClose, onScarica }: { mese: string; onClose: () => void; onScarica: () => void }) {
  const t = useT();
  const nomeMese = new Date(`${mese}-15T12:00:00`).toLocaleDateString(intlCampo(), { month: "long", year: "numeric" });
  const stato = useHrMonthClosure(mese);
  const profiliQ = useAllHrProfili();
  const { controllo, inBlocco, cantiere, sistema } = useChiusuraMese(mese);
  const [aperto, setAperto] = useState<string | null>(null);
  const [salvaOre, setSalvaOre] = useState(false);
  const fermo = sistema.isPending || salvaOre;
  const chiuso = stato.query.data?.stato === "chiuso";
  const dati = controllo.data;
  const esito = useMemo(() => (dati ? passiChiusura(dati) : null), [dati]);
  const nomi = useMemo(() => new Map((profiliQ.data ?? []).map((p) => [p.id, `${p.nome} ${p.cognome}`.trim()])), [profiliQ.data]);
  // Di serie si apre il primo passo con qualcosa da fare.
  // Sistemato quello, si apre il successivo da solo.
  const daFare = esito?.passi.filter((p) => p.totale > 0) ?? [];
  const corrente = aperto === "" ? null : (daFare.find((p) => p.chiave === aperto) ?? daFare[0])?.chiave ?? null;
  const fatti = (esito?.passi.length ?? 0) - daFare.length;

  return (
    <Dialog open onOpenChange={(v) => { if (!v && !fermo) onClose(); }}>
      <DialogContent className="flex max-h-[92dvh] flex-col gap-3 overflow-hidden max-sm:h-[100dvh] max-sm:max-h-none sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("Chiudi {mese}", { mese: nomeMese })}</DialogTitle>
          <DialogDescription>{chiuso ? t("Il mese è chiuso: ore e assenze non cambiano più, salvo riapertura.") : t("Un passo alla volta. Quando non manca più niente, il mese si blocca e scarichi il file per il consulente.")}</DialogDescription>
        </DialogHeader>
        <div className="-mx-1 min-h-0 flex-1 space-y-3 overflow-y-auto px-1">
          {chiuso ? null : controllo.isError || profiliQ.isError ? <HrQueryError label={t("Controllo del mese non disponibile")} onRetry={() => Promise.all([controllo.refetch(), profiliQ.refetch()])} />
            : !esito || !dati || profiliQ.isLoading ? <div role="status" aria-label={t("Caricamento...")} className="space-y-2">{[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
            : <>
              <p className="flex items-center gap-2 text-sm font-medium" role="status">
                {dati.totale === 0 ? t("Tutto a posto.") : esito.completo ? t("{fatti} passi su {tutti} a posto", { fatti, tutti: esito.passi.length }) : t("{n} cose da sistemare", { n: dati.totale })}
                {controllo.isFetching && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden="true" />}
              </p>
              {!esito.completo && <p className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-950">{t("Qui sotto ci sono le prime {n}. Sistemandole compaiono le altre.", { n: dati.ostacoli.length })}</p>}
              <ol className="divide-y rounded-lg border">
                {esito.passi.map((p, i) => <Passo key={p.chiave} numero={i + 1} passo={p} completo={esito.completo} aperto={corrente === p.chiave} onApri={() => setAperto(corrente === p.chiave ? "" : p.chiave)}>
                  {p.gruppi.map((g) => <Gruppo key={g.tipo} gruppo={g} mese={mese} nomi={nomi} inBlocco={inBlocco} attende={sistema.isPending || controllo.isFetching}
                    vociCantiere={g.tipo === "rapportino_da_consolidare" && cantiere.data ? vociDaCantiere(cantiere.data.lines, profiliQ.data ?? [], new Set(idPersone(g.righe))) : undefined}
                    cantiereInErrore={g.tipo === "rapportino_da_consolidare" && (!cantiere.allowed || !!cantiere.error)}
                    onSistema={(c, fatto) => sistema.mutate(c, { onSuccess: fatto })} />)}
                </Passo>)}
              </ol>
              <OreDiverseMese mese={mese} onPendingChange={setSalvaOre} />
              {dati.totale === 0 && !dati.giornate && <p className="text-sm text-muted-foreground">{t("In questo mese non c'è nessuna giornata registrata: non c'è niente da chiudere.")}</p>}
            </>}
          <HrMonthClosure month={mese} controller={stato} ready={!!dati?.pronto && !controllo.isFetching && !controllo.isError} motivoProposto={t("Controllo di {mese} completato", { mese: nomeMese })} />
        </div>
        <div className="flex justify-end gap-2 border-t pt-3">
          <Button variant="ghost" onClick={onClose} disabled={fermo}>{t("Chiudi finestra")}</Button>
          <Button variant={chiuso ? "default" : "outline"} className="gap-2" onClick={onScarica}><Download className="h-4 w-4" aria-hidden="true" />{t("Scarica per il consulente")}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Passo({ numero, passo, completo, aperto, onApri, children }: { numero: number; passo: StatoPasso; completo: boolean; aperto: boolean; onApri: () => void; children: React.ReactNode }) {
  const t = useT();
  const fatto = passo.totale === 0;
  return (
    <li>
      <button type="button" className="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left disabled:cursor-default" disabled={fatto} aria-expanded={fatto ? undefined : aperto} onClick={onApri}>
        {fatto && completo ? <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-600" aria-hidden="true" />
          : <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold" aria-hidden="true">{numero}</span>}
        <span className="min-w-0 flex-1 text-sm font-medium">{t(passo.titolo)}</span>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{!fatto ? t("{n} da sistemare", { n: passo.totale }) : completo ? t("A posto") : t("Ancora da vedere")}</span>
        {!fatto && <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", aperto && "rotate-180")} aria-hidden="true" />}
      </button>
      {!fatto && aperto && <div className="space-y-4 px-3 pb-3 sm:pl-12"><p className="text-xs text-muted-foreground">{t(passo.spiega)}</p>{children}</div>}
    </li>
  );
}

function Gruppo({ gruppo, mese, nomi, inBlocco, attende, vociCantiere, cantiereInErrore, onSistema }: {
  gruppo: GruppoOstacoli; mese: string; nomi: Map<string, string>; inBlocco: boolean; attende: boolean; vociCantiere?: CorrezioneMese["voci"]; cantiereInErrore: boolean;
  onSistema: (c: CorrezioneMese, fatto: () => void) => void;
}) {
  const t = useT();
  const [scelti, setScelti] = useState<ReadonlySet<string>>(new Set());
  const [tutte, setTutte] = useState(false);
  const { tipo, righe } = gruppo;
  const ids = idPersone(righe);
  // Segnare presente qualcuno è una dichiarazione: le persone si scelgono, non partono già spuntate.
  const conScelta = inBlocco && tipo === "giornata_mancante";
  const presi = righe.filter((r) => r.profilo_id && scelti.has(r.profilo_id));
  const giorni = presi.reduce((s, r) => s + r.n, 0);
  const breve = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(intlCampo(), { day: "numeric", month: "short" });
  // La scheda incompleta non ha un giorno suo: la data del controllo confonderebbe.
  const quando = (r: Riga) => tipo === "calendario" || !r.dal || !r.al ? null : r.dal === r.al ? breve(r.dal) : t("{n} volte, dal {dal} al {al}", { n: r.n, dal: breve(r.dal), al: breve(r.al) });
  const cambia = (id: string, si: boolean) => setScelti((v) => { const n = new Set(v); if (si) n.add(id); else n.delete(id); return n; });

  return (
    <section aria-label={t(TITOLO[tipo])}>
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
        <h3 className="text-sm font-medium">{t(TITOLO[tipo])} · {gruppo.totale}</h3>
        {conScelta && ids.length > 1 && <Button size="sm" variant="ghost" onClick={() => setScelti(presi.length === ids.length ? new Set() : new Set(ids))}>{presi.length === ids.length ? t("Togli tutti") : t("Scegli tutti")}</Button>}
        {tipo === "calendario" && <div className="flex flex-wrap gap-2"><DatiConsulente /><AssegnaOrario /></div>}
        {tipo === "rapportino_attesa" && <ApprovaPerSettimana dal={`${mese}-01`} size="sm" className="h-8 px-2.5 text-xs" />}
      </div>
      <ul className="divide-y rounded-md border">
        {(tutte ? righe : righe.slice(0, PRIME)).map((r, i) => {
          const nome = r.profilo_id ? nomi.get(r.profilo_id) ?? t("Persona non trovata") : t("Senza persona collegata");
          const quandoRiga = quando(r);
          return (
            <li key={r.profilo_id ?? `x${i}`} className="flex min-h-11 items-center gap-3 px-2 py-1.5">
              {conScelta && r.profilo_id && <Checkbox aria-label={nome} checked={scelti.has(r.profilo_id)} disabled={attende} onCheckedChange={(v) => cambia(r.profilo_id!, v === true)} />}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">{nome}</p>
                {quandoRiga && <p className="text-xs text-muted-foreground">{quandoRiga}</p>}
              </div>
              <Button asChild size="sm" variant="ghost" className="h-10 shrink-0"><Link to={percorso(tipo, mese, r)} aria-label={`${t("Apri")}: ${nome}`}>{t("Apri")}</Link></Button>
            </li>
          );
        })}
      </ul>
      {righe.length > PRIME && <Button size="sm" variant="ghost" onClick={() => setTutte((v) => !v)}>{tutte ? t("Mostra meno") : t("Mostra tutte ({n})", { n: righe.length })}</Button>}
      {conScelta && <div className="space-y-1 pt-2">
        <Button disabled={attende || !presi.length} onClick={() => onSistema({ tipo: "giornata_mancante", voci: presi.map((r) => ({ profilo: r.profilo_id! })) }, () => setScelti(new Set()))}>
          {presi.length ? t("Segna presenti secondo l'orario · {n} giorni", { n: giorni }) : t("Segna presenti secondo l'orario")}
        </Button>
        <p className="text-xs text-muted-foreground">{t("Solo i giorni vuoti di chi scegli. Festività e assenze già approvate restano fuori. Chi era assente si registra con «Apri».")}</p>
      </div>}
      {inBlocco && tipo === "timbratura_orfana" && ids.length > 0 && <Button className="mt-2" disabled={attende} onClick={() => onSistema({ tipo, voci: ids.map((profilo) => ({ profilo })) }, () => undefined)}>{t("Calcola le ore dalle timbrature")}</Button>}
      {inBlocco && tipo === "rapportino_da_consolidare" && (cantiereInErrore ? <p role="alert" className="pt-2 text-xs text-destructive">{t("Le ore di cantiere non si leggono: riportale da «Apri».")}</p>
        : <div className="space-y-1 pt-2">
          <Button disabled={attende || !vociCantiere?.length} onClick={() => onSistema({ tipo, voci: vociCantiere! }, () => undefined)}>{t("Riporta le ore nelle presenze")}</Button>
          <p className="text-xs text-muted-foreground">{t("I giorni con rapportini ancora da approvare restano fuori.")}</p>
        </div>)}
    </section>
  );
}
