import { useEffect, useState } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { descrizioneRiga } from "@/lib/paghe/riepilogoF24";
import type { PassoPrimaNota } from "@/lib/paghe/spiegaBlocchi";
import { ScartoPaghe } from "../BusteSospese";
import { RettificaF24 } from "../RettificaF24";
import { MessaggioServer } from "./MessaggioServer";
import { euro, type Doc, type Preview, type Riga } from "./tipi";

/** Lo stato del pagamento a parole, come nella scheda degli F24. */
const STATO_F24: Record<string, string> = { da_pagare: "Da pagare", parziale: "Pagato in parte", pagata: "Pagato", annullata: "Annullato" };

/** «6009 · IVA mensile · 2026»: codice, nome come sul modello e periodo. */
const nomeAltro = (r: NonNullable<Preview["altri"]>[number]) =>
  [
    r.sezione === "inps" ? "INPS " + (r.causale ?? "") : r.sezione !== "inail" && r.codice,
    descrizioneRiga({ ...r, id: "", ente: null, mese: null, anno: null, debito: Math.max(r.cent, 0), credito: Math.max(-r.cent, 0) }),
    r.mese && r.anno ? String(r.mese).padStart(2, "0") + "/" + r.anno : r.anno,
  ]
    .filter(Boolean)
    .join(" · ");

/**
 * Passo 2: le voci lette dal PDF, una riga ciascuna, con il PDF a fianco su schermo largo. Qui si
 * vedono anche i blocchi dell'anteprima (spiegati, con il passo che li risolve) e il confronto
 * con l'F24 del mese, con la rettifica guidata quando serve.
 */
export function PassoVoci({
  company,
  anno,
  mese,
  file,
  p,
  rows,
  netti,
  diagnosi,
  f24,
  mancanti,
  onPasso,
  onRettificaFatta,
  onEsporta,
  caricaPdf,
}: {
  company: string;
  anno: number;
  mese: number;
  file: Doc;
  p: Preview;
  rows: Riga[];
  netti: number;
  diagnosi?: { totale: number; mancanti: number };
  f24: string;
  mancanti: number;
  onPasso: (passo: PassoPrimaNota) => void;
  onRettificaFatta: () => void;
  onEsporta: () => void;
  /** Il PDF in base64: quello appena caricato, o l'originale salvato. Null se non disponibile. */
  caricaPdf: () => Promise<string | null>;
}) {
  const t = useT();
  const [pdf, setPdf] = useState<string | null>(null);
  const [erPdf, setErPdf] = useState("");
  useEffect(() => () => {
    if (pdf) URL.revokeObjectURL(pdf);
  }, [pdf]);
  const dare = rows.reduce((v, r) => v + Math.max(0, r.cent), 0);
  const avere = rows.reduce((v, r) => v - Math.min(0, r.cent), 0);
  const saldo = rows.reduce(
    (n, r) => n + (["costo", "ricavo"].includes(r.natura) ? r.cent : 0),
    0,
  );
  // Il dettaglio F24 si apre da solo solo se c'è qualcosa da fare; il resto è a un clic.
  const apriF24 = !p.coerente || p.creditiErario > 0;
  async function mostraPdf() {
    if (pdf) {
      setPdf(null);
      return;
    }
    setErPdf("");
    try {
      const b = await caricaPdf();
      if (!b) throw new Error();
      setPdf(
        URL.createObjectURL(
          new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], {
            type: "application/pdf",
          }),
        ),
      );
    } catch {
      setErPdf(t("PDF non disponibile: ricaricalo al passo 1 per vederlo qui."));
    }
  }
  const pagamento = p.pagamento
    ? [
        t(STATO_F24[p.pagamento.stato] ?? p.pagamento.stato),
        p.pagamento.pagato > 0 && formatCurrency(p.pagamento.pagato),
        p.pagamento.collegato ? t("prima nota collegata") : t("collegamento da verificare"),
      ]
        .filter(Boolean)
        .join(" · ")
    : t("Scadenza F24 non collegata");
  return (
    <section aria-label={t("Controlla le voci")} className="space-y-3">
      {!!p.blocchi?.length && (
        <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/50 p-3">
          <strong>{t("Da risolvere prima di registrare")}</strong>
          {p.blocchi.map((b) => (
            <MessaggioServer key={b} testo={b} tono="avviso" onPasso={onPasso} />
          ))}
        </div>
      )}
      {!!p.scarto && (
        <ScartoPaghe
          company={company}
          anno={anno}
          mese={mese}
          netti={netti}
          diagnosi={diagnosi}
          pdf={file.nota.netto}
        />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <strong>
          {t("Voci del prospetto · {n}", { n: String(rows.length) })}
        </strong>
        {mancanti > 0 && (
          <button
            type="button"
            className="font-medium text-primary"
            onClick={() => onPasso("Conti")}
          >
            {t("Conti da associare · {n}", { n: String(mancanti) })}
          </button>
        )}
        <button
          type="button"
          className="ml-auto text-sm text-muted-foreground hover:text-foreground"
          onClick={onEsporta}
        >
          {t("Esporta CSV")}
        </button>
        {file.nota.formato === "modello" ? (
          <span className="text-sm text-muted-foreground">
            {t("Dal modello Excel del consulente")}
          </span>
        ) : (
          <button
            type="button"
            className="text-sm text-primary"
            onClick={() => void mostraPdf()}
          >
            {pdf ? t("Nascondi il PDF") : t("Mostra il PDF a fianco")}
          </button>
        )}
      </div>
      {erPdf && <p className="text-amber-800">{erPdf}</p>}
      <div className={pdf ? "grid gap-3 lg:grid-cols-2" : ""}>
        <div className="max-h-[55vh] overflow-auto rounded-lg border">
          <table className="w-full text-xs sm:text-sm text-left tabular-nums [&_td]:px-2 [&_td]:py-1 [&_th]:px-2 [&_th]:py-1.5">
            <thead className="sticky top-0 bg-muted text-xs">
              <tr>
                <th>{t("Voce")}</th>
                <th className="text-right">{t("Dare")}</th>
                <th className="text-right">{t("Avere")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr className="border-t" key={r.key}>
                  <td>{r.nome}</td>
                  <td className="text-right">{r.cent > 0 ? euro(r.cent) : ""}</td>
                  <td className="text-right">{r.cent < 0 ? euro(-r.cent) : ""}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="sticky bottom-0 bg-background">
              <tr
                className="border-t font-semibold"
                title={t("Saldo economico {saldo}", { saldo: euro(saldo) })}
              >
                <td>{t("Totale di tutte le voci")}</td>
                <td className="text-right">{euro(dare)}</td>
                <td className="text-right">{euro(avere)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        {pdf && (
          <iframe
            title={t("PDF del consulente")}
            src={pdf}
            className="h-[55vh] w-full rounded-lg border"
          />
        )}
      </div>
      <details open={apriF24} className="rounded-lg border px-3 py-2">
        <summary className="cursor-pointer text-sm">
          <span className={p.coerente ? "font-medium" : "font-medium text-amber-800"}>
            {p.coerente ? t("F24 · importi coerenti") : t("F24 da verificare")}
          </span>
          <span className="text-muted-foreground"> · {pagamento}</span>
        </summary>
        <div className="mt-2 space-y-2">
          <dl className="divide-y tabular-nums">
            <div className="flex justify-between py-2">
              <dt>{t("Crediti F24 ancora in Avere sul conto 13.12")}</dt>
              <dd>{euro(p.creditiErario ?? 0)}</dd>
            </div>
            <div className="flex justify-between py-2">
              <dt>{t("Debito collaboratori meno CXX dell’F24")}</dt>
              <dd>{euro(p.residuoCxx ?? 0)}</dd>
            </div>
            {p.quotaInailCxx != null && (
              <div className="flex justify-between py-2 text-muted-foreground">
                <dt>
                  {t("di cui quota INAIL {importo} e arrotondamento F24", {
                    importo: euro(p.quotaInailCxx),
                  })}
                </dt>
                <dd>{euro(-(p.arrotondamentoCxx ?? 0))}</dd>
              </div>
            )}
          </dl>
          {!!f24 && (p.creditiErario > 0 || !!p.pagamento?.collegato) && (
            <RettificaF24 company={company} f24={f24} onFatto={onRettificaFatta} />
          )}
          <div className="max-h-[42vh] overflow-auto rounded-lg border">
            <table className="w-full text-xs sm:text-sm text-right tabular-nums [&_td]:p-2">
              <thead className="sticky top-0 z-10 bg-muted text-xs [&_th]:p-2">
                <tr>
                  <th className="text-left">{t("Codice")}</th>
                  <th>{t("Prospetto")}</th>
                  <th>F24</th>
                </tr>
              </thead>
              <tbody>
                {Array.from(
                  new Set([
                    ...Object.keys(p.attesi ?? {}),
                    ...Object.keys(p.tributi ?? {}),
                  ]),
                ).map((k) => (
                  <tr
                    className={"border-t" + (p.diverse?.includes(k) ? " font-medium text-amber-800" : "")}
                    key={k}
                  >
                    <td className="text-left">{k}</td>
                    <td>{euro(p.attesi?.[k] ?? 0)}</td>
                    <td>
                      {p.tributi?.[k] == null ? "—" : euro(p.tributi[k])}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!!p.altri?.length && (
            <div className="rounded-lg border px-2 py-1.5 text-xs">
              <p>
                <strong>{t("Altri tributi di questo F24")}</strong>{" "}
                <span className="text-muted-foreground">
                  {t("Non riguardano le buste del mese: si registrano quando paghi l’F24.")}
                </span>
              </p>
              <ul className="mt-1 tabular-nums">
                {p.altri.map((r, i) => (
                  <li key={i} className="flex gap-2 py-0.5">
                    <span className="min-w-0 flex-1 truncate">
                      {nomeAltro(r)}
                    </span>
                    <span>{euro(r.cent)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {t(
              "Verifica a parte ratei ({ratei}) e INAIL ({inail}): non sono voci della scrittura. Il debito collaboratori include {quota} di INAIL. Arrotondamento CXX {arrotondamento}.",
              {
                ratei: euro(Number(file.nota.ratei ?? 0)),
                inail: euro(Number(file.nota.inail ?? 0)),
                quota: euro(Number(file.nota.contabilita?.quotaInail ?? 0)),
                arrotondamento: euro(
                  (p.attesi?.CXX ?? 0) -
                    Number(file.nota.dettaglio?.cxx ?? 0) -
                    Number(file.nota.contabilita?.quotaCxx ?? 0),
                ),
              },
            )}
          </p>
        </div>
      </details>
    </section>
  );
}
