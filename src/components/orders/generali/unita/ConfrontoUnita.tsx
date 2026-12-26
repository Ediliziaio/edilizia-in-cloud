import { euroPreciso as euro } from "./aspetto";
import { type ContiUnita } from "@/lib/orders/generali/unitaConti";
import { percentuale, type RigaEconomica } from "@/lib/orders/generali/confrontoUnita";

export function ConfrontoUnita({ riga, conti, origine }: { riga: RigaEconomica; conti: ContiUnita; origine: string }) {
  const { u, c, prezzo, registrato, stimato, margine } = riga;
  if (!c || c.margine == null || prezzo == null) return null;
  return (
    <div className="grid gap-3 px-4 py-3 text-left text-xs leading-relaxed md:grid-cols-3">
      <div>
        <strong>{u.sigla} · {u.rogito != null ? "Rogito" : u.trattato != null ? "Trattativa" : "Listino"} netto {euro(prezzo)}</strong>
        <p>Diretti {euro(c.costoDiretto)} · Ereditati {euro(c.costoEreditato)} · Provvigioni {euro(c.provvigione)}</p>
        <p>Quota comune {euro(c.quotaComuni)} ({percentuale(c.peso, conti.pesoTotale)} di {euro(conti.costiComuni)})</p>
        {!!c.varianti && <p>Lavori extra inclusi nel prezzo {euro(c.varianti)}</p>}
      </div>
      <div>
        <strong>Oggi · {percentuale(c.margine, prezzo)}</strong>
        <p>{euro(prezzo)} − {euro(registrato)} = <b>{euro(c.margine)}</b></p>
        <p>Solo costi attribuiti finora. Percentuale sul prezzo netto.</p>
      </div>
      <div>
        <strong>Stima finale · {percentuale(margine, prezzo)} {origine}</strong>
        {stimato == null ? <p>Stima non disponibile.</p> : <>
          <p>{euro(prezzo)} − {euro(stimato)} = <b>{euro(margine)}</b></p>
          <p>Costi attribuiti {euro(registrato)} + residuo assegnato {euro(registrato == null ? null : stimato - registrato)}. I costi specifici restano sull’unità.</p>
        </>}
      </div>
    </div>
  );
}
