import { useState } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { PianoCalcolato } from "@/lib/orders/generali/pianoConti";
import { euroPreciso } from "../unita/aspetto";
import { euro, nomeMese } from "./formato";
import { Finanziamenti } from "./Finanziamenti";

export function CoperturaPiano({piano}: {piano: PianoCalcolato}) {
  const t = useT();
  const [capitale, setCapitale] = useState("");
  const ind = piano.indicatori;
  const conScenario = ind.scenario != null;
  const picco = ind.scenario ?? ind.stima;
  const serie = piano.cassa.scenario ?? piano.cassa.stima;
  const valido = capitale === "" || /^\d+([.,]\d{1,2})?$/.test(capitale) && Number.isSafeInteger(Math.round(Number(capitale.replace(",", "."))*100));
  const disponibile = Number(capitale.replace(",", "."));
  const primo = (piano.cassa.scenario ?? piano.cassa.stima).find(m => m.cumulato < -disponibile);
  const residuo = Math.max(0, picco.capitaleMassimo - disponibile);
  const finoAlMinimo = serie.filter(m => picco.meseCapitaleMassimo && m.mese <= picco.meseCapitaleMassimo);
  const sommaFino = (campo: "entrate" | "uscite") =>
    finoAlMinimo.reduce((somma, m) => somma + Math.round(m[campo] * 100), 0) / 100;

  return <>
      <section className="uv-direzione">
        <header><h3>{t("Copertura finanziaria")} · {conScenario ? t("Scenario") : t("Stima finale")}</h3>
          <label className="flex flex-wrap items-center gap-2">{t("Capitale iniziale disponibile (€)")}<input type="text" inputMode="decimal" placeholder="0" value={capitale} aria-invalid={!valido} onChange={e=>setCapitale(e.target.value)}/></label>
        </header>
        {valido ? <div className="uv-valori" aria-live="polite">
          <div><small>{t("Fabbisogno massimo")}</small><strong>{euroPreciso(picco.capitaleMassimo)}</strong><small>{picco.meseCapitaleMassimo && nomeMese(picco.meseCapitaleMassimo)}</small></div>
          <div><small>{t("Primo mese scoperto")}</small><strong>{primo ? nomeMese(primo.mese) : t("Coperto")}</strong></div>
          <div><small>{t("Ancora da finanziare")}</small><strong>{euroPreciso(residuo)}</strong>{conScenario && <small>{t("Stima di base")} · {euro(Math.max(0,ind.stima.capitaleMassimo-disponibile))}</small>}</div>
        </div> : <p role="alert">{t("Inserisci un importo positivo o zero con al massimo due decimali.")}</p>}
        <p className="my-2 text-sm">Il fabbisogno massimo è il disavanzo più alto a fine mese, partendo da zero e prima dei finanziamenti. {piano.perDataPagamento ? "Il pagato segue i movimenti disponibili o la data di saldo. Il residuo segue le rate aperte. Gli scaduti sono nel mese corrente." : "I costi registrati contano alla data del documento, anche se ancora da pagare."}</p>
        {picco.meseCapitaleMassimo ?
          <p className="my-2 text-sm tabular-nums">Fino a {nomeMese(picco.meseCapitaleMassimo)} · uscite {euroPreciso(sommaFino("uscite"))} − entrate {euroPreciso(sommaFino("entrate"))} = <strong>{euroPreciso(picco.capitaleMassimo)}</strong>.
            {valido && <> Tolti {euroPreciso(disponibile)} disponibili all’inizio, restano da coprire {euroPreciso(residuo)}.</>}</p>
          : <p className="text-sm">Il saldo cumulato non scende sotto zero in nessun mese del piano.</p>}
        <small>{t("Saldi di fine mese senza IVA. Inserisci solo capitale disponibile fin dall’inizio e non già incluso nei flussi. La simulazione non modifica il piano.")}</small>
      </section>

      <Finanziamenti flussi={piano.cassa.scenario ?? piano.cassa.stima} capitale={valido ? disponibile : NaN}/>
  </>;
}
