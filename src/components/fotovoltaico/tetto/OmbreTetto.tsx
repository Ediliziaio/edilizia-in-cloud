import { Building2, Trash2, TreeDeciduous } from "lucide-react";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import type { DisegnoCommercialeFv, OstacoloFv, VicinoFv } from "../../../../supabase/functions/_shared/fvDisegnoCommerciale";
import { esposizioneFalde } from "../../../../supabase/functions/_shared/fvSoleTetto";
import { haOmbreDisegnate } from "../../../../supabase/functions/_shared/fvOmbreTetto";
import { ombreCalcolate } from "@/lib/fotovoltaico/soleDisegno";
import { CampoNumero } from "./CampoNumero";
import { DIREZIONI, nomeDirezione } from "./direzioni";

const TIPI: ReadonlyArray<readonly [NonNullable<OstacoloFv["tipo"]>, string]> = [
  ["camino", "Camino"], ["abbaino", "Abbaino"], ["antenna", "Antenna"], ["lucernario", "Lucernario"], ["impianto", "Impianto"],
];
const NUOVI: Record<VicinoFv["tipo"], Omit<VicinoFv, "id" | "tipo">> = {
  albero: { azimut: 180, distanza: 5, altezza: 10, larghezza: 5 },
  edificio: { azimut: 180, distanza: 10, altezza: 12, larghezza: 12 },
};

/** Camini, alberi e palazzi con le loro altezze: la perdita dell'anno esce da qui e va nel conto. */
export function OmbreTetto({ piano, modificabile, latitudine, perditaUsata, scrittaAMano = false, salva, aggiungiOstacolo }: {
  piano: DisegnoCommercialeFv; modificabile: boolean; latitudine?: number | null; perditaUsata?: number | null; scrittaAMano?: boolean;
  salva: (p: DisegnoCommercialeFv) => void; aggiungiOstacolo: () => void;
}) {
  const t = useT();
  const percento = (n: number) => `${(n * 100).toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%`;
  const vicini = piano.vicini ?? [], ombre = haOmbreDisegnate(piano), esito = ombre ? ombreCalcolate(piano, latitudine) : null;
  const manuale = ombre && (piano.ombre === "manuale" || scrittaAMano);
  const cambiaVicino = (id: string, patch: Partial<VicinoFv>) => salva({ ...piano, vicini: vicini.map((v) => v.id === id ? { ...v, ...patch } : v) });
  const cambiaOstacolo = (id: string, patch: Partial<OstacoloFv>) => salva({ ...piano, ostacoli: piano.ostacoli.map((o) => o.id === id ? { ...o, ...patch } : o) });
  const aggiungi = (tipo: VicinoFv["tipo"]) => {
    let n = vicini.length + 1;
    while (vicini.some((v) => v.id === `vicino-${n}`)) n++;
    salva({ ...piano, vicini: [...vicini, { id: `vicino-${n}`, tipo, ...NUOVI[tipo] }] });
  };
  const conCalcolo = () => salva({ ...piano, ombre: "calcolata" });

  return <>
    <div className="fv-roof-control-section fv-shade-result" role="status">
      <span>{t("Energia persa in un anno per le ombre")}</span>
      <strong>{manuale ? percento(perditaUsata ?? 0) : esito ? percento(esito.perdita) : ombre ? "—" : percento(perditaUsata ?? 0)}</strong>
      {manuale ? <><p className="fv-roof-hint">{t("Valore scritto a mano.")} {esito && t("Dal disegno risulta {n}.", { n: percento(esito.perdita) })}</p>
        {modificabile && esito && <button type="button" onClick={conCalcolo}>{t("Usa il valore del disegno")}</button>}</>
        : !ombre ? <p className="fv-roof-hint">{t("Aggiungi camini, alberi e palazzi vicini: la perdita si calcola da sola e finisce nel conto.")}</p>
          : esito ? <p className="fv-roof-hint">{t("Stima sul sole di tutto l’anno, già tolta dalla resa del preventivo.")}</p>
            : <p className="fv-roof-hint fv-roof-hint-warn">{!piano.pannelli.length ? t("Disponi prima i pannelli.") : esposizioneFalde(piano) ? t("Con questo tetto la perdita va scritta a mano, sotto il disegno.") : t("Indica prima da che parte guarda il tetto, nella scheda Tetto.")}</p>}
    </div>
    <div className="fv-roof-control-section"><h4><span>{t("Intorno alla casa")}</span></h4>
      {vicini.map((v) => <div className="fv-shade-item" key={v.id}>
        <div><strong>{v.tipo === "albero" ? <TreeDeciduous size={14}/> : <Building2 size={14}/>}{t(v.tipo === "albero" ? "Albero" : "Edificio")}</strong>
          <UniformSelect aria-label={t("Direzione dell’ostacolo")} value={String(v.azimut)} disabled={!modificabile} onChange={(e) => cambiaVicino(v.id, { azimut: Number(e.target.value) })}>
            {!DIREZIONI.some(([a]) => a === v.azimut) && <option value={String(v.azimut)}>{t(nomeDirezione(v.azimut))} {v.azimut}°</option>}
            {DIREZIONI.map(([a, nome]) => <option key={a} value={String(a)}>{t(nome)}</option>)}
          </UniformSelect>
          {modificabile && <button type="button" aria-label={t("Rimuovi")} onClick={() => salva({ ...piano, vicini: vicini.filter((q) => q.id !== v.id) })}><Trash2 size={13}/></button>}</div>
        <div className="fv-pose-inputs">
          <label>{t("Dista m")}<CampoNumero etichetta={t("Distanza (m)")} valore={v.distanza} min={0} max={200} passo={.5} disabled={!modificabile} onCambia={(distanza) => cambiaVicino(v.id, { distanza })}/></label>
          <label>{t("Alto m")}<CampoNumero etichetta={t("Altezza (m)")} valore={v.altezza} min={.5} max={150} passo={.5} disabled={!modificabile} onCambia={(altezza) => cambiaVicino(v.id, { altezza })}/></label>
          <label>{t("Largo m")}<CampoNumero etichetta={t("Larghezza (m)")} valore={v.larghezza} min={.5} max={200} passo={.5} disabled={!modificabile} onCambia={(larghezza) => cambiaVicino(v.id, { larghezza })}/></label>
        </div>
      </div>)}
      {modificabile && vicini.length < 20 && <div className="fv-roof-orient">
        <button type="button" onClick={() => aggiungi("albero")}><TreeDeciduous size={15}/>{t("Albero")}</button>
        <button type="button" onClick={() => aggiungi("edificio")}><Building2 size={15}/>{t("Edificio")}</button>
      </div>}
    </div>
    <div className="fv-roof-control-section"><h4><span>{t("Sul tetto")}</span></h4>
      {piano.ostacoli.map((o) => <div className="fv-shade-item" key={o.id}><div>
        <UniformSelect aria-label={t("Tipo di ostacolo")} value={o.tipo ?? ""} disabled={!modificabile} onChange={(e) => cambiaOstacolo(o.id, { tipo: (e.target.value || undefined) as OstacoloFv["tipo"] })}>
          {!TIPI.some(([v]) => v === o.tipo) && <option value={o.tipo ?? ""}>{t("Ostacolo")}</option>}
          {TIPI.map(([v, nome]) => <option key={v} value={v}>{t(nome)}</option>)}
        </UniformSelect>
        <label>{t("Alto m")}<CampoNumero etichetta={t("Altezza dell’ostacolo (m)")} valore={o.altezza ?? 0} min={0} max={30} disabled={!modificabile} onCambia={(altezza) => cambiaOstacolo(o.id, { altezza })}/></label>
        {modificabile && <button type="button" aria-label={t("Rimuovi")} onClick={() => salva({ ...piano, ostacoli: piano.ostacoli.filter((q) => q.id !== o.id) })}><Trash2 size={13}/></button>}
      </div></div>)}
      {modificabile && <button type="button" onClick={aggiungiOstacolo}>{t("Metti un camino sul disegno")}</button>}
    </div>
  </>;
}
