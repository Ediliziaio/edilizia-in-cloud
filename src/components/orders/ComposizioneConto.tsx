import { impattiMargine } from "@/lib/orders/controlliProspetto";
import type { PrevisioneAFinire } from "@/lib/orders/previsioneAFinire";
import { formatCurrency } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Props = {
  tipo: "costi" | "margineDiretto" | "struttura" | "margineDopo";
  periodo: "consuntivo" | "finale";
  p: PrevisioneAFinire;
  intervallo?: {dal: string; al: string; elenco: import("@/lib/controlloGestione/strutturaStorica").SpesaMensile[]};
  spese?: import("@/lib/controlloGestione/strutturaStorica").StoricoQuota["spese"];
  riparto?: ReadonlyMap<string, number>;
  apri: (key: string) => void;
};
const euro = (x: number | null) => (x == null ? "Da verificare" : formatCurrency(x));

export function ComposizioneConto({ tipo, periodo, p, riparto, spese, intervallo, apri }: Props) {
  const t = useT();
  const oggi = periodo === "consuntivo";
  const costi = tipo === "costi";
  const struttura = tipo === "struttura" || tipo === "margineDopo";
  const margine = tipo === "margineDopo" || tipo === "margineDiretto";
  const totale = p.costiDiretti[periodo];
  const voci = p.voci.filter((v) => v[periodo] !== 0 || !!v.budget);
  const percentuali = totale != null && totale > 0 && voci.every((v) => (v[periodo] ?? 0) >= 0);
  const quote = Array.from(riparto ?? []).sort((a, b) => b[1] - a[1]);
  const data = (iso: string) => iso.split("-").reverse().join("/");
  const escluse = new Set<string>();
  if (struttura && intervallo) for (const voce of intervallo.elenco) {
    const nome = voce.nome?.trim() || voce.categoria || "Altre spese generali";
    if (voce.dal && voce.dal > intervallo.al)
      escluse.add(nome + " · attiva dal " + data(voce.dal));
    else if (voce.al && voce.al < intervallo.dal)
      escluse.add(nome + " · terminata il " + data(voce.al));
  }
  const impatti = tipo === "margineDiretto" && oggi ? impattiMargine(p,periodo) : [];
  const basi = new Map<string,number>();
  if (struttura && intervallo) for (const v of intervallo.elenco) {
    if ((v.dal && v.dal > intervallo.al) || (v.al && v.al < intervallo.dal)) continue;
    const k = JSON.stringify([v.categoria?.trim() || "Altre spese generali",v.id ?? "aggregato"]);
    basi.set(k,(basi.get(k)??0)+v.importo);
  }
  const base = (nome:string,id:string) => {
    const n = basi.get(JSON.stringify([nome,id]));
    return n == null ? null : <small className="block text-muted-foreground font-normal">Base aziendale · {euro(n)}/mese</small>;
  };
  const quota = p.struttura.consuntivo;
  const quadrata =
    quota != null && quote.reduce((s, [, v]) => s + Math.round(v * 100), 0) === Math.round(quota * 100);
  const titolo = costi
    ? "Somma dei costi di commessa"
    : margine
      ? "Dal ricavo al margine"
      : "Spese aziendali attribuite alla commessa";
  // A finale aperto valgono i limiti già certi: una perdita certa non è un dato da verificare.
  const limite = (segno: string, valore: number | null) => (oggi || valore == null ? undefined : segno + " " + euro(valore));
  const riga = (nome: string, valore: number | null, segno: string, limitato?: string) => (
    <div className={"flex justify-between gap-3 py-1.5 " + (segno === "=" ? "border-t font-semibold" : "")}>
      <dt>
        {segno} {nome}
      </dt>
      <dd className="shrink-0">{valore == null && limitato ? limitato : euro(valore)}</dd>
    </div>
  );
  return (
    <section aria-label={titolo} className="space-y-2 py-1 text-xs tabular-nums">
      <h4 className="font-semibold">
        {titolo} · {oggi ? "Ad oggi" : "Fine lavori"}
      </h4>
      {costi && (
        <>
          <p className="text-muted-foreground">
            {oggi
              ? "Solo costi maturati. Gli ordini ancora aperti sono nella colonna A finire."
              : "Costi maturati più impegni residui e stime a finire."}{" "}
            La quota di struttura viene sottratta dopo il margine diretto.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[510px] text-right tabular-nums">
              <thead className="bg-muted text-muted-foreground"><tr>
                <th className="p-2 text-left">Voce di costo</th><th className="p-2">Budget</th>
                <th className="p-2">{oggi ? "Ad oggi" : "Fine lavori"}</th>
                <th className="p-2">Incidenza</th>
              </tr></thead>
              <tbody>{voci.map(v => {
                const valore = v[periodo];
                return <tr key={v.key} className="border-b">
                  <th scope="row" className="p-2 text-left font-normal">
                    <button type="button" className="text-left text-primary hover:underline" onClick={() => apri(v.key)}>
                      {valore != null && valore < 0 ? "−" : "+"} {t(v.label)}
                    </button>
                  </th>
                  <td className="whitespace-nowrap p-2">{v.budget == null ? "Senza budget" : euro(v.budget)}</td>
                  <td className="whitespace-nowrap p-2 font-medium">{valore == null ? "Da stimare" : euro(valore)}</td>
                  <td className="p-2">{percentuali && valore != null ? (valore / totale).toLocaleString("it-IT", {style:"percent",maximumFractionDigits:1}) : "—"}</td>
                </tr>;
              })}</tbody>
              <tfoot className="bg-muted font-semibold"><tr>
                <th scope="row" className="p-2 text-left">{totale == null ? "Minimo già noto" : "Totale costi diretti"}</th>
                <td className="whitespace-nowrap p-2">{p.costiDiretti.budget == null ? "—" : euro(p.costiDiretti.budget)}</td>
                <td className="whitespace-nowrap p-2">{totale == null ? "≥ " + euro(p.costiFinaliNoti) : euro(totale)}</td>
                <td className="p-2">{percentuali ? "100%" : "—"}</td>
              </tr></tfoot>
            </table>
          </div>
        </>
      )}
      {impatti.length > 0 && <div className="max-w-3xl divide-y">
        <h5 className="pb-2 font-medium">Impatto sul margine diretto rispetto al budget complessivo</h5>
        {impatti.map(r=><button type="button" key={r.key} onClick={()=>apri(r.key)} className="flex w-full justify-between gap-3 py-1.5 text-left text-primary hover:underline">
          {t(r.label)}<span className={r.cent<0?"text-red-700":"text-emerald-700"}>{r.cent>0?"+":""}{euro(r.cent/100)}</span>
        </button>)}
        <p className="pt-1 text-muted-foreground">A lavori aperti lo scarto comprende anche ricavi e costi ancora da maturare.</p>
      </div>}
      <div className={margine && struttura ? "grid gap-x-8 gap-y-3 md:grid-cols-2" : undefined}>
        {margine && (
          <dl className="max-w-3xl self-start">
            {riga("Ricavi", p.ricavi[periodo], "")}
            {riga("Costi diretti", totale, "−", limite("≥", p.costiFinaliNoti))}
            {riga("Margine diretto", p.margineDiretto[periodo], "=", limite("≤", p.margineDirettoMassimo))}
            {struttura && (
              <>
                {riga("Quota struttura", p.struttura[periodo], "−")}
                {riga("Margine dopo struttura", p.margineDopoStruttura[periodo], "=", limite("≤", p.margineDopoStrutturaMassimo))}
              </>
            )}
          </dl>
        )}
        {struttura && (
          <div className="min-w-0 bg-background px-3 py-2 [overflow-wrap:anywhere]">
            <h5 className="font-semibold">Composizione della quota di struttura</h5>
            {intervallo && <p className="py-1 text-muted-foreground">Dal {data(intervallo.dal)} al {data(intervallo.al)} · Spese ripartite per giorno tra i cantieri attivi.</p>}
            {quote.length > 0 && quadrata ? (
              <div className="divide-y">
                {quote.map(([nome, importo]) => {
                  const righe = Array.from(spese?.get(nome) ?? []);
                  const unica = righe.length === 1 ? righe[0][1].nome : null;
                  const etichetta = !unica || unica === nome ? nome : unica.startsWith(nome + " · ") ? unica : nome + " · " + unica;
                  const quadra = righe.reduce((s, [, r]) => s + Math.round(r.quota * 100), 0) === Math.round(importo * 100);
                  return <div key={nome} className="py-1.5">
                    <div className="flex justify-between gap-3 font-medium">
                      <span>{quadra ? etichetta : nome}{quadra && righe.length===1 && base(nome,righe[0][0])}</span><span className="whitespace-nowrap">{euro(importo)}</span>
                    </div>
                    {righe.length > 1 && quadra && <dl>
                      {righe.map(([id, s]) => <div key={id} className="flex justify-between gap-3 py-1 pl-3 text-muted-foreground">
                        <dt>{s.nome}{base(nome,id)}</dt><dd className="shrink-0">{euro(s.quota)}</dd>
                      </div>)}
                    </dl>}
                    {righe.length > 0 && !quadra && <p className="text-amber-800">Dettaglio spese da verificare.</p>}
                  </div>;
                })}
              </div>
            ) : (
              <p className="text-muted-foreground">
                {quota == null
                  ? "Quota non calcolabile. Il margine dopo struttura resta da verificare."
                  : "Riparto per categoria da verificare."}
              </p>
            )}
            {escluse.size > 0 && <details open={quota == null} className="my-2 border-t py-2">
              <summary className="cursor-pointer font-medium">Fuori periodo · escluse dal calcolo</summary>
              <ul className="divide-y text-muted-foreground">{Array.from(escluse, testo => <li className="py-1" key={testo}>{testo}</li>)}</ul>
            </details>}
            <dl>
              {riga("Quota maturata", quota, "=")}
              {!oggi && p.struttura.aFinire !== 0 && (
                <>
                  {riga("Stima residua", p.struttura.aFinire, "+")}
                  {riga("Quota a fine lavori", p.struttura.finale, "=")}
                </>
              )}
            </dl>
          </div>
        )}
      </div>
    </section>
  );
}
