import { UniformSelect } from "@/components/ui/uniform-select";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FvRiconciliazioneBolletta } from "./FvRiconciliazioneBolletta";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useLettureBollettaFv } from "@/hooks/useLettureBollettaFv";
import { integraLettureBollettaFv, erroreLetturaBollettaFv, type LetturaBollettaFv } from "@/lib/fotovoltaico/lettureBolletta";
import {
  type AnalisiConsumiFv,
  analisiConsumiIniziale,
  CAMPI_NUMERO_BOLLETTA,
  CAMPI_TESTO_BOLLETTA,
  type CampoBollettaFv,
  type DatiBollettaFv,
  leggiAnalisiConsumi,
  riepilogoBollette,
  selezionaFornituraFv,
  validaLetturaBolletta,
} from "../../../supabase/functions/_shared/fvBollette";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const LABEL: Record<CampoBollettaFv, string> = {
  intestatario: "Intestatario / ragione sociale",
  codice_fiscale: "Codice fiscale",
  partita_iva: "Partita IVA",
  pod: "POD",
  fornitore: "Fornitore",
  indirizzo_fornitura: "Indirizzo di fornitura",
  uso: "Uso domestico o aziendale",
  periodo_dal: "Periodo dal",
  periodo_al: "Periodo al",
  tipo_lettura: "Lettura effettiva o stimata",
  potenza_impegnata_kw: "Potenza impegnata (kW)",
  potenza_disponibile_kw: "Potenza disponibile (kW)",
  potenza_massima_kw: "Potenza massima rilevata (kW)",
  consumo_periodo_kwh: "Consumo del periodo (kWh)",
  consumo_annuo_kwh: "Consumo annuo dichiarato (kWh)",
  f1_kwh: "Consumi F1 (kWh)",
  f2_kwh: "Consumi F2 (kWh)",
  f3_kwh: "Consumi F3 (kWh)",
  totale_da_pagare: "Totale da pagare (€)",
  spesa_fornitura: "Spesa per la fornitura (€)",
  quote_fisse: "Quote fisse del periodo (€)",
  quote_consumi: "Quote legate ai consumi (€)",
  quote_potenza: "Quote potenza del periodo (€)",
  imposte: "Imposte (€)",
  iva: "IVA (€)",
  spesa_annua: "Spesa annua dichiarata (€)",
  canone_tv: "Canone TV (€)",
  depositi: "Depositi (€)",
  arretrati: "Arretrati (€)",
  conguagli: "Conguagli (€)",
  bonus: "Bonus (€)",
  crediti: "Crediti (€)",
};
const PRINCIPALI: CampoBollettaFv[] = [
  "pod",
  "intestatario",
  "indirizzo_fornitura",
  "periodo_dal",
  "periodo_al",
  "consumo_periodo_kwh",
  "consumo_annuo_kwh",
  "totale_da_pagare",
  "quote_fisse",
  "spesa_annua",
];
const euro = (n: number | null) =>
  n == null
    ? "da verificare"
    : new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR" })
      .format(n);
type Props = {
  progettoId?: string | null;
  consumoManuale?: number | null;
  costoManuale?: number | null;
  value: AnalisiConsumiFv | null;
  azienda: boolean;
  modificabile: boolean;
  onChange: (a: AnalisiConsumiFv) => void;
  onApplica: (a: { consumo: number; costoEvitabile: number | null }) => void;
  onIndirizzo: (indirizzo: string) => void;
};
export function FvBolletteConsumi(props: Props) {
  const companyId = useEffectiveCompanyId();
  return <FvBolletteConsumiDettaglio key={`${companyId ?? ''}:${props.progettoId ?? ''}`} {...props} companyId={companyId} />;
}
function FvBolletteConsumiDettaglio(
  {
    companyId,
    progettoId,
    consumoManuale,
    costoManuale,
    value,
    azienda,
    modificabile,
    onChange,
    onApplica,
    onIndirizzo,
  }: Props & { companyId: ReturnType<typeof useEffectiveCompanyId> },
) {
  const t = useT();
  const a = value ?? analisiConsumiIniziale(azienda),
    [caricando, setCaricando] = useState(false),
    [manuale, setManuale] = useState(false),
    [verificaAperta, setVerificaAperta] = useState(false),
    [applicato, setApplicato] = useState(false),
    [errore, setErrore] = useState(""),
    [selezione, setSelezione] = useState(""),
    [url, setUrl] = useState<string | null>(null),
    [pagina, setPagina] = useState(1),
    [anteprimaErrore, setAnteprimaErrore] = useState(""),
    [tentativoAnteprima, setTentativoAnteprima] = useState(0);
  const interruzione = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null),
    attivo = useRef(true),
    corrente = useRef(a);
  useEffect(() => {
    corrente.current = a;
  }, [a]);
  const letture = useLettureBollettaFv(companyId, progettoId, modificabile, (jobs) => {
    const next = integraLettureBollettaFv(corrente.current, jobs);
    if (next !== corrente.current && attivo.current) {
      corrente.current = next;
      onChange(next);
    }
  });
  useEffect(() => {
    attivo.current = true;
    return () => {
      attivo.current = false;
      interruzione.current?.abort();
    };
  }, []);
  const doc = a.documenti.find((d) => d.id === selezione) ?? a.documenti[0],
    riepilogo = riepilogoBollette({
      ...a,
      documenti: a.documenti.map((d) =>
        (d.dati.pod ?? "") === a.podSelezionato ? { ...d, confermato: true } : d
      ),
    }),
    pods = [
      ...new Set(
        a.documenti.map((d) => d.dati.pod).filter((p): p is string => !!p),
      ),
    ];
  const documentoPath = doc?.path;
  useEffect(() => {
    let corrente = true, u: string | undefined;
    if (!documentoPath || !verificaAperta) return;
    void (async () => {
      await Promise.resolve();
      if (!corrente) return;
      setUrl(null);
      setAnteprimaErrore("");
      setPagina(1);
      try {
        const { data, error } = await supabase.storage.from("fv-bollette")
          .download(documentoPath);
        if (error || !data) {
          throw Error(
            t("Anteprima non disponibile. Verifica l’accesso al documento e riprova."),
          );
        }
        u = URL.createObjectURL(data);
        if (corrente) setUrl(u);
        else URL.revokeObjectURL(u);
      } catch (e) {
        if (corrente) {
          setAnteprimaErrore(
            e instanceof Error ? e.message : t("Anteprima non disponibile."),
          );
        }
      }
    })();
    return () => {
      corrente = false;
      if (u) URL.revokeObjectURL(u);
    };
  }, [documentoPath, tentativoAnteprima, verificaAperta]);
  const aggiornaDocumento = (patch: Partial<DatiBollettaFv>) => {
    if (!doc || !modificabile) return;
    setApplicato(false);
    onChange({
      ...a,
      documenti: a.documenti.map((d) =>
        d.id === doc.id
          ? { ...d, dati: { ...d.dati, ...patch }, confermato: false }
          : d
      ),
    });
  };
  const confermaDocumento = () => {
    if (!doc) return;
    const dati = validaLetturaBolletta(doc.dati, doc.pagine_totali);
    const invalidi = [...CAMPI_TESTO_BOLLETTA, ...CAMPI_NUMERO_BOLLETTA].filter(
      (k) => doc.dati[k] != null && dati[k] == null,
    );
    if (
      invalidi.length ||
      dati.storico_mensile.length !== doc.dati.storico_mensile.length
    ) {
      setErrore(
        t("Correggi i campi prima di confermare: {campi}.", {
          campi: invalidi.length
            ? invalidi.map((k) => t(LABEL[k])).join(", ")
            : t("mesi dello storico"),
        }),
      );
      return;
    }
    setErrore("");
    onChange({
      ...a,
      documenti: a.documenti.map((d) =>
        d.id === doc.id ? { ...d, dati, confermato: !d.confermato } : d
      ),
    });
  };
  const campo = (k: CampoBollettaFv) => {
    if (!doc) return null;
    const numero = (CAMPI_NUMERO_BOLLETTA as readonly string[]).includes(k),
      origine = doc.dati.pagine[k];
    return (
      <div key={k} className="block text-xs text-slate-700">
        <div className="flex flex-wrap items-center">
          <label htmlFor={`fv-bolletta-${doc.id}-${k}`}>{t(LABEL[k])}</label>
          {origine && (
            <button
              type="button"
              className="ml-2 underline text-sky-700"
              onClick={() => setPagina(origine)}
            >{t("pagina {origine}", { origine: String(origine ?? "") })}</button>
          )}
        </div>
        <Input
          id={`fv-bolletta-${doc.id}-${k}`}
          aria-label={t(LABEL[k])}
          className="mt-1"
          type={numero ? "number" : k.startsWith("periodo_") ? "date" : "text"}
          step={numero ? "any" : undefined}
          value={doc.dati[k] ?? ""}
          disabled={!modificabile}
          onChange={(e) =>
            aggiornaDocumento({
              [k]: e.target.value === ""
                ? null
                : numero
                ? Number(e.target.value)
                : e.target.value,
            } as Partial<DatiBollettaFv>)}
        />
        {doc.estratti[k] !== doc.dati[k] && (
          <span className="mt-1 block text-orange-700">{t("Corretto dall’operatore · estratto: {valore}", { valore: String(doc.estratti[k] ?? t("assente")) })}</span>
        )}
        {doc.dati[k] == null && (
          <span className="mt-1 block text-slate-500">
            {t("Dato non rilevato nel documento")}
          </span>
        )}
      </div>
    );
  };
  const carica = async (files: File[]) => {
    if (!modificabile || caricando) return;
    if (!companyId || !progettoId) {
      setErrore(t("Salva cliente e immobile prima di caricare le bollette."));
      return;
    }
    if (files.length > 12 || a.documenti.length + files.length > 60) {
      setErrore(
        t("Carica al massimo 12 file per volta, fino a 60 letture per preventivo."),
      );
      return;
    }
    const accettati = new Set([
      "application/pdf",
      "image/png",
      "image/jpeg",
      "image/webp",
    ]);
    if (
      files.some((f) =>
        !accettati.has(f.type) || !f.size || f.size > 20 * 1024 * 1024
      )
    ) {
      setErrore(
        t("Ogni documento deve essere un PDF, PNG, JPG o WebP fino a 20 MB."),
      );
      return;
    }
    setCaricando(true);
    setApplicato(false);
    setErrore("");
    try {
      for (const f of files) {
        if (!attivo.current) break;
        const hash = Array.from(
          new Uint8Array(
            await crypto.subtle.digest("SHA-256", await f.arrayBuffer()),
          ),
          (b) => b.toString(16).padStart(2, "0"),
        ).join("");
        if (corrente.current.documenti.some((d) => d.hash === hash)) {
          setErrore(t("{nome}: documento già presente, lettura non ripetuta.", { nome: f.name }));
          continue;
        }
        const est = f.type === "application/pdf"
            ? "pdf"
            : f.type === "image/jpeg"
            ? "jpg"
            : f.type === "image/png"
            ? "png"
            : "webp",
          path = `${companyId}/${progettoId}/${hash}.${est}`;
        const { error: uploadError } = await supabase.storage.from(
          "fv-bollette",
        ).upload(path, f, { contentType: f.type, upsert: false });
        if (
          uploadError &&
          String((uploadError as { statusCode?: string }).statusCode) !== "409"
        ) {
          throw Error(
            t("Caricamento non riuscito. Verifica accesso e connessione, poi riprova."),
          );
        }
        if (!attivo.current) break;
        const controller = new AbortController();
        interruzione.current = controller;
        const timeout = setTimeout(() => controller.abort(), 125000);
        let lettura;
        try {
          lettura = await supabase.functions.invoke("fv-leggi-bolletta", {
            body: { progetto_id: progettoId, path, nome: f.name.slice(0, 200), asincrona: true },
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timeout);
        }
        if (lettura.error) {
          throw Error(
            await erroreLetturaBollettaFv(lettura.error),
          );
        }
        if (lettura.data?.lettura?.id) {
          letture.ricarica();
          continue;
        }
        const validata = leggiAnalisiConsumi({
          ...analisiConsumiIniziale(azienda),
          documenti: lettura.data?.documenti,
        });
        if (!validata?.documenti.length) {
          throw Error(
            t("I dati estratti non sono validi. Verifica il documento o compila i consumi manualmente."),
          );
        }
        if (!attivo.current) break;
        const current = corrente.current;
        if (current.documenti.length + validata.documenti.length > 60) {
          throw Error(
            t("Questo documento supera il limite di 60 letture: separa i POD in progetti diversi."),
          );
        }
        const next = {
          ...current,
          documenti: [...current.documenti, ...validata.documenti],
          podSelezionato: current.podSelezionato ||
            validata.documenti[0].dati.pod || "",
          proiezioneConfermata: false,
        };
        corrente.current = next;
        onChange(next);
        setSelezione(validata.documenti[0].id);
      }
    } catch (e) {
      if (attivo.current) {
        setErrore(
          e instanceof Error
            ? e.message
            : t("Caricamento non riuscito. Puoi compilare i dati manualmente."),
        );
      }
    } finally {
      if (attivo.current) setCaricando(false);
      letture.ricarica();
      if (input.current) input.current.value = "";
    }
  };
  const riprendi = async (job: LetturaBollettaFv) => {
    setCaricando(true); setErrore("");
    try {
      const { error } = await supabase.functions.invoke("fv-leggi-bolletta", {
        body: { progetto_id: progettoId, path: job.path, nome: job.nome, asincrona: true, riprova: true },
      });
      if (error) throw Error(await erroreLetturaBollettaFv(error));
    } catch (e) {
      if (attivo.current) setErrore(e instanceof Error ? e.message : "Lettura non avviata. Riprova tra poco.");
    } finally {
      if (attivo.current) setCaricando(false);
      letture.ricarica();
    }
  };
  return (
    <section
      className="mb-4 rounded-2xl border border-slate-200 bg-white p-4 [&_button]:min-h-11 [&_input:not([type=checkbox])]:min-h-11 [&_select]:min-h-11"
      aria-label={t("Bollette e dati confermati della fornitura")}
      aria-busy={caricando}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-slate-900">
            {t("Parti dalla bolletta")}
          </h3>
          <p className="mt-1 text-sm text-slate-600">
            {t("Carica un PDF o una foto: ricaviamo consumi, spesa e quote fisse. Controlla il riepilogo e conferma.")}
          </p>
        </div>
        <Button
          type="button"
          disabled={!modificabile || caricando || !progettoId}
          onClick={() => input.current?.click()}
        >
          {caricando ? t("Caricamento in corso…") : t("Carica bolletta")}
        </Button>
        <input
          ref={input}
          type="file"
          accept="application/pdf,image/png,image/jpeg,image/webp"
          multiple
          hidden
          aria-label={t("Scegli bollette")}
          onChange={(e) => void carica(Array.from(e.target.files ?? []))}
        />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-500">
        <span>{t("PDF, scansioni e foto · fino a 20 MB")}</span>
        <button
          type="button"
          className="font-medium text-sky-700 underline"
          disabled={!modificabile}
          onClick={() => {
            const apri = !manuale;
            setManuale(apri);
            if (apri && !value && consumoManuale && consumoManuale > 0) {
              onChange({
                ...a,
                correzioni: {
                  consumoAnnuo: consumoManuale,
                  ...(costoManuale != null
                    ? { costiEvitabiliAnnui: consumoManuale * costoManuale }
                    : {}),
                },
              });
            }
          }}
        >
          {a.documenti.length
            ? t("Correggi consumi e spesa a mano")
            : t("Non ho la bolletta · inserisci a mano")}
        </button>
      </div>
      {caricando && (
        <p role="status" className="mt-3 text-sm">
          {t("Carico i documenti. La lettura continua anche se chiudi questa schermata.")}
        </p>
      )}
      {letture.errore && <div role="status" className="mt-3 text-sm text-orange-800">{letture.errore} <Button variant="outline" onClick={letture.ricarica}>{t("Ricarica stato")}</Button></div>}
      {letture.jobs.filter(job => job.stato !== "completata" || (leggiAnalisiConsumi({ ...analisiConsumiIniziale(), documenti: job.documenti })?.documenti.some(d => d.pagine_non_lette.length > 0) ?? false)).map(job => {
        const inCorso = job.stato === "in_corso" && Date.parse(job.scade_il) > letture.ora;
        const confermata = a.documenti.some(d => d.path === job.path && d.confermato);
        return <div key={job.id} role="status" className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 p-3 text-sm">
          <div><strong>{job.nome}</strong><p>{inCorso ? t("Lettura in corso. Puoi uscire: ritroverai i dati quando riapri il progetto.") : job.errore ?? (job.stato === "completata" ? t("Alcune pagine non sono state lette. Puoi rileggere le pagine mancanti prima di confermare.") : t("La lettura si è interrotta. Il file è già caricato: riprendi senza caricarlo di nuovo."))}</p></div>
          {!inCorso && !confermata && <Button type="button" variant="outline" disabled={!modificabile || caricando} onClick={() => void riprendi(job)}>{t("Riprendi lettura")}</Button>}
        </div>;
      })}
      {errore && (
        <p role="alert" className="mt-3 text-sm text-red-700">{errore}</p>
      )}
      {!!a.documenti.length && (
        <>
          {pods.length > 1 && (
            <label className="mt-4 block text-sm">
              {t("Quale fornitura vuoi usare?")}
              <UniformSelect
                aria-label={t("POD del preventivo")}
                className="ml-2 rounded-lg border p-2"
                disabled={!modificabile}
                value={a.podSelezionato}
                onChange={(e) => {
                  onChange(selezionaFornituraFv(a, e.target.value));
                  setApplicato(false);
                }}
              >
                <option value="">{t("Scegli la fornitura")}</option>
                {pods.map((p) => <option key={p} value={p}>{p}</option>)}
              </UniformSelect>
            </label>
          )}
          <details
            className="mt-4 rounded-xl border border-slate-200 p-3"
            open={verificaAperta}
            onToggle={(e) => setVerificaAperta(e.currentTarget.open)}
          >
            <summary className="cursor-pointer text-sm font-medium text-slate-700">{t("Controlla i documenti e i dati letti ({n})", { n: a.documenti.length })}</summary>
            <div className="my-3 grid gap-3 sm:grid-cols-2">
              <label className="text-sm">
                {t("Documento da verificare")}<UniformSelect
                  aria-label={t("Documento bolletta")}
                  className="mt-1 w-full rounded border p-2"
                  value={doc?.id ?? ""}
                  onChange={(e) => setSelezione(e.target.value)}
                >
                  {a.documenti.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.nome} · {d.dati.pod ?? t("POD da verificare")}
                      {d.confermato ? ` ${t("· confermato")}` : ` ${t("· da verificare")}`}
                    </option>
                  ))}
                </UniformSelect>
              </label>
              <label className="text-sm">
                {t("Fornitura usata dal preventivo")}<UniformSelect
                  aria-label={t("POD nei dettagli della bolletta")}
                  className="mt-1 w-full rounded border p-2"
                  disabled={!modificabile}
                  value={a.podSelezionato}
                  onChange={(e) =>
                    onChange(selezionaFornituraFv(a, e.target.value))}
                >
                  <option value="">{t("Seleziona POD")}</option>
                  {pods.map((p) => <option key={p} value={p}>{p}</option>)}
                </UniformSelect>
              </label>
            </div>
            {doc && (
              <>
                <div className="grid gap-4 lg:grid-cols-2">
                  <div>
                    {anteprimaErrore && (
                      <p role="alert" className="text-sm text-orange-800">
                        {anteprimaErrore}{" "}
                        <button
                          type="button"
                          className="underline"
                          onClick={() =>
                            setTentativoAnteprima((v) =>
                              v + 1
                            )}
                        >
                          {t("Riprova anteprima")}
                        </button>
                      </p>
                    )}
                    {url && (doc.mime === "application/pdf"
                      ? (
                        <iframe
                          title={t("Bolletta {nome}", { nome: String(doc.nome ?? "") })}
                          src={`${url}#page=${pagina}`}
                          className="h-[540px] w-full rounded border"
                        />
                      )
                      : (
                        <img
                          src={url}
                          alt={t("Bolletta {nome}", { nome: String(doc.nome ?? "") })}
                          className="max-h-[540px] w-full object-contain"
                        />
                      ))}
                  </div>
                  <div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {PRINCIPALI.map(campo)}
                    </div>
                    <details className="mt-3">
                      <summary className="cursor-pointer text-sm font-medium">
                        {t("Potenza, fasce e altre voci della bolletta")}
                      </summary>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        {[...CAMPI_TESTO_BOLLETTA, ...CAMPI_NUMERO_BOLLETTA]
                          .filter((k) => !PRINCIPALI.includes(k)).map(campo)}
                      </div>
                      <fieldset className="mt-3">
                        <legend className="text-sm">
                          {t("Storico mensile da verificare")}
                        </legend>
                        <div className="mt-2 grid gap-2">
                          {doc.dati.storico_mensile.map((r, i) => (
                            <div
                              key={`${doc.id}-${i}`}
                              className="grid grid-cols-[1fr_1fr_auto] items-end gap-2"
                            >
                              <label className="text-xs">
                                {t("Mese")}<Input
                                  aria-label={t("Mese storico {i}", { i: i + 1 })}
                                  type="month"
                                  value={r.mese}
                                  disabled={!modificabile}
                                  onChange={(e) =>
                                    aggiornaDocumento({
                                      storico_mensile: doc.dati.storico_mensile
                                        .map((v, j) =>
                                          i === j
                                            ? { ...v, mese: e.target.value }
                                            : v
                                        ),
                                    })}
                                />
                              </label>
                              <label className="text-xs">
                                kWh<Input
                                  aria-label={t("Consumo storico {i}", { i: i + 1 })}
                                  type="number"
                                  min={0}
                                  value={r.kwh}
                                  disabled={!modificabile}
                                  onChange={(e) => {
                                    const n = Number(e.target.value);
                                    if (Number.isFinite(n) && n >= 0) {
                                      aggiornaDocumento({
                                        storico_mensile: doc.dati
                                          .storico_mensile
                                          .map((v, j) =>
                                            i === j ? { ...v, kwh: n } : v
                                          ),
                                      });
                                    }
                                  }}
                                />
                              </label>
                              <button
                                type="button"
                                className="text-xs underline"
                                disabled={!modificabile}
                                onClick={() =>
                                  aggiornaDocumento({
                                    storico_mensile: doc.dati.storico_mensile
                                      .filter((_, j) => i !== j),
                                  })}
                              >{t("Togli mese {i}", { i: i + 1 })}</button>
                            </div>
                          ))}
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          className="mt-2"
                          disabled={!modificabile ||
                            doc.dati.storico_mensile.length >= 36}
                          onClick={() => {
                            const mesi = doc.dati.storico_mensile,
                              ultimo = mesi.at(-1)?.mese ??
                                new Date().toISOString().slice(0, 7),
                              [y, m] = ultimo.split("-").map(Number),
                              mese = mesi.length
                                ? new Date(Date.UTC(y, m, 1)).toISOString()
                                  .slice(
                                    0,
                                    7,
                                  )
                                : ultimo;
                            aggiornaDocumento({
                              storico_mensile: [...mesi, { mese, kwh: 0 }],
                            });
                          }}
                        >
                          {t("Aggiungi mese allo storico")}
                        </Button>
                      </fieldset>
                    </details>
                    <label className="mt-3 flex gap-2 text-sm">
                      <input
                        type="checkbox"
                        disabled={!modificabile}
                        checked={doc.dati.rettifica}
                        onChange={(e) =>
                          aggiornaDocumento({ rettifica: e.target.checked })}
                      />{t("Questo documento rettifica consumi già fatturati: escludilo dalla somma dei periodi")}
                    </label>
                    {doc.dati.avvisi.length > 0 && (
                      <ul className="mt-3 list-disc pl-4 text-xs text-orange-800">
                        {doc.dati.avvisi.map((v, i) => (
                          <li key={`${i}-${v}`}>{v}</li>
                        ))}
                      </ul>
                    )}
                    <Button
                      type="button"
                      className="mt-3"
                      disabled={!modificabile}
                      onClick={confermaDocumento}
                    >
                      {doc.confermato
                        ? t("Riapri verifica")
                        : t("Conferma i dati di questa bolletta")}
                    </Button>
                    {doc.dati.indirizzo_fornitura && (
                      <Button
                        type="button"
                        variant="outline"
                        className="ml-2 mt-3"
                        disabled={!modificabile}
                        onClick={() =>
                          onIndirizzo(doc.dati.indirizzo_fornitura!)}
                      >
                        {t("Proponi indirizzo di fornitura")}
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      className="mt-3"
                      disabled={!modificabile}
                      onClick={() =>
                        onChange({
                          ...a,
                          documenti: a.documenti.filter((d) => d.id !== doc.id),
                          proiezioneConfermata: false,
                        })}
                    >
                      {t("Escludi documento dall’analisi")}
                    </Button>
                  </div>
                </div>
              </>
            )}
          </details>
          <p className="mt-3 text-xs text-slate-500">
            {t("Copertura: {giorni} giorni · {periodo}.", {
              giorni: riepilogo.giorniCoperti,
              periodo: riepilogo.mesiCoperti.length
                ? t("{n} mesi coperti", { n: riepilogo.mesiCoperti.length })
                : t("periodo non disponibile"),
            })}{" "}
            {riepilogo.stimato
              ? t("Consumo annuo proiettato dal periodo disponibile.")
              : t("Consumo annuo dichiarato o storico completo.")}
          </p>
          {riepilogo.stimato && (
            <label className="mt-2 flex gap-2 text-sm">
              <input
                type="checkbox"
                checked={a.proiezioneConfermata}
                disabled={!modificabile}
                onChange={(e) =>
                  onChange({ ...a, proiezioneConfermata: e.target.checked })}
              />{t("Confermo l’uso della proiezione annua indicativa")}
            </label>
          )}
        </>
      )}
      {(a.documenti.length > 0 || riepilogo.consumoAnnuo != null) && (
        <div
          className="mt-5 grid gap-3 sm:grid-cols-3"
          aria-label={t("Riepilogo automatico della bolletta")}
        >
          <div className="rounded-xl bg-slate-50 p-4">
            <p className="text-xs text-slate-500">
              {t("Consumo annuo")}{riepilogo.stimato ? ` ${t("· stima")}` : ""}
            </p>
            <p className="mt-1 text-xl font-semibold text-slate-900">
              {riepilogo.consumoAnnuo?.toLocaleString(intlCampo(), {
                maximumFractionDigits: 0,
              }) ?? t("Da completare")}
              <span className="ml-1 text-sm font-normal">kWh</span>
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 p-4">
            <p className="text-xs text-slate-500">
              {t("Spesa attuale")}{riepilogo.spesaStimata ? ` ${t("· annualizzata")}` : ""}
            </p>
            <p className="mt-1 text-xl font-semibold text-slate-900">
              {euro(riepilogo.spesaAnnua)}
              <span className="text-sm font-normal">/anno</span>
            </p>
            {riepilogo.spesaAnnua != null && (
              <p className="mt-1 text-xs text-slate-500">{t("Circa {valore}/mese", { valore: euro(riepilogo.spesaAnnua / 12) })}</p>
            )}
          </div>
          <div className="rounded-xl bg-emerald-50 p-4">
            <p className="text-xs text-emerald-800">
              {t("Costo usato per il risparmio")}
            </p>
            <p className="mt-1 text-xl font-semibold text-emerald-950">
              {riepilogo.costoEvitabileKwh?.toLocaleString(intlCampo(), {
                maximumFractionDigits: 3,
              }) ?? t("Da verificare")}
              <span className="ml-1 text-sm font-normal">{t("€/kWh")}</span>
            </p>
            {riepilogo.fissiAnnui != null && (
              <p className="mt-1 text-xs text-emerald-800">{t("{fissiAnnui}/anno di quote fisse restano", { fissiAnnui: euro(riepilogo.fissiAnnui) })}</p>
            )}
          </div>
        </div>
      )}
      {(a.documenti.length > 0 || riepilogo.consumoAnnuo != null) && <FvRiconciliazioneBolletta consumo={consumoManuale ?? riepilogo.consumoAnnuo} costoKwh={costoManuale ?? riepilogo.costoEvitabileKwh} fissi={riepilogo.fissiAnnui} spesaLetta={riepilogo.spesaAnnua} />}
      {riepilogo.fonteCosto === "spesa_meno_fissi" && (
        <p className="mt-2 text-xs text-slate-500">
          {t("Proposta: spesa ricorrente meno quote fisse, divisa per i consumi. Puoi correggerla qui sotto.")}
        </p>
      )}
      {/* Un solo interruttore: il link «Non ho la bolletta / Correggi…» qui sopra.
          I campi restano nel documento e si nascondono, come faceva il details. */}
      <div className="mt-4" hidden={!manuale}>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {([[
            "consumoAnnuo",
            "Consumo annuo confermato (kWh)",
            riepilogo.consumoAnnuo,
          ], [
            "spesaAnnua",
            "Spesa annua ricorrente confermata (€)",
            riepilogo.spesaAnnua,
          ], [
            "costiFissiAnnui",
            "Quote fisse annue che restano (€)",
            riepilogo.fissiAnnui,
          ], [
            "costiEvitabiliAnnui",
            "Costi annui proporzionali evitabili (€)",
            riepilogo.costiEvitabiliAnnui,
          ]] as const).map(([k, label, proposta]) => (
            <label key={k} className="text-sm">
              {label}
              <Input
                aria-label={label}
                type="number"
                min={0}
                step="any"
                value={a.correzioni[k] ??
                  (proposta == null ? "" : Math.round(proposta * 100) / 100)}
                disabled={!modificabile}
                placeholder={proposta == null
                  ? t("Da verificare")
                  : String(Math.round(proposta * 100) / 100)}
                onChange={(e) => {
                  const n = Number(e.target.value), c = { ...a.correzioni };
                  if (e.target.value === "") {
                    delete c[k];
                  } else if (Number.isFinite(n) && n >= 0) {
                    c[k] = n;
                  }
                  onChange({ ...a, correzioni: c });
                  setApplicato(false);
                }}
              />
            </label>
          ))}
        </div>
        <p className="mt-3 text-sm">
          {t("Oggi:")} <strong>{t("{importo}/anno", { importo: euro(riepilogo.spesaAnnua) })}</strong>{" "}
          {t("· quote fisse:")} <strong>{t("{importo}/anno", { importo: euro(riepilogo.fissiAnnui) })}</strong>{" "}
          {t("· costo evitabile:")}{" "}
          <strong>
            {riepilogo.costoEvitabileKwh == null
              ? t("da confermare")
              : t("{costoEvitabileKwh} €/kWh", { costoEvitabileKwh: riepilogo.costoEvitabileKwh.toLocaleString(intlCampo(), {
                  maximumFractionDigits: 4,
                }) })}
          </strong>.
        </p>
        <p className="mt-2 text-xs text-slate-500">
          {t("Conferma quali quote sono proporzionali ai consumi. Canone TV, depositi, arretrati e conguagli richiedono verifica separata. Le tue correzioni restano quando aggiungi nuove bollette.")}
        </p>
      </div>
      {a.documenti.filter((d) =>
        (d.dati.pod ?? "") === a.podSelezionato &&
        (d.dati.avvisi.length > 0 || d.pagine_non_lette.length > 0)
      ).map((d) => (
        <div
          key={d.id}
          role="status"
          className="mt-3 rounded-lg bg-orange-50 p-3 text-xs text-orange-900"
        >
          <strong>{t("{nome} · da verificare", { nome: String(d.nome ?? "") })}</strong>
          {d.pagine_non_lette.length > 0 && (
            <p>{t("Pagine non lette: {pagine_non_lette}.", { pagine_non_lette: d.pagine_non_lette.join(", ") })}</p>
          )}
          {d.dati.avvisi.slice(0, 3).map((v, i) => <p key={i}>{v}</p>)}
          <button
            type="button"
            className="mt-1 underline"
            onClick={() => {
              setSelezione(d.id);
              setVerificaAperta(true);
            }}
          >
            {t("Controlla questo documento")}
          </button>
        </div>
      ))}
      {riepilogo.avvisi.map((v, i) => (
        <p
          key={`${i}-${v}`}
          role="status"
          className="mt-2 text-xs text-orange-800"
        >
          {v}
        </p>
      ))}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button
          type="button"
          disabled={!modificabile || caricando || !riepilogo.costiCoerenti ||
            !(riepilogo.consumoAnnuo && riepilogo.consumoAnnuo > 0) ||
            riepilogo.costoEvitabileKwh == null ||
            (!riepilogo.pronto && a.documenti.length > 0)}
          onClick={() => {
            const documenti = a.documenti.map((d) => {
              if ((d.dati.pod ?? "") !== a.podSelezionato) return d;
              const dati = validaLetturaBolletta(d.dati, d.pagine_totali);
              const invalidi = [
                ...CAMPI_TESTO_BOLLETTA,
                ...CAMPI_NUMERO_BOLLETTA,
              ].filter((k) => d.dati[k] != null && dati[k] == null);
              if (
                invalidi.length ||
                dati.storico_mensile.length !== d.dati.storico_mensile.length
              ) return null;
              return { ...d, dati, confermato: true };
            });
            if (documenti.some((d) => d == null)) {
              setErrore(
                "Controlla i dati letti: alcuni valori non sono validi.",
              );
              setVerificaAperta(true);
              return;
            }
            const next = { ...a, documenti: documenti as typeof a.documenti };
            onChange(next);
            onApplica({
              consumo: riepilogo.consumoAnnuo!,
              costoEvitabile: riepilogo.costoEvitabileKwh,
            });
            setErrore("");
            setApplicato(true);
          }}
        >
          {t("Conferma e usa questi dati")}
        </Button>
        {applicato && (
          <span role="status" className="text-sm font-medium text-emerald-700">
            {t("Dati pronti per il preventivo")}
          </span>
        )}
        {riepilogo.costoEvitabileKwh == null && (
          <button
            type="button"
            className="text-sm text-sky-700 underline"
            disabled={!modificabile}
            onClick={() => setManuale(true)}
          >
            {t("Completa solo i dati mancanti")}
          </button>
        )}
      </div>
    </section>
  );
}
