import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useCollegaVendite } from "@/hooks/useGeneralePiano";
import { useUnitaGenerale } from "@/hooks/useGeneraleUnita";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { centesimi, proposteVendite, type LinkVendita } from "@/lib/orders/generali/collegaVendite";
import type { VocePiano } from "@/lib/orders/generali/pianoConti";

type Props = { generale: string; versione: string; voci: VocePiano[] };

export function CollegaVendite(props: Props) {
  const t = useT();
  const [aperto, apri] = useState(false);
  const numero = props.voci.filter(v => v.tipo === "ricavo" && v.categoria === "vendite" && !v.figliaId).length;
  if (!numero) return null;
  return aperto ? <Carica {...props} chiudi={() => apri(false)} /> :
    <Button type="button" variant="outline" onClick={() => apri(true)}>{t("Collega unità")} · {numero}</Button>;
}

function Carica({ generale, versione, voci, chiudi }: Props & { chiudi: () => void }) {
  const t = useT();
  const elenco = useUnitaGenerale(generale);
  const salva = useCollegaVendite(generale, versione);
  if (!elenco.data || elenco.isError || !elenco.data.permessi.importi) return <div role="status">
    {elenco.isLoading ? t("Caricamento…") : t("Unità non disponibili")}
    <Button type="button" variant="ghost" onClick={chiudi}>{t("Chiudi")}</Button>
  </div>;
  const modello = proposteVendite(voci, elenco.data.unita);
  return <Anteprima key={JSON.stringify([versione, modello])} modello={modello} chiudi={chiudi}
    occupato={salva.isPending} conferma={async righe => {
      try {
        await salva.mutateAsync(righe);
        toast.success(t("Unità collegate"));
        chiudi();
      } catch {
        toast.error(t("Conferma non ricevuta. Aggiorna i dati e verifica i collegamenti."));
        void elenco.refetch();
        chiudi();
      }
    }} />;
}

export function Anteprima({ modello, conferma, chiudi, occupato }: {
  modello: ReturnType<typeof proposteVendite>;
  conferma: (righe: LinkVendita[]) => void;
  chiudi: () => void;
  occupato: boolean;
}) {
  const t = useT();
  const { libere, disponibili } = modello;
  const [scelte, scegli] = useState(modello.iniziali);
  const [verifica, rivedi] = useState(false);
  const [letto, accetta] = useState(false);
  const valuta = new Intl.NumberFormat(intlCampo(), {style: "currency", currency: "EUR"});
  const righe: LinkVendita[] = libere.flatMap(v => {
    const u = disponibili.find(x => x.orderId === scelte[v.id]);
    return u?.listino == null ? [] : [{ voce: v.id, figlia: u.orderId, sigla: u.sigla,
      descrizione: v.descrizione, piano: v.importo, listino: u.listino }];
  });
  const scarto = (r: LinkVendita) => centesimi(r.piano) - centesimi(r.listino);
  const valide = righe.length > 0 && righe.length <= 500 && new Set(righe.map(r => r.figlia)).size === righe.length;
  return <section className="space-y-3 rounded-xl border bg-card p-4 text-sm">
    <h3 className="font-semibold">{verifica ? t("Conferma collegamenti") : t("Collega unità")} · {righe.length}/{libere.length}</h3>
    <p>{t("Solo collegamenti. Prezzi e importi restano invariati.")} {t("Importi senza IVA")}</p>
    {!disponibili.length && <p role="status">{t("Unità non disponibili")}</p>}
    <div className="max-h-[45vh] overflow-y-auto">
      {libere.map(v => {
        const r = righe.find(x => x.voce === v.id);
        if (verifica && !r) return null;
        return <div key={v.id} className="grid items-center gap-2 border-t py-2 md:grid-cols-3">
          <div><strong>{v.descrizione}</strong><br/>{t("Piano")} {valuta.format(v.importo)}</div>
          {verifica ? <span>{r?.sigla} · {disponibili.find(u => u.orderId === r?.figlia)?.codice}</span> :
            <select className="w-full rounded-md border bg-background p-2" aria-label={v.descrizione}
              value={scelte[v.id] ?? ""} onChange={e => scegli({...scelte, [v.id]: e.target.value})}>
              <option value="">{t("Escludi")}</option>
              {disponibili.map(u => <option key={u.orderId} value={u.orderId}
                disabled={scelte[v.id] !== u.orderId && Object.values(scelte).includes(u.orderId)}>
                {u.sigla} · {u.codice ?? u.orderId.slice(0,8)}
              </option>)}
            </select>}
          {r && <div className="tabular-nums md:text-right">{t("Listino")} {valuta.format(r.listino)}<br/>
            <strong className={scarto(r) ? "text-orange-700" : ""}>Δ {valuta.format(scarto(r)/100)}</strong></div>}
        </div>;
      })}
    </div>
    <p role="status">{t("Piano meno unità")} · {valuta.format(righe.reduce((s,r) => s + scarto(r),0)/100)}
      {" · "}{t("Differenze")} {righe.filter(r => scarto(r)).length}</p>
    {righe.length > 500 && <p role="alert">{t("Massimo 500 collegamenti")}</p>}
    {verifica && <label className="flex items-center gap-2">
      <input type="checkbox" checked={letto} disabled={occupato} onChange={e => accetta(e.target.checked)} />
      {t("Ho verificato gli abbinamenti e le differenze.")}
    </label>}
    <div className="flex flex-wrap justify-end gap-2">
      <Button type="button" variant="ghost" disabled={occupato} onClick={chiudi}>{t("Annulla")}</Button>
      {verifica && <Button type="button" variant="outline" disabled={occupato} onClick={() => { accetta(false); rivedi(false); }}>{t("Indietro")}</Button>}
      <Button type="button" disabled={!valide || occupato || (verifica && !letto)} onClick={() => verifica ? conferma(righe) : rivedi(true)}>
        {verifica ? t("Conferma collegamenti") : t("Anteprima")} · {righe.length}
      </Button>
    </div>
  </section>;
}
