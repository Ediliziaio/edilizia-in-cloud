import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import type { PassoPrimaNota } from "@/lib/paghe/spiegaBlocchi";
import { MessaggioServer } from "./MessaggioServer";
import type { Prova } from "./tipi";

export type RigaLocale = { conto: string; voce: string; dare: number; avere: number };

const importo = (v: number) => (v ? formatCurrency(v) : "—");

/**
 * Passo 4: l'anteprima dei mastrini la calcola il server, eseguendo la conferma vera e annullandola
 * (`paghe_mese` azione `prova`): stesse righe, stesso storno, stessi controlli della registrazione.
 * Chi non può registrare (assistenza in sola lettura) vede la proposta calcolata nel browser,
 * dichiarata come tale.
 */
export function PassoAnteprima({
  company,
  anno,
  mese,
  input,
  dalServer,
  locale,
  numeroRegistrato,
  onPasso,
}: {
  company: string;
  anno: number;
  mese: number;
  input: object;
  dalServer: boolean;
  locale: { righe: RigaLocale[]; parziale: boolean };
  numeroRegistrato: number;
  onPasso: (passo: PassoPrimaNota) => void;
}) {
  const t = useT();
  const q = useQuery({
    queryKey: ["paghe-prova", company, anno, mese, JSON.stringify(input)],
    enabled: dalServer,
    retry: false,
    refetchOnWindowFocus: false,
    gcTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc(
        "paghe_mese" as never,
        {
          p_company: company,
          p_anno: anno,
          p_mese: mese,
          p_azione: "prova",
          p_input: input,
        } as never,
      );
      if (error) throw new Error(error.message);
      return data as unknown as Prova;
    },
  });
  const r = q.data;
  const totale = (righe: { dare: number; avere: number }[]) =>
    righe.reduce(
      (a, x) => [a[0] + Number(x.dare), a[1] + Number(x.avere)],
      [0, 0],
    );
  return (
    <section aria-label={t("Anteprima dei mastrini")} className="space-y-3">
      <p
        className="rounded-md border border-dashed border-amber-400 bg-amber-50 px-3 py-1.5 text-sm text-amber-900"
        title={
          dalServer && r?.documentazioneSimulata
            ? t("Le scelte del passo di conferma non ancora compilate sono ipotizzate per la prova; i controlli veri si ripetono alla registrazione.")
            : undefined
        }
      >
        <strong>{t("SIMULAZIONE — nulla è registrato")}</strong>
        {dalServer && r?.ok && !r.giaRegistrata && (
          <span> · {t("Calcolato dal server con gli stessi controlli della registrazione.")}</span>
        )}
      </p>
      {dalServer && q.isFetching && (
        <p role="status">{t("Il server sta provando la registrazione…")}</p>
      )}
      {dalServer && q.error && <MessaggioServer testo={q.error.message} onPasso={onPasso} />}
      {dalServer && r && !r.ok && (
        <div className="space-y-2 rounded-lg border p-3">
          <strong>{t("La registrazione verrebbe rifiutata")}</strong>
          <MessaggioServer testo={r.errore} onPasso={onPasso} />
        </div>
      )}
      {dalServer && r?.ok && r.giaRegistrata && (
        <p className="rounded-md bg-emerald-50 px-3 py-2 text-emerald-900">
          {t("Questa prima nota è già registrata (n. {n}): confermarla di nuovo non cambia niente.", {
            n: String(numeroRegistrato),
          })}
        </p>
      )}
      {dalServer && r?.ok && !r.giaRegistrata && (
        <>
          {!!r.contiSimulati?.length && (
            <p>
              {t("Conti che verrebbero creati: {conti}", {
                conti: r.contiSimulati
                  .map((c) => c.conto + " " + c.descrizione)
                  .join(", "),
              })}
            </p>
          )}
          <h4
            className="font-semibold"
            title={t("Saldo = Dare meno Avere, scritture dell’esercizio. Pagamenti e scadenze non cambiano.")}
          >
            {t("Saldi dei conti nell’esercizio")}
          </h4>
          <div className="max-h-[40vh] overflow-auto rounded-lg border">
            <table className="w-full text-xs sm:text-sm text-right tabular-nums [&_td]:px-2 [&_td]:py-1 [&_th]:px-2 [&_th]:py-1.5">
              <thead className="sticky top-0 bg-muted text-xs">
                <tr>
                  <th className="text-left">{t("Conto")}</th>
                  <th>{t("Prima")}</th>
                  <th>{t("Dopo")}</th>
                  <th>{t("Variazione")}</th>
                </tr>
              </thead>
              <tbody>
                {(r.saldi ?? []).map((s) => (
                  <tr key={s.conto} className="border-t">
                    <td className="text-left">
                      {s.conto} · {s.descrizione}
                    </td>
                    <td>{formatCurrency(Number(s.prima))}</td>
                    <td>{formatCurrency(Number(s.dopo))}</td>
                    <td>{formatCurrency(Number(s.dopo) - Number(s.prima))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Le righe della scrittura e dello storno: a un clic, i saldi sopra dicono già cosa cambia. */}
          <Tabella
            chiusa
            titolo={t("Nuova scrittura · {n} righe", { n: String(r.righe?.length ?? 0) })}
            righe={(r.righe ?? []).map((x) => ({
              conto: x.conto + " · " + x.descrizione,
              voce: x.voce,
              dare: Number(x.dare),
              avere: Number(x.avere),
            }))}
            totale={totale(r.righe ?? [])}
          />
          {r.storno && (
            <Tabella
              chiusa
              titolo={t("Storno della scrittura n. {n}", { n: String(r.storno.numero) })}
              righe={(r.storno.righe ?? []).map((x) => ({
                conto: x.conto + " · " + x.descrizione,
                voce: "",
                dare: Number(x.dare),
                avere: Number(x.avere),
              }))}
              totale={totale(r.storno.righe ?? [])}
            />
          )}
        </>
      )}
      {(!dalServer || !!q.error) && (
        <>
          <p className="text-muted-foreground">
            {dalServer
              ? t("Proposta calcolata nel browser, perché la prova del server non è riuscita: non vale come verifica.")
              : t("Proposta calcolata nel browser: in sola lettura il server non esegue la prova.")}
          </p>
          {locale.parziale && (
            <p className="text-amber-800">
              {t("Simulazione parziale: alcune voci non hanno ancora un conto.")}
            </p>
          )}
          <Tabella
            titolo={t("Movimenti proposti · {n} voci", { n: String(locale.righe.length) })}
            righe={locale.righe}
            totale={totale(locale.righe)}
          />
        </>
      )}
    </section>
  );
}

function Tabella({
  titolo,
  righe,
  totale,
  chiusa,
}: {
  titolo: string;
  righe: RigaLocale[];
  totale: number[];
  /** Solo il titolo e il totale; le righe si aprono a richiesta. */
  chiusa?: boolean;
}) {
  const t = useT();
  const tabella = (
      <div className="max-h-[40vh] overflow-auto rounded-lg border">
        <table className="w-full text-xs sm:text-sm text-right tabular-nums [&_td]:px-2 [&_td]:py-1 [&_th]:px-2 [&_th]:py-1.5">
          <thead className="sticky top-0 bg-muted text-xs">
            <tr>
              <th className="text-left">{t("Mastrino")}</th>
              <th className="text-left">{t("Riga di prima nota")}</th>
              <th>{t("Dare")}</th>
              <th>{t("Avere")}</th>
            </tr>
          </thead>
          <tbody>
            {righe.map((x, i) => (
              <tr key={i} className="border-t">
                <td className="text-left">{x.conto}</td>
                <td className="text-left">{x.voce}</td>
                <td>{importo(x.dare)}</td>
                <td>{importo(x.avere)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="sticky bottom-0 bg-muted">
            <tr>
              <th colSpan={2} className="text-left">
                {t("Totale")}
              </th>
              <th>{formatCurrency(totale[0])}</th>
              <th>{formatCurrency(totale[1])}</th>
            </tr>
          </tfoot>
        </table>
      </div>
  );
  if (chiusa)
    return (
      <details className="rounded-lg border px-3 py-2">
        <summary className="cursor-pointer text-sm">
          <span className="font-semibold">{titolo}</span>
          <span className="text-muted-foreground">
            {" "}· {formatCurrency(totale[0])}
          </span>
        </summary>
        <div className="mt-2">{tabella}</div>
      </details>
    );
  return (
    <div>
      <h4 className="mb-1 font-semibold">{titolo}</h4>
      {tabella}
    </div>
  );
}
