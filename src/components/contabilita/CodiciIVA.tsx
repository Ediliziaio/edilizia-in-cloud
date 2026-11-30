/**
 * Anagrafica dei codici IVA dell'azienda (30/11/2026).
 *
 * È la base del riepilogo per registro e codice che lo studio stampa: senza un
 * codice per riga non si può dire «questa imposta è indetraibile» né «questo
 * acquisto rientra anche nel registro vendite».
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { UniformSelect } from "@/components/ui/uniform-select";
import { FiscalQueryState } from "@/components/fatturazione/FiscalQueryState";
import { useIvaCodici, type CodiceIvaDaSalvare } from "@/hooks/useIvaCodici";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  etichettaLato,
  etichettaRegime,
  etichettaRegistro,
  LATI_IVA,
  REGIMI_IVA,
  REGISTRI_IVA_CODICE,
  type CodiceIva,
} from "@/lib/contabilita/ivaCodici";

const selectClass =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60";

const VUOTO: CodiceIvaDaSalvare = {
  id: null,
  codice: "",
  descrizione: "",
  aliquota: null,
  lato: "entrambi",
  regime: "imponibile",
  detraibile_percentuale: 100,
  natura_sdi: null,
  registro: null,
  attivo: true,
  norma: null,
};

const daRiga = (c: CodiceIva): CodiceIvaDaSalvare => ({
  id: c.id,
  codice: c.codice,
  descrizione: c.descrizione,
  aliquota: c.aliquota,
  lato: c.lato,
  regime: c.regime,
  detraibile_percentuale: c.detraibile_percentuale,
  natura_sdi: c.natura_sdi,
  registro: c.registro,
  attivo: c.attivo,
  norma: c.norma ?? null,
});

export function CodiciIVA() {
  const t = useT();
  const s = useIvaCodici();
  const [bozza, setBozza] = useState<CodiceIvaDaSalvare | null>(null);
  const [mostraSpenti, setMostraSpenti] = useState(false);

  if (s.isLoading || s.isError)
    return <FiscalQueryState loading={s.isLoading} error={s.isError} onRetry={() => void s.refetch()} />;

  const spenti = s.codici.filter((c) => !c.attivo).length;
  const righe = mostraSpenti ? s.codici : s.codici.filter((c) => c.attivo);
  const off = !s.puoModificare || s.isSalvando;
  const precarica = (): void => void s.precarica().catch((): undefined => undefined);

  return (
    <section className="space-y-3 rounded-xl border bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">{t("Codici IVA")}</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {t(
              "Il riepilogo che il commercialista guarda per primo è per codice, non per aliquota: 4RE è il reverse charge in edilizia, ND10 l'IVA al 10% indetraibile al 100%, ES10 l'esente art. 10. Sulle fatture già registrate il codice si deduce da aliquota, natura e detraibilità.",
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {spenti > 0 && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setMostraSpenti((x) => !x)}>
              {mostraSpenti ? t("Nascondi i disattivati") : t("Mostra i {n} disattivati", { n: String(spenti) })}
            </Button>
          )}
          {s.puoModificare && s.codici.length === 0 && (
            <Button type="button" size="sm" disabled={s.isPrecaricando} onClick={precarica}>
              {s.isPrecaricando ? t("Caricamento…") : t("Carica i codici standard")}
            </Button>
          )}
          {s.puoModificare && s.codici.length > 0 && (
            <>
              <Button type="button" variant="outline" size="sm" disabled={s.isPrecaricando} onClick={precarica}>
                {s.isPrecaricando ? t("Caricamento…") : t("Completa con lo standard")}
              </Button>
              <Button type="button" size="sm" onClick={() => setBozza({ ...VUOTO })}>
                {t("Nuovo codice")}
              </Button>
            </>
          )}
        </div>
      </div>

      {s.codici.length === 0 ? (
        <p className="rounded-lg bg-blue-50 p-3 text-sm">
          {t(
            "Nessun codice. L'insieme standard — 4, 10, 22, 4RE/10RE/22RE, CE22, CS22, ES10, EL15, FCI, ND4/ND10/ND22 — si carica con un clic e poi si modifica.",
          )}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                <th className="py-2 pr-2 font-medium">{t("Codice")}</th>
                <th className="py-2 pr-2 font-medium">{t("Descrizione")}</th>
                <th className="py-2 pr-2 text-right font-medium">{t("Aliq.")}</th>
                <th className="py-2 pr-2 text-right font-medium">{t("Detr.")}</th>
                <th className="py-2 pr-2 font-medium">{t("Regime")}</th>
                <th className="py-2 pr-2 font-medium">{t("Lato")}</th>
                <th className="py-2 pr-2 font-medium">{t("Natura")}</th>
                <th className="py-2 pr-2 font-medium">{t("Anche in vendite")}</th>
                {s.puoModificare && <th className="py-2 text-right font-medium">{t("Azioni")}</th>}
              </tr>
            </thead>
            <tbody>
              {righe.map((c) => (
                <tr key={c.id} className={`border-b last:border-0 ${c.attivo ? "" : "text-muted-foreground"}`}>
                  <td className="py-1.5 pr-2 font-mono font-medium">{c.codice}</td>
                  <td className="py-1.5 pr-2">
                    {t(c.descrizione)}
                    {c.norma && <span className="ml-2 text-xs text-muted-foreground">{c.norma}</span>}
                    {!c.attivo && (
                      <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs">{t("disattivato")}</span>
                    )}
                  </td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{c.aliquota === null ? "—" : `${c.aliquota}%`}</td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{c.detraibile_percentuale}%</td>
                  <td className="py-1.5 pr-2">{t(etichettaRegime(c.regime))}</td>
                  <td className="py-1.5 pr-2">{t(etichettaLato(c.lato))}</td>
                  <td className="py-1.5 pr-2 font-mono text-xs">{c.natura_sdi ?? "—"}</td>
                  <td className="py-1.5 pr-2">{t(etichettaRegistro(c.registro))}</td>
                  {s.puoModificare && (
                    <td className="py-1.5 text-right whitespace-nowrap">
                      <Button type="button" variant="ghost" size="sm" onClick={() => setBozza(daRiga(c))}>
                        {t("Modifica")}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => void s.attiva({ id: c.id, attivo: !c.attivo }).catch((): undefined => undefined)}
                      >
                        {c.attivo ? t("Disattiva") : t("Riattiva")}
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!s.puoModificare && s.codici.length > 0 && (
        <p className="text-sm text-muted-foreground">{t("Solo l'amministrazione può modificarli.")}</p>
      )}

      {bozza && (
        <form
          className="space-y-3 rounded-lg border bg-muted/30 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void s
              .salva(bozza)
              .then(() => setBozza(null))
              .catch((): undefined => undefined);
          }}
        >
          <p className="text-sm font-medium">
            {bozza.id ? t("Modifica del codice {codice}", { codice: bozza.codice }) : t("Nuovo codice IVA")}
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <Label htmlFor="codice-iva-sigla">{t("Codice")}</Label>
              <Input
                id="codice-iva-sigla"
                required
                maxLength={10}
                disabled={off}
                className="font-mono"
                value={bozza.codice}
                onChange={(e) => setBozza({ ...bozza, codice: e.target.value.toUpperCase() })}
              />
            </div>
            <div className="space-y-1 sm:col-span-1 lg:col-span-3">
              <Label htmlFor="codice-iva-descrizione">{t("Descrizione")}</Label>
              <Input
                id="codice-iva-descrizione"
                required
                maxLength={160}
                disabled={off}
                value={bozza.descrizione}
                onChange={(e) => setBozza({ ...bozza, descrizione: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="codice-iva-aliquota">{t("Aliquota (%)")}</Label>
              <Input
                id="codice-iva-aliquota"
                type="number"
                min={0}
                max={100}
                step="0.01"
                disabled={off}
                placeholder={t("Nessuna")}
                value={bozza.aliquota ?? ""}
                onChange={(e) =>
                  setBozza({
                    ...bozza,
                    aliquota: e.target.value === "" ? null : Math.min(100, Math.max(0, Number(e.target.value))),
                  })
                }
              />
              <p className="text-xs text-muted-foreground">{t("Vuota per esenti, esclusi e fuori campo.")}</p>
            </div>
            <div className="space-y-1">
              <Label htmlFor="codice-iva-regime">{t("Regime")}</Label>
              <UniformSelect
                id="codice-iva-regime"
                className={selectClass}
                disabled={off}
                value={bozza.regime}
                onChange={(e) => setBozza({ ...bozza, regime: e.target.value as CodiceIvaDaSalvare["regime"] })}
              >
                {REGIMI_IVA.map((r) => (
                  <option key={r.valore} value={r.valore}>
                    {t(r.etichetta)}
                  </option>
                ))}
              </UniformSelect>
            </div>
            <div className="space-y-1">
              <Label htmlFor="codice-iva-lato">{t("Dove si usa")}</Label>
              <UniformSelect
                id="codice-iva-lato"
                className={selectClass}
                disabled={off}
                value={bozza.lato}
                onChange={(e) => setBozza({ ...bozza, lato: e.target.value as CodiceIvaDaSalvare["lato"] })}
              >
                {LATI_IVA.map((l) => (
                  <option key={l.valore} value={l.valore}>
                    {t(l.etichetta)}
                  </option>
                ))}
              </UniformSelect>
            </div>
            <div className="space-y-1">
              <Label htmlFor="codice-iva-detraibile">{t("Imposta detraibile (%)")}</Label>
              <Input
                id="codice-iva-detraibile"
                type="number"
                min={0}
                max={100}
                step="0.01"
                disabled={off}
                value={bozza.detraibile_percentuale}
                onChange={(e) =>
                  setBozza({
                    ...bozza,
                    detraibile_percentuale: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                  })
                }
              />
              <p className="text-xs text-muted-foreground">{t("0 = indetraibile al 100% (i codici ND).")}</p>
            </div>
            <div className="space-y-1">
              <Label htmlFor="codice-iva-natura">{t("Natura SDI")}</Label>
              <Input
                id="codice-iva-natura"
                disabled={off}
                placeholder="N6.7"
                className="font-mono"
                value={bozza.natura_sdi ?? ""}
                onChange={(e) => setBozza({ ...bozza, natura_sdi: e.target.value.trim().toUpperCase() || null })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="codice-iva-norma">{t("Norma (titolo di inapplicabilità)")}</Label>
              <Input
                id="codice-iva-norma"
                disabled={off}
                maxLength={160}
                placeholder="art. 10 DPR 633/1972"
                value={bozza.norma ?? ""}
                onChange={(e) => setBozza({ ...bozza, norma: e.target.value || null })}
              />
              <p className="text-xs text-muted-foreground">
                {t("Stampata nel registro IVA accanto al titolo, per le operazioni senza imposta. Vuota se non c'è un articolo: non se ne inventa uno.")}
              </p>
            </div>
            <div className="space-y-1">
              <Label htmlFor="codice-iva-registro">{t("Anche nel registro vendite")}</Label>
              <UniformSelect
                id="codice-iva-registro"
                className={selectClass}
                disabled={off}
                value={bozza.registro ?? ""}
                onChange={(e) =>
                  setBozza({ ...bozza, registro: (e.target.value || null) as CodiceIvaDaSalvare["registro"] })
                }
              >
                <option value="">{t("No, solo nel registro del suo lato")}</option>
                {REGISTRI_IVA_CODICE.map((r) => (
                  <option key={r.valore} value={r.valore}>
                    {t(r.etichetta)}
                  </option>
                ))}
              </UniformSelect>
              <p className="text-xs text-muted-foreground">
                {t("Il doppio passaggio del reverse charge e delle integrazioni intra.")}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={bozza.attivo} disabled={off} onCheckedChange={(x) => setBozza({ ...bozza, attivo: x })} />
              {t("Attivo")}
            </label>
            <div className="flex items-center gap-2">
              <Button type="button" variant="ghost" disabled={s.isSalvando} onClick={() => setBozza(null)}>
                {t("Annulla")}
              </Button>
              <Button type="submit" disabled={off}>
                {s.isSalvando ? t("Salvataggio…") : bozza.id ? t("Aggiorna codice") : t("Crea codice")}
              </Button>
            </div>
          </div>
        </form>
      )}
    </section>
  );
}
