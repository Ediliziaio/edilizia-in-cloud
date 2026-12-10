// src/components/orders/TabellaFasiLavorate.tsx
import { Fragment, useMemo, useState } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { avanzamentoDaSottofasi, intervalloSottofase, percentualeDaQuantita, type Sottofase } from "@/lib/orders/sottofasi";
import { giornoLocale } from "@/lib/orders/cronoprogramma";
import { testoPiano } from "@/components/orders/SottofasiFase";
import { BarraScorrimentoOrizzontale } from "@/components/common/BarraScorrimentoOrizzontale";
import { Input } from "@/components/ui/input";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import type { DatoAvanzata } from "@/components/campo/SottofasiRapportino";
import "./fasi-griglia.css";

export interface FaseConSottofasi {
  id: string;
  nome: string;
  /** Percentuale già registrata sulla fase, quando non è divisa in lavorazioni. */
  percentuale: number;
  sottofasi: Sottofase[];
}

interface Props {
  /** Tutte le fasi della commessa, non solo quelle scelte oggi: la barra a sinistra le elenca tutte. */
  fasi: FaseConSottofasi[];
  /** Id delle fasi lavorate oggi: solo queste compaiono nella tabella. */
  selezionate: string[];
  onSeleziona: (id: string, selezionata: boolean) => void;
  /** Id delle sottofasi finite in questo rapportino. */
  spunte: string[];
  onSpunta: (id: string, spuntata: boolean) => void;
  /** Id delle sottofasi su cui si è lavorato oggi senza finirle. */
  lavorate: string[];
  onLavorata: (id: string, lavorata: boolean) => void;
  quantitaDi?: ReadonlyMap<string, { quantita: number; unita: string | null }>;
  avanzate: Readonly<Record<string, DatoAvanzata>>;
  onAvanzata: (id: string, dato: DatoAvanzata | null) => void;
  /** Avanzamento diretto delle fasi senza lavorazioni, per id fase. */
  percentuali: Readonly<Record<string, number>>;
  onPercentualeFase: (id: string, value: number) => void;
}

/**
 * Le fasi lavorate del rapportino d'ufficio, nella stessa tabella scorribile e con la stessa barra
 * dell'«Avanzamento del giorno» di rendiconti e approvazione: una card per fase, impilata in
 * verticale, costringeva a scorrere a lungo con molte fasi e sembrava «un'altra pagina» rispetto al
 * resto del flusso (segnalato il 09/12/2026). La barra a sinistra sceglie anche quali fasi sono
 * lavorate oggi (clic per aggiungere/togliere): prima c'era in più, sopra, una riga di pulsanti con lo
 * stesso scopo, che andava a capo su più righe ed era ridondante con la barra sotto (09/12/2026).
 */
export function TabellaFasiLavorate({ fasi, selezionate, onSeleziona, spunte, onSpunta, lavorate, onLavorata, quantitaDi, avanzate, onAvanzata, percentuali, onPercentualeFase }: Props) {
  const t = useT();
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  const num = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 2 });
  const oggi = giornoLocale(new Date().toISOString());

  const fatta = (s: Sottofase) => s.fatta || spunte.includes(s.id);
  const puntoDi = (s: Sottofase) => {
    const prima = Number(s.percentuale) || 0;
    const dato = avanzate[s.id];
    if (!dato) return prima;
    const q = quantitaDi?.get(s.id);
    if (dato.quantita && q) {
      const giaFatta = Number(s.quantita_fatta) || (q.quantita * prima) / 100;
      return Math.max(prima, percentualeDaQuantita(giaFatta + dato.quantita, q.quantita) ?? prima);
    }
    return Math.max(prima, dato.percentuale ?? 0);
  };
  const gia = (s: Sottofase, totale: number) => Number(s.quantita_fatta) || (totale * (Number(s.percentuale) || 0)) / 100;
  const resta = (s: Sottofase, q?: { quantita: number; unita: string | null }) => {
    if (!q) return 0;
    return Math.max(0, q.quantita - gia(s, q.quantita) - (spunte.includes(s.id) ? q.quantita : (avanzate[s.id]?.quantita ?? 0)));
  };
  const inRitardo = (s: Sottofase) => { const i = intervalloSottofase(s); return !fatta(s) && !!i && i[1] < oggi; };
  const scegli = (s: Sottofase, cosa: "lavorata" | "finita") => {
    if (cosa === "finita") {
      const si = !spunte.includes(s.id);
      onSpunta(s.id, si);
      if (si) { if (lavorate.includes(s.id)) onLavorata(s.id, false); onAvanzata(s.id, null); }
    } else {
      const si = !lavorate.includes(s.id);
      onLavorata(s.id, si);
      if (si && spunte.includes(s.id)) onSpunta(s.id, false);
      if (!si) onAvanzata(s.id, null);
    }
  };

  const conPct = useMemo(() => fasi.map((f) => ({
    ...f,
    pct: f.sottofasi.length
      ? (avanzamentoDaSottofasi(f.sottofasi.map((s) => ({ peso: s.peso, fatta: fatta(s), percentuale: puntoDi(s) }))) ?? 0)
      : (percentuali[f.id] ?? f.percentuale ?? 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  })), [fasi, spunte, avanzate, percentuali]);

  const visibili = conPct.filter((f) => selezionate.includes(f.id));

  return (
    <div className="space-y-2">
      <div className="sal-phase-workspace">
        <nav aria-label={t("Fasi lavorate")} className="sal-phase-nav" data-single={fasi.length === 1}>
          <div className="sal-phase-nav-all">
            {t("Fasi lavorate")} <span>{selezionate.length}/{fasi.length}</span>
          </div>
          <div className="sal-phase-nav-list">
            {conPct.map((f) => {
              const si = selezionate.includes(f.id);
              return (
                <button key={f.id} type="button" aria-pressed={si} aria-label={f.nome} className="sal-phase-nav-item" data-selezionata={si} onClick={() => onSeleziona(f.id, !si)}>
                  <span aria-hidden="true" title={f.nome}>{f.nome}</span>
                  <small aria-hidden="true">{si ? t("{pct}%", { pct: Math.round(f.pct) }) : t("Aggiungi")}</small>
                </button>
              );
            })}
          </div>
        </nav>
        <div className="min-w-0 space-y-2">
          <BarraScorrimentoOrizzontale contenitore={scrollEl} className="px-0 pt-0 pb-1" />
          <div ref={setScrollEl} className="sal-phase-table-scroll" role="region" aria-label={t("Fasi lavorate, tabella scorribile")} tabIndex={0}>
            <table className="sal-phase-table" data-giorno="true">
              <caption className="sr-only">{t("Quanto si è fatto oggi di ogni lavorazione")}</caption>
              <colgroup>
                <col className="sal-col-name" /><col className="sal-col-quantity" /><col className="sal-col-quantity" />
                <col className="sal-col-quantity" /><col className="sal-col-progress" /><col className="sal-col-action" />
              </colgroup>
              <thead>
                <tr>
                  <th>{t("Fase / lavorazione")}</th><th>{t("Oggi")}</th><th>{t("Obiettivo")}</th>
                  <th>{t("Già fatto")}</th><th>{t("Resta")}</th><th><span className="sr-only">{t("Finita")}</span></th>
                </tr>
              </thead>
              <tbody>
                {visibili.length === 0 && (
                  <tr>
                    <td colSpan={6} className="text-center text-muted-foreground">
                      {t("Scegli una fase a sinistra per dichiarare l'avanzamento di oggi.")}
                    </td>
                  </tr>
                )}
                {visibili.map((f) => (
                  <Fragment key={f.id}>
                    <tr className="sal-phase-main">
                      <td colSpan={5}><span className="font-semibold">{f.nome}</span></td>
                      <td className="text-right font-semibold text-primary">{Math.round(f.pct)}%</td>
                    </tr>
                    {f.sottofasi.length === 0 ? (
                      <tr>
                        <td>{f.nome}</td>
                        <td>
                          <div className="sal-percent-field">
                            <Input type="number" min={0} max={100} inputMode="decimal" className="h-8 text-right"
                              aria-label={t("Avanzamento di {nome}", { nome: f.nome })}
                              value={percentuali[f.id] ?? f.percentuale ?? 0}
                              onChange={(e) => onPercentualeFase(f.id, Math.max(0, Math.min(100, Number(e.target.value) || 0)))} />
                            <span>%</span>
                          </div>
                        </td>
                        <td>100%</td>
                        <td>{Number(f.percentuale) || 0}%</td>
                        <td>{Math.max(0, 100 - (percentuali[f.id] ?? f.percentuale ?? 0))}%</td>
                        <td />
                      </tr>
                    ) : f.sottofasi.map((s) => {
                      const q = quantitaDi?.get(s.id);
                      const dato = avanzate[s.id];
                      const punto = puntoDi(s);
                      const piano = testoPiano(s);
                      if (s.fatta) {
                        return (
                          <tr key={s.id}>
                            <td><span className="text-muted-foreground line-through">{s.name}</span></td>
                            <td colSpan={4} className="text-muted-foreground">{t("Già fatta")}</td>
                            <td />
                          </tr>
                        );
                      }
                      return (
                        <tr key={s.id}>
                          <td>
                            {s.name}
                            {(piano || inRitardo(s)) && (
                              <small className={cn("sal-cell-helper", inRitardo(s) ? "font-medium text-rose-700" : "text-muted-foreground")}>
                                {piano}{inRitardo(s) ? `${piano ? " · " : ""}${t("in ritardo")}` : ""}
                              </small>
                            )}
                          </td>
                          <td>
                            {q ? (
                              <div className="sal-quantity-field">
                                <Input type="number" inputMode="decimal" min={0} step="any" placeholder="0" className="h-8 text-right"
                                  aria-label={t("{nome}: quantità fatta oggi", { nome: s.name })} value={dato?.quantita ?? ""}
                                  onChange={(e) => {
                                    const n = Number(e.target.value);
                                    const vale = e.target.value !== "" && Number.isFinite(n) && n > 0;
                                    onAvanzata(s.id, vale ? { quantita: n } : null);
                                    onLavorata(s.id, vale);
                                  }} />
                              </div>
                            ) : (
                              <div className="sal-percent-field">
                                <Input type="number" min={0} max={100} inputMode="decimal" className="h-8 text-right"
                                  aria-label={t("{nome}: percentuale raggiunta oggi", { nome: s.name })} value={dato?.percentuale ?? ""}
                                  onChange={(e) => {
                                    const testo = e.target.value.trim();
                                    const n = Math.max(0, Math.min(100, Number(testo) || 0));
                                    const vale = testo !== "" && n > (Number(s.percentuale) || 0);
                                    onAvanzata(s.id, vale ? { percentuale: n } : null);
                                    onLavorata(s.id, vale);
                                  }} />
                                <span>%</span>
                              </div>
                            )}
                          </td>
                          <td>{q ? <>{num(q.quantita)} {q.unita ?? ""}</> : "100%"}</td>
                          <td>{q ? num(gia(s, q.quantita)) : `${Number(s.percentuale) || 0}%`}</td>
                          <td className={resta(s, q) <= 0 && q ? "font-medium text-emerald-700" : ""}>
                            {q ? <>{num(resta(s, q))} {q.unita ?? ""}</> : `${Math.max(0, 100 - punto)}%`}
                          </td>
                          <td>
                            <button type="button" aria-pressed={spunte.includes(s.id)} aria-label={t("{nome}: finita", { nome: s.name })}
                              onClick={() => scegli(s, "finita")}
                              className={cn("flex h-8 w-8 items-center justify-center rounded-md border",
                                spunte.includes(s.id) ? "border-emerald-600 bg-emerald-50 text-emerald-900" : "border-border text-muted-foreground")}>
                              <Check className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{t("Valgono quando il rapportino viene approvato, con la data di questo rapportino.")}</p>
    </div>
  );
}
