import { ContrattiDittaTabella } from "./ContrattiDittaTabella";
import { IndicatoriDitta } from "./IndicatoriDitta";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useState } from "react";
import { AlertCircle, ArrowRight, CheckCircle2 } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";
import { useQuadroDitta } from "./ContrattiSubappalto";
import { euroSub } from "@/lib/subappaltatori/lavoriMisure";

export function QuadroDitta({ subId, apri, documenti, durc }: {
  subId: string;
  apri: (id: string, sezione: "documenti" | "fatture" | "panoramica") => void;
  documenti: () => void;
  durc: string | null;
}) {
  const t = useT();
  const { righe, sal = [], attesa, errore, riprova } = useQuadroDitta(subId);
  const [tutte, setTutte] = useState(false);
  if (errore) {
    return (
      <div role="alert">
        {t("Riepilogo non disponibile")}{" "}
        <Button variant="outline" onClick={riprova}>{t("Riprova")}</Button>
      </div>
    );
  }
  if (attesa) return <p role="status">{t("Caricamento riepilogo…")}</p>;
  const importo = (n: number) =>
    Number.isFinite(n) ? euroSub(n) : t("Dato non disponibile");
  const totale = (campo: "valore" | "pagato" | "daPagare") =>
    importo(righe.reduce((a, r) => a + r.riepilogo[campo], 0));
  const dati: [string, string][] = [
    [
      t("Contratti attivi"),
      String(righe.filter((r) => r.contratto.stato === "attivo").length) +
      " / " + righe.length,
    ],
    [t("Valore con oneri"), totale("valore")],
    [t("Pagato sui SAL"), totale("pagato")],
    [t("Da pagare sui SAL"), totale("daPagare")],
  ];
  const azioni = durc
    ? [{
      titolo: durc,
      nota: t("Documenti della ditta"),
      azione: t("Gestisci DURC"),
      vai: documenti,
    }]
    : [];
  for (
    const { contratto: c, riepilogo: r, firma } of [...righe].sort((a, b) =>
      Number(b.contratto.stato === "attivo") -
      Number(a.contratto.stato === "attivo")
    )
  ) {
    const nota = [
      c.numero_contratto,
      c.commessa?.order_code,
      c.descrizione_lavori,
    ].filter(Boolean).join(" · ");
    for (const titolo of r.avvisi) {
      azioni.push({
        titolo,
        nota,
        azione: t("Verifica contabilità"),
        vai: () => apri(c.id, "fatture"),
      });
    }
    if (
      !c.senza_documento &&
      (firma === "da_firmare" || firma === "non_disponibile")
    ) {
      azioni.push({
        titolo: firma === "da_firmare"
          ? t("Firma non registrata")
          : t("Stato firma non disponibile"),
        nota,
        azione: t("Verifica firma"),
        vai: () => apri(c.id, "documenti"),
      });
    }
    if (
      c.stato === "completato" && (r.daPagare > 0 || r.ritenuteTrattenute > 0)
    ) {
      azioni.push({
        titolo: t("Lavori conclusi con pagamenti o ritenute aperti"),
        nota,
        azione: t("Apri contratto"),
        vai: () => apri(c.id, "panoramica"),
      });
    }
  }
  const completati = righe.filter((x) => x.contratto.stato === "completato");
  const conDate = completati.filter(({ contratto: c }) =>
    c.data_fine_effettiva && c.data_fine_prevista
  );
  const puntuali = conDate.filter(({ contratto: c }) =>
    c.data_fine_effettiva! <= c.data_fine_prevista!
  );
  const eventi = righe.flatMap(({ contratto: c }) => [
    { data: c.created_at, label: t("Contratto creato"), c },
    { data: c.firmato_il, label: t("Firma registrata"), c },
    { data: c.data_fine_effettiva, label: t("Fine lavori"), c },
    ...sal.filter((x) => x.contratto_id === c.id).flatMap((x) => [
      {
        data: x.data_emissione,
        label: t("Emissione SAL") + " #" + x.numero_sal,
        c,
      },
      {
        data: x.data_pagamento,
        label: t("Pagamento SAL") + " #" + x.numero_sal,
        c,
      },
    ]),
  ]).filter((e) => e.data).sort((a, b) =>
    String(b.data).localeCompare(String(a.data))
  );
  return (
    <section className="min-w-0 space-y-4 max-sm:space-y-3">
      {righe.length > 0 && <IndicatoriDitta dati={dati} />}
      {righe.length > 0 && (
        <section aria-label={t("Contratti della ditta")} className="overflow-hidden rounded-xl border bg-card">
          <h3 className="px-3 py-2.5 text-[13px] font-bold text-[color:var(--blu)] dark:text-white">{t("Contratti della ditta")}</h3>
          <ContrattiDittaTabella onApri={(cid) => apri(cid, "panoramica")}
            righe={[...righe].sort((a, b) => Number(b.contratto.stato === "attivo") - Number(a.contratto.stato === "attivo"))} />
        </section>
      )}
      <Card>
        <CardHeader className="p-3">
          <CardTitle className="flex items-center gap-2 text-[13px] font-bold">
            {azioni.length
              ? (
                <>
                  <AlertCircle className="size-4 text-orange-700 dark:text-orange-300" />
                  {t("Da verificare")} · {azioni.length}
                </>
              )
              : (
                <>
                  <CheckCircle2 className="size-4 text-green-700" />
                  {righe.length
                    ? t("Nessuna verifica segnalata")
                    : t("Nessun contratto registrato")}
                </>
              )}
          </CardTitle>
        </CardHeader>
        <CardContent className="px-3 pb-3 pt-0">
          {azioni.slice(0, tutte ? undefined : 3).map((a, i) => (
            <div
              key={i}
              className="flex flex-wrap items-center justify-between gap-2 border-t py-2"
            >
              <div className="min-w-0 flex-1 basis-64">
                <p className="text-[13px] font-medium">{a.titolo}</p>
                <p className="break-words text-xs text-muted-foreground">
                  {a.nota}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="h-8 max-sm:w-full"
                onClick={a.vai}
              >
                {a.azione}
                <ArrowRight className="ml-2 size-4" />
              </Button>
            </div>
          ))}
          {azioni.length > 3 && (
            <Button
              variant="link"
              aria-expanded={tutte}
              onClick={() => setTutte(!tutte)}
            >
              {tutte ? t("Mostra meno") : t("Vedi tutte le verifiche")}
            </Button>
          )}
          {righe.length > 0 && (
            <details className="border-t pt-3 text-sm">
              <summary className="cursor-pointer rounded-lg bg-muted/40 px-3 py-2.5 font-semibold hover:bg-muted">
                {t("Chiusura e storico lavori")}
              </summary>
              <div className="mt-3 grid gap-4 md:grid-cols-2">
                <div>
                  <p>
                    {t("Conclusi entro la data prevista")} · {conDate.length
                      ? puntuali.length + " / " + conDate.length
                      : t("Date insufficienti")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t("Lavori conclusi senza entrambe le date")} ·{" "}
                    {completati.length - conDate.length}
                  </p>
                  {completati.map(({ contratto: c, riepilogo: r, firma }) => (
                    <button
                      type="button"
                      className="mt-3 block w-full space-y-1.5 rounded-lg border bg-background p-4 text-left tabular-nums hover:bg-muted"
                      key={c.id}
                      onClick={() => apri(c.id, "panoramica")}
                    >
                      <strong>
                        {c.numero_contratto || c.descrizione_lavori} ›
                      </strong>
                      <p>
                        {c.senza_documento
                          ? t("Senza contratto scritto")
                          : firma === "firmato"
                          ? t("Firma registrata")
                          : t("Firma da controllare")}
                      </p>
                      <p>{t("Residuo lavori")} · {importo(r.residuo)}</p>
                      <p>{t("Da pagare sui SAL")} · {importo(r.daPagare)}</p>
                      <p>
                        {t("Ritenute trattenute")} ·{" "}
                        {importo(r.ritenuteTrattenute)}
                      </p>
                      <p>
                        {t("Maturato da fatturare")} ·{" "}
                        {importo(r.maturatoNonFatturato)}
                      </p>
                    </button>
                  ))}
                </div>
                <ol className="max-h-64 overflow-y-auto rounded-lg border px-3">
                  {eventi.map(({ data, label, c }, i) => (
                    <li key={i}>
                      <button
                        className="w-full border-b py-2 text-left hover:bg-muted"
                        onClick={() => apri(c.id, "panoramica")}
                      >
                        <small className="block text-muted-foreground">
                          {data!.slice(0, 10).split("-").reverse().join("/")} ·
                          {" "}
                          {c.numero_contratto}
                        </small>
                        {label}
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
            </details>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
