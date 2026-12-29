/**
 * Il controllo a lotti, uguale per Rapportini e Rendiconti (28/12/2026): conferma col numero dei documenti, avanzamento
 * con «Ferma», poi il riepilogo con i saltati e il loro motivo. Si controllano solo i documenti scelti, uno alla volta:
 * l'errore di uno non ferma gli altri e non segna niente di non controllato.
 */
import { useRef, useState } from "react";
import { CheckCircle2, Loader2, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

export type DocumentoScelto = { id: string; orderId: string; etichetta: string };
export type EsitoControllo = { id: string; fatto: true } | { id: string; fatto: false; motivo: string };

export interface TestiControllo {
  /** Il pulsante, col numero: «Approva 12 rapportini». */
  azione: string;
  /** La domanda prima di partire; senza, il lotto parte subito (dentro un pop-up che è già la conferma). */
  domanda?: string;
  conferma?: string;
  fatti: (n: string) => string;
  saltati: string;
  elencoSaltati: string;
  fermato: string;
}

export function BarraControlloMultiplo<T extends DocumentoScelto>({ scelti, testi, esegui, onFinito, onSvuota, onApri, onInCorso, risolto, tutti, inFondo = false }: {
  scelti: T[];
  testi: TestiControllo;
  /** Controlla UN documento. Non lancia: il motivo sta nell'esito. */
  esegui: (r: T) => Promise<EsitoControllo>;
  /** Dopo ogni lotto, con quello che era stato scelto e gli id controllati davvero. */
  onFinito: (lotto: T[], fatti: string[]) => void;
  onSvuota: () => void;
  onApri: (r: T) => void;
  /** Chi la contiene non deve chiudersi, né lasciar cambiare le scelte, a metà lotto. */
  onInCorso?: (inCorso: boolean) => void;
  /** Uno dei lasciati in attesa che intanto è stato sistemato, da chiunque: esce dal riepilogo. */
  risolto?: (id: string) => boolean;
  /** Ce ne sono altri fuori da questa pagina dell'elenco: si scelgono solo con un clic in più. */
  tutti?: { quanti: number; onScegli: () => void };
  /** In fondo a un pop-up: il pulsante sta a destra e il bordo sopra. */
  inFondo?: boolean;
}) {
  const t = useT();
  const [avanzamento, setAvanzamento] = useState<{ fatti: number; totale: number } | null>(null);
  const [esiti, setEsiti] = useState<{ esiti: EsitoControllo[]; fermato: boolean; lotto: Map<string, T> } | null>(null);
  // La domanda vale per la scelta che si aveva davanti: se cambia, si richiede.
  const [chiesto, setChiesto] = useState("");
  const fermo = useRef(false);
  const n = (v: number) => v.toLocaleString(intlCampo());
  const scelta = scelti.map((r) => r.id).join("|");

  const avvia = async () => {
    if (avanzamento || !scelti.length) return;
    const lotto = [...scelti];
    fermo.current = false;
    setChiesto("");
    setEsiti(null);
    setAvanzamento({ fatti: 0, totale: lotto.length });
    onInCorso?.(true);
    const fatti: EsitoControllo[] = [];
    // Uno alla volta: «Ferma» ha effetto prima del prossimo, quello in corso si conclude.
    for (const r of lotto) {
      if (fermo.current) break;
      fatti.push(await esegui(r));
      setAvanzamento({ fatti: fatti.length, totale: lotto.length });
    }
    setAvanzamento(null);
    setEsiti({ esiti: fatti, fermato: fermo.current && fatti.length < lotto.length, lotto: new Map(lotto.map((r) => [r.id, r])) });
    onSvuota();
    onFinito(lotto, fatti.filter((e) => e.fatto).map((e) => e.id));
    onInCorso?.(false);
  };
  const bordo = inFondo ? "rounded-lg border" : "border-b";

  // «Ferma» non sta dove c'era «Approva»: un doppio clic fermerebbe il lotto appena partito.
  if (avanzamento) {
    return (
      <div role="status" className={cn("flex flex-wrap items-center gap-3 border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900", bordo, inFondo && "flex-row-reverse justify-end")}>
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        <span className="font-medium tabular-nums">{t("Fatti {fatti} di {totale}", { fatti: n(avanzamento.fatti), totale: n(avanzamento.totale) })}</span>
        <Button type="button" size="sm" variant="outline" className={cn("h-8", !inFondo && "ml-auto")} onClick={() => { fermo.current = true; }}>{t("Ferma")}</Button>
      </div>
    );
  }

  const riusciti = esiti?.esiti.filter((e) => e.fatto).length ?? 0;
  const saltati = esiti?.esiti.filter((e): e is Extract<EsitoControllo, { fatto: false }> => !e.fatto && !risolto?.(e.id)) ?? [];
  const domanda = scelti.length > 1 ? testi.domanda : undefined;
  return (
    <>
      {esiti && (
        <div role="status" className={cn("space-y-1.5 border-slate-200 bg-slate-50 px-3 py-2 text-sm", bordo)}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />{testi.fatti(n(riusciti))}</span>
            {saltati.length > 0 && <span className="inline-flex items-center gap-1.5 font-medium text-amber-700"><TriangleAlert className="h-4 w-4" aria-hidden="true" />{t("{n} lasciati in attesa", { n: n(saltati.length) })}</span>}
            {esiti.fermato && <span className="text-slate-600">{testi.fermato}</span>}
            <Button type="button" variant="ghost" size="icon" className="ml-auto h-7 w-7" aria-label={t("Chiudi")} onClick={() => setEsiti(null)}><X className="h-4 w-4" /></Button>
          </div>
          {saltati.length > 0 && <>
            <p className="text-xs text-slate-600">{testi.saltati}</p>
            <ul aria-label={testi.elencoSaltati} className="max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white">
              {saltati.map((s) => {
                const r = esiti.lotto.get(s.id);
                return (
                  <li key={s.id}>
                    <button type="button" onClick={() => { if (r) onApri(r); }} className="flex w-full items-baseline gap-2 px-2.5 py-1.5 text-left text-xs hover:bg-slate-50">
                      <span className="shrink-0 font-semibold text-slate-900">{r?.etichetta ?? s.id}</span>
                      <span className="min-w-0 truncate text-slate-600" title={s.motivo}>{s.motivo}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>}
        </div>
      )}
      {scelti.length > 0 && (
        <div className={inFondo ? "flex flex-row-reverse items-center gap-2" : "flex flex-wrap items-center gap-2 border-b border-slate-200 bg-blue-50/60 px-3 py-2"}>
          {domanda && chiesto === scelta ? <>
            <span role="alert" className="text-sm font-medium text-slate-900">{domanda}</span>
            <Button type="button" size="sm" className="h-8" autoFocus onClick={() => void avvia()}>{testi.conferma}</Button>
            <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => setChiesto("")}>{t("Annulla")}</Button>
          </> : <>
            <Button type="button" size={inFondo ? "default" : "sm"} className={inFondo ? undefined : "h-8"} onClick={() => { if (domanda) setChiesto(scelta); else void avvia(); }}>{testi.azione}</Button>
            {tutti && tutti.quanti > scelti.length && <Button type="button" size="sm" variant="outline" className="h-8" onClick={tutti.onScegli}>{t("Scegli tutti ({n})", { n: n(tutti.quanti) })}</Button>}
            {!inFondo && <Button type="button" size="sm" variant="ghost" className="h-8" onClick={onSvuota}>{t("Togli la selezione")}</Button>}
          </>}
        </div>
      )}
    </>
  );
}
