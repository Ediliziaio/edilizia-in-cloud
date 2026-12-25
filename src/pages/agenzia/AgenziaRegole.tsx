/** /agenzia/regole — le regole e le soglie di segnalazioni, obiettivi e confronti, per esteso. Sola lettura: sono le stesse per tutti i clienti. */
import { Testata, Riquadro } from "@/components/agenzia/comuni";
import { useSEO } from "@/hooks/useSEO";
import { GRUPPI_REGOLE, REGOLE } from "@/lib/agenzia/regole";

export default function AgenziaRegole() {
  useSEO({ title: "Regole e soglie", noindex: true });
  return (
    <div className="space-y-3 lg:space-y-4">
      <Testata titolo="Regole e soglie" />
      <p className="text-xs text-muted-foreground">Ogni segnalazione nasce da una regola scritta qui, con la soglia che usa: nessuna AI, gli stessi conti per tutti i clienti. Per cambiare una soglia oggi serve una modifica al programma: soglie diverse per ogni agenzia richiedono una tabella nuova nel database.</p>
      {GRUPPI_REGOLE.map((g) => {
        const regole = REGOLE.filter((r) => r.gruppo === g);
        return (
          <Riquadro key={g} titolo={g} conto={String(regole.length)}>
            <ul className="divide-y">{regole.map((r) => (
              <li key={r.id} id={`regola-${r.id}`} className="grid gap-x-6 gap-y-1.5 p-3 text-[13px] sm:px-4 lg:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_minmax(0,1fr)]">
                <div className="min-w-0">
                  <h3 className="font-semibold">{r.nome}</h3>
                  {(r.chi || r.urgente) && <p className="mt-0.5 text-xs text-muted-foreground">{[r.chi && `Chi: ${r.chi}`, r.urgente && `Urgente: ${r.urgente.charAt(0).toLowerCase()}${r.urgente.slice(1)}`].filter(Boolean).join(" · ")}</p>}
                </div>
                <p className="min-w-0"><span className="block text-xs text-muted-foreground">Quando scatta</span>{r.quando}</p>
                <p className="min-w-0"><span className="block text-xs text-muted-foreground">Perché così</span>{r.perche}{r.attivita && <span className="mt-1 block text-xs text-muted-foreground">Attività che nasce: «{r.attivita}»</span>}</p>
              </li>
            ))}</ul>
          </Riquadro>
        );
      })}
    </div>
  );
}
