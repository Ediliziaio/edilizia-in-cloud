import { UniformSelect } from "@/components/ui/uniform-select";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { disponiModuliOttimizzati, type DisegnoCommercialeFv } from "../../../../supabase/functions/_shared/fvDisegnoCommerciale";
import { aspettoTettoFv, coperturaValidaFv, copertureFv } from "../../../../supabase/functions/_shared/fvAspettoTetto";
import { profiloFalda } from "../../../../supabase/functions/_shared/fvProfiloFalda";
import { esposizioneFalde, faldePerSole, orientaFalda, resaRelativaFalda } from "../../../../supabase/functions/_shared/fvSoleTetto";
import { CampoNumero } from "./CampoNumero";
import { DIREZIONI, nomeDirezione } from "./direzioni";

const PENDENZA = 20;

/** Direzione, pendenza e altezza del tetto: da qui dipendono la resa, le ombre e la vista della casa. */
export function DatiTetto({ piano, modificabile, latitudine, salva }: {
  piano: DisegnoCommercialeFv; modificabile: boolean; latitudine?: number | null; salva: (p: DisegnoCommercialeFv) => void;
}) {
  const t = useT();
  const pendenza = piano.schema3d?.pendenza ?? PENDENZA, invertita = piano.schema3d?.invertita ?? false;
  const inclinata = !piano.rilievo && !piano.industriale && !piano.mappa;
  const cambia3d = (patch: Partial<NonNullable<DisegnoCommercialeFv["schema3d"]>>) =>
    ({ ...piano, schema3d: { altezza: 8, pendenza: PENDENZA, ...piano.schema3d, ...patch } });
  const cambiaPendenza = (n: number, verso = invertita) => salva(cambia3d({ pendenza: n, invertita: verso }));
  const esposte = esposizioneFalde(piano);
  const soloLettura = !!piano.mappa || !!piano.rilievo;
  const mostraDirezione = !!piano.mappa || ((!piano.rilievo || !!esposte?.some((e) => e.inclinazione > 0)) && (!piano.industriale || piano.industriale.posa === "aderente") && (pendenza > 0 || !!piano.rilievo));
  const resa = (azimut: number, inclinazione: number) => Math.round(resaRelativaFalda(azimut, inclinazione, latitudine ?? piano.mappa?.origine.lat ?? 42) * 100);

  const migliore = esposte ? faldePerSole(piano, piano.falde)[0] : undefined;
  const voto = (id: string) => { const e = esposte!.find((f) => f.faldaId === id)!; return resa(e.azimut, e.inclinazione); };
  const suAltra = migliore && piano.pannelli.some((p) => p.faldaId !== migliore.id && voto(p.faldaId) + 2 < voto(migliore.id))
    ? disponiModuliOttimizzati({ ...piano, pannelli: [] }, piano.pannelli.length) : null;
  const guadagna = suAltra && suAltra.pannelli.length >= piano.pannelli.length &&
    suAltra.pannelli.filter((p) => p.faldaId === migliore!.id).length > piano.pannelli.filter((p) => p.faldaId === migliore!.id).length;

  return <>
    {mostraDirezione && <div className="fv-roof-control-section"><h4><span>{t("Da che parte guarda")}</span></h4>
      <div className="fv-exposure">{piano.falde.map((f) => {
        const e = esposte?.find((v) => v.faldaId === f.id), azimut = soloLettura ? e?.azimut : f.azimut;
        const scelta = azimut === undefined ? "" : String(azimut), esatta = DIREZIONI.some(([a]) => a === azimut);
        return <div key={f.id}>
          <span>{f.nome}</span>
          {soloLettura ? <strong>{azimut === undefined ? "—" : `${t(nomeDirezione(azimut))} · ${Math.round(e!.inclinazione)}°`}</strong>
            : <UniformSelect aria-label={t("Direzione di {falda}", { falda: f.nome })} value={scelta} disabled={!modificabile}
                onChange={(ev) => { if (ev.target.value !== "") salva(orientaFalda(piano, f.id, Number(ev.target.value))); }}>
                {azimut === undefined && <option value="">{t("Scegli")}</option>}
                {azimut !== undefined && !esatta && <option value={scelta}>{t(nomeDirezione(azimut))} {Math.round(azimut)}°</option>}
                {DIREZIONI.map(([a, nome]) => <option key={a} value={String(a)}>{t(nome)}</option>)}
              </UniformSelect>}
          <output title={t("Resa rispetto a un tetto rivolto a sud")}>{e ? `${resa(e.azimut, e.inclinazione)}%` : "—"}</output>
        </div>;
      })}</div>
      {!esposte && <p className="fv-roof-hint fv-roof-hint-warn">{t("Finché non lo indichi, il conto usa un tetto a sud con 30° di pendenza.")}</p>}
      {guadagna && modificabile && <button type="button" onClick={() => salva(suAltra)}>{t("Sposta i pannelli su {falda}: rende di più", { falda: migliore!.nome })}</button>}
    </div>}
    {(!piano.rilievo || !!piano.mappa || inclinata) && <div className="fv-roof-control-section"><h4><span>{t("Pendenza e altezza")}</span></h4>
      <div className="fv-roof-measures">
        {!piano.rilievo && !piano.mappa && <label>{t("Pendenza")} <span>°</span>
          <CampoNumero etichetta="Pendenza schema 3D" valore={pendenza} min={0} max={75} passo={1} disabled={!modificabile} onCambia={(n) => cambiaPendenza(n)}/></label>}
        {(!piano.rilievo || !!piano.mappa) && <label>{t("Altezza gronda")} <span>m</span>
          <CampoNumero etichetta={t("Altezza gronda (m)")} valore={piano.schema3d?.altezza ?? 8} min={2} max={150} passo={.5} disabled={!modificabile} onCambia={(altezza) => salva(cambia3d({ altezza }))}/></label>}
      </div>
      {inclinata && <div className="fv-roof-orient">
        <button type="button" disabled={!modificabile} aria-pressed={pendenza === 0} onClick={() => cambiaPendenza(0)}>{t("Piano")}</button>
        {([[false, profiloFalda(piano).doppia ? "Verso l’esterno" : "Scende verso l’alto"], [true, profiloFalda(piano).doppia ? "Verso l’interno" : "Scende verso il basso"]] as const).map(([v, nome]) =>
          <button key={String(v)} type="button" disabled={!modificabile} aria-pressed={pendenza > 0 && invertita === v} onClick={() => cambiaPendenza(pendenza || PENDENZA, v)}>{t(nome)}</button>)}
      </div>}
      {(!piano.rilievo || !!piano.mappa) && <label className="fv-roof-label">{t("Copertura")}
        <UniformSelect aria-label={t("Copertura della vista illustrativa")} value={aspettoTettoFv(piano.schema3d?.copertura, !!piano.industriale).tipo} disabled={!modificabile}
          onChange={(e) => { const copertura = e.target.value; if (coperturaValidaFv(copertura)) salva(cambia3d({ copertura })); }}>
          {copertureFv.map((c) => <option key={c.valore} value={c.valore}>{t(c.nome)}</option>)}
        </UniformSelect></label>}
    </div>}
  </>;
}
