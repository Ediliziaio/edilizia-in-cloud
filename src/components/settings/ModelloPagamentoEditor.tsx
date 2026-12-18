import { StatoSalvataggio } from "@/components/impostazioni/StatoSalvataggio";
// src/components/settings/ModelloPagamentoEditor.tsx
import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import { rimuovi, sostituisci, sposta } from "@/lib/orders/modelliFasi";
import {
  EVENTI_A_MISURA,
  EVENTI_MODELLO,
  baseRata,
  controllaPiano,
  mettiIlResto,
  normalizzaTipi,
  numeraSal,
  soloPercentuali,
  sommaImporti,
  sommaPercentuali,
  type BaseRataModello,
  validaBozzaPagamento,
  type BozzaModelloPagamento,
  type EventoModello,
  type PayloadModelloPagamento,
  type RataModello,
} from "@/lib/orders/modelliPagamento";
import { GRUPPI_EVENTO, eventiDelGruppo } from "@/lib/orders/rateEventi";
import AnteprimaModelloPagamento from "./AnteprimaModelloPagamento";
import { formatCurrency } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  aperto: boolean;
  bozzaIniziale: BozzaModelloPagamento | null;
  salvataggio: boolean;
  onChiudi: () => void;
  onSalva: (payload: PayloadModelloPagamento) => void;
}

/** Si monta solo da aperto: ogni apertura riparte dalla sua bozza, senza un effetto che la ricopi. */
export default function ModelloPagamentoEditor({
  aperto,
  bozzaIniziale,
  ...resto
}: Props) {
  if (!aperto || !bozzaIniziale) return null;
  return <EditorAperto bozzaIniziale={bozzaIniziale} {...resto} />;
}

const nuovaRata = (): RataModello => ({
  nome: "Rata",
  percent: 0,
  tipo: "deposit",
  evento: "data_fissa",
  numero: null,
  preavviso: 7,
});

function EditorAperto({
  bozzaIniziale,
  salvataggio,
  onChiudi,
  onSalva,
}: Omit<Props, "aperto" | "bozzaIniziale"> & {
  bozzaIniziale: BozzaModelloPagamento;
}) {
  const t = useT();
  const [bozza, setBozza] = useState<BozzaModelloPagamento>(bozzaIniziale);
  // Esc o un clic fuori non devono buttare via il lavoro: con modifiche si chiede conferma (come per i modelli di fasi).
  const modificato = JSON.stringify(bozza) !== JSON.stringify(bozzaIniziale);
  const conferma = useSettingsDraftGuard(salvataggio || modificato);
  const chiudi = () => {
    if (!salvataggio && conferma()) onChiudi();
  };
  // I tipi seguono la posizione: tutte acconti, l'ultima è il saldo.
  const righe = normalizzaTipi(bozza.righe);
  const cambiaRighe = (nuove: RataModello[]) =>
    setBozza({ ...bozza, righe: nuove });
  const cambiaRata = (i: number, patch: Partial<RataModello>) =>
    cambiaRighe(sostituisci(righe, i, patch));
  // Il momento porta con sé i suoi dati (numero del SAL, soglia, fase). Una rata a misura che passa a un
  // momento senza SAL torna in percentuale: «a misura» vuol dire che c'è un SAL che misura.
  const cambiaEvento = (i: number, evento: EventoModello) =>
    cambiaRighe(
      numeraSal(
        sostituisci(righe, i, {
          evento,
          numero: evento === "sal_numero" ? righe[i].numero : null,
          soglia: evento === "sal_percentuale" ? righe[i].soglia ?? 50 : null,
          fase: evento === "fase_completata" ? righe[i].fase ?? "" : null,
          ...(baseRata(righe[i].base) === "misura" && !EVENTI_A_MISURA.includes(evento) ? { base: "percentuale" as const, percent: 0 } : {}),
        }),
      ),
    );
  // Cambia come si calcola: i numeri dell'altra base si tolgono; una rata a misura va a un SAL.
  const cambiaBase = (i: number, base: BaseRataModello) => {
    const r = righe[i];
    const evento = base === "misura" && !EVENTI_A_MISURA.includes(r.evento) ? "sal_numero" : r.evento;
    cambiaRighe(
      numeraSal(
        sostituisci(righe, i, {
          base,
          percent: base === "percentuale" ? r.percent : 0,
          importo: base === "importo" ? r.importo ?? null : null,
          evento,
          numero: evento === "sal_numero" ? (r.evento === "sal_numero" ? r.numero : null) : null,
        }),
      ),
    );
  };
  // Una rata nuova si mette prima del saldo, che resta l'ultima.
  const aggiungi = () =>
    cambiaRighe([...righe.slice(0, -1), nuovaRata(), ...righe.slice(-1)]);

  const somma = sommaPercentuali(righe);
  const importi = sommaImporti(righe);
  const quanteAMisura = righe.filter((r) => baseRata(r.base) === "misura").length;
  const errorePiano = controllaPiano(righe);
  const aCento = Math.abs(somma - 100) <= 0.01;
  // «Metti il resto»: completa le percentuali a 100, o fa del saldo «il resto» (non con rate a misura).
  const puoMettereIlResto = soloPercentuali(righe) ? somma < 100 : quanteAMisura === 0;

  const salva = () => {
    if (salvataggio) return;
    const esito = validaBozzaPagamento(bozza);
    // Con strictNullChecks spento `!esito.ok` non restringe il tipo: si confronta con false.
    if (esito.ok === false) {
      toast.error(esito.errore);
      return;
    }
    onSalva(esito.payload);
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) chiudi();
      }}
    >
      <DialogContent className="flex max-h-[94dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-6xl">
        <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12">
          <DialogTitle>
            {bozza.id ? t("Modifica il modello") : t("Nuovo modello di pagamento")}
          </DialogTitle>
          <DialogDescription>
            {t("Ogni rata dice quanto (una percentuale del totale con IVA, un importo fisso o a misura sul SAL) e quando si incassa. L'ultima rata è il saldo.")}
          </DialogDescription>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 items-start gap-5 overflow-y-auto p-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <fieldset
            disabled={salvataggio}
            className="m-0 min-w-0 space-y-4 border-0 p-0"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="piano-nome">{t("Nome del modello")}</Label>
                <Input
                  id="piano-nome"
                  value={bozza.nome}
                  maxLength={80}
                  onChange={(e) => setBozza({ ...bozza, nome: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="piano-desc">{t("A cosa serve (facoltativo)")}</Label>
                <Input
                  id="piano-desc"
                  value={bozza.descrizione}
                  maxLength={200}
                  onChange={(e) =>
                    setBozza({ ...bozza, descrizione: e.target.value })
                  }
                />
              </div>
            </div>

            <ol className="space-y-2">
              {righe.map((r, i) => {
                const base = baseRata(r.base);
                const ultima = i === righe.length - 1;
                return (
                <li key={i} className="rounded-lg border bg-muted/20 p-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="w-14 shrink-0 text-xs text-muted-foreground">
                      {r.tipo === "balance" ? t("Saldo") : t("Rata {i}", { i: i + 1 })}
                    </span>
                    <Input
                      value={r.nome}
                      maxLength={80}
                      placeholder={t("Nome della rata")}
                      aria-label={t("Nome rata {i}", { i: i + 1 })}
                      onChange={(e) => cambiaRata(i, { nome: e.target.value })}
                      className="h-9 min-w-[10rem] flex-1"
                    />
                    <Select value={base} onValueChange={(v) => cambiaBase(i, v as BaseRataModello)}>
                      <SelectTrigger className="h-9 w-[10.5rem] text-sm" aria-label={t("Come si calcola la rata {i}", { i: i + 1 })}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="percentuale">{t("% del totale")}</SelectItem>
                        <SelectItem value="importo">{t("Importo fisso €")}</SelectItem>
                        <SelectItem value="misura">{t("A misura (dal SAL)")}</SelectItem>
                        {ultima && <SelectItem value="resto">{t("Il resto")}</SelectItem>}
                      </SelectContent>
                    </Select>
                    {base === "percentuale" && (
                      <div className="flex items-center gap-1">
                        <Input
                          type="number"
                          min={0}
                          max={100}
                          step={0.01}
                          value={r.percent}
                          aria-label={t("Percentuale rata {i}", { i: i + 1 })}
                          onChange={(e) => cambiaRata(i, { percent: e.target.value === "" ? 0 : Number(e.target.value) })}
                          className="h-9 w-20"
                        />
                        <span className="text-sm text-muted-foreground">%</span>
                      </div>
                    )}
                    {base === "importo" && (
                      <div className="flex items-center gap-1">
                        <Input
                          type="number"
                          min={0}
                          step={0.01}
                          value={r.importo ?? ""}
                          aria-label={t("Importo rata {i}", { i: i + 1 })}
                          onChange={(e) => cambiaRata(i, { importo: e.target.value === "" ? null : Number(e.target.value) })}
                          className="h-9 w-28"
                        />
                        <span className="text-sm text-muted-foreground">€</span>
                      </div>
                    )}
                    <Select
                      value={r.evento}
                      onValueChange={(v) => cambiaEvento(i, v as EventoModello)}
                    >
                      <SelectTrigger
                        className="h-9 w-[15rem] text-sm"
                        aria-label={t("Quando si incassa la rata {i}", { i: i + 1 })}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {GRUPPI_EVENTO.map((g) => {
                          const voci = eventiDelGruppo(g.value).filter((e) =>
                            (base === "misura" ? EVENTI_A_MISURA : EVENTI_MODELLO as readonly string[]).includes(e.value as EventoModello),
                          );
                          if (voci.length === 0) return null;
                          return (
                            <SelectGroup key={g.value}>
                              <SelectLabel>{t(g.label)}</SelectLabel>
                              {voci.map((e) => (
                                <SelectItem key={e.value} value={e.value}>
                                  {t(e.label)}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          );
                        })}
                      </SelectContent>
                    </Select>
                    {r.evento === "sal_numero" && (
                      <span className="flex items-center gap-1 text-xs text-muted-foreground">
                        n.
                        <Input
                          type="number"
                          min={1}
                          max={99}
                          value={r.numero ?? ""}
                          aria-label={t("Numero del SAL rata {i}", { i: i + 1 })}
                          onChange={(e) => cambiaRata(i, { numero: e.target.value === "" ? null : Number(e.target.value) })}
                          className="h-9 w-16"
                        />
                      </span>
                    )}
                    {r.evento === "sal_percentuale" && (
                      <span className="flex items-center gap-1 text-xs text-muted-foreground">
                        {t("al")}
                        <Input
                          type="number"
                          min={1}
                          max={100}
                          step={0.01}
                          value={r.soglia ?? ""}
                          aria-label={t("Percentuale di lavori della rata {i}", { i: i + 1 })}
                          onChange={(e) => cambiaRata(i, { soglia: e.target.value === "" ? null : Number(e.target.value) })}
                          className="h-9 w-20"
                        />
                        {t("% dei lavori")}
                      </span>
                    )}
                    {r.evento === "fase_completata" && (
                      <Input
                        value={r.fase ?? ""}
                        maxLength={120}
                        placeholder={t("Quale fase (es. Strutture)")}
                        aria-label={t("Fase della rata {i}", { i: i + 1 })}
                        onChange={(e) => cambiaRata(i, { fase: e.target.value })}
                        className="h-9 w-48"
                      />
                    )}
                    <label className="flex items-center gap-2 text-xs text-muted-foreground">
                      {t("Preavviso")}
                      <Input
                        type="number"
                        min={0}
                        max={90}
                        step={1}
                        value={r.preavviso}
                        aria-label={t("Preavviso rata {i}", { i: i + 1 })}
                        onChange={(e) => cambiaRata(i, { preavviso: e.target.value === "" ? 0 : Number(e.target.value) })}
                        className="h-9 w-16"
                      />
                      {t("giorni")}
                    </label>
                    <span className="ml-auto flex items-center">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        aria-label={t("Sposta su rata {i}", { i: i + 1 })}
                        disabled={i === 0}
                        onClick={() => cambiaRighe(sposta(righe, i, -1))}
                      >
                        <ArrowUp className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        aria-label={t("Sposta giù rata {i}", { i: i + 1 })}
                        disabled={i === righe.length - 1}
                        onClick={() => cambiaRighe(sposta(righe, i, 1))}
                      >
                        <ArrowDown className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-rose-600"
                        aria-label={t("Togli rata {i}", { i: i + 1 })}
                        disabled={righe.length === 1}
                        onClick={() => cambiaRighe(rimuovi(righe, i))}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </span>
                  </div>
                  {base === "misura" && (
                    <p className="mt-1.5 pl-[3.875rem] text-[11px] text-muted-foreground">
                      {t("Si paga quello che misura il SAL: nella commessa l'importo è una previsione finché il verbale non lo fissa.")}
                    </p>
                  )}
                </li>
                );
              })}
            </ol>
            <p className="text-xs text-muted-foreground">
              {t("Ogni rata è una percentuale del totale, un importo fisso o a misura sul SAL. Il preavviso indica quanti giorni prima della scadenza segnalare la rata; per le rate a data fissa, la data si sceglie nella commessa.")}
            </p>

            {righe.some((r) => r.evento === "sal_numero") && (
              <p className="text-xs text-muted-foreground">
                {t("Quando matura il SAL (appena lo emetti, o quando il cliente lo approva) lo scegli nella sezione «Quando matura la rata di un SAL».")}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={aggiungi}
                disabled={righe.length >= 12}
              >
                <Plus className="mr-1 h-4 w-4" />
                {t("Aggiungi una rata")}
              </Button>
              <div className="flex flex-wrap items-center justify-end gap-2 text-sm">
                {soloPercentuali(righe) ? (
                  // Di sole percentuali: come sempre, il totale e quanto manca a cento.
                  <span className={aCento ? "font-medium text-emerald-700" : "font-medium text-amber-700"}>
                    {t("Totale {valore}%", { valore: String(somma).replace(".", ",") })}
                    {aCento
                      ? ""
                      : somma < 100
                        ? " · " + t("manca il {valore}%", { valore: String(Math.round((100 - somma) * 100) / 100).replace(".", ",") })
                        : " · " + t("{valore}% di troppo", { valore: String(Math.round((somma - 100) * 100) / 100).replace(".", ",") })}
                  </span>
                ) : (
                  <>
                    <span className="text-muted-foreground">
                      {[
                        t("Percentuali {valore}%", { valore: String(somma).replace(".", ",") }),
                        ...(importi > 0 ? [t("importi fissi {valore}", { valore: formatCurrency(importi) })] : []),
                        ...(quanteAMisura > 0 ? [t("{n} a misura", { n: quanteAMisura })] : []),
                        ...(baseRata(righe[righe.length - 1]?.base) === "resto" ? [t("il resto sul saldo")] : []),
                      ].join(" · ")}
                    </span>
                    <span className={errorePiano ? "font-medium text-amber-700" : "font-medium text-emerald-700"}>
                      {errorePiano ? t(errorePiano) : t("Piano completo")}
                    </span>
                  </>
                )}
                {errorePiano !== null && puoMettereIlResto && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => cambiaRighe(mettiIlResto(righe))}
                  >
                    {t("Metti il resto sul saldo")}
                  </Button>
                )}
              </div>
            </div>
          </fieldset>
          <div className="min-w-0 lg:sticky lg:top-0">
            <AnteprimaModelloPagamento
              bozza
              modello={{
                nome: bozza.nome,
                descrizione: bozza.descrizione,
                righe,
              }}
            />
          </div>
        </div>

        <DialogFooter className="shrink-0 items-center border-t bg-background px-5 py-3">
          <StatoSalvataggio modificato={modificato} inCorso={salvataggio} descrizione={bozza.id ? t("Modifica i campi e salva il modello") : t("Il nuovo modello si crea con Salva modello")} />
          <Button variant="outline" disabled={salvataggio} onClick={chiudi}>
            {t("Annulla")}
          </Button>
          <Button onClick={salva} disabled={salvataggio}>
            {t("Salva modello")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
