// src/components/orders/generali/piano/CostiComuni.tsx
// I costi registrati sulla generale (terreno, notaio, progettazione, allacci…) divisi in
// lettura sulle commesse dentro: per millesimi, altrimenti m², altrimenti importo. Niente
// viene scritto: ogni euro resta dov'è, la quota serve a vedere il margine pieno di ognuna.
// Le due tabelle hanno colonne a scelta e si ordinano col clic sulla testa (07/12/2026, richiesta
// di Florin: «fai lo stesso anche nei costi di commessa», come nel resto della generale).
import { Link } from "react-router-dom";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { euro, percento } from "@/components/orders/generali/piano/formato";
import { DEFINIZIONI_MODELLI, type RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import type { PianoCalcolato, RigaReale } from "@/lib/orders/generali/pianoConti";
import { cn } from "@/lib/utils";
import { TabellaCommessa } from "@/components/orders/TabellaCommessa";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

type QuotaFiglia = {
  q: PianoCalcolato["costiComuni"]["ripartizione"]["quote"][number];
  proprio: number | null;
  pieno: number | null;
  marginePieno: number | null;
};

export function CostiComuni({ piano, riepilogo, onApriRighe }: {
  piano: PianoCalcolato;
  riepilogo: RiepilogoGenerale;
  onApriRighe: (titolo: string, righe: RigaReale[]) => void;
}) {
  const t = useT();
  const { totale, righe, ripartizione } = piano.costiComuni;
  const [mostraRipartizione, setMostraRipartizione] = useState(false);
  const def = DEFINIZIONI_MODELLI[riepilogo.generale.modello];
  const figlie = new Map(riepilogo.figlie.map((f) => [f.id, f]));
  const p = riepilogo.permessi;
  const costoOperazione = piano.confronto.totali.costi.reale;
  const costoUnita = Math.round((costoOperazione - totale) * 100) / 100;
  const registrazioni = piano.confronto.costi.filter(r => r.righe.length > 0);
  const quote: QuotaFiglia[] = ripartizione.quote.map((q) => {
    const f = figlie.get(q.figliaId);
    return {
      q,
      proprio: f?.costo ?? null,
      pieno: f?.costo === null || f?.costo === undefined ? null : f.costo + q.importo,
      marginePieno: f?.margine === null || f?.margine === undefined ? null : f.margine - q.importo,
    };
  });
  const base = (n: number) =>
    ripartizione.criterio === "millesimi" ? `${n.toLocaleString(intlCampo())} ‰`
      : ripartizione.criterio === "mq" ? `${n.toLocaleString(intlCampo())} m²`
        : ripartizione.criterio === "importo" ? euro(n) : "1";

  if (!p.costi) return <p className="rounded-lg border p-4 text-sm text-muted-foreground">{t("Per leggere i costi di commessa serve il permesso di vedere i costi.")}</p>;

  return (
    <section aria-labelledby="comuni-titolo" className="space-y-3">
      <div className="rounded-lg border bg-card px-4 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="comuni-titolo" className="text-sm font-semibold">{t("Costi dell'intera commessa")}</h3>
          <span className="text-2xl font-semibold tabular-nums">{euro(costoOperazione)}</span>
        </div>
        {/* Una riga sola (07/12/2026): prima lo stesso totale compariva tre volte, con due paragrafi. */}
        <p className="mt-1 text-xs text-muted-foreground">
          {righe.length === 0 && costoUnita < 0.005
            ? t("Le spese, gli ordini d'acquisto e le fatture ricevute dell'operazione compariranno qui.")
            : <>
                {righe.length > 0 ? (
                  <button type="button" className="text-sky-800 underline underline-offset-2 dark:text-sky-300" onClick={() => onApriRighe(t("Costi comuni · registrati sulla generale"), righe)}>
                    {/* Tutto sulla generale (07/12/2026): «739.837 € sull'operazione» ripeteva il totale qui sopra. */}
                    {costoUnita > 0.005 ? t("{importo} sull'operazione", { importo: euro(totale) }) : t("Vedi tutte le registrazioni")}
                  </button>
                ) : t("{importo} sull'operazione", { importo: euro(0) })}
                {costoUnita > 0.005 && <> · {t("{importo} sulle {tipo}", { importo: euro(costoUnita), tipo: t(def.figlia.tante).toLowerCase() })}</>}
              </>}
        </p>
      </div>
      {registrazioni.length > 0 && <div className="rounded-lg border bg-card p-3">
        <h4 className="mb-1 text-sm font-semibold">{t("Costi registrati per voce del piano")}</h4>
        <TabellaCommessa nome="costi_per_voce" etichetta={t("Costi registrati per voce del piano")}
          righe={registrazioni} chiave={(r) => r.chiave}
          onRiga={(r) => onApriRighe(r.etichetta, r.righe)}
          colonne={[
            { titolo: t("Voce"), chiave: "voce", principale: true, valore: (r) => r.etichetta, cella: (r) => r.etichetta },
            { titolo: t("Registrazioni"), chiave: "registrazioni", destra: true, valore: (r) => r.righe.length,
              cella: (r) => <span className="tabular-nums text-muted-foreground">{r.righe.length}</span> },
            { titolo: t("Importo"), chiave: "importo", destra: true, valore: (r) => r.reale,
              cella: (r) => <button type="button" className="font-medium tabular-nums text-primary underline-offset-2 hover:underline" onClick={() => onApriRighe(r.etichetta, r.righe)} aria-label={t("Apri registrazioni: {voce}", { voce: r.etichetta })}>{euro(r.reale)}</button> },
          ]} />
      </div>}
      {riepilogo.figlie.length > 0 ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 px-4 py-3">
        <div><p className="text-sm font-medium">{t("Analisi per {tipo}", { tipo: t(def.figlia.tante).toLowerCase() })}</p><p className="text-xs text-muted-foreground">{t("Facoltativa.")} {ripartizione.motivo} {t("Le quote sono una simulazione e non spostano i costi.")}</p></div>
        <Button size="sm" variant="outline" aria-expanded={mostraRipartizione} onClick={() => setMostraRipartizione(v => !v)}>{mostraRipartizione ? t("Nascondi ripartizione") : t("Mostra ripartizione")}</Button>
      </div> : <p className="text-sm text-muted-foreground">{t("Puoi gestire l'operazione e registrare costi prima di aggiungere le unità da vendere.")}</p>}
      {mostraRipartizione && riepilogo.figlie.length > 0 && <div className="overflow-x-auto rounded-lg border bg-card">
        <div className="p-3">
          <TabellaCommessa nome="ripartizione_costi_comuni" etichetta={t("Ripartizione dei costi comuni")}
            righe={quote} chiave={(q) => q.q.figliaId}
            colonne={[
              { titolo: t(def.figlia.tante), chiave: "nome", principale: true, valore: (q) => q.q.nome,
                cella: (q) => <Link to={`/azienda/ordini/${q.q.figliaId}`} className="hover:underline">{q.q.nome}</Link> },
              { titolo: t("Base"), chiave: "base", destra: true, valore: (q) => q.q.base,
                cella: (q) => <span className="tabular-nums text-muted-foreground">{base(q.q.base)}</span> },
              { titolo: t("Quota"), chiave: "quota", destra: true, valore: (q) => q.q.quota, cella: (q) => <span className="tabular-nums">{percento(q.q.quota)}</span> },
              { titolo: t("Costi comuni"), chiave: "comuni", destra: true, valore: (q) => q.q.importo, cella: (q) => <span className="tabular-nums">{euro(q.q.importo)}</span> },
              ...(p.costi ? [
                { titolo: t("Costo proprio"), chiave: "proprio", destra: true, valore: (q: QuotaFiglia) => q.proprio,
                  cella: (q: QuotaFiglia) => <span className="tabular-nums">{euro(q.proprio)}</span> },
                { titolo: t("Costo pieno"), chiave: "pieno", destra: true, valore: (q: QuotaFiglia) => q.pieno,
                  cella: (q: QuotaFiglia) => <span className="font-medium tabular-nums">{euro(q.pieno)}</span> },
              ] : []),
              ...(p.margini ? [
                { titolo: t("Margine pieno"), chiave: "margine", destra: true, valore: (q: QuotaFiglia) => q.marginePieno,
                  cella: (q: QuotaFiglia) => <span className={cn("font-medium tabular-nums", q.marginePieno !== null && q.marginePieno < 0 && "text-destructive")}>{euro(q.marginePieno)}</span> },
              ] : []),
            ]} />
        </div>
        <p className="border-t px-4 py-2 text-xs text-muted-foreground">
          {t("Costo proprio e margine vengono dalla marginalità di ogni commessa; il margine pieno toglie la sua quota dei costi comuni.")}
        </p>
      </div>}
    </section>
  );
}
