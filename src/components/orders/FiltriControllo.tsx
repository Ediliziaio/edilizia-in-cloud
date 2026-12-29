/**
 * I filtri rapidi del controllo e l'avviso degli arretrati, uguali in Rapportini e Rendiconti (29/12/2026). I filtri
 * prendono il posto dell'interruttore «Solo da approvare / confermare»: due comandi per la stessa cosa si contraddicevano.
 * «Da ricontrollare» è una parte di «Da controllare», non un numero in più.
 */
import { useState } from "react";
import { CalendarRange, ChevronDown, ChevronUp, Play, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { nomeMeseDocumenti } from "@/hooks/usePeriodoDocumenti";
import { useConteggiControllo } from "@/hooks/useCentroArretrati";
import { indicatoriArretrati, mesiForseRiaperti, urgenzaArretrati, type AmbitoControllo, type Arretrato, type TipoControllo, type Urgenza } from "@/lib/orders/centroArretrati";
import { giorniDelMese } from "@/lib/orders/rapportiniMese";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

export type FiltroRapido = "tutti" | "attesa" | "arretrati" | "ricontrollo" | "fatti";
const n = (v: number) => v.toLocaleString(intlCampo());

export function FiltriRapidi({ ambito, scelto, conteggi, arretrati, onScegli, onMesi }: {
  ambito: AmbitoControllo;
  /** Il filtro acceso sul periodo; `null` se ce n'è uno che qui non c'è (bozze, rifiutati). */
  scelto: FiltroRapido | null;
  conteggi: Partial<Record<Exclude<FiltroRapido, "arretrati">, number>>;
  arretrati: number | undefined;
  onScegli: (f: FiltroRapido) => void;
  onMesi: () => void;
}) {
  const t = useT();
  const attivo = ambito === "arretrati" ? "arretrati" : ambito === "mesi" ? null : scelto;
  const voci: Array<[FiltroRapido, string, number | undefined, string]> = [
    ["tutti", t("Tutti"), conteggi.tutti, t("Tutti i documenti del periodo scelto")],
    ["attesa", t("Da controllare"), conteggi.attesa, t("Da controllare e da ricontrollare, nel periodo scelto")],
    ["arretrati", t("Arretrati"), arretrati, t("Ancora da controllare di tutti i mesi prima di questo, qualunque periodo sia scelto")],
    ["ricontrollo", t("Da ricontrollare"), conteggi.ricontrollo, t("Cambiati da un altro dopo il controllo: sono già dentro «Da controllare»")],
    ["fatti", t("Controllati"), conteggi.fatti, t("Già controllati, nel periodo scelto")],
  ];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label={t("Filtri rapidi")} className="flex max-w-full gap-1 overflow-x-auto [scrollbar-width:none]">
        {voci.map(([id, nome, quanti, spiega]) => {
          const acceso = attivo === id, avvisa = id === "arretrati" && !!quanti;
          return (
            <button key={id} type="button" aria-pressed={acceso} title={spiega} onClick={() => onScegli(id)}
              className={cn("inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-orange-500 max-sm:h-10",
                acceso ? "border-orange-200 bg-orange-50 font-semibold text-[color:var(--blu)] dark:text-white" : "border-slate-200 bg-white text-slate-600 hover:text-slate-900 dark:bg-transparent dark:text-slate-300")}>
              {nome}{" "}
              {quanti !== undefined && <span className={cn("tabular-nums", avvisa ? "rounded-full bg-orange-600 px-1.5 font-semibold leading-4 text-white" : "text-slate-500 dark:text-slate-400")}>{avvisa ? n(quanti) : `(${n(quanti)})`}</span>}
            </button>
          );
        })}
      </div>
      <Button type="button" variant="outline" size="sm" aria-pressed={ambito === "mesi"} onClick={onMesi}
        className={cn("ml-auto h-8 gap-1.5 px-2.5 text-xs max-sm:ml-0 max-sm:h-10", ambito === "mesi" && "border-orange-200 bg-orange-50 text-[color:var(--blu)] dark:text-white")}>
        <CalendarRange className="h-3.5 w-3.5" aria-hidden="true" />{t("Riepilogo mensile")}
      </Button>
    </div>
  );
}

export const VESTE_URGENZA: Record<Urgenza, { nome: string; riquadro: string; testo: string }> = {
  ordinaria: { nome: "Priorità ordinaria", riquadro: "border-yellow-300 bg-yellow-50", testo: "text-yellow-900" },
  media: { nome: "Priorità media", riquadro: "border-orange-300 bg-orange-50", testo: "text-orange-900" },
  alta: { nome: "Priorità alta", riquadro: "border-red-300 bg-red-50", testo: "text-red-800" },
  "molto-alta": { nome: "Priorità molto alta", riquadro: "border-red-900 bg-red-50", testo: "text-red-950" },
};

const leggi = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const scrivi = (k: string, v: string | null) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* memoria del browser spenta: l'avviso resta aperto */ } };

/** Una riga sola, anche guardando il mese in corso. Ridotto resta ridotto finché non arriva un arretrato nuovo. */
export function AvvisoArretrati({ tipo, companyId, voci, soloDi, onVedi, onInizia, onMese }: {
  tipo: TipoControllo; companyId: string | null | undefined; voci: readonly Arretrato[] | undefined; soloDi?: string | null;
  onVedi: () => void; onInizia?: () => void; onMese: (mese: string) => void;
}) {
  const t = useT();
  const chiave = `arretrati-ridotti:${tipo}:${companyId}`;
  const ultimo = (voci ?? []).reduce((m, v) => (v.attesaDal > m ? v.attesaDal : m), "");
  const [visto, setVisto] = useState(() => leggi(chiave));
  // Un mese che era finito e a cui è arrivato altro: si chiede al database solo se qualche arretrato può esserlo.
  const forse = mesiForseRiaperti(voci ?? []);
  const { data: mesi } = useConteggiControllo(tipo, companyId, { da: `${forse[0] ?? "2000-01"}-01`, a: giorniDelMese(forse.at(-1) ?? "2000-01").at(-1)!, per: "mese", soloDi, attivo: forse.length > 0 });
  if (!voci?.length) return null;
  const k = indicatoriArretrati(voci), veste = VESTE_URGENZA[urgenzaArretrati(k.piuVecchio)];
  const ridotto = !!visto && ultimo <= visto;
  const riduci = (si: boolean) => { const v = si ? ultimo : null; setVisto(v); scrivi(chiave, v); };
  const riaperti = (mesi ?? []).filter((m) => m.riaperto);
  return (
    <section aria-label={t("Arretrati")} className={cn("rounded-xl border px-3 py-2 text-sm", veste.riquadro, veste.testo)}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <button type="button" onClick={onVedi} className="flex min-w-0 flex-1 basis-60 items-center gap-2 text-left">
          <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0">
            <b>{k.documenti === 1 ? t("Hai 1 arretrato dei mesi precedenti.") : t("Hai {n} arretrati dei mesi precedenti.", { n: n(k.documenti) })}</b>{" "}
            {!ridotto && <span className="text-xs">{t("Mesi: {mesi} · Cantieri: {cantieri} · Committenti: {committenti} · Il più vecchio: {giorni} giorni", { mesi: n(k.mesi), cantieri: n(k.cantieri), committenti: n(k.committenti), giorni: n(k.piuVecchio) })} · <b>{t(veste.nome)}</b></span>}
          </span>
        </button>
        {!ridotto && <span className="flex gap-2 max-sm:w-full max-sm:[&>button]:flex-1">
          <Button type="button" size="sm" variant="outline" className="h-8 bg-white text-xs text-slate-900" onClick={onVedi}>{t("Visualizza arretrati")}</Button>
          {onInizia && <Button type="button" size="sm" className="h-8 text-xs" onClick={onInizia}><Play className="mr-1 h-3.5 w-3.5" aria-hidden="true" />{t("Inizia controllo")}</Button>}
        </span>}
        <button type="button" className="grid h-8 w-8 shrink-0 place-items-center rounded-md hover:bg-black/5" aria-expanded={!ridotto} aria-label={ridotto ? t("Apri l'avviso") : t("Riduci l'avviso")} onClick={() => riduci(!ridotto)}>
          {ridotto ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
        </button>
      </div>
      {!ridotto && riaperti.map((m) => (
        <p key={m.chiave} className="mt-1.5 flex flex-wrap items-center gap-x-2 border-t border-current/15 pt-1.5 text-xs">
          <b>{t("{mese} richiede di nuovo una verifica.", { mese: nomeMeseDocumenti(m.chiave) })}</b>
          <span>{t("Era tutto controllato, poi sono arrivati o cambiati {n} documenti.", { n: n(m.da_controllare) })}</span>
          <button type="button" className="font-semibold underline underline-offset-2" onClick={() => onMese(m.chiave)}>{t("Controlla documenti")}</button>
        </p>
      ))}
    </section>
  );
}
