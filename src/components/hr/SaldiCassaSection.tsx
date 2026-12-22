import { OrderSelectCombobox } from "@/components/warehouse/OrderSelectCombobox";
import { useState, useRef } from "react";
import { useBozzaScheda } from "@/components/hr/scheda/bozze";
import {
  useRegistroPersonale,
  type ComandoPersonale,
} from "@/hooks/useRegistroPersonale";
import {
  CAUSALI_EDILI,
  oreInMinuti,
  type CausaleEdile,
} from "@/lib/personale/contrattoApplicabile";
import {
  ultimeVersioni,
  saldiEdili,
  preparaExportEdile,
  type RigaRegistro,
  type MovimentoEdile,
  type CassaConfigurata,
  type SnapshotEdile,
} from "@/lib/personale/registroEdile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { UniformSelect } from "@/components/ui/uniform-select";
import { usePermissions } from "@/hooks/usePermissions";
import { HrQueryError } from "./HrQueryError";
import { toast } from "sonner";
import { formatDateShort } from "@/lib/formatters";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { Download, Plus, Check, Undo2 } from "lucide-react";
const oggi = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(
    new Date(),
  );
const ore = (n: number | null) =>
  n === null
    ? "Da configurare"
    : new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 }).format(
        n / 60,
      ) + " h";
/** Le date dentro una frase preparata altrove, scritte come si leggono. */
const conDate = (testo: string) => testo.replace(/\d{4}-\d{2}-\d{2}/g, (d) => formatDateShort(d));
const nomeMese = (mese: string) =>
  new Intl.DateTimeFormat("it-IT", { month: "long", year: "numeric" }).format(new Date(mese + "-15T12:00:00"));
const baseCassa = (): CassaConfigurata => ({
  dal: "",
  al: null,
  orderId: null,
  nome: "",
  codice: "",
  matricolaAzienda: "",
  matricolaLavoratore: "",
  piattaforma: "",
  versione: "",
  mappatura: {},
  nonApplicabile: false,
  motivo: "",
});
export function SaldiCassaSection({
  companyId,
  profiloId,
}: {
  companyId: string;
  profiloId: string;
}) {
  const [area, setArea] = useState("saldi"),
    [aziendaAperta, setAziendaAperta] = useState(false);
  return (
    <section className="space-y-3 border-t pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">Ferie, permessi e Cassa Edile</h3>
        <div className="inline-flex rounded-lg bg-muted p-1">
          {[
            ["saldi", "Saldi e movimenti"],
            ["cassa", "Cassa ed export"],
          ].map(([id, label]) => (
            <Button
              key={id}
              type="button"
              size="sm"
              variant={area === id ? "secondary" : "ghost"}
              className="h-8 text-xs"
              aria-pressed={area === id}
              onClick={() => { setArea(id); setAziendaAperta(false); }}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
      <Registro
        key={companyId + profiloId + area}
        company={companyId}
        profile={profiloId}
        area={area}
      />
      {area === "cassa" && (
        // Resta montato dopo la prima apertura: richiudendo non si perde quello che si sta scrivendo.
        <details
          className="rounded-lg border p-3"
          onToggle={(e) => { if (e.currentTarget.open) setAziendaAperta(true); }}
        >
          <summary className="cursor-pointer text-sm font-medium">
            Impostazioni Cassa dell’azienda
          </summary>
          <div className="mt-3 space-y-3">
            <p className="text-xs font-medium text-amber-800">
              Vale per tutta l’azienda, non solo per questa persona.
            </p>
            {aziendaAperta && (
              <Registro key={companyId} company={companyId} profile={null} area="cassa" />
            )}
          </div>
        </details>
      )}
    </section>
  );
}
function Registro({
  company,
  profile,
  area,
}: {
  company: string;
  profile: string | null;
  area: string;
}) {
  const q = useRegistroPersonale(company, profile),
    p = usePermissions();
  const edit = p.canEditPersone && !p.solaLettura && !p.isLoading;
  // Le impostazioni dell'azienda stanno nella stessa pagina: i loro campi hanno nomi diversi.
  const pre = profile ? "" : "azienda-";
  const [form, setForm] = useState<"movimento" | "cassa" | null>(null),
    [mese, setMese] = useState(oggi().slice(0, 7)),
    [data, setData] = useState(oggi()),
    [causale, setCausale] = useState<CausaleEdile>("ferie"),
    [tipo, setTipo] = useState<MovimentoEdile["tipo"]>("saldo_iniziale"),
    [minuti, setMinuti] = useState(""),
    [nota, setNota] = useState(""),
    [cassa, setCassa] = useState(baseCassa),
    [current, setCurrent] = useState<RigaRegistro | null>(null),
    [download, setDownload] = useState(false);
  useBozzaScheda(!!form, "Ferie, permessi e Cassa Edile", "contratto");
  const request = useRef<string | null>(null);
  const rows = q.data ?? [];
  const ledger = rows.filter(
    (r) => r.tipo === "movimento",
  ) as RigaRegistro<MovimentoEdile>[];
  const saldi = saldiEdili(ledger, oggi());
  // Senza niente scritto due riquadri «Da configurare», una nota e un elenco vuoto dicevano la stessa cosa.
  const daImpostare = ledger.length === 0;
  const avvisi = rows.filter((r) => r.tipo === "avviso") as RigaRegistro<{
    causale: string;
    dal: string;
    al: string;
    nota: string;
  }>[];
  const avvisiAttuali = avvisi.filter((r) => {
    const s = saldi.find((s) => s.causale === r.dati.causale);
    return !s?.dal || r.dati.al >= s.dal;
  });
  const casse = ultimeVersioni(
    rows.filter((r) => r.tipo === "cassa"),
  ) as RigaRegistro<CassaConfigurata>[];
  const ownRule =
    ultimeVersioni(
      rows.filter((r) => r.tipo === "regole" && r.profilo_id === profile),
    )[0] ?? null;
  const effectiveRule =
    ownRule ??
    ultimeVersioni(
      rows.filter((r) => r.tipo === "regole" && r.profilo_id === null),
    )[0];
  const negativeAllowed = !!(
    effectiveRule?.dati as { consentiSaldoNegativo?: boolean }
  )?.consentiSaldoNegativo;
  const exports = rows.filter(
    (r) => r.tipo === "export",
  ) as RigaRegistro<SnapshotEdile>[];
  const command = async (
    tipoRegistro: ComandoPersonale["tipo"],
    dati: unknown,
    existing: RigaRegistro | null = null,
  ) => {
    request.current ??= crypto.randomUUID();
    try {
      const result = await q.save.mutateAsync({
        tipo: tipoRegistro,
        entita:
          existing && existing.revisione > 0
            ? existing.entita_id
            : request.current,
        attesa: existing?.revisione ?? 0,
        richiesta: request.current,
        dati: dati as Record<string, unknown>,
      });
      request.current = null;
      setForm(null);
      setCurrent(null);
      toast.success("Registro aggiornato");
      return result;
    } catch (e) {
      toast.error(messaggioErrore(e, "Registro non aggiornato. Riprova."));
      return null;
    }
  };
  const newForm = (f: "movimento" | "cassa", r: RigaRegistro | null = null) => {
    request.current = null;
    setCurrent(r);
    setNota("");
    setMinuti("");
    setForm(f);
    if (f === "cassa")
      setCassa(r ? (structuredClone(r.dati) as CassaConfigurata) : baseCassa());
  };
  const updateCassa = (patch: Partial<CassaConfigurata>) => {
    request.current = null;
    setCassa((c) => ({ ...c, ...patch }));
  };
  const exportFile = async (
    row: RigaRegistro<SnapshotEdile>,
    format: "csv" | "xlsx" | "pdf" | "json",
  ) => {
    setDownload(true);
    try {
      const { scaricaRegistroEdile } = await import(
        "@/lib/personale/esportazioniEdili"
      );
      await scaricaRegistroEdile(row, format);
    } catch (e) {
      toast.error(messaggioErrore(e, "Esportazione non riuscita. Riprova."));
    } finally {
      setDownload(false);
    }
  };
  if (q.isLoading)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Caricamento registro…
      </p>
    );
  if (q.isError)
    return (
      <HrQueryError
        label="Registro personale non disponibile"
        onRetry={q.refetch}
      />
    );
  return (
    <div className="space-y-3">
      {area === "saldi" ? (
        <>
          {avvisiAttuali.length > 0 && (
            <div
              role="status"
              className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800"
            >
              <p className="font-medium">
                Verifica le richieste prima di usare il saldo disponibile
              </p>
              <ul className="mt-1 space-y-1">
                {avvisiAttuali.map((r) => (
                  <li key={r.id}>{conDate(r.dati.nota)}</li>
                ))}
              </ul>
              <a
                href="/azienda/personale?tab=richieste"
                className="mt-2 inline-block underline"
              >
                Apri Richieste
              </a>
            </div>
          )}
          {!daImpostare && <div className="grid gap-3 sm:grid-cols-2">
            {saldi.map((s) => (
              <div key={s.causale} className="rounded-lg border p-3">
                <p className="text-xs text-muted-foreground">
                  {CAUSALI_EDILI[s.causale].label}
                </p>
                {s.dal && (
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Saldo dal {formatDateShort(s.dal)}
                  </p>
                )}
                <p className="mt-1 text-xl font-semibold">
                  {avvisiAttuali.some((r) => r.dati.causale === s.causale)
                    ? "Da verificare"
                    : ore(s.residuo)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Iniziale e maturato {ore(s.configurato ? s.maturato : null)} · Fruito{" "}
                  {ore(s.fruito)} · Prenotato {ore(s.prenotato)}
                </p>
              </div>
            ))}
          </div>}
          {daImpostare && (
            <p className="text-sm text-muted-foreground">
              Saldi non ancora impostati. Parti dal saldo iniziale concordato con il consulente, anche se è zero.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              disabled={!edit || !profile}
              onClick={() => newForm("movimento")}
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              {daImpostare ? "Imposta saldo iniziale" : "Registra movimento"}
            </Button>
          </div>
          {!daImpostare && <p className="text-xs text-muted-foreground">
            Le richieste approvate sono prenotate una sola volta. I saldi
            storici in giorni e i ROL restano distinti; non vengono convertiti
            automaticamente. I permessi virtuali non producono movimenti.
          </p>}
          {!daImpostare && <div className="divide-y rounded-lg border">
            {ultimeVersioni(ledger).map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs"
                >
                  <div>
                    <p className="font-medium">
                      {CAUSALI_EDILI[r.dati.causale].label} ·{" "}
                      {r.dati.tipo.replaceAll("_", " ")}
                    </p>
                    <p className="mt-1 text-muted-foreground">
                      {formatDateShort(r.dati.giorni[0].data)} ·{" "}
                      {ore(r.dati.giorni.reduce((n, g) => n + g.minuti, 0))} ·{" "}
                      {r.dati.stato} · {r.dati.nota}
                    </p>
                  </div>
                  {r.dati.tipo === "assenza" &&
                    r.dati.stato !== "annullata" && (
                      <div className="flex gap-1">
                        {r.dati.stato === "approvata" && (
                          <Button
                            type="button"
                            aria-label="Consuntiva assenza"
                            size="sm"
                            variant="outline"
                            disabled={!edit || q.save.isPending}
                            onClick={() => {
                              request.current = null;
                              void command(
                                "movimento",
                                { ...r.dati, stato: "consuntivata" },
                                r,
                              );
                            }}
                          >
                            <Check className="mr-1 h-3 w-3" />
                            Consuntiva
                          </Button>
                        )}
                        {r.revisione > 0 ? (
                          <Button
                            type="button"
                            aria-label="Annulla assenza"
                            size="sm"
                            variant="ghost"
                            disabled={!edit || q.save.isPending}
                            onClick={() => {
                              request.current = null;
                              void command(
                                "movimento",
                                { ...r.dati, stato: "annullata" },
                                r,
                              );
                            }}
                          >
                            <Undo2 className="mr-1 h-3 w-3" />
                            {r.dati.origine?.startsWith("hr_richieste:")
                              ? "Ripristina prenotazione"
                              : "Annulla"}
                          </Button>
                        ) : (
                          <a
                            className="self-center px-2 underline"
                            href="/azienda/personale?tab=richieste"
                          >
                            Gestisci richiesta
                          </a>
                        )}
                      </div>
                    )}
                </div>
              ))}
          </div>}
        </>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              Destinazione valida per periodo; una commessa specifica prevale
              sul modello generale.
            </p>
            <Button
              type="button"
              size="sm"
              disabled={!edit}
              onClick={() => newForm("cassa")}
            >
              Aggiungi destinazione
            </Button>
          </div>
          {casse.length === 0 ? (
            <div className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
              Cassa non configurata. Puoi registrare anche la non applicabilità
              motivata.
            </div>
          ) : (
            casse.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm"
              >
                <div>
                  <p className="font-medium">
                    {r.dati.nonApplicabile ? "Non applicabile" : r.dati.nome} ·{" "}
                    {r.profilo_id ? "Persona" : "Azienda"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Dal {formatDateShort(r.dati.dal)}
                    {r.dati.al ? " al " + formatDateShort(r.dati.al) : ""} ·{" "}
                    {r.dati.orderId
                      ? "Commessa specifica"
                      : "Tutte le commesse"}{" "}
                    · revisione {r.revisione}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={
                    !edit || (profile === null && r.profilo_id !== null)
                  }
                  onClick={() => {
                    if (r.profilo_id === profile) newForm("cassa", r);
                    else {
                      newForm("cassa");
                      setCassa({
                        ...structuredClone(r.dati),
                        matricolaLavoratore: "",
                      });
                    }
                  }}
                >
                  {r.profilo_id === profile ? "Modifica" : "Personalizza"}
                </Button>
              </div>
            ))
          )}
          {profile && (
            <div className="space-y-3 rounded-lg border p-3">
              <div className="flex flex-wrap items-end gap-2">
                <div>
                  <Label htmlFor={pre + "export-mese"}>Mese da esportare</Label>
                  <Input
                    id={pre + "export-mese"}
                    type="month"
                    value={mese}
                    onInput={(e) => setMese(e.currentTarget.value)}
                    onChange={(e) => setMese(e.target.value)}
                  />
                </div>
                <Button
                  type="button"
                  disabled={!edit || q.save.isPending}
                  onClick={() => {
                    request.current = null;
                    void command("export", { mese });
                  }}
                >
                  Prepara esportazione
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Copia storica per il consulente: CSV, Excel, PDF e dati
                originali. Non è una denuncia MUT/DUE e non invia nulla alla
                Cassa.
              </p>
              {exports.map((r) => {
                const report = preparaExportEdile(r.dati);
                return (
                  <div key={r.id} className="space-y-2 border-t pt-3">
                    <p className="text-sm font-medium">
                      {nomeMese(r.dati.mese)} · {report.righe.length} righe ·{" "}
                      {new Date(r.created_at).toLocaleString("it-IT")}
                    </p>
                    {report.anomalie.length > 0 && (
                      <p className="text-xs text-amber-700">
                        {conDate(report.anomalie.join(" · "))}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {(["csv", "xlsx", "pdf", "json"] as const).map((f) => (
                        <Button
                          key={f}
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={download}
                          onClick={() => void exportFile(r, f)}
                        >
                          <Download className="mr-1 h-3 w-3" />
                          {f.toUpperCase()}
                        </Button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
      {form && (
        <fieldset
          disabled={q.save.isPending}
          className="space-y-3 rounded-lg border bg-muted/20 p-3"
        >
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-medium">
              {form === "movimento" ? "Nuovo movimento" : "Destinazione Cassa"}
            </h4>
            <Button
              size="sm"
              type="button"
              variant="ghost"
              onClick={() => setForm(null)}
            >
              Chiudi
            </Button>
          </div>
          {form === "movimento" ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor={pre + "mov-causale"}>Causale</Label>
                  <UniformSelect
                    id={pre + "mov-causale"}
                    value={causale}
                    onChange={(e) => {
                      setCausale(e.target.value as CausaleEdile);
                      request.current = null;
                    }}
                  >
                    {Object.entries(CAUSALI_EDILI)
                      .filter(([k]) => k !== "permesso_virtuale")
                      .map(([k, v]) => (
                        <option key={k} value={k}>
                          {v.label}
                        </option>
                      ))}
                  </UniformSelect>
                </div>
                <div>
                  <Label htmlFor={pre + "mov-tipo"}>Tipo movimento</Label>
                  <UniformSelect
                    id={pre + "mov-tipo"}
                    value={tipo}
                    onChange={(e) => {
                      setTipo(e.target.value as MovimentoEdile["tipo"]);
                      request.current = null;
                    }}
                  >
                    <option value="saldo_iniziale">Saldo iniziale</option>
                    <option value="maturazione">Maturazione</option>
                    <option value="rettifica">Rettifica</option>
                    <option value="assenza">Assenza approvata</option>
                  </UniformSelect>
                </div>
                <div>
                  <Label htmlFor={pre + "mov-data"}>Giornata</Label>
                  <Input
                    id={pre + "mov-data"}
                    type="date"
                    value={data}
                    onInput={(e) => {
                      setData(e.currentTarget.value);
                      request.current = null;
                    }}
                    onChange={(e) => {
                      setData(e.target.value);
                      request.current = null;
                    }}
                  />
                </div>
                <div>
                  <Label htmlFor={pre + "mov-minuti"}>Ore</Label>
                  <Input
                    id={pre + "mov-minuti"}
                    type="number"
                    step="any"
                    value={minuti}
                    onChange={(e) => {
                      setMinuti(e.target.value);
                      request.current = null;
                    }}
                  />
                </div>
              </div>
              <Label htmlFor={pre + "mov-nota"}>
                Nota / riferimento del consulente
              </Label>
              <Textarea
                id={pre + "mov-nota"}
                value={nota}
                onChange={(e) => {
                  setNota(e.target.value);
                  request.current = null;
                }}
                rows={2}
              />
              <Button
                type="button"
                onClick={() => {
                  if (minuti.trim() === "") {
                    toast.error(
                      "Indica la durata, anche zero per il saldo iniziale",
                    );
                    return;
                  }
                  let durata: number;
                  try { durata = Math.sign(Number(minuti)) * oreInMinuti(Math.abs(Number(minuti))); }
                  catch (e) { toast.error(messaggioErrore(e, "Indica una durata valida")); return; }
                  void command("movimento", {
                    causale,
                    tipo,
                    stato: tipo === "assenza" ? "approvata" : "consuntivata",
                    giorni: [{ data, minuti: durata, orderId: null }],
                    nota,
                    origine: null,
                  });
                }}
              >
                Salva movimento
              </Button>
            </>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <Campo
                  label="Dal"
                  id={pre + "cassa-dal"}
                  type="date"
                  value={cassa.dal}
                  change={(v) => updateCassa({ dal: v })}
                />
                <Campo
                  label="Al, se previsto"
                  id={pre + "cassa-al"}
                  type="date"
                  value={cassa.al ?? ""}
                  change={(v) => updateCassa({ al: v || null })}
                />
                <Campo
                  label="Cassa Edile / Edilcassa"
                  id={pre + "cassa-nome"}
                  value={cassa.nome}
                  change={(v) => updateCassa({ nome: v })}
                />
                <Campo
                  label="Codice Cassa"
                  id={pre + "cassa-codice"}
                  value={cassa.codice}
                  change={(v) => updateCassa({ codice: v })}
                />
                <Campo
                  label="Matricola aziendale in Cassa"
                  id={pre + "cassa-matricola"}
                  value={cassa.matricolaAzienda}
                  change={(v) => updateCassa({ matricolaAzienda: v })}
                />
                {profile && (
                  <Campo
                    label="Matricola lavoratore in Cassa"
                    id={pre + "cassa-lavoratore"}
                    value={cassa.matricolaLavoratore}
                    change={(v) => updateCassa({ matricolaLavoratore: v })}
                  />
                )}
                <Campo
                  label="Piattaforma destinataria"
                  id={pre + "cassa-piattaforma"}
                  value={cassa.piattaforma}
                  change={(v) => updateCassa({ piattaforma: v })}
                />
                <Campo
                  label="Versione del tracciato"
                  id={pre + "cassa-versione"}
                  value={cassa.versione}
                  change={(v) => updateCassa({ versione: v })}
                />
              </div>
              <details>
                <summary className="cursor-pointer text-xs">
                  Commessa e corrispondenze causali
                </summary>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="text-sm font-medium">Commessa (facoltativa)</p>
                    {p.canViewOrders ? (
                      <OrderSelectCombobox
                        companyId={company}
                        value={cassa.orderId ?? undefined}
                        filtroIniziale="all"
                        ariaLabel="Commessa destinataria Cassa"
                        onChange={(id) => updateCassa({ orderId: id || null })}
                      />
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Servono i permessi Commesse per sceglierne una.
                      </p>
                    )}
                    {cassa.orderId && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => updateCassa({ orderId: null })}
                      >
                        Usa per tutte le commesse
                      </Button>
                    )}
                  </div>
                  {Object.entries({
                    ...CAUSALI_EDILI,
                    lavoro_totale_hr: { label: "Ore lavorate HR totali" },
                    malattia: { label: "Malattia" },
                    infortunio: { label: "Infortunio" },
                    rol: { label: "ROL storico" },
                  })
                    .filter(([k]) => k !== "permesso_virtuale")
                    .map(([k, v]) => (
                      <Campo
                        key={k}
                        label={"Codice destinatario · " + v.label}
                        id={pre + "cassa-map-" + k}
                        value={cassa.mappatura[k as CausaleEdile] ?? ""}
                        change={(value) =>
                          updateCassa({
                            mappatura: { ...cassa.mappatura, [k]: value },
                          })
                        }
                      />
                    ))}
                </div>
              </details>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={cassa.nonApplicabile}
                  onChange={(e) =>
                    updateCassa({ nonApplicabile: e.target.checked })
                  }
                />
                Cassa non applicabile a questo rapporto
              </label>
              {cassa.nonApplicabile && (
                <Campo
                  label="Motivazione"
                  id={pre + "cassa-motivo"}
                  value={cassa.motivo}
                  change={(v) => updateCassa({ motivo: v })}
                />
              )}
              <Button
                type="button"
                onClick={() => void command("cassa", cassa, current)}
              >
                Salva destinazione
              </Button>
            </>
          )}
        </fieldset>
      )}
      {area === "saldi" && (
        <details className="rounded-lg border p-3">
          <summary className="cursor-pointer text-sm font-medium">
            Regole dei saldi
          </summary>
          <div className="mt-2 space-y-2">
            <p className="text-xs font-medium text-amber-800">
              La scelta vale solo per questa persona.
              {!ownRule && effectiveRule ? " Oggi segue la regola dell’azienda." : ""}
            </p>
            <p className="text-xs text-muted-foreground">
              Le quote sono scelte dall’azienda. Nessuna maturazione viene
              inventata. Le durate si inseriscono in ore e non cambiano i
              saldi storici in giorni.
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!edit || q.save.isPending}
              onClick={() => {
                void command(
                  "regole",
                  {
                    consentiSaldoNegativo: !negativeAllowed,
                    nota: "Regola modificata esplicitamente dall’ufficio",
                  },
                  ownRule,
                );
              }}
            >
              Saldi negativi:{" "}
              {negativeAllowed ? "consentiti" : "non consentiti"} · cambia
            </Button>
          </div>
        </details>
      )}
      {rows.length > 0 && <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer">
          Storico del registro ({rows.length})
        </summary>
        <ul className="mt-2 space-y-1">
          {rows.map((r) => (
            <li key={r.id}>
              {r.tipo} · revisione {r.revisione} ·{" "}
              {new Date(r.created_at).toLocaleString("it-IT")}
            </li>
          ))}
        </ul>
      </details>}
    </div>
  );
}
function Campo({
  id,
  label,
  value,
  change,
  type = "text",
}: {
  id: string;
  label: string;
  value: string;
  change: (v: string) => void;
  type?: string;
}) {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={type}
        value={value}
        onInput={(e) => {
          if (type === "date") change(e.currentTarget.value);
        }}
        onChange={(e) => change(e.target.value)}
      />
    </div>
  );
}
