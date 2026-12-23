import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { FiscalQueryState } from "@/components/fatturazione/FiscalQueryState";
import { usePermissions } from "@/hooks/usePermissions";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useContabilitaPuoScrivere } from "@/hooks/useContabilitaPuoScrivere";
import {
  useBeniSorvegliati,
  useCandidatiBeniSorvegliati,
  type BeneInRegistro,
  type DatiBene,
  type UscitaBene,
} from "@/hooks/useBeniSorvegliati";
import {
  anniResidui,
  beneRilevante,
  calcolaRettificaCessione,
  fineSorveglianza,
  inizioSorveglianza,
  SOGLIA_COSTO_UNITARIO,
  type BeneSorvegliato,
  type NaturaBene,
  type RettificaAnnuale,
  type StatoBene,
} from "@/lib/contabilita/rettificaDetrazione";
import { formatCurrency, formatDateIt } from "@/lib/formatters";

/**
 * Beni sotto sorveglianza e rettifica della detrazione: art. 19-bis2 DPR 633/72, che dal
 * 1° gennaio 2027 è l'art. 59 del Testo unico IVA (D.Lgs. 10/2026).
 *
 * La pagina produce **l'elenco e i numeri**, da portare al commercialista: la rettifica si fa
 * in sede di dichiarazione annuale (art. 59 c. 8), non nella liquidazione periodica, e
 * nessuna scrittura parte da qui.
 */

const selectClass =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60";

const NATURE: { valore: NaturaBene; etichetta: string; nota: string }[] = [
  { valore: "ammortizzabile", etichetta: "Bene ammortizzabile", nota: "5 anni, dall'entrata in funzione" },
  { valore: "immateriale", etichetta: "Bene immateriale", nota: "5 anni, dall'entrata in funzione" },
  { valore: "fabbricato", etichetta: "Fabbricato", nota: "10 anni, dall'acquisto o dall'ultimazione" },
  { valore: "area_fabbricabile", etichetta: "Area fabbricabile", nota: "10 anni, dall'ultimazione dei fabbricati" },
];

const USCITE: { valore: Exclude<StatoBene, "sorvegliato">; etichetta: string }[] = [
  { valore: "ceduto", etichetta: "Ceduto" },
  { valore: "destinazione_mutata", etichetta: "Cambio di destinazione" },
  { valore: "dismesso", etichetta: "Dismesso" },
  { valore: "chiuso", etichetta: "Sorveglianza chiusa" },
];

function etichettaNatura(n: NaturaBene): string {
  return NATURE.find((x) => x.valore === n)?.etichetta ?? n;
}

function etichettaStato(s: StatoBene): string {
  return s === "sorvegliato"
    ? "Sorvegliato"
    : (USCITE.find((x) => x.valore === s)?.etichetta ?? s);
}

/** Il verso della rettifica, detto in parole: il segno da solo non si legge. */
function verso(variazione: number | null): string {
  if (variazione === null) return "—";
  if (variazione === 0) return "nessuna";
  return variazione < 0 ? "a sfavore" : "a favore";
}

export function BeniSorvegliati({ anno }: { anno: number }) {
  const r = useBeniSorvegliati(anno);
  const permessi = usePermissions();
  // Il registro lo scrive chi registra in contabilità: con la sola consultazione i pulsanti rispondevano «vietato».
  const autorizzato = useContabilitaPuoScrivere(useEffectiveCompanyId());
  const puoScrivere = autorizzato && !permessi.solaLettura;
  const [modulo, setModulo] = useState<DatiBene | null>(null);
  const [mostraCandidati, setMostraCandidati] = useState(false);

  const righePerBene = useMemo(
    () => new Map(r.prospetto.righe.map((x) => [x.beneId, x])),
    [r.prospetto.righe],
  );

  if (r.isLoading || r.isError)
    return <FiscalQueryState loading={r.isLoading} error={r.isError} onRetry={() => void r.refetch()} />;

  // Una vendita con IVA di un bene detratto al 100% si guarda, ma non dà importo: non è una rettifica da fare.
  const dovute = r.prospetto.righe.filter((x) => x.dovuta && x.variazioneDetrazione !== 0);

  return (
    <div className="space-y-4">
      {/* I numeri dell'anno, in vista: non dentro un accordion. */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Riquadro
          titolo={`Beni sorvegliati nel ${anno}`}
          valore={String(r.prospetto.righe.length)}
          nota={`${r.beni.length} nel registro`}
        />
        <Riquadro
          titolo="Percentuale di detrazione dell'anno"
          valore={r.percentualeAnno === null ? "non impostata" : `${r.percentualeAnno}%`}
          nota={r.percentualeAnno === null ? "Impostazioni IVA → pro-rata" : r.provvisoria ? "pro-rata provvisorio: importi stimati" : "pro-rata definitivo"}
          allarme={r.percentualeAnno === null}
        />
        <Riquadro
          titolo="Rettifiche dovute"
          valore={String(dovute.length)}
          nota={`su ${r.prospetto.righe.length} sorvegliati`}
        />
        <Riquadro
          titolo={`Rettifica ${anno}`}
          valore={formatCurrency(r.prospetto.totale)}
          nota={`${verso(r.prospetto.totale)} · in dichiarazione annuale`}
          allarme={r.prospetto.totale < 0}
        />
      </div>

      <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
        La rettifica si fa <strong>nella dichiarazione annuale</strong> (art. 19-bis2 c. 9 DPR
        633/72, art. 59 c. 8 del Testo unico), non nella liquidazione del periodo: questi
        numeri non entrano nella liquidazione IVA mensile o trimestrale. Il quinto e il decimo
        si calcolano sull'<strong>imposta dell'acquisto</strong>, per la differenza fra la
        percentuale di detrazione d'origine e quella dell'anno, quando lo scostamento supera i
        dieci punti.
      </p>

      {r.percentualeAnno === null && (
        <p className="rounded-xl border border-amber-300 bg-amber-100 p-3 text-sm">
          La percentuale di detrazione del {anno} non è impostata: i beni sono elencati, ma la
          rettifica non si calcola. Si imposta in Impostazioni IVA, alla voce pro-rata.
        </p>
      )}
      {r.provvisoria && r.prospetto.righe.length > 0 && (
        <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm">
          La rettifica si fa col pro-rata <strong>definitivo</strong> del {anno}, che si conosce con la
          dichiarazione annuale: finché non è nelle Impostazioni IVA, questi importi sono una stima.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {puoScrivere && (
          <Button size="sm" onClick={() => setModulo(moduloVuoto())}>
            Aggiungi un bene
          </Button>
        )}
        {puoScrivere && (
          <Button size="sm" variant="outline" onClick={() => setMostraCandidati((v) => !v)}>
            {mostraCandidati ? "Nascondi i candidati" : "Cerca fra le fatture d'acquisto"}
          </Button>
        )}
      </div>

      {modulo && puoScrivere && (
        <ModuloBene
          dati={modulo}
          salvando={r.salva.isPending}
          onChange={setModulo}
          onAnnulla={() => setModulo(null)}
          onSalva={() => {
            void r.salva.mutateAsync(modulo).then(() => setModulo(null));
          }}
        />
      )}

      {mostraCandidati && puoScrivere && (
        <Candidati
          anno={anno}
          giaNelRegistro={r.beni.map((b) => b.fatturaRicevutaId).filter((x): x is string => !!x)}
          onScegli={(d) => {
            setModulo(d);
            setMostraCandidati(false);
          }}
        />
      )}

      <Tabella
        beni={r.beni}
        anno={anno}
        righePerBene={righePerBene}
        puoScrivere={puoScrivere}
        onModifica={(b) => setModulo(perModulo(b))}
        onEsci={(v) => void r.esci.mutateAsync(v)}
        onRiapri={(id) => void r.riapri.mutateAsync(id)}
      />
    </div>
  );
}

function Riquadro({
  titolo,
  valore,
  nota,
  allarme = false,
}: {
  titolo: string;
  valore: string;
  nota?: string;
  allarme?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border p-3 ${allarme ? "border-amber-300 bg-amber-50" : "border-border bg-card"}`}
    >
      <p className="text-xs text-muted-foreground">{titolo}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums">{valore}</p>
      {nota && <p className="text-xs text-muted-foreground">{nota}</p>}
    </div>
  );
}

function moduloVuoto(): DatiBene {
  return {
    descrizione: "",
    natura: "ammortizzabile",
    dataAcquisto: "",
    dataEntrataFunzione: null,
    dataUltimazione: null,
    costoUnitario: 0,
    impostaAcquisto: 0,
    impostaDetratta: 0,
    percentualeDetrazioneOrigine: 100,
    coefficienteAmmortamento: null,
    proRataApplicabile: true,
    opzioneSottoSoglia: false,
    fatturaRicevutaId: null,
    documentoRiferimento: null,
    note: null,
  };
}

function perModulo(b: BeneInRegistro): DatiBene {
  return {
    id: b.id,
    descrizione: b.descrizione,
    natura: b.natura,
    dataAcquisto: b.dataAcquisto,
    dataEntrataFunzione: b.dataEntrataFunzione,
    dataUltimazione: b.dataUltimazione,
    costoUnitario: b.costoUnitario,
    impostaAcquisto: b.impostaAcquisto,
    impostaDetratta: b.impostaDetratta,
    percentualeDetrazioneOrigine: b.percentualeDetrazioneOrigine,
    coefficienteAmmortamento: b.coefficienteAmmortamento,
    proRataApplicabile: b.proRataApplicabile,
    opzioneSottoSoglia: b.opzioneSottoSoglia,
    fatturaRicevutaId: b.fatturaRicevutaId,
    documentoRiferimento: b.documentoRiferimento,
    note: b.note,
  };
}

function ModuloBene({
  dati,
  salvando,
  onChange,
  onSalva,
  onAnnulla,
}: {
  dati: DatiBene;
  salvando: boolean;
  onChange: (d: DatiBene) => void;
  onSalva: () => void;
  onAnnulla: () => void;
}) {
  const set = (p: Partial<DatiBene>) => onChange({ ...dati, ...p });
  const decennale = dati.natura === "fabbricato" || dati.natura === "area_fabbricabile";
  const rilevanza = beneRilevante(dati.natura, dati.costoUnitario, dati.coefficienteAmmortamento);
  // Le date di sorveglianza si mostrano mentre si compila: si calcolano sulla stessa
  // funzione del prospetto, non su una regola riscritta a mano qui.
  const simulato: BeneSorvegliato = {
    id: dati.id ?? "nuovo",
    descrizione: dati.descrizione,
    natura: dati.natura,
    dataAcquisto: dati.dataAcquisto,
    dataEntrataFunzione: dati.dataEntrataFunzione,
    dataUltimazione: dati.dataUltimazione,
    costoUnitario: dati.costoUnitario,
    impostaAcquisto: dati.impostaAcquisto,
    impostaDetratta: dati.impostaDetratta,
    percentualeDetrazioneOrigine: dati.percentualeDetrazioneOrigine,
    coefficienteAmmortamento: dati.coefficienteAmmortamento,
    proRataApplicabile: dati.proRataApplicabile,
    opzioneSottoSoglia: dati.opzioneSottoSoglia,
    stato: "sorvegliato",
    dataUscita: null,
  };
  const inizio = dati.dataAcquisto ? inizioSorveglianza(simulato) : null;
  const fine = dati.dataAcquisto ? fineSorveglianza(simulato) : null;
  const manca =
    !dati.descrizione.trim() ||
    !dati.dataAcquisto ||
    dati.costoUnitario <= 0 ||
    dati.impostaDetratta > dati.impostaAcquisto;

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4">
      <p className="text-sm font-medium">
        {dati.id ? "Modifica il bene" : "Nuovo bene sotto sorveglianza"}
      </p>
      <div className="grid gap-3 md:grid-cols-3">
        <div className="md:col-span-2">
          <Label htmlFor="bs-descrizione">Che bene è</Label>
          <Input
            id="bs-descrizione"
            value={dati.descrizione}
            onChange={(e) => set({ descrizione: e.target.value })}
            placeholder="Escavatore cingolato, capannone di via Roma…"
          />
        </div>
        <div>
          <Label htmlFor="bs-natura">Natura</Label>
          <select
            id="bs-natura"
            className={selectClass}
            value={dati.natura}
            onChange={(e) => set({ natura: e.target.value as NaturaBene })}
          >
            {NATURE.map((n) => (
              <option key={n.valore} value={n.valore}>
                {n.etichetta} · {n.nota}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label htmlFor="bs-acquisto">Data di acquisto</Label>
          <Input
            id="bs-acquisto"
            type="date"
            value={dati.dataAcquisto}
            onChange={(e) => set({ dataAcquisto: e.target.value })}
          />
        </div>
        {!decennale && (
          <div>
            <Label htmlFor="bs-funzione">Entrata in funzione</Label>
            <Input
              id="bs-funzione"
              type="date"
              value={dati.dataEntrataFunzione ?? ""}
              onChange={(e) => set({ dataEntrataFunzione: e.target.value || null })}
            />
            <p className="mt-1 text-xs text-muted-foreground">
              Da qui decorrono i cinque anni. Senza questa data la sorveglianza non parte.
            </p>
          </div>
        )}
        {decennale && (
          <div>
            <Label htmlFor="bs-ultimazione">Ultimazione</Label>
            <Input
              id="bs-ultimazione"
              type="date"
              value={dati.dataUltimazione ?? ""}
              onChange={(e) => set({ dataUltimazione: e.target.value || null })}
            />
            <p className="mt-1 text-xs text-muted-foreground">
              {dati.natura === "area_fabbricabile"
                ? "Per le aree il decennio decorre dall'ultimazione dei fabbricati."
                : "Se c'è, prevale sulla data di acquisto."}
            </p>
          </div>
        )}
        <div>
          <Label htmlFor="bs-costo">Costo unitario</Label>
          <Input
            id="bs-costo"
            type="number"
            step="0.01"
            value={dati.costoUnitario || ""}
            onChange={(e) => set({ costoUnitario: Number.parseFloat(e.target.value) || 0 })}
          />
        </div>
        <div>
          <Label htmlFor="bs-imposta">IVA sull'acquisto</Label>
          <Input
            id="bs-imposta"
            type="number"
            step="0.01"
            value={dati.impostaAcquisto || ""}
            onChange={(e) => {
              const imposta = Number.parseFloat(e.target.value) || 0;
              set({
                impostaAcquisto: imposta,
                impostaDetratta: Number(
                  ((imposta * dati.percentualeDetrazioneOrigine) / 100).toFixed(2),
                ),
              });
            }}
          />
          <p className="mt-1 text-xs text-muted-foreground">
            È la base del quinto o del decimo, non l'imposta detratta.
          </p>
        </div>
        <div>
          <Label htmlFor="bs-percentuale">Detrazione applicata allora (%)</Label>
          <Input
            id="bs-percentuale"
            type="number"
            step="0.01"
            min={0}
            max={100}
            value={dati.percentualeDetrazioneOrigine}
            onChange={(e) => {
              const p = Number.parseFloat(e.target.value) || 0;
              set({
                percentualeDetrazioneOrigine: p,
                impostaDetratta: Number(((dati.impostaAcquisto * p) / 100).toFixed(2)),
              });
            }}
          />
        </div>
        <div>
          <Label htmlFor="bs-detratta">IVA detratta all'origine</Label>
          <Input
            id="bs-detratta"
            type="number"
            step="0.01"
            value={dati.impostaDetratta || ""}
            onChange={(e) => set({ impostaDetratta: Number.parseFloat(e.target.value) || 0 })}
          />
        </div>
        {!decennale && (
          <div>
            <Label htmlFor="bs-coefficiente">Coefficiente di ammortamento (%)</Label>
            <Input
              id="bs-coefficiente"
              type="number"
              step="0.01"
              value={dati.coefficienteAmmortamento ?? ""}
              onChange={(e) =>
                set({ coefficienteAmmortamento: e.target.value ? Number.parseFloat(e.target.value) : null })
              }
            />
          </div>
        )}
        <div>
          <Label htmlFor="bs-documento">Documento d'acquisto</Label>
          <Input
            id="bs-documento"
            value={dati.documentoRiferimento ?? ""}
            onChange={(e) => set({ documentoRiferimento: e.target.value || null })}
            placeholder={dati.fatturaRicevutaId ? "Fattura collegata" : "Fattura 123 del 10/03/2024"}
          />
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <label className="flex items-start gap-3 rounded-lg border border-border p-3">
          <Switch
            checked={dati.proRataApplicabile}
            onCheckedChange={(v) => set({ proRataApplicabile: v })}
          />
          <span className="text-sm">
            <strong>Acquisto a utilizzo promiscuo</strong>
            <span className="block text-xs text-muted-foreground">
              Spento, il bene è specificamente afferente a operazioni imponibili e non si
              rettifica per variazione del pro-rata. Quali acquisti siano promiscui va
              concordato col commercialista: «promiscuo» è il valore prudente, non la risposta.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-3 rounded-lg border border-border p-3">
          <Switch
            checked={dati.opzioneSottoSoglia}
            onCheckedChange={(v) => set({ opzioneSottoSoglia: v })}
          />
          <span className="text-sm">
            <strong>Rettifica anche sotto i dieci punti</strong>
            <span className="block text-xs text-muted-foreground">
              Opzione del contribuente: vincola allo stesso criterio per cinque anni
              consecutivi e va comunicata con la dichiarazione annuale.
            </span>
          </span>
        </label>
      </div>

      <div className="rounded-lg bg-muted/50 p-3 text-sm">
        <p>
          <strong>Sorveglianza:</strong>{" "}
          {inizio === null
            ? dati.natura === "area_fabbricabile"
              ? "non ancora iniziata: manca l'ultimazione dei fabbricati"
              : "non ancora iniziata: manca l'entrata in funzione"
            : `dal ${inizio} al ${fine} · ${decennale ? "dieci" : "cinque"} anni`}
        </p>
        <p className={rilevanza.rilevante ? "text-muted-foreground" : "text-amber-700"}>
          {rilevanza.motivo}
          {!rilevanza.rilevante && " — se lo salvi comunque, resta nel registro e produce rettifiche."}
        </p>
        {dati.impostaDetratta > dati.impostaAcquisto && (
          <p className="text-destructive">
            L'imposta detratta non può superare l'imposta sull'acquisto.
          </p>
        )}
      </div>

      <div className="flex gap-2">
        <Button size="sm" onClick={onSalva} disabled={manca || salvando}>
          {salvando ? "Salvo…" : "Salva nel registro"}
        </Button>
        <Button size="sm" variant="ghost" onClick={onAnnulla}>
          Annulla
        </Button>
      </div>
    </div>
  );
}

function Candidati({
  anno,
  giaNelRegistro,
  onScegli,
}: {
  anno: number;
  giaNelRegistro: string[];
  onScegli: (d: DatiBene) => void;
}) {
  const q = useCandidatiBeniSorvegliati(anno, giaNelRegistro);
  if (q.isLoading) return <p role="status">Cerco fra le fatture d'acquisto…</p>;
  const righe = q.data ?? [];
  return (
    <div className="space-y-2 rounded-xl border border-border bg-card p-4">
      <p className="text-sm">
        Fatture d'acquisto del {anno} sopra {formatCurrency(SOGLIA_COSTO_UNITARIO)} di
        imponibile, non ancora nel registro. <strong>È un elenco di candidati</strong>: il
        filtro non sa distinguere l'acquisto di un bene strumentale dal suo noleggio, quindi
        scegli tu. Nessuna fattura entra nel registro da sola.
      </p>
      {righe.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nessun candidato.</p>
      ) : (
        <ul className="divide-y divide-border text-sm">
          {righe.slice(0, 40).map((f) => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                {f.numero_fattura} del {formatDateIt(f.data_fattura)} ·{" "}
                {f.cedente_ragione_sociale}
                {f.categoria_ai ? ` · ${f.categoria_ai}` : ""}
              </span>
              <span className="flex items-center gap-3">
                <span className="tabular-nums">
                  {formatCurrency(f.imponibile_totale)} + {formatCurrency(f.iva_totale)} IVA
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const imposta = Number(f.iva_totale ?? 0);
                    const percentuale = Number(f.detraibilita_percentuale ?? 100);
                    onScegli({
                      ...moduloVuoto(),
                      descrizione: "",
                      dataAcquisto: String(f.data_fattura ?? "").slice(0, 10),
                      costoUnitario: Number(f.imponibile_totale ?? 0),
                      impostaAcquisto: imposta,
                      percentualeDetrazioneOrigine: percentuale,
                      impostaDetratta: Number(((imposta * percentuale) / 100).toFixed(2)),
                      fatturaRicevutaId: f.id,
                      documentoRiferimento: `Fattura ${f.numero_fattura ?? ""} del ${formatDateIt(f.data_fattura)}`,
                    });
                  }}
                >
                  Metti in sorveglianza
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Tabella({
  beni,
  anno,
  righePerBene,
  puoScrivere,
  onModifica,
  onEsci,
  onRiapri,
}: {
  beni: BeneInRegistro[];
  anno: number;
  righePerBene: Map<string, RettificaAnnuale>;
  puoScrivere: boolean;
  onModifica: (b: BeneInRegistro) => void;
  onEsci: (v: UscitaBene) => void;
  onRiapri: (id: string) => void;
}) {
  const [uscita, setUscita] = useState<UscitaBene | null>(null);
  if (beni.length === 0)
    return (
      <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
        Nessun bene nel registro. Un'impresa edile che compra fabbricati, capannoni o macchine
        ne ha: vanno sorvegliati cinque o dieci anni.
      </p>
    );
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-xs uppercase text-muted-foreground">
          <tr>
            <th className="px-3 py-2 text-left">Bene</th>
            <th className="px-3 py-2 text-left">Natura</th>
            <th className="px-3 py-2 text-right">Acquisto</th>
            <th className="px-3 py-2 text-right">IVA acquisto</th>
            <th className="px-3 py-2 text-right">Detratta · %</th>
            <th className="px-3 py-2 text-center">Sorveglianza</th>
            <th className="px-3 py-2 text-right">Residui</th>
            <th className="px-3 py-2 text-right">Scost.</th>
            <th className="px-3 py-2 text-right">Rettifica {anno}</th>
            <th className="px-3 py-2 text-left">Stato</th>
            {puoScrivere && <th className="px-3 py-2" />}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {beni.map((b) => {
            const riga = righePerBene.get(b.id);
            const inizio = inizioSorveglianza(b);
            const fine = fineSorveglianza(b);
            const residui = anniResidui(b, anno);
            return (
              <tr key={b.id} className={riga?.dovuta ? "bg-amber-50/60" : undefined}>
                <td className="px-3 py-2">
                  <span className="font-medium">{b.descrizione}</span>
                  {b.documentoRiferimento && (
                    <span className="block text-xs text-muted-foreground">
                      {b.documentoRiferimento}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2">{etichettaNatura(b.natura)}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {formatDateIt(b.dataAcquisto)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {formatCurrency(b.impostaAcquisto)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {formatCurrency(b.impostaDetratta)} · {b.percentualeDetrazioneOrigine}%
                </td>
                <td className="px-3 py-2 text-center tabular-nums">
                  {inizio === null ? (
                    <span className="text-amber-700">non iniziata</span>
                  ) : (
                    `${inizio}–${fine}`
                  )}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {inizio === null ? "—" : residui === 0 ? "finita" : `${residui} ${residui === 1 ? "anno" : "anni"}`}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {riga === undefined || riga.scostamentoPunti === null
                    ? "—"
                    : `${riga.scostamentoPunti > 0 ? "+" : ""}${riga.scostamentoPunti} pt`}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {riga === undefined ? (
                    <span className="text-muted-foreground">fuori sorveglianza</span>
                  ) : riga.variazioneDetrazione === null ? (
                    <span className="text-muted-foreground" title={riga.motivo}>
                      non calcolata
                    </span>
                  ) : (
                    <span
                      className={riga.dovuta ? "font-semibold" : "text-muted-foreground"}
                      title={riga.motivo}
                    >
                      {formatCurrency(riga.variazioneDetrazione)}
                      <span className="block text-xs font-normal">{verso(riga.variazioneDetrazione)}</span>
                    </span>
                  )}
                </td>
                <td className="px-3 py-2">
                  {etichettaStato(b.stato)}
                  {b.dataUscita && (
                    <span className="block text-xs text-muted-foreground">
                      {formatDateIt(b.dataUscita)}
                    </span>
                  )}
                </td>
                {puoScrivere && (
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    <Button size="sm" variant="ghost" onClick={() => onModifica(b)}>
                      Modifica
                    </Button>
                    {b.stato === "sorvegliato" ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setUscita({ id: b.id, stato: "ceduto", data: "", motivo: "", cessioneImponibile: null, impostaCessione: null })
                        }
                      >
                        Esce
                      </Button>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => onRiapri(b.id)}>
                        Riapri
                      </Button>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>

      {uscita && (
        <div className="space-y-3 border-t border-border bg-muted/30 p-4">
          <p className="text-sm font-medium">Uscita dalla sorveglianza</p>
          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <Label htmlFor="bs-uscita-stato">Motivo</Label>
              <select
                id="bs-uscita-stato"
                className={selectClass}
                value={uscita.stato}
                onChange={(e) => setUscita({ ...uscita, stato: e.target.value as StatoBene })}
              >
                {USCITE.map((u) => (
                  <option key={u.valore} value={u.valore}>
                    {u.etichetta}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="bs-uscita-data">Data</Label>
              <Input
                id="bs-uscita-data"
                type="date"
                value={uscita.data}
                onChange={(e) => setUscita({ ...uscita, data: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="bs-uscita-motivo">Nota</Label>
              <Input
                id="bs-uscita-motivo"
                value={uscita.motivo}
                onChange={(e) => setUscita({ ...uscita, motivo: e.target.value })}
                placeholder="Venduto a…, destinato a…"
              />
            </div>
            {uscita.stato === "ceduto" && (
              <div>
                <Label htmlFor="bs-uscita-iva">La vendita è soggetta a IVA?</Label>
                <select
                  id="bs-uscita-iva"
                  className={selectClass}
                  value={uscita.cessioneImponibile === null ? "" : uscita.cessioneImponibile ? "si" : "no"}
                  onChange={(e) =>
                    setUscita({
                      ...uscita,
                      cessioneImponibile: e.target.value === "" ? null : e.target.value === "si",
                      impostaCessione: e.target.value === "si" ? uscita.impostaCessione : null,
                    })
                  }
                >
                  <option value="">Scegli…</option>
                  <option value="si">Sì, con IVA</option>
                  <option value="no">No, esente o fuori campo</option>
                </select>
              </div>
            )}
            {uscita.stato === "ceduto" && uscita.cessioneImponibile && (
              <div>
                <Label htmlFor="bs-uscita-imposta">IVA sulla vendita</Label>
                <Input
                  id="bs-uscita-imposta"
                  type="number"
                  step="0.01"
                  min={0}
                  value={uscita.impostaCessione ?? ""}
                  onChange={(e) =>
                    setUscita({ ...uscita, impostaCessione: e.target.value === "" ? null : Math.max(0, Number.parseFloat(e.target.value) || 0) })
                  }
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  È il massimo che si può recuperare con la rettifica.
                </p>
              </div>
            )}
          </div>
          <StimaCessione beni={beni} uscita={uscita} anno={anno} />
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={
                !uscita.data || !uscita.motivo.trim() ||
                (uscita.stato === "ceduto" &&
                  (uscita.cessioneImponibile === null || (uscita.cessioneImponibile && uscita.impostaCessione === null)))
              }
              onClick={() => {
                onEsci(uscita);
                setUscita(null);
              }}
            >
              Registra l'uscita
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setUscita(null)}>
              Annulla
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * La rettifica in unica soluzione per cessione (art. 59 c. 5), mostrata prima di registrare
 * l'uscita. È lo stesso calcolo che poi entra nel prospetto dell'anno della vendita.
 */
function StimaCessione({
  beni,
  uscita,
  anno,
}: {
  beni: BeneInRegistro[];
  uscita: UscitaBene;
  anno: number;
}) {
  if (uscita.stato !== "ceduto" || !uscita.data || uscita.cessioneImponibile === null) return null;
  const bene = beni.find((b) => b.id === uscita.id);
  if (!bene) return null;
  const annoCessione = Number.parseInt(uscita.data.slice(0, 4), 10) || anno;
  const stima = calcolaRettificaCessione(bene, annoCessione, uscita.cessioneImponibile, uscita.impostaCessione);
  if (!stima || stima.variazioneDetrazione === null) return null;
  return (
    <p className="rounded-lg bg-background p-3 text-sm">
      <strong>Rettifica per la vendita, nella dichiarazione del {annoCessione}:</strong>{" "}
      <span className="tabular-nums">{formatCurrency(stima.variazioneDetrazione)}</span>{" "}
      {verso(stima.variazioneDetrazione)} · {stima.motivo}.
    </p>
  );
}
