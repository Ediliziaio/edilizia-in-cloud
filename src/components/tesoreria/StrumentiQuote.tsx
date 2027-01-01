import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { type BankMovement, bankRpc } from "@/lib/finance/bankWorkspace";
import { cumulativo, distintaControllata } from "@/lib/finance/controlliTesoreria";
import { fmtEur } from "@/lib/finance/reconciliationAnalysis";
import type { LetturaDocumento } from "@/lib/finance/distintaLeggiFile";
import type { CandidatoRipartizione as Doc, RigaRipartizione as Riga } from "./RipartizioneMovimento";

export type ContestoQuote = { company: string; m: BankMovement };
export function StrumentiQuote({ ctx, docs, scelte, applica, bloccato, aggiungi, filtra, compatibili }: {
  ctx: ContestoQuote;
  docs: Doc[];
  scelte: Riga[];
  applica: (righe: Riga[]) => void;
  bloccato: boolean;
  aggiungi: (righe: Doc[]) => void;
  filtra: (v: boolean) => void;
  compatibili: boolean;
}) {
  const t = useT();
  const { company, m } = ctx;
  const [lettura, setLettura] = useState<LetturaDocumento>();
  const [verificata, setVerificata] = useState(false);
  const [cerca, setCerca] = useState("");
  const [attesa, setAttesa] = useState(false);
  const [nota, setNota] = useState("");
  const proposta = cumulativo(m, docs);
  const confronto = lettura ? distintaControllata(lettura.effetti, docs, m.links.remaining) : null;
  async function esegui(fn: () => Promise<void>) {
    setAttesa(true);
    setNota("");
    try {
      await fn();
    } catch (e) {
      setNota(e instanceof Error ? e.message : t("Operazione non riuscita"));
    } finally {
      setAttesa(false);
    }
  }
  async function bozza(azione: string) {
    const dati = await bankRpc<Riga[]>("tes_bozza", {
      p_company: company,
      p_tx: m.id,
      p_revision: m.links.revision,
      p_azione: azione,
      p_scelte: azione === "salva" ? scelte : null,
    });
    if (azione === "leggi") {
      if (!dati.length) {
        setNota(t("Nessuna bozza disponibile."));
        return;
      }
      applica(dati);
    }
    setNota(
      azione === "salva"
        ? t("Quote salvate per 30 giorni. Note e prove non vengono salvate.")
        : azione === "leggi"
        ? t("Controlla le quote ripristinate.")
        : t("Bozza rimossa."),
    );
  }
  return (
    <fieldset disabled={bloccato || attesa} className="space-y-2 text-sm">
      {!scelte.length && proposta.length > 0 && (
        <Button
          type="button"
          variant="outline"
          onClick={() => void esegui(async () => applica(proposta))}
        >
          {t("Prepara le fatture citate nella causale")} · {proposta.length}
        </Button>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant={compatibili ? "default" : "outline"}
          size="sm"
          aria-pressed={compatibili}
          onClick={() => filtra(!compatibili)}
        >
          {t("Stesso importo")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!scelte.length}
          onClick={() => void esegui(() => bozza("salva"))}
        >
          {t("Salva quote")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!!scelte.length}
          onClick={() => void esegui(() => bozza("leggi"))}
        >
          {t("Riprendi bozza")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => {
            if (window.confirm(t("Eliminare le quote salvate?"))) void esegui(() => bozza("elimina"));
          }}
        >
          {t("Elimina bozza")}
        </Button>
      </div>
      {m.amount > 0 && (
        <details>
          <summary>{t("Cerca per cantiere, commessa o preventivo (titolare)")}</summary>
          <div className="flex gap-2">
            <Input
              value={cerca}
              maxLength={120}
              aria-label={t("Cantiere, commessa o preventivo")}
              onChange={(e) => setCerca(e.target.value)}
            />
            <Button
              type="button"
              disabled={cerca.trim().length < 2}
              onClick={() =>
                void esegui(async () => {
                  const righe = await bankRpc<Doc[]>("tes_ricerca_commessa", {
                    p_company: company,
                    p_testo: cerca.trim(),
                  });
                  aggiungi(righe.map((r) => ({ ...r, key: r.tipo + ":" + r.id })));
                  setNota(t("Fatture trovate (massimo 100)") + " · " + righe.length);
                })}
            >
              {t("Cerca")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                aggiungi([]);
                setCerca("");
                setNota("");
              }}
            >
              {t("Azzera")}
            </Button>
          </div>
        </details>
      )}
      <details>
        <summary>{t("Confronta una distinta con i documenti caricati")}</summary>
        <p className="text-xs">
          {t(
            "PDF e immagini vengono inviati al servizio di lettura e possono consumare crediti AI. CSV ed Excel restano nel browser. Verifica le righe sull’originale.",
          )}
        </p>
        <Input
          type="file"
          aria-label={t("Distinta da confrontare")}
          accept=".pdf,.jpg,.jpeg,.png,.csv,.xlsx,.xls,.xlsm,.tsv"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            setVerificata(false);
            setLettura(undefined);
            if (
              file &&
              (/\.(csv|xlsx?|xlsm|tsv)$/i.test(file.name) ||
                window.confirm(t("Inviare il documento alla lettura con possibile addebito di crediti AI?")))
            ) {
              void esegui(async () => {
                const { leggiEffettiDaFile } = await import("@/lib/finance/distintaLeggiFile");
                setLettura(await leggiEffettiDaFile(file, company, m.id, t, m.transaction_type));
              });
            }
          }}
        />
        {lettura && confronto && (
          <>
            <p>
              {t("Totale letto")} {fmtEur(confronto.totale)} · {t("Differenza")}{" "}
              {fmtEur(m.links.remaining - confronto.totale)}
            </p>
            {lettura.avviso && <p role="alert">{lettura.avviso}</p>}
            <ol className="max-h-44 overflow-auto">
              {confronto.righe.map(({ e, motivo }, i) => (
                <li key={i} className="break-words">
                  {e.riga} · {e.numero} · {e.fornitore} · {fmtEur(e.importo)} ·{" "}
                  {motivo ? t(motivo) : t("Corrisponde")}
                </li>
              ))}
            </ol>
            {lettura.via === "pdf_visione" && (
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={verificata} onChange={(e) => setVerificata(e.target.checked)} />
                {t(
                  "Ho confrontato numeri, intestatari e importi letti dall’IA con tutte le righe dell’originale.",
                )}
              </label>
            )}
            <Button
              type="button"
              disabled={!!lettura.avviso || !!scelte.length || !confronto.pronta ||
                (lettura.via === "pdf_visione" && !verificata)}
              onClick={() =>
                void esegui(async () =>
                  applica(confronto.righe.map(({ d, e }) => ({ tipo: d!.tipo, id: d!.id, importo: e.importo })))
                )}
            >
              {t("Prepara quote da verificare")}
            </Button>
          </>
        )}
      </details>
      {(attesa || nota) && (
        <p role="status" aria-label={t("Esito strumenti")}>{attesa ? t("Verifica in corso…") : nota}</p>
      )}
    </fieldset>
  );
}
