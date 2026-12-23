import { ProvaCassa } from "./ScenariAnno";
import { useEffect, useMemo, useState } from "react";
import { destinazioneCosto } from "@/lib/controlloGestione/strutturaCommessa";
import { movimentiUnici } from "@/lib/costiBankMatch";
import { get, update } from "idb-keyval";
import { usePermissions } from "@/hooks/usePermissions";
import { usePagheVerifica } from "@/hooks/usePagheVerifica";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanyStructure } from "@/hooks/controlloGestione/useCompanyStructure";
import { useCostiPersonale } from "@/hooks/useCostiPersonale";
import type { ForecastDataset } from "@/hooks/useForecastLedger";
import { formatCurrency } from "@/lib/formatters";
import {
  cent,
  controlloCosto,
  residuiPerCosto,
  type CostoVerifica,
} from "@/lib/finance/verificaCosti";
import {
  verificaOre,
  simulaSquadre,
  confrontoCassa,
  confrontoMargini,
  proveCantiere,
  ripartoMese,
  type riepilogoMese,
} from "@/lib/finance/meseGestionale";

const euro = (n: number | null) => (n == null ? "—" : formatCurrency(n / 100));
type Mese = ReturnType<typeof riepilogoMese>;
type Riparto = NonNullable<ReturnType<typeof ripartoMese>>;
type Versione = { al: string; dati: Riparto; esclusi: number };
function Chiusura({
  mese,
  company,
  dati,
  esclusi,
  oggi,
}: {
  mese: string;
  company: string;
  dati: Riparto;
  esclusi: number;
  oggi: string;
}) {
  const { user } = useAuth();
  const key = ["eic-riparto-v1", company, user?.id ?? "", mese].join("/");
  const [versioni, mostra] = useState<Versione[]>([]);
  const [errore, segnala] = useState(false);
  const [pronto, caricato] = useState(false);
  useEffect(() => {
    let active = true;
    get<Versione[]>(key)
      .then((v) => {
        if (active) {
          mostra(v ?? []);
          caricato(true);
        }
      })
      .catch(() => {
        if (active) segnala(true);
      });
    return () => {
      active = false;
    };
  }, [key]);
  const ultimo = versioni.at(-1);
  const cambiato =
    JSON.stringify(ultimo?.dati) !== JSON.stringify(dati) ||
    ultimo?.esclusi !== esclusi;
  const salva = async () => {
    caricato(false);
    try {
      await update<Versione[]>(key, (old) => {
        if ((old?.length ?? 0) !== versioni.length) throw Error("Conflitto");
        return [
          ...(old ?? []),
          { al: new Date().toISOString(), dati, esclusi },
        ];
      });
      mostra((await get<Versione[]>(key)) ?? []);
      caricato(true);
    } catch {
      segnala(true);
    }
  };
  const finito = mese < oggi.slice(0, 7);
  return (
    <details className="rounded-lg border p-3">
      <summary className="cursor-pointer font-medium">
        Chiusura gestionale del riparto · {mese} · {versioni.length}{" "}
        {versioni.length === 1 ? "versione locale" : "versioni locali"}
      </summary>
      <p className="my-2">
        Maturato {formatCurrency(dati.origine)} · Ai cantieri{" "}
        {formatCurrency(dati.attribuito)} · In azienda{" "}
        {formatCurrency(dati.azienda)} · {dati.giorniScoperti} giorni scoperti.
      </p>
      <p>
        Le quote calcolate giorno per giorno vengono conservate per commessa e
        mese in questo browser. Le versioni precedenti restano consultabili
        finché conservi i dati del sito. Nessuna scrittura contabile.
      </p>
      {!!esclusi && (
        <p className="text-amber-800">
          {esclusi} commesse escluse dallo storico per date mancanti o
          incoerenti. Riparto provvisorio.
        </p>
      )}
      {!dati.quadra && (
        <p role="alert">Il riparto non quadra. Salvataggio sospeso.</p>
      )}
      {ultimo && cambiato && (
        <p role="status">
          Il calcolo attuale è diverso dall’ultima versione salvata.
        </p>
      )}
      <button
        className="my-2 rounded-md border px-3 py-2 font-semibold disabled:opacity-50"
        disabled={!user || !pronto || !dati.quadra || !cambiato}
        onClick={salva}
      >
        {finito && !esclusi ? "Consolida riparto locale" : "Salva bozza locale"}
      </button>
      {errore && (
        <p role="alert">
          Archivio locale non disponibile o modificato. Ricarica prima di
          riprovare.
        </p>
      )}
      {[...versioni].reverse().map((v, i) => (
        <details key={v.al} className="border-t py-2">
          <summary className="cursor-pointer">
            Versione {versioni.length - i} ·{" "}
            {new Date(v.al).toLocaleString("it-IT")} ·{" "}
            {formatCurrency(v.dati.origine)} · {v.dati.quote.length} cantieri
          </summary>
          <p>
            In azienda {formatCurrency(v.dati.azienda)} · Esclusi {v.esclusi}
          </p>
          <a
            className="underline"
            download={
              "riparto-" + mese + "-v" + (versioni.length - i) + ".json"
            }
            href={
              "data:application/json;charset=utf-8," +
              encodeURIComponent(
                JSON.stringify({ company, mese, ...v }, null, 2),
              )
            }
          >
            Scarica dettaglio per commessa
          </a>
        </details>
      ))}
    </details>
  );
}
export function ControlloMese({
  prove,
  company,
  mese,
  ce,
  cassa,
  costi,
  campione,
}: {
  prove: boolean;
  campione?: { id: string; amount: number };
  company: string;
  mese: string;
  ce?: Mese;
  cassa?: ForecastDataset;
  costi: CostoVerifica[];
}) {
  const { user } = useAuth();
  const permessi = usePermissions();
  const [anno, mensilita] = mese.split("-").map(Number);
  const autorizzato = permessi.isAdmin && permessi.canViewEmployees;
  const paghe = usePagheVerifica(company, anno, autorizzato);
  const paga =
    autorizzato && !paghe.isError && !paghe.isFetching
      ? paghe.data?.mesi[mensilita - 1]
      : undefined;
  const struttura = useCompanyStructure();
  const personale = useCostiPersonale(company, new Date(mese + "-01T12:00:00"));
  const s = struttura.data;
  const flussi = useMemo(
    () =>
      cassa &&
      confrontoCassa(cassa.movements, cassa.opening.cents, cassa.today),
    [cassa],
  );
  const aperto = prove;
  const [giorni, setGiorni] = useState(14);
  const [squadre, setSquadre] = useState(5);
  const [esempio, scegliEsempio] = useState(0);
  const [annuale, mostraAnno] = useState(false);
  const [valore, modifica] = useState<string>("");
  if (struttura.isError)
    return (
      <button onClick={() => void struttura.refetch()}>
        Struttura non disponibile · Riprova
      </button>
    );
  if (!s) return <p role="status">Controllo le quote mensili…</p>;
  const storico = ripartoMese(s.storico, mese);
  const corrente = mese === s.today.slice(0, 7);
  const base = corrente ? s.monthlyStructure : storico?.origine;
  if (base == null)
    return <p className="mb-3 text-sm">Struttura del mese non disponibile.</p>;
  const m = ce && confrontoMargini(ce, base);
  const personaleOk = !personale.isLoading && !personale.isError;
  const verifiche = aperto
    ? costi
        .flatMap((c) => {
          if (c.annullato_il) return [];
          const r = controlloCosto(c, s.today);
          const dataErrata = r.avvisi.includes("Anno scadenza da verificare");
          const senza =
            !c.order_id &&
            destinazioneCosto(c) === "cantiere" &&
            r.daAttribuire !== 0;
          return dataErrata || senza
            ? [
                {
                  c,
                  anno: (dataErrata ? c.due_date : r.data)?.slice(0, 4) ?? "—",
                  motivo: dataErrata
                    ? "Scadenza da controllare"
                    : "Commessa mancante",
                  valore: senza ? r.daAttribuire : r.netto,
                },
              ]
            : [];
        })
        .sort((a, b) => a.anno.localeCompare(b.anno))
    : [];
  const voci = costi.filter(
    (c) =>
      !c.annullato_il && c.due_date?.startsWith(mese) && Number(c.amount) > 0,
  );
  const prova =
    voci.find((c) => c.id === valore) ??
    voci.find((c) => c.mezzo_id && c.name.toLowerCase().includes("leasing")) ??
    voci[0];
  const importo = prova ? cent(prova.amount) : 0;
  const r = proveCantiere(mese, base, importo / 100);
  const t = personale.totali;
  const senzaLordo = personale.dipendenti.filter((d) => d.lordoMensile <= 0);
  const ore = verificaOre(personale.dipendenti, s.ruoliInterni);
  const limite = Math.min(ore.operativiSenzaCommessa, s.activeOrderIds.length);
  const provaOre =
    aperto && autorizzato && personaleOk && corrente && limite > 0
      ? simulaSquadre(
          personale.dipendenti,
          s.ruoliInterni ?? {},
          s.activeOrderIds,
          giorni,
          Math.min(limite, squadre),
        )
      : null;
  const oreAltri = personale.altriOperatori.reduce(
    (n, o) => n + o.oreLavorate + o.oreStraordinario,
    0,
  );
  const simulazioni: string[][] = [];
  if (m && ce) {
    simulazioni.push(
      [
        "Vendite elevate, incassi ridotti",
        "Ricavi raddoppiati, costi diretti invariati. Incasso ipotizzato del 10% sul netto.",
        "Risultato " +
          euro(m.risultato + cent(ce.ricavi)) +
          " · Incasso " +
          euro(Math.round(cent(ce.ricavi) * 0.2)),
      ],
      [
        "Nessuna vendita",
        "Si sostengono anche i costi diretti del periodo.",
        euro(m.senzaVendite),
      ],
    );
  }
  if (flussi)
    simulazioni.push([
      "Incassi a 60 giorni",
      "Minimo di cassa nei prossimi 90 giorni, con uscite scadute e senza incassi scaduti.",
      euro(flussi[0].minimum) + " → " + euro(flussi[1].minimum),
    ]);
  if (prova) {
    const a = controlloCosto(prova, s.today),
      lordo = a.iva === null ? null : a.netto + a.iva;
    const acconto = lordo === null ? 0 : Math.round(lordo / 2);
    simulazioni.push(
      [
        "Acconto al fornitore",
        "Metà del lordo, prima di altri pagamenti.",
        lordo === null
          ? "IVA da verificare"
          : "Residuo " + euro(lordo - acconto),
      ],
      [
        "Commessa in perdita",
        "Ricavo pari all’80% del costo netto, prima della struttura.",
        euro(Math.round(importo * 0.8) - importo),
      ],
      [
        "Fattura dopo la chiusura",
        "Chiusura il 10 del mese. La fattura successiva aumenta il costo diretto. La quota storica resta invariata.",
        "Quota " + euro(r.quota) + " · Extra " + euro(r.tardiva),
      ],
      [
        prova.name.toLowerCase().includes("leasing")
          ? "Tre canoni di leasing"
          : "Tre rate simulate",
        "Tre rate di pari importo con la stessa IVA della spesa.",
        lordo === null
          ? "IVA da verificare"
          : euro(lordo * 3) + " di cui IVA " + euro(a.iva! * 3),
      ],
      [
        "Due commesse",
        "Divisione 60% e 40% dell’imponibile. Il secondo cantiere riceve il resto.",
        euro(r.parte) + " + " + euro(r.resto),
      ],
      [
        "Nota di credito e storno",
        "Rettifica del 20% dell’imponibile, poi annullamento della rettifica.",
        euro(importo - Math.round(importo * 0.2)) + " → " + euro(importo),
      ],
    );
  }
  if (personaleOk)
    simulazioni.push([
      "Personale senza commessa",
      "Persone senza ore positive su una commessa. Per il personale d’ufficio può essere normale.",
      ore.senzaCommessa + " su " + t.dipendentiAttivi,
    ]);
  if (campione)
    simulazioni.push([
      "Addebito duplicato",
      "Ripetendo lo stesso identificativo bancario, il confronto considera una sola uscita.",
      euro(
        movimentiUnici([campione, campione]).reduce(
          (s, r) => s + Math.abs(cent(r.amount)),
          0,
        ),
      ),
    ]);
  if (cassa) {
    const movimento = cassa.movements.find(
      (x) =>
        x.costId &&
        x.direction === "out" &&
        !x.possibleDuplicate &&
        x.cents > 0 &&
        x.date?.startsWith(mese),
    );
    if (movimento)
      simulazioni.push([
        "Duplicato di scadenza",
        "Stesso identificativo importato due volte. Il residuo conta una sola uscita.",
        euro([...residuiPerCosto([movimento, movimento]).values()][0].cents),
      ]);
  }
  simulazioni.push([
    "Nessun cantiere",
    "Un mese intero di inattività. La struttura rimane in azienda.",
    euro(r.senza),
  ]);
  return (
    <section className="mb-4 space-y-3 rounded-xl border bg-card p-4 text-sm">
      {prove && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            className="rounded-md border px-3 py-2 aria-pressed:border-orange-200 aria-pressed:bg-orange-50 aria-pressed:text-orange-700 dark:aria-pressed:border-orange-500/40 dark:aria-pressed:bg-orange-500/15 dark:aria-pressed:text-orange-300"
            type="button"
            aria-pressed={!annuale}
            onClick={() => mostraAnno(false)}
          >
            Costi del mese
          </button>
          {cassa && corrente && (
            <button
              className="rounded-md border px-3 py-2 aria-pressed:border-orange-200 aria-pressed:bg-orange-50 aria-pressed:text-orange-700 dark:aria-pressed:border-orange-500/40 dark:aria-pressed:bg-orange-500/15 dark:aria-pressed:text-orange-300"
              type="button"
              aria-pressed={annuale}
              onClick={() => mostraAnno(true)}
            >
              Cassa a 365 giorni
            </button>
          )}
        </div>
      )}
      {!prove && (
        <>
          <div>
            <h2 className="font-semibold">Margine e struttura</h2>
          </div>
          <div className="grid gap-2 eic-riepilogo p-4 sm:grid-cols-2 lg:grid-cols-4">
            {(
              [
                ["Ricavi meno costi diretti", m?.margine],
                [
                  corrente ? "Struttura mensile attiva" : "Struttura storica",
                  cent(base),
                ],
                [
                  "Copertura stimata",
                  m?.copertura == null
                    ? "—"
                    : m.copertura.toFixed(1).replace(".", ",") + "%",
                ],
                ["Stima parziale dopo struttura", m?.risultato],
              ] as const
            ).map(([k, v]) => (
              <div key={k}>
                <div className="text-xs text-muted-foreground">{k}</div>
                <strong className="text-lg tabular-nums text-[color:var(--blu)]">
                  {typeof v === "string" ? v : euro(v ?? null)}
                </strong>
              </div>
            ))}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Stima gestionale.{" "}
            {ce
              ? "Ricavi " +
                formatCurrency(ce.ricavi) +
                " meno costi diretti registrati " +
                formatCurrency(ce.costi_var) +
                ". "
              : ""}
            Base parziale di competenza, senza addebiti bancari aggiuntivi.
            Manodopera operativa e altre voci non registrate nei costi diretti
            restano da integrare. Il conto economico ufficiale è separato.
          </p>
          {personale.isError && (
            <button type="button" onClick={() => personale.refetch()}>
              Dati del personale non disponibili · Riprova
            </button>
          )}
          {autorizzato && paghe.isError && (
            <button type="button" onClick={() => void paghe.refetch()}>
              Cedolini non disponibili · Riprova
            </button>
          )}
          {paga && paga.bozze > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950">
              <div>
                <strong>
                  Margine provvisorio · {paga.bozze} cedolini in bozza
                </strong>
                <p className="text-xs">
                  Le bozze sono escluse dal consuntivo. Apri il confronto
                  economico per simularne l’effetto.
                </p>
              </div>
              {permessi.canViewPersone && (
                <a
                  className="rounded-md border border-amber-300 bg-white px-3 py-1.5"
                  href={
                    "/azienda/personale?tab=cedolini&anno=" +
                    anno +
                    "&mese=" +
                    mensilita
                  }
                >
                  Controlla paghe ↗
                </a>
              )}
            </div>
          )}
          {personaleOk &&
            (ore.operativiSenzaCommessa > 0 ||
              ore.oreInAttesa > 0 ||
              oreAltri > 0 ||
              senzaLordo.length > 0) && (
              <details className="rounded-lg border p-3">
                <summary className="cursor-pointer font-medium">
                  Presenze da verificare
                  {ore.operativiSenzaCommessa > 0
                    ? " · " +
                      ore.operativiSenzaCommessa +
                      " operativi senza ore su commessa"
                    : ""}
                </summary>
                <div className="mt-2 space-y-1">
                  <p>
                    Dipendenti · {ore.oreApprovate} ore approvate su commessa e{" "}
                    {ore.oreInAttesa} in attesa di approvazione.
                  </p>
                  {oreAltri > 0 && (
                    <p>
                      Altre {oreAltri} ore di operatori esterni o senza scheda
                      collegata. Verifica prima di attribuirle al personale
                      interno.
                    </p>
                  )}
                  {senzaLordo.length > 0 && (
                    <p>{senzaLordo.length} schede prive di lordo positivo.</p>
                  )}
                  <p>
                    Il conteggio degli operativi esclude il personale d’ufficio.
                    Verifica anche ferie, assenze e attività interne.
                  </p>
                  {permessi.canViewPersone && (
                    <a
                      className="inline-block rounded-md border px-3 py-1.5"
                      href={
                        "/azienda/personale?tab=presenze&vista_presenze=mensile&anno=" +
                        anno +
                        "&mese=" +
                        mensilita
                      }
                    >
                      Apri presenze ↗
                    </a>
                  )}
                </div>
              </details>
            )}
          {ce && ce.numero > 0 && (
            <p className="rounded-md bg-amber-50 p-2 text-amber-950">
              {ce.numero} voci con competenza stimata o destinazione da
              verificare per {euro(ce.sospesi)}. Le quote già assegnate sono
              incluse nel calcolo.
            </p>
          )}
        </>
      )}
      {aperto && !annuale && (
        <div className="space-y-3">
          {prova && (
            <label className="block text-xs">
              Spesa di riferimento per gli esempi
              <select
                className="mt-1 block w-full rounded-md border bg-background p-2 text-sm"
                value={prova.id}
                onChange={(e) => modifica(e.target.value)}
              >
                {voci.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name} · {formatCurrency(Number(x.amount))}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p className="text-xs text-muted-foreground">
            Prove indipendenti sui dati visibili. Le ipotesi non registrano
            pagamenti, fatture o movimenti. La previsione di cassa parte da
            oggi.
          </p>
          {provaOre && (
            <details className="rounded-lg border p-3">
              <summary className="cursor-pointer font-medium">
                Simula le squadre · {provaOre.persone} operativi ·{" "}
                {provaOre.ore.toLocaleString("it-IT")} ore ·{" "}
                {euro(provaOre.cent)}
              </summary>
              <div className="my-3 flex flex-wrap gap-4">
                <label>
                  Giorni da 8 ore{" "}
                  <select
                    className="rounded border bg-background p-1"
                    value={giorni}
                    onChange={(e) => setGiorni(Number(e.target.value))}
                  >
                    {Array.from({ length: 23 }, (_, i) => (
                      <option key={i}>{i + 1}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Commesse attive{" "}
                  <select
                    className="rounded border bg-background p-1"
                    value={Math.min(limite, squadre)}
                    onChange={(e) => setSquadre(Number(e.target.value))}
                  >
                    {Array.from({ length: limite }, (_, i) => (
                      <option key={i}>{i + 1}</option>
                    ))}
                  </select>
                </label>
              </div>
              {provaOre.righe.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap justify-between gap-2 border-t py-1"
                >
                  <span>{s.nomiAttivi?.[r.id] ?? r.id}</span>
                  <span>
                    {r.persone} addetti · {r.ore.toLocaleString("it-IT")} ore ·{" "}
                    {euro(r.cent)}
                  </span>
                </div>
              ))}
              <p className="mt-2 text-xs text-muted-foreground">
                Esempio con cantieri scelti automaticamente e squadre
                distribuite a rotazione. Solo operativi senza ore su commessa,
                entro le ore contrattuali residue, al costo orario individuale.{" "}
                {provaOre.esclusi > 0 && (
                  <>
                    Esclusi per tariffa o ore non disponibili:{" "}
                    {provaOre.esclusi}.{" "}
                  </>
                )}
                La quota di personale simulata non modifica presenze, cedolini o
                conto economico.
              </p>
            </details>
          )}
          <label className="block text-sm font-medium">
            Cosa vuoi simulare?
            <select
              className="mt-1 block w-full rounded-md border bg-background p-2"
              value={simulazioni[esempio] ? esempio : 0}
              onChange={(e) => scegliEsempio(+e.target.value)}
            >
              {simulazioni.map(([nome], i) => (
                <option key={nome} value={i}>
                  {nome}
                </option>
              ))}
            </select>
          </label>
          {[simulazioni[esempio] ?? simulazioni[0]].map(
            ([nome, nota, esito]) => (
              <div
                key={nome}
                className="flex flex-wrap items-center justify-between gap-2 border-t pt-2"
              >
                <div className="max-w-xl">
                  <b>{nome}</b>
                  <p className="text-xs text-muted-foreground">{nota}</p>
                </div>
                <strong className="tabular-nums">{esito}</strong>
              </div>
            ),
          )}
          <details>
            <summary className="cursor-pointer text-sm font-medium">
              Dettagli su personale, archivio e chiusure
            </summary>{" "}
            {verifiche.length > 0 && (
              <details>
                <summary className="cursor-pointer">
                  Archivio · {verifiche.length} verifiche su commesse e scadenze
                </summary>
                <div className="max-h-60 overflow-auto">
                  {verifiche.map(({ c, anno, motivo, valore }) => (
                    <a
                      key={c.id}
                      className="block border-b py-2 hover:underline"
                      href={
                        "/azienda/costi?tab=" +
                        (c.cost_type === "fixed"
                          ? "spese-fisse"
                          : "spese-variabili") +
                        "&costo=" +
                        encodeURIComponent(c.id)
                      }
                    >
                      {anno} · {motivo} · {c.name} · {euro(valore)} ↗
                    </a>
                  ))}
                </div>
              </details>
            )}
            {personaleOk && (
              <p>
                Personale stimato {formatCurrency(t.costoTotale)} ·{" "}
                {t.dipendentiConOre} su {t.dipendentiAttivi} con ore ·{" "}
                {t.oreLavorate} ore ordinarie e {t.oreStraordinario}{" "}
                straordinarie. La quota d’ufficio è già inclusa nella struttura.
              </p>
            )}
            {personaleOk && (
              <details className="rounded-md border p-3">
                <summary className="cursor-pointer">
                  Controllo ore · {ore.operativiSenzaCommessa} operativi senza
                  commessa su {ore.operativi}
                </summary>
                <p>
                  Secondo la classificazione attuale, {ore.ufficioSenzaCommessa}{" "}
                  su {ore.ufficio} addetti d’ufficio non hanno ore su cantieri.{" "}
                  {ore.senzaRuolo > 0 && (
                    <>{ore.senzaRuolo} profili da classificare.</>
                  )}
                </p>
                <p>
                  Dipendenti · {ore.oreAssegnate.toLocaleString("it-IT")} ore su
                  commessa · {ore.oreNonAssegnate.toLocaleString("it-IT")} senza
                  commessa · {ore.senzaOre} persone senza ore ·{" "}
                  {ore.piuCommesse} su più cantieri.
                </p>
                <p>
                  {oreAltri > 0 && (
                    <>
                      Altre {oreAltri.toLocaleString("it-IT")} ore di operatori
                      senza scheda dipendente sono incluse nel totale delle
                      presenze. Il loro costo va verificato separatamente.{" "}
                    </>
                  )}
                  {senzaLordo.length > 0 && (
                    <>
                      Tra le schede senza lordo, {ore.senzaLordoConTariffa} con
                      costo orario positivo e {ore.senzaBase} senza costo
                      orario.
                    </>
                  )}
                </p>
              </details>
            )}
            {storico && (
              <Chiusura
                key={JSON.stringify([company, mese, user?.id])}
                mese={mese}
                company={company}
                oggi={s.today}
                dati={storico}
                esclusi={s.storico.esclusi}
              />
            )}
          </details>
        </div>
      )}
      {prove && annuale && cassa && corrente && cassa.companyId === company && (
        <ProvaCassa cassa={cassa} struttura={cent(base)} />
      )}
    </section>
  );
}
