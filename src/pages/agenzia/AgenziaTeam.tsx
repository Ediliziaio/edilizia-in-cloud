/** /agenzia/team — chi segue quali clienti e quanto ha da fare: per distribuire il lavoro, non per fare classifiche. */
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { UsersRound } from "lucide-react";
import { AVVISO, Attesa, Errore, Fascia, GRAVE, NessunCliente, Riquadro, Testata, Vuoto } from "@/components/agenzia/comuni";
import { Elenco, type Colonna } from "@/components/agenzia/Elenco";
import { LaMiaAgenzia } from "@/components/agenzia/LaMiaAgenzia";
import { OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { useClientiAgenzia } from "@/hooks/agenzia/useAgenzia";
import { useAttivitaAgenzia, usePersoneAgenzia, useSchedeClienti } from "@/hooks/agenzia/useLavoroAgenzia";
import { useSEO } from "@/hooks/useSEO";
import { contestoDaSchede, daVerificareOggi } from "@/lib/agenzia/segnalazioni";
import { caricoTeam, type RigaTeam } from "@/lib/agenzia/team";
import { formatCount } from "@/lib/formatters";
import { intervalloPeriodo } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

const LINK = "underline-offset-2 hover:underline";
const numero = (n: number, stile?: string) => (n === 0 ? <span className="text-muted-foreground">0</span> : <span className={stile}>{formatCount(n)}</span>);

export default function AgenziaTeam() {
  useSEO({ title: "Team dell'agenzia", noindex: true });
  const mese = intervalloPeriodo("mese");
  const persone = usePersoneAgenzia(), schede = useSchedeClienti(mese.al);
  const aperte = useAttivitaAgenzia(false), fatte = useAttivitaAgenzia(true);
  const numeri = useClientiAgenzia(mese.dal, mese.al);
  const carico = useMemo(() => caricoTeam(persone.data ?? [], schede.data ?? [], [...(aperte.data ?? []), ...(fatte.data ?? [])],
    daVerificareOggi((numeri.data ?? []).filter((c) => c.livello === "completo"), contestoDaSchede(schede.data))), [persone.data, schede.data, aperte.data, fatte.data, numeri.data]);

  const errore = persone.error ?? schede.error ?? aperte.error;
  const attesa = persone.isPending || schede.isPending || aperte.isPending;
  const colonne: Colonna<RigaTeam>[] = [
    { titolo: "Persona", posto: "testa", classe: "min-w-48", ordina: (r) => r.nome, cella: (r) => <div className="min-w-0">
      <p className="font-semibold">{r.nome}{r.io && <span className="font-normal text-muted-foreground"> (tu)</span>}</p>
      <p className="break-words text-xs text-muted-foreground">{r.seguiti.length ? r.seguiti.map((s) => s.azienda).join(", ") : "Non è referente di nessun cliente"}</p></div> },
    { titolo: "Clienti seguiti", numero: true, ordina: (r) => r.seguiti.length, cella: (r) => <span>{formatCount(r.seguiti.length)}<span className="text-xs text-muted-foreground"> su {formatCount(r.accessibili)}</span></span> },
    { titolo: "Urgenze sui suoi clienti", numero: true, ordina: (r) => r.urgenze, cella: (r) => numero(r.urgenze, cn("font-semibold", GRAVE)) },
    { titolo: "Attività aperte", numero: true, ordina: (r) => r.aperte, cella: (r) => <Link to={`/agenzia/attivita?persona=${r.id}`} className={LINK}>{formatCount(r.aperte)}</Link> },
    { titolo: "In ritardo", numero: true, ordina: (r) => r.ritardo, cella: (r) => numero(r.ritardo, cn("font-semibold", GRAVE)) },
    { titolo: "Per oggi", numero: true, ordina: (r) => r.oggi, cella: (r) => numero(r.oggi, cn("font-medium", AVVISO)) },
    { titolo: "Fatte in 7 giorni", numero: true, ordina: (r) => r.fatte7, cella: (r) => numero(r.fatte7) },
  ];
  const tot = carico.righe.reduce((t, r) => ({ aperte: t.aperte + r.aperte, ritardo: t.ritardo + r.ritardo }), { aperte: carico.nonAssegnate.aperte, ritardo: carico.nonAssegnate.ritardo });

  return (
    <div className="space-y-3 lg:space-y-4">
      <Testata titolo="Team" />
      {errore ? <Errore errore={errore} riprova={() => { void persone.refetch(); void schede.refetch(); void aperte.refetch(); }} />
        : attesa ? <Attesa>Caricamento del team…</Attesa>
        : (schede.data ?? []).length === 0 ? <NessunCliente /> : <>
          <Fascia label="Il lavoro dell'agenzia" title={`${formatCount(carico.righe.length)} ${carico.righe.length === 1 ? "persona" : "persone"}`} icon={UsersRound}>
            <OperationalSummaryMetric label="Attività aperte" value={formatCount(tot.aperte)} />
            <OperationalSummaryMetric label="In ritardo" value={formatCount(tot.ritardo)} tone={tot.ritardo > 0 ? "amber" : undefined} />
            <OperationalSummaryMetric label="Clienti senza referente" value={formatCount(carico.senzaReferente.length)} tone={carico.senzaReferente.length > 0 ? "amber" : undefined} />
            <OperationalSummaryMetric label="Attività di nessuno" value={formatCount(carico.nonAssegnate.aperte)} hint={carico.nonAssegnate.ritardo ? `${formatCount(carico.nonAssegnate.ritardo)} in ritardo` : undefined} />
          </Fascia>
          <Riquadro titolo="Chi fa cosa" conto={String(carico.righe.length)} nota="Le urgenze sono le segnalazioni urgenti del mese sui clienti di cui la persona è referente. Le attività aperte contano per chi le ha assegnate; le fatte per chi le ha chiuse.">
            {carico.righe.length === 0 ? <Vuoto>Nessuna persona nell'agenzia.</Vuoto> : <Elenco etichetta="Carico del team" righe={carico.righe} colonne={colonne} chiave={(r) => r.id} />}
          </Riquadro>
          <div className="grid gap-3 lg:grid-cols-2 lg:gap-4">
            <Riquadro titolo="Clienti senza referente" conto={String(carico.senzaReferente.length)} destra={carico.senzaReferente.length > 0 && <Link to="/agenzia/obiettivi" className={cn("text-xs font-medium text-primary", LINK)}>Assegna in Obiettivi</Link>}>
              {carico.senzaReferente.length === 0 ? <Vuoto>Ogni cliente ha chi lo segue.</Vuoto>
                : <ul className="divide-y">{carico.senzaReferente.map((c) => <li key={c.company_id} className="flex items-center justify-between gap-2 px-3 py-2 text-[13px] sm:px-4">
                  <span className="min-w-0 break-words">{c.azienda}</span>{c.urgenze > 0 && <span className={cn("shrink-0 text-xs font-medium", GRAVE)}>{c.urgenze === 1 ? "1 urgenza" : `${c.urgenze} urgenze`}</span>}</li>)}</ul>}
            </Riquadro>
            <Riquadro titolo="Attività di nessuno" conto={String(carico.nonAssegnate.aperte)} destra={carico.nonAssegnate.aperte > 0 && <Link to="/agenzia/attivita?persona=nessuno" className={cn("text-xs font-medium text-primary", LINK)}>Assegnale</Link>}>
              {carico.nonAssegnate.aperte === 0 ? <Vuoto>Ogni attività aperta ha qualcuno.</Vuoto>
                : <p className="p-3 text-[13px] sm:px-4">{carico.nonAssegnate.aperte === 1 ? "1 aperta" : `${formatCount(carico.nonAssegnate.aperte)} aperte`}{carico.nonAssegnate.ritardo ? <>, <span className={cn("font-medium", GRAVE)}>{formatCount(carico.nonAssegnate.ritardo)} in ritardo</span></> : ""}{carico.nonAssegnate.oggi ? `, ${formatCount(carico.nonAssegnate.oggi)} per oggi` : ""}. Un'attività senza persona di solito non la fa nessuno.</p>}
            </Riquadro>
          </div>
          {numeri.error && <p className="text-xs text-muted-foreground">Le urgenze non si sono caricate: le altre colonne sono complete.</p>}
        </>}
      <LaMiaAgenzia />
    </div>
  );
}
