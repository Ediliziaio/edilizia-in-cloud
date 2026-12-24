/**
 * Selettore della campagna cold, condiviso da Pipeline e Statistiche: una
 * tendina con, per ognuna, stato, brand, quanto è avanti e chi ha risposto. La
 * scelta resta la stessa passando da una scheda all'altra e alla riapertura.
 */
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { cn } from "@/lib/utils";
import type { CampagnaRiepilogo } from "./useCampagneOutreach";
import { numero, percentuale, rimbalziAlti, STATO_CAMPAGNA } from "./campagneFasi";

export function StatoCampagna({ stato }: { stato: string }) {
  const s = STATO_CAMPAGNA[stato] ?? STATO_CAMPAGNA.draft;
  return <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><span className={cn("h-2 w-2 shrink-0 rounded-full", s.punto)} aria-hidden="true" />{s.etichetta}</span>;
}

/** «390 di 4.737 contattati · 13 risposte (3,3%)». */
function avanzamento(c: Pick<CampagnaRiepilogo, "iscritti" | "contattati" | "risposte">): string {
  return `${numero(c.contattati)} di ${numero(c.iscritti)} contattati · ${numero(c.risposte)} ${c.risposte === 1 ? "risposta" : "risposte"}${c.contattati > 0 ? ` (${percentuale(c.risposte, c.contattati)})` : ""}`;
}

export function CampagnaSelettore({ campagne, scelta, onCambia, conTutte = false }: {
  campagne: CampagnaRiepilogo[];
  scelta: string | null;
  onCambia: (id: string | null) => void;
  conTutte?: boolean;
}) {
  const somma = (k: "iscritti" | "contattati" | "risposte") => campagne.reduce((s, c) => s + c[k], 0);
  const totale = { iscritti: somma("iscritti"), contattati: somma("contattati"), risposte: somma("risposte") };
  const attuale = campagne.find((c) => c.sequence_id === scelta);
  // I rimbalzi alti si dicono per tutte le campagne, non solo per quella aperta.
  const allerta = campagne.filter((c) => rimbalziAlti(c.rimbalzati, c.messaggi_inviati));

  return (
    <BarraElenco label="Campagna" classeFiltri="max-sm:flex-wrap" sotto={allerta.length > 0 && (
      <p className="text-xs font-medium text-orange-700 dark:text-orange-300" title="Rimbalzi oltre il 3% degli invii: rischio spam">
        Rimbalzi alti: {allerta.map((c) => `${c.nome} (${percentuale(c.rimbalzati, c.messaggi_inviati)})`).join(" · ")}
      </p>
    )}>
      <Select value={scelta ?? undefined} onValueChange={(v) => onCambia(v === "tutte" ? null : v)}>
        <SelectTrigger aria-label="Campagna" className="h-8 w-full text-[13px] md:w-96"><SelectValue>{attuale?.nome ?? "Tutte le campagne"}</SelectValue></SelectTrigger>
        <SelectContent className="max-w-[calc(100vw-2rem)]">
          {conTutte && <Voce id="tutte" nome="Tutte le campagne" sotto={avanzamento(totale)} />}
          {campagne.map((c) => (
            <Voce key={c.sequence_id} id={c.sequence_id} nome={c.nome}
              sotto={[(STATO_CAMPAGNA[c.stato] ?? STATO_CAMPAGNA.draft).etichetta, c.brand, avanzamento(c)].filter(Boolean).join(" · ")} />
          ))}
        </SelectContent>
      </Select>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
        {attuale && <StatoCampagna stato={attuale.stato} />}
        {attuale?.brand && <span>{attuale.brand}</span>}
        <span className="tabular-nums">{avanzamento(attuale ?? totale)}</span>
      </span>
    </BarraElenco>
  );
}

function Voce({ id, nome, sotto }: { id: string; nome: string; sotto: string }) {
  return (
    <SelectItem value={id} textValue={nome}>
      <span className="block text-[13px] font-medium">{nome}</span>
      <span className="block text-xs text-muted-foreground">{sotto}</span>
    </SelectItem>
  );
}
