import { lazy, Suspense, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { UniformSelect } from "@/components/ui/uniform-select";
import { contoInsolito } from "@/lib/contabilita/standardPaghe";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { ContoContabile } from "@/lib/contabilita/libroGiornale";
import { modelloPaghe, type propostePaghe } from "@/lib/contabilita/standardPaghe";
import { leggiConti, modelloConti } from "@/lib/paghe/modelloConti";
import { euro, primario, type Riga } from "./tipi";

const Nuovo = lazy(() =>
  import("@/components/contabilita/NuovoContoVeloce").then((m) => ({
    default: m.NuovoContoVeloce,
  })),
);
type Proposta = ReturnType<typeof propostePaghe>[number];

/**
 * Passo 3: un conto per ogni voce. Si sceglie dal piano (con ricerca), si crea il singolo conto o
 * il gruppo dei conti standard mancanti, oppure si importa dal modello Excel. Niente di questo
 * registra la prima nota: la mappa si salva con la bozza o con la conferma.
 */
export function PassoConti({
  company,
  periodoExcel,
  nomeFile,
  rows,
  accounts,
  mappa,
  mancanti,
  proposte,
  solaLettura,
  creabili,
  busy,
  contiPronti,
  messaggio,
  onConto,
  onMappa,
  onCreaGruppo,
  onContoCreato,
  run,
  scarica,
  avvisa,
}: {
  company: string;
  periodoExcel: string;
  nomeFile: string;
  rows: Riga[];
  accounts: ContoContabile[];
  mappa: Record<string, string>;
  mancanti: number;
  proposte: Proposta[];
  solaLettura: boolean;
  /** Si possono proporre conti (la fonte non è «solo archivio»). */
  creabili: boolean;
  busy: boolean;
  /** Il piano dei conti è caricato e aggiornato. */
  contiPronti: boolean;
  messaggio: string;
  onConto: (key: string, conto: string) => void;
  onMappa: (mappa: Record<string, string>, note: Record<string, string>) => void;
  onCreaGruppo: (codici: string[]) => Promise<boolean>;
  onContoCreato: (key: string, conto: string) => void;
  run: (fn: () => Promise<void>) => void;
  scarica: (blob: Blob, nome: string) => void;
  avvisa: (testo: string) => void;
}) {
  const t = useT();
  const [soloMancanti, filtra] = useState(false);
  const [note, setNote] = useState<Record<string, string>>({});
  const [batch, setBatch] = useState<string[]>();
  const [nuova, N] = useState<Riga & { ricerca?: string }>();
  const selezionate = proposte.filter((g) => batch?.includes(g.modello.codice));
  const eligible = (r: Riga) =>
    accounts.filter((c) => c.attivo && c.movimentabile && c.natura === r.natura);
  return (
    <section aria-label={t("Associa i conti")} className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <strong>
          {t("Voci del prospetto · {n}", { n: String(rows.length) })}
        </strong>
        {creabili && proposte.length > 0 && (
          <button
            className="text-sm font-medium text-primary"
            type="button"
            disabled={busy || !contiPronti}
            onClick={() => setBatch(proposte.map((g) => g.modello.codice))}
          >
            {solaLettura
              ? t("Anteprima conti ({n})", { n: String(proposte.length) })
              : t("Crea conti mancanti ({n})", { n: String(proposte.length) })}
          </button>
        )}
        <label className="ml-auto flex items-center gap-2">
          <input
            type="checkbox"
            checked={soloMancanti}
            onChange={(e) => filtra(e.target.checked)}
          />
          {t("Solo da assegnare ({n})", { n: String(mancanti) })}
        </label>
      </div>
      {batch && creabili && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busy) setBatch(undefined);
          }}
        >
          <DialogContent className="max-h-[90dvh] overflow-y-auto">
            <DialogTitle>{t("Conti proposti per il mese")}</DialogTitle>
            <DialogDescription>
              {solaLettura
                ? t("Solo anteprima. Nessuna modifica consentita.")
                : t("Verifica i conti e le voci CEE con il consulente. La conferma aggiunge i conti selezionati al piano aziendale. Non registra paghe o scadenze.")}
            </DialogDescription>
            {proposte.map(({ modello: m, chiavi }) => (
              <label key={m.codice} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  disabled={busy || solaLettura}
                  checked={batch.includes(m.codice)}
                  onChange={(e) =>
                    setBatch(
                      e.target.checked
                        ? [...batch, m.codice]
                        : batch.filter((x) => x !== m.codice),
                    )
                  }
                />
                <span>
                  <strong>
                    {m.codice} · {m.nome}
                  </strong>
                  <span className="block text-xs text-muted-foreground">
                    {m.natura} · {m.voce} ·{" "}
                    {rows
                      .filter((r) => chiavi.includes(r.key))
                      .map((r) => r.nome)
                      .join(", ")}
                  </span>
                </span>
              </label>
            ))}
            {batch.includes("30.15") && (
              <p className="text-xs">
                {t("Seleziona 30.15 solo se il compenso è dell’amministratore.")}
              </p>
            )}
            {messaggio && <p role="status">{messaggio}</p>}
            {!solaLettura && (
              <button
                type="button"
                className={primario}
                disabled={
                  busy ||
                  !batch.length ||
                  selezionate.length !== batch.length ||
                  !contiPronti
                }
                onClick={() =>
                  void onCreaGruppo(batch).then((fatto) => {
                    if (fatto) setBatch(undefined);
                  })
                }
              >
                {t("Crea e assegna ({n})", { n: String(selezionate.length) })}
              </button>
            )}
          </DialogContent>
        </Dialog>
      )}
      <div className="max-h-[50vh] overflow-auto rounded-lg border">
        <table className="w-full whitespace-nowrap text-left tabular-nums [&_td]:px-2 [&_td]:py-1 [&_th]:py-1.5 [&_tr>*:nth-last-child(-n+2)]:text-right">
          <thead className="sticky top-0 z-10 bg-muted text-xs [&_th]:p-2">
            <tr>
              <th>{t("Voce")}</th>
              <th>{t("Conto aziendale · {n} da scegliere", { n: String(mancanti) })}</th>
              <th>{t("Dare")}</th>
              <th>{t("Avere")}</th>
            </tr>
          </thead>
          <tbody>
            {soloMancanti && !mancanti && (
              <tr>
                <td colSpan={4}>{t("Tutti i conti sono assegnati.")}</td>
              </tr>
            )}
            {rows
              .filter((r) => !soloMancanti || !mappa[r.key])
              .map((r) => (
                <tr className="border-t" key={r.key}>
                  <td>
                    {r.nome}
                    {note[r.key] && (
                      <small className="block max-w-xs whitespace-normal break-words text-muted-foreground">
                        {note[r.key]}
                      </small>
                    )}
                  </td>
                  <td>
                    <div className="flex flex-nowrap items-center gap-1">
                    <UniformSelect
                      className={
                        "h-8 w-56 text-xs " +
                        (!mappa[r.key] ? "border-blue-300 text-blue-900" : "")
                      }
                      disabled={busy}
                      createAction={
                        creabili && !busy && contiPronti
                          ? {
                              label: solaLettura
                                ? t("Anteprima nuovo conto")
                                : t("Crea conto"),
                              onCreate: (ricerca) => N({ ...r, ricerca }),
                            }
                          : undefined
                      }
                      aria-label={r.nome}
                      value={mappa[r.key]}
                      onChange={(e) => onConto(r.key, e.target.value)}
                    >
                      <option value="">
                        {t("Scegli conto · {natura}", { natura: r.natura })}
                      </option>
                      {eligible(r).map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.codice} · {c.descrizione}
                        </option>
                      ))}
                    </UniformSelect>
                    {/* Sulla stessa riga della tendina, a destra: mai sotto. */}
                    {creabili && (
                      <button
                        type="button"
                        className="shrink-0 whitespace-nowrap rounded px-2 py-1 text-xs text-primary hover:bg-muted"
                        disabled={busy || !contiPronti}
                        aria-label={
                          solaLettura
                            ? t("Anteprima conto per {voce}", { voce: r.nome })
                            : t("Crea conto per {voce}", { voce: r.nome })
                        }
                        onClick={() => N(r)}
                      >
                        {mappa[r.key]
                          ? "＋"
                          : solaLettura
                            ? t("+ Anteprima")
                            : t("+ Crea conto")}
                      </button>
                    )}
                    {(() => {
                      const atteso = contoInsolito(
                        r,
                        accounts.find((c) => c.id === mappa[r.key]),
                        accounts,
                      );
                      return (
                        atteso && (
                          <span
                            className="whitespace-nowrap rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-800"
                            title={t("Conto insolito per questa voce: controlla che sia quello giusto.")}
                          >
                            {t("di solito {codice}", { codice: atteso })}
                          </span>
                        )
                      );
                    })()}
                    </div>
                  </td>
                  <td>{r.cent > 0 && euro(r.cent)}</td>
                  <td>{r.cent < 0 && euro(-r.cent)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <details>
        <summary className="cursor-pointer text-xs text-primary">
          {t("Conti da Excel")}
        </summary>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="text-primary"
            disabled={busy || !contiPronti}
            onClick={() =>
              run(async () => {
                const codici = Object.fromEntries(
                  rows.map((r) => [
                    r.key,
                    accounts.find((c) => c.id === mappa[r.key])?.codice ?? "",
                  ]),
                );
                scarica(
                  new Blob([await modelloConti(periodoExcel, rows, codici)]),
                  nomeFile,
                );
              })
            }
          >
            {t("Scarica modello Excel")}
          </button>
          <label className="cursor-pointer rounded border px-3 py-1 focus-within:ring-2">
            {t("Importa conti da Excel")}
            <input
              className="sr-only"
              type="file"
              accept=".xlsx"
              disabled={busy || !contiPronti}
              onChange={(e) => {
                const x = e.target.files?.[0];
                e.target.value = "";
                if (x)
                  run(async () => {
                    if (x.size > 1048576)
                      throw new Error(t("Modello Excel troppo grande (massimo 1 MB)"));
                    const risultato = await leggiConti(
                      await x.arrayBuffer(),
                      periodoExcel,
                      rows,
                      accounts,
                    );
                    onMappa(risultato.mappa, risultato.note);
                    setNote(risultato.note);
                    filtra(false);
                    avvisa(
                      t("Conti importati in simulazione. Verifica le assegnazioni prima di salvare."),
                    );
                  });
              }}
            />
          </label>
          <p className="text-xs text-muted-foreground">
            {t("Usa il modello di questo mese. Compila Codice conto e Note. Scrivi “DA CREARE” per lasciare la voce da assegnare. Le note restano in anteprima. Il salvataggio della bozza memorizza i conti.")}
          </p>
        </div>
      </details>
      {nuova && creabili && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) N(undefined);
          }}
        >
          <DialogContent className="max-h-[90dvh] overflow-y-auto">
            <DialogTitle>
              {nuova.nome} · {nuova.natura}
            </DialogTitle>
            <DialogDescription>
              {solaLettura
                ? t("Solo anteprima. La creazione è riservata agli amministratori dell’azienda.")
                : t("“Crea e usa” aggiunge il conto al piano aziendale e lo seleziona per questa voce. La prima nota resta in simulazione.")}
              {nuova.key === "compensi" &&
                " " + t("Per il compenso amministratore verifica che la voce CEE sia B.7.")}
            </DialogDescription>
            <Suspense fallback={t("Caricamento…")}>
              <Nuovo
                companyId={company}
                tutti={accounts}
                naturaPaghe={nuova.natura}
                solaLettura={solaLettura}
                modello={modelloPaghe(nuova.key, nuova.natura)}
                nome={
                  nuova.ricerca ||
                  (nuova.key === "compensi"
                    ? nuova.nome
                    : (modelloPaghe(nuova.key, nuova.natura)?.nome ?? nuova.nome))
                }
                onAnnulla={() => N(undefined)}
                onCreato={(cid) => {
                  onContoCreato(nuova.key, cid);
                  N(undefined);
                }}
              />
            </Suspense>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
