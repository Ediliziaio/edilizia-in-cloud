import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { RegoleCampo } from "@/lib/campo/regoleCampo";

import { CheckCircle2, Circle, SlidersHorizontal, WandSparkles } from "lucide-react";
import { propostaRapportino } from "@/lib/campo/guidaRapportino";
import type { ModuloGuida } from "./ModuliCantiereConfig";
import { ProvaGuidata } from "./AnteprimaModuloDialog";
import { EffettiRapportino } from "./EffettiRapportino";
import "./GuidaCampo.css";

const ruoli = {
  ognuno: "Ogni operaio registra la propria giornata",
  capo: "Il responsabile compila per la squadra",
  ore_proprie: "Ciascuno indica le ore e il responsabile descrive i lavori",
};
const ore = { capo: "Il capo inserisce le ore", timbrature: "Il capo controlla le ore timbrate" };

export function GuidaCampo({ regole, applica, riepilogo, disabled, modulo, avanzate }: {
  modulo?: () => ModuloGuida | null;
  avanzate: () => void;
  regole: RegoleCampo;
  applica: (regole: RegoleCampo) => void;
  riepilogo: (regole: RegoleCampo) => string[];
  disabled: boolean;
}) {
  const t = useT();
  const [aperta, apri] = useState(false);
  const [passo, vai] = useState(0);
  const [scelte, scegli] = useState(regole);
  const [base, impostaBase] = useState<ModuloGuida | null>(null);
  const [codice, modello] = useState("");
  const [anteprima, mostra] = useState(false);
  const [conflitto, avvisa] = useState(false);
  const misto = scelte.chiCompila === "ore_proprie";
  const settore = base?.modelli.find(p => p.id === codice);
  const proposta = base && propostaRapportino(base.schema, settore);
  const totale = misto ? 2 : 3;
  const numero = passo === 2 ? totale : passo + 1;
  const titolo = ["Chi compila il rapportino?", "Come raccogliete le ore di squadra?", "Controlla le scelte"][passo];
  const bloccata = disabled || conflitto || !!proposta?.errori.length;

  function procedi() {
    if (bloccata) return;
    mostra(false);
    if (passo !== 2) {
      vai(misto ? 2 : passo + 1);
      return;
    }
    if (base && proposta && !base.aggiorna(proposta.schema)) {
      avvisa(true);
      return;
    }
    applica(scelte);
    apri(false);
    if (settore) avanzate();
  }

  return <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/30 p-4">
    <div className="min-w-0 text-sm">
      <p className="font-semibold">{t(ruoli[regole.chiCompila])}</p>
      <p className="text-muted-foreground">{regole.chiCompila === "ore_proprie" ? t("Ore individuali") : t(ore[regole.oreDalle])}</p>
    </div>
    <div className="flex flex-wrap gap-2">
      <Button type="button" disabled={disabled} variant="ghost" onClick={avanzate}>
        <SlidersHorizontal aria-hidden="true" className="mr-2 size-4" />{t("Impostazioni avanzate")}
      </Button>
      <Dialog open={aperta} onOpenChange={v => {
        if (v) {
          scegli(regole);
          vai(0);
          mostra(false);
          modello("");
          avvisa(false);
          impostaBase(modulo?.() ?? null);
        }
        apri(v);
      }}>
        <DialogTrigger asChild><Button type="button" disabled={disabled}>
          <WandSparkles aria-hidden="true" className="mr-2 size-4" />{t("Configurazione guidata")}
        </Button></DialogTrigger>
        <DialogContent className={base ? "guida-campo max-w-5xl" : "guida-campo max-w-lg"}>
          <DialogHeader>
            <DialogTitle aria-live="polite">{t(titolo)}</DialogTitle>
            <DialogDescription>{t("Passaggio {n} di {totale}", {n: numero, totale})} · {t("La prova non modifica i rapportini della squadra.")}</DialogDescription>
          </DialogHeader>
          <div className="flex gap-1" aria-hidden="true">{Array.from({ length: totale }, (_, n) =>
            <span key={n} className={`h-1 flex-1 rounded-full ${n < numero ? "bg-primary" : "bg-muted"}`} />)}</div>
          <div className="guida-corpo">
            {base && <div className="guida-viste" role="group" aria-label={t("Vista della guida")}>
              <button type="button" aria-pressed={!anteprima} onClick={() => mostra(false)}>{t("Scelte")}</button>
              <button type="button" aria-pressed={anteprima} onClick={() => mostra(true)}>{t("Prova il rapportino")}</button>
            </div>}
          <div className={base ? "guida-colonne" : "guida-regole"} data-prova={anteprima}>
            <div className="guida-domande" key={passo}>
              {base && passo === 0 && <>
                <label className="grid gap-1 text-sm font-medium">{t("Modello di settore")}
                  <UniformSelect className="h-11 min-w-0 rounded-md border bg-background px-2"
                    value={codice} onChange={e => modello(e.target.value)}>
                    <option value="">{t("Mantieni il modulo attuale")}</option>
                    {base.modelli.map(p => <option key={p.id} value={p.id}>{t(p.nome)}</option>)}
                  </UniformSelect>
                </label>
                <p className="text-sm text-muted-foreground">{settore?.descrizione ? t(settore.descrizione) :
                  t("Puoi aggiungere i campi del tuo settore senza sostituire quelli già configurati.")}</p>
              </>}
              {!base && <p className="text-sm text-muted-foreground">{t("Modulo non disponibile. Puoi comunque impostare chi compila e come registrare le ore.")}</p>}
              {base && !base.attivo && <p className="text-sm text-amber-700">{t("Il modulo è disattivato. Per usarlo, attivalo nelle impostazioni avanzate.")}</p>}
              {passo === 2 ? <>
                <div className="rounded-lg border p-3 text-sm">
                  <strong>{t(ruoli[scelte.chiCompila])}</strong>
                  <p>{t(misto ? "Ore individuali" : ore[scelte.oreDalle])}</p>
                </div>
                <details className="text-sm">
                  <summary className="cursor-pointer font-medium">{t("Regole per ore e cantieri")}</summary>
                  <ul className="mt-2 list-disc space-y-2 pl-5">{riepilogo(scelte).map(r => <li key={r}>{r}</li>)}</ul>
                </details>
                {base && proposta && <EffettiRapportino schema={proposta.schema} attivo={base.attivo} regole={scelte} />}
                <p className="text-sm text-muted-foreground">{t("Applica alla bozza, poi scegli Salva modifiche per rendere effettive le scelte.")}</p>
              </> : <div className="grid gap-2" role="group" aria-label={t(titolo)}>
                {Object.entries(passo === 0 ? ruoli : ore).map(([k, testo]) => {
                  const selezionata = (passo === 0 ? scelte.chiCompila : scelte.oreDalle) === k;
                  const Icona = selezionata ? CheckCircle2 : Circle;
                  return <button type="button" key={k} className="guida-scelta" aria-pressed={selezionata}
                    onClick={() => scegli({...scelte, [passo === 0 ? "chiCompila" : "oreDalle"]: k})}>
                    <Icona aria-hidden="true" size={18}/>{t(testo)}
                  </button>;
                })}
              </div>}
              {settore && proposta && !proposta.errori.length && <div className="text-sm">
                <strong>{t(settore.nome)}</strong>
                <p className="text-muted-foreground">{proposta.aggiunti.length
                  ? t("Campi da aggiungere a «{nome}»", {nome: base?.nome ?? ""})
                  : t("I campi sono già presenti.")}</p>
                {proposta.aggiunti.length > 0 && <ul className="mt-1 list-disc pl-5">{proposta.aggiunti.map(c =>
                  <li key={c.chiave}>{t(c.etichetta)}</li>)}</ul>}
              </div>}
              {proposta?.errori.map((e,i) => <p role="alert" key={i} className="text-sm text-destructive">{t(e)}</p>)}
              {conflitto && <p role="alert" className="text-sm text-destructive">{t("Il modulo è cambiato. Chiudi e riapri la guida per ripartire dai dati aggiornati.")}</p>}
            </div>
            {base && proposta && <aside className="guida-esempio" aria-label={t("Prova senza salvataggio")}>
              <ProvaGuidata key={codice} schema={proposta.errori.length ? base.schema : proposta.schema}
                regole={scelte} settore={proposta.errori.length ? undefined : codice} />
            </aside>}
          </div>
          </div>
          <div className="guida-azioni">
            <Button type="button" variant="ghost" onClick={() => { mostra(false); if (passo) vai(misto ? 0 : passo-1); else apri(false); }}>{t(passo ? "Indietro" : "Annulla")}</Button>
            <Button type="button" disabled={bloccata} onClick={procedi}>{t(passo === 2 ? "Applica alla bozza" : "Avanti")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  </div>;
}
