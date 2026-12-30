import { useState } from "react";
import type { Confronto } from "@/lib/orders/generali/pianoConti";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { euro } from "./formato";

export function SaldiPiano({ dati, noto, lordo, attesa, costi, ricavi }: {
  dati: Confronto; noto: boolean; lordo: boolean; attesa: boolean; costi: boolean; ricavi: boolean;
}) {
  const t = useT();
  const [aperto, apri] = useState(false);
  if (!costi && !ricavi) return null;
  const gruppi = [
    ...(costi ? [{ titolo: t("Pagato"), righe: dati.costi, totale: dati.totali.costi.pagato }] : []),
    ...(ricavi ? [{ titolo: t("Incassato"), righe: dati.ricavi, totale: dati.totali.ricavi.pagato }] : []),
  ];
  return <section className="generale-panel p-3 text-sm" aria-label={t("Saldato")}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong>{t("Saldato")}</strong>
      {!noto || attesa ? <span role="status">{t("Saldo non disponibile")}</span> : <>
        {gruppi.map(g => <span key={g.titolo}>{g.titolo} <b className="tabular-nums">{euro(g.totale)}</b></span>)}
        {costi && ricavi && <span>{t("Incassato − pagato")} <b className="tabular-nums">{euro(dati.totali.ricavi.pagato - dati.totali.costi.pagato)}</b></span>}
        <span className="text-xs text-muted-foreground">{lordo ? t("Con IVA") : t("Senza IVA")}</span>
      </>}
    </div>
    {noto && !attesa && costi && <div className="mt-2 border-t pt-2 text-xs">
      <strong>Residuo stimato da pagare {euro(dati.totali.costi.daPagare + dati.totali.costi.aFinire)}</strong>
      {" · "}Registrati da saldare {euro(dati.totali.costi.daPagare)} + costi futuri {euro(dati.totali.costi.aFinire)}
      <span className="block text-muted-foreground">{lordo ? "Stima con IVA disponibile e saldi proporzionali" : "Equivalente netto"} · verifica i movimenti in Cassa</span>
    </div>}
    {noto && !attesa && <details className="mt-2" onToggle={e => apri(e.currentTarget.open)}>
      <summary className="piano-apri cursor-pointer text-primary">{t("Dettaglio saldi")}</summary>
      <p className="my-2 text-xs text-muted-foreground">{t("Saldo registrato, anche a rate. Verifica le uscite e gli incassi in Cassa.")}</p>
      {aperto && gruppi.map(g => <div key={g.titolo}>
        <h4 className="bg-muted px-2 py-1 font-semibold">{g.titolo}</h4>
        {g.righe.filter(r => Math.abs(r.pagato) >= 0.005).map(r =>
          <div className="flex justify-between gap-3 border-b p-2" key={r.chiave}>
            <span>{r.etichetta}</span><span className="whitespace-nowrap tabular-nums">{euro(r.pagato)}</span>
          </div>)}
        {g.righe === dati.ricavi && !!dati.anticipi && <div className="flex justify-between gap-3 p-2">{t("Caparre e acconti")}<span>{euro(dati.anticipi)}</span></div>}
      </div>)}
    </details>}
    {lordo && gruppi.some(g => g.righe.some(r => r.ivaMancante)) && <p className="mt-2 text-xs text-orange-800">{t("Le stime senza aliquota restano nette.")}</p>}
  </section>;
}
