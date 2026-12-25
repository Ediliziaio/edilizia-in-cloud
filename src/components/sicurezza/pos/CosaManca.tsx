import { useState } from "react";
import { Button } from "@/components/ui/button";
import { organizzaVociPos, type ElementoVociPos, type SezioneVociPos } from "@/lib/sicurezza/posVociDaCompletare";
import type { Lavorazione, SezionePos, VoceMancante } from "../../../../supabase/functions/_shared/posModello";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
export { raggruppaVoci } from "@/lib/sicurezza/posVociDaCompletare";

interface Props {
  voci: VoceMancante[];
  lavorazioni: Lavorazione[];
  ro: boolean;
  onVai: (sezione: SezionePos, voce?: VoceMancante) => void;
  /** Confirmation concerns only the products actually reviewed, never the chemical risk assessment. */
  onConfermaProdotti: (idLavorazioni: string[]) => void;
}
const TITOLO_GRUPPO = {
  "prodotti-riesame": "Elenco dei prodotti da riesaminare in {n} lavorazioni",
  "prodotti-identifica": "Prodotti e schede di sicurezza (SDS) da identificare in {n} lavorazioni",
} as const;

export function CosaManca({ voci, lavorazioni, ro, onVai, onConfermaProdotti }: Props) {
  const t = useT();
  const organizzate = organizzaVociPos(voci);
  const primaSezione = [...organizzate.dati, ...organizzate.riesame].find(s => s.voci.includes(organizzate.prossimo!));
  const contieneGruppi = [...organizzate.dati, ...organizzate.riesame].some(s => s.elementi.some(e => e.tipo === "gruppo"));
  const raggiungi = (voce: VoceMancante) => voce.campo || voce.lavorazione_id ? onVai(voce.sezione, voce) : onVai(voce.sezione);
  const prossimo = (voce: VoceMancante) => voce === organizzate.prossimo;

  const riga = (voce: VoceMancante, key: string) => <li key={key}>
    <button type="button" className={`w-full rounded-md px-3 py-2 text-left text-sm hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${prossimo(voce) ? "bg-primary/5" : ""}`} onClick={() => raggiungi(voce)}>
      {prossimo(voce) && <span className="mb-1 block text-xs font-semibold text-primary">{t("Prossimo passo")}</span>}
      <span className="block break-words">{voce.testo}</span>
      <span className="mt-0.5 block text-xs text-muted-foreground">{voce.riferimento}</span>
    </button>
  </li>;

  const elemento = (e: ElementoVociPos, indice: number) => {
    if (e.tipo === "voce") return riga(e.voce, `voce-${indice}`);
    const collegate = e.voci.map(voce => lavorazioni.find(l => l.id === voce.lavorazione_id));
    const ids = [...new Set(e.voci.map(v => v.lavorazione_id).filter((id): id is string => !!id))];
    const confermabile = ids.length === e.voci.length && ids.every(id => lavorazioni.filter(l => l.id === id).length === 1);
    const identita = JSON.stringify([e.voci, collegate]);
    const nomi = e.voci.map((voce, i) => `«${collegate[i]?.titolo.trim() || (collegate[i] ? `n. ${lavorazioni.indexOf(collegate[i]!) + 1}` : t("Lavorazione"))}»`).join(", ");
    return <li key={e.gruppo} className="space-y-2 rounded-md border border-orange-200 dark:border-orange-500/30 bg-orange-50/40 dark:bg-orange-500/10 p-3 text-sm">
      <p className="font-medium">{t(TITOLO_GRUPPO[e.gruppo], { n: e.voci.length })}</p>
      <p className="line-clamp-2 text-xs text-muted-foreground">{nomi}</p>
      <details open={e.voci.some(prossimo)} className="rounded border bg-background/70">
        <summary className="cursor-pointer px-3 py-2 text-xs font-medium">{t("Schede interessate ({n})", { n: e.voci.length })}</summary>
        <ul className="divide-y border-t">{e.voci.map((voce, i) => riga(voce, `gruppo-${i}`))}</ul>
      </details>
      {e.gruppo === "prodotti-riesame" && !ro && confermabile && <ConfermaProdotti key={identita} ids={ids} onConferma={onConfermaProdotti} />}
    </li>;
  };
  const blocco = (titolo: string, sezioni: SezioneVociPos[]) => !sezioni.length ? null : <section aria-label={t(titolo)} className="space-y-2">
    <div className="flex items-baseline justify-between gap-2">
      <h3 className="text-sm font-semibold">{t(titolo)}</h3>
      <span className="text-xs text-muted-foreground">{t("{n} voci", { n: sezioni.reduce((n, s) => n + s.voci.length, 0) })}</span>
    </div>
    {sezioni.map(sezione => <details key={sezione.sezione} open={sezione === primaSezione} className="rounded-lg border">
      <summary className="cursor-pointer px-3 py-2 text-sm font-medium">{t(sezione.titolo)} <span className="ml-1 text-xs font-normal text-muted-foreground">({sezione.voci.length})</span></summary>
      <ul className="space-y-1 border-t p-1">{sezione.elementi.map(elemento)}</ul>
    </details>)}
  </section>;
  return <div className="space-y-4">
    <p className="text-xs text-muted-foreground">{t("Apri una voce per raggiungere il campo o la scheda da verificare.")}</p>
    {blocco("Dati da completare", organizzate.dati)}
    {blocco("Verifiche e riesame", organizzate.riesame)}
    {contieneGruppi && <Button type="button" size="sm" variant="ghost" onClick={() => onVai("lavorazioni")}>{t("Apri le lavorazioni")}</Button>}
    {!voci.length && <p className="text-sm text-muted-foreground">{t("Nessuna voce da completare in questo elenco.")}</p>}
  </div>;
}

function ConfermaProdotti({ ids, onConferma }: { ids: string[]; onConferma: (ids: string[]) => void }) {
  const t = useT();
  const [confermo, setConfermo] = useState(false);
  return <div className="space-y-2 rounded-md border bg-background p-2">
    <label className="flex items-start gap-2 text-xs">
      <input type="checkbox" className="mt-0.5" checked={confermo} onChange={evento => setConfermo(evento.target.checked)} />
      {t("Ho verificato l’elenco dei prodotti realmente usati in queste lavorazioni, anche dove non sono previste sostanze pericolose. La conferma non è una valutazione del rischio chimico.")}
    </label>
    <Button type="button" size="sm" disabled={!confermo} className="tap-compact" onClick={() => { onConferma(ids); setConfermo(false); }}>{t("Conferma per tutte e {n}", { n: ids.length })}</Button>
  </div>;
}
