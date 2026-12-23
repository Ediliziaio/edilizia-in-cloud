/**
 * Una riga a persona (23/12/2026): i commerciali del Marketing e gli operatori del Call center hanno
 * la stessa tabella. Un clic sul nome filtra tutta la pagina su di lui.
 */
import { useState, type ReactNode } from "react";
import { Attesa, Vuoto } from "@/components/dashboard/PezziCruscotti";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

export interface ColonnaPersone<R> {
  id: string;
  nome: string;
  /** Cosa conta, per chi si ferma col mouse sul nome. */
  spiega: string;
  soloComputer?: boolean;
  cella: (r: R) => ReactNode;
}

export function TabellaPersone<R extends { id: string; nome: string }>({ chi, righe, colonne, attesa, vuoto, nessuno, onScegli }: {
  /** Il titolo della prima colonna: «Commerciale», «Operatore». */
  chi: string;
  righe: readonly R[];
  colonne: ReadonlyArray<ColonnaPersone<R>>;
  attesa: boolean;
  /** Cosa si legge senza righe. */
  vuoto: string;
  /** La riga che raccoglie quello che non è di nessuno: non è una persona da scegliere. */
  nessuno?: string;
  /** Assente per chi vede solo i propri numeri. */
  onScegli?: (id: string) => void;
}) {
  const t = useT();
  const telefono = useIsMobile();
  const [tutte, setTutte] = useState(false);
  const inVista = telefono ? 3 : 8;
  if (attesa) return <Attesa righe={3} />;
  if (righe.length === 0) return <Vuoto>{vuoto}</Vuoto>;

  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th scope="col" className="py-2 pr-3 font-semibold">{chi}</th>
              {colonne.map((c) => (
                <th key={c.id} scope="col" title={c.spiega} className={cn("whitespace-nowrap py-2 pl-3 text-right font-semibold", c.soloComputer && "max-sm:hidden")}>{c.nome}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {righe.slice(0, tutte ? undefined : inVista).map((r) => {
              const senzaPersona = r.id === nessuno;
              return (
                <tr key={r.id} className="hover:bg-muted/50">
                  <th scope="row" className="max-w-[14rem] py-2.5 pr-3 text-left font-semibold text-foreground max-sm:max-w-[7.5rem]">
                    {senzaPersona || !onScegli
                      ? <span className={cn("block truncate", senzaPersona && "font-normal text-muted-foreground")}>{r.nome}</span>
                      : <button type="button" title={t("Guarda solo i suoi numeri")} onClick={() => onScegli(r.id)} className="block max-w-full truncate rounded hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{r.nome}</button>}
                  </th>
                  {colonne.map((c) => <td key={c.id} className={cn("whitespace-nowrap py-2.5 pl-3 text-right tabular-nums", c.soloComputer && "max-sm:hidden")}>{c.cella(r)}</td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {righe.length > inVista && (
        <Button type="button" variant="ghost" size="sm" className="mt-1 self-center text-xs print:hidden" onClick={() => setTutte(!tutte)}>
          {tutte ? t("Mostra meno") : t("Mostra tutti ({n})", { n: righe.length })}
        </Button>
      )}
    </>
  );
}
