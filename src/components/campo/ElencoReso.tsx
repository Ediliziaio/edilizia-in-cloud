/**
 * Cosa torna in magazzino: lo stesso elenco nel foglio «Riporta in magazzino» e dentro il rapportino.
 *
 * Un tocco sceglie l'articolo e la quantità è già l'avanzo: uscito per il cantiere, meno rientrato, meno usato.
 * Si corregge solo se non torna tutto. Il limite vero lo ricontrolla il server all'invio.
 */
import { Check, Undo2 } from "lucide-react";
import { formatoInputQuantita, QuantitaMateriale } from "@/components/campo/QuantitaMateriale";
import { Button } from "@/components/ui/button";
import { useCampoDaRendere } from "@/hooks/campo/useCampoPrelievo";
import { useCodaCampo } from "@/hooks/campo/useCodaCampo";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatoQuantitaMagazzino, quantitaPrelievo } from "@/lib/campo/magazzino";
import { materialiDaRiportare, type MaterialeDaRiportare } from "@/lib/campo/resoInCoda";
import { cn } from "@/lib/utils";

export type ScelteReso = Record<string, string>;
const NESSUNO: ReadonlyMap<string, number> = new Map();

/** `usatiOra`: quanto se ne sta dichiarando usato nel rapportino aperto, per articolo di magazzino. */
// eslint-disable-next-line react-refresh/only-export-components
export function useElencoReso(companyId: string | null, userId: string | undefined, orderId: string | undefined, scelte: ScelteReso, attivo: boolean,
  usatiOra: (articolo: { stock_item_id: string; unita_misura: string | null }) => number = () => 0) {
  const elenco = useCampoDaRendere(companyId ?? "", orderId ?? "", attivo);
  const coda = useCodaCampo(companyId, userId, "reso");
  const inCoda = new Map<string, number>();
  for (const voce of coda) if (voce.payload.order_id === orderId && voce.status !== "failed") {
    for (const riga of voce.payload.righe) inCoda.set(riga.stock_item_id, (inCoda.get(riga.stock_item_id) ?? 0) + riga.quantita);
  }
  const materiali = materialiDaRiportare(attivo ? elenco.data ?? [] : [], inCoda.size ? inCoda : NESSUNO, usatiOra)
    .filter(m => m.rendibile > 0 || scelte[m.stock_item_id] !== undefined);
  const scelti = materiali.filter(m => scelte[m.stock_item_id] !== undefined);
  const inErrore = scelti.find(m => { const q = quantitaPrelievo(scelte[m.stock_item_id]); return !(q > 0) || q > m.rendibile; });
  return {
    elenco, materiali, scelti, inErrore,
    righe: scelti.map(m => ({ stock_item_id: m.stock_item_id, name: m.nome, unita: m.unita_misura, quantita: quantitaPrelievo(scelte[m.stock_item_id]) })),
  };
}

const quantoProposto = (m: MaterialeDaRiportare) => formatoInputQuantita.format(m.proposto > 0 ? m.proposto : Math.min(1, m.rendibile));

export function ElencoReso({ materiali, scelte, bloccato = false, onChange }: {
  materiali: MaterialeDaRiportare[];
  scelte: ScelteReso;
  bloccato?: boolean;
  onChange: (scelte: ScelteReso) => void;
}) {
  const t = useT();
  const conUnita = (m: MaterialeDaRiportare, n: number) => `${formatoQuantitaMagazzino.format(n)}${m.unita_misura ? ` ${m.unita_misura}` : ""}`;
  const daAggiungere = materiali.filter(m => scelte[m.stock_item_id] === undefined && m.proposto > 0);
  const togli = (id: string) => onChange(Object.fromEntries(Object.entries(scelte).filter(([chiave]) => chiave !== id)));
  const erroreDi = (m: MaterialeDaRiportare) => {
    const quantita = quantitaPrelievo(scelte[m.stock_item_id]);
    if (!(quantita > 0)) return t("Inserisci una quantità maggiore di zero.");
    if (quantita > m.rendibile) return t("In cantiere ne restano {quantita}.", { quantita: conUnita(m, m.rendibile) });
  };
  return (
    <div className="space-y-2">
      {materiali.length > 1 && daAggiungere.length > 0 && (
        <Button type="button" variant="outline" className="min-h-11 w-full gap-1.5 text-primary" disabled={bloccato}
          onClick={() => onChange({ ...scelte, ...Object.fromEntries(daAggiungere.map(m => [m.stock_item_id, quantoProposto(m)])) })}>
          <Undo2 aria-hidden="true" className="size-4" />{t("Riporta tutto l’avanzo")}
        </Button>
      )}
      <ul className="divide-y overflow-hidden rounded-xl border bg-background">
        {materiali.map(m => {
          const id = m.stock_item_id;
          const scelto = scelte[id] !== undefined;
          return (
            <li key={id} className={cn(scelto && "bg-primary/5")}>
              <button type="button" aria-pressed={scelto} aria-label={t("Riporta {nome}", { nome: m.nome })} aria-describedby={`avanzo-${id}`} disabled={bloccato}
                onClick={() => scelto ? togli(id) : onChange({ ...scelte, [id]: quantoProposto(m) })}
                className="flex min-h-12 w-full items-start gap-2 px-3 py-2 text-start text-sm">
                {scelto
                  ? <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
                  : <span aria-hidden="true" className="mt-0.5 size-4 shrink-0 rounded border border-border" />}
                <span className="min-w-0 flex-1">
                  <span className={cn("block break-words", scelto && "font-semibold text-primary")}>{m.nome}</span>
                  <span id={`avanzo-${id}`} className="block break-words text-xs text-muted-foreground">
                    {[t("Rimasti {quantita}", { quantita: conUnita(m, m.rendibile) }),
                      m.giaUsato > 0 && t("{quantita} già usati, da approvare", { quantita: conUnita(m, m.giaUsato) }), m.magazzino].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </button>
              {scelto && (
                <div className="px-3 pb-2">
                  <QuantitaMateriale id={`reso-${id}`} articolo={{ name: m.nome, unita_misura: m.unita_misura }} valore={scelte[id]} disponibile={m.rendibile}
                    errore={erroreDi(m)} bloccata={bloccato} onChange={valore => onChange({ ...scelte, [id]: valore })} onRemove={() => togli(id)} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
