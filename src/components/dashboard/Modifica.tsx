/**
 * «Modifica» (23/12/2026): la dashboard resta com'è, coi suoi dati veri, e ogni riquadro prende i
 * suoi comandi: prima, dopo, largo o a metà, togli. Niente si salva finché non si preme «Salva».
 */
import { useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, ArrowUp, ArrowDown, Loader2, Maximize2, Minimize2, Plus, RotateCcw, X, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { AggiungiRiquadro } from "@/components/dashboard/AggiungiRiquadro";
import { presente } from "@/components/dashboard/areaPronta";
import { AreeInUso, type AreePronte } from "@/components/dashboard/AreeInUso";
import { BloccoVivo, NumeroVivo } from "@/components/dashboard/Blocchi";
import { PaginaVuota } from "@/components/dashboard/PezziCruscotti";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AmbitoScheda } from "@/hooks/useBlocchiSalvati";
import { usePermissions } from "@/hooks/usePermissions";
import { useConfermaIndietro, useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { contaWidget, definizioneRiquadro, formaBlocco, MASSIMO_WIDGET, type Blocco } from "@/lib/cruscotto/blocchi";
import { allarga, puoAllargarsi, sposta, togli } from "@/lib/cruscotto/modificaBlocchi";
import type { Tinta } from "@/lib/cruscotto/tinte";
import { nomeMetrica } from "@/lib/dashboardBuilder/metricRegistry";
import { cn } from "@/lib/utils";

/** I dati si vedono ma non si toccano: niente clic né tabulazione dentro un riquadro che si sta spostando. */
const FERMO = { inert: "" } as Record<string, string>;

function Comando({ nome, icona: Icona, onClick, disabled }: { nome: string; icona: LucideIcon; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button" aria-label={nome} title={nome} disabled={disabled} onClick={onClick}
      className="tap-compact inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30"
    >
      <Icona aria-hidden="true" className="h-4 w-4" />
    </button>
  );
}

function nomeBlocco(b: Blocco): string {
  if (b.tipo === "area") return definizioneRiquadro(b.area, b.riquadro)?.nome ?? "";
  if (b.tipo === "widget") return b.widget.config?.title || nomeMetrica(b.widget.config?.metric);
  return b.titolo || "In sintesi";
}

function InModifica({ blocco: b, primo, ultimo, aree, tinta, cambia }: {
  blocco: Blocco; primo: boolean; ultimo: boolean; aree: AreePronte; tinta: Tinta;
  cambia: (mossa: (blocchi: readonly Blocco[]) => Blocco[]) => void;
}) {
  const t = useT();
  const nome = t(nomeBlocco(b));
  const largo = !!formaBlocco(b).largo;
  const vuoto = b.tipo === "area" && !aree.inArrivo(b.area) && !presente(aree.pronte[b.area]?.pannelli[b.riquadro]);
  return (
    <section aria-label={nome} className={cn("eic-motion-enter min-w-0 rounded-xl border border-dashed border-foreground/25 p-1.5", largo && "xl:col-span-2")}>
      <div className="flex items-center gap-0.5 pb-1 pl-1.5">
        <h2 className="min-w-0 flex-1 truncate text-xs font-semibold text-muted-foreground">{nome}</h2>
        <Comando nome={t("Sposta prima")} icona={ArrowUp} disabled={primo} onClick={() => cambia((x) => sposta(x, b.id, -1))} />
        <Comando nome={t("Sposta dopo")} icona={ArrowDown} disabled={ultimo} onClick={() => cambia((x) => sposta(x, b.id, 1))} />
        {puoAllargarsi(b) && <Comando nome={largo ? t("Metti a metà") : t("Metti a tutta riga")} icona={largo ? Minimize2 : Maximize2} onClick={() => cambia((x) => allarga(x, b.id))} />}
        <Comando nome={t("Togli")} icona={X} onClick={() => cambia((x) => togli(x, b.id))} />
      </div>
      {b.tipo === "numeri" ? (
        <div className={cn("grid grid-cols-2 gap-2", largo && "xl:grid-cols-4")}>
          {b.voci.map((v, i) => (
            <div key={v.id} className="flex min-w-0 flex-col">
              <div {...FERMO} className="flex min-w-0 flex-1 flex-col [&>*]:flex-1"><NumeroVivo voce={v} aree={aree} /></div>
              <div className="flex justify-end">
                <Comando nome={t("Sposta a sinistra")} icona={ArrowLeft} disabled={i === 0} onClick={() => cambia((x) => sposta(x, v.id, -1))} />
                <Comando nome={t("Sposta a destra")} icona={ArrowRight} disabled={i === b.voci.length - 1} onClick={() => cambia((x) => sposta(x, v.id, 1))} />
                <Comando nome={t("Togli")} icona={X} onClick={() => cambia((x) => togli(x, v.id))} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        // Tutti alti uguali: spostandoli la pagina non balla, e se ne vedono di più insieme.
        <div {...FERMO} className="group h-56 overflow-hidden rounded-xl [mask-image:linear-gradient(to_bottom,black_75%,transparent)]">
          {!vuoto && <BloccoVivo blocco={b} aree={aree} tinta={tinta} />}
          <p className={cn("h-full items-center justify-center px-6 text-center text-sm text-muted-foreground", vuoto ? "flex" : "hidden group-has-[[data-visto]:empty]:flex")}>{t("Adesso non ha niente da mostrare: compare quando serve.")}</p>
        </div>
      )}
    </section>
  );
}

const AMBITI: ReadonlyArray<{ id: AmbitoScheda; nome: string }> = [{ id: "personal", nome: "Solo per me" }, { id: "company", nome: "Per tutta l'azienda" }];

/** Chi vede quello che si salva: lo decide solo chi amministra. */
export function ChiLaVede({ ambito, scegli }: { ambito: AmbitoScheda; scegli: (a: AmbitoScheda) => void }) {
  const t = useT();
  return (
    <div role="group" aria-label={t("Chi la vede")} className="flex items-center gap-1">
      {AMBITI.map((a) => <Button key={a.id} type="button" size="sm" variant={ambito === a.id ? "scelta" : "ghost"} aria-pressed={ambito === a.id} onClick={() => scegli(a.id)}>{t(a.nome)}</Button>)}
    </div>
  );
}

export function Modifica({ nome: nomePrima, conNome, blocchi, ambito: ambitoPrima, tinta, proprie, salva, ripristina, chiudi }: {
  nome: string;
  /** Una dashboard creata si può rinominare; le quattro del Cruscotto no. */
  conNome?: boolean;
  blocchi: readonly Blocco[];
  ambito: AmbitoScheda;
  tinta: Tinta;
  proprie?: AreePronte["pronte"];
  salva: (cosa: { nome: string; ambito: AmbitoScheda; blocchi: Blocco[] }) => Promise<unknown>;
  /** Solo dove c'è una versione di partenza a cui tornare. */
  ripristina?: (ambito: AmbitoScheda) => Promise<unknown>;
  chiudi: () => void;
}): ReactNode {
  const t = useT();
  const { isAdmin } = usePermissions();
  // Com'era all'apertura: una rilettura in sottofondo non deve cambiare la bozza sotto le mani.
  const [prima] = useState(() => [...blocchi]);
  const [bozza, setBozza] = useState(prima);
  const [nome, setNome] = useState(nomePrima);
  const [ambito, setAmbito] = useState(ambitoPrima);
  const [aggiungi, setAggiungi] = useState(prima.length === 0);
  const [inCorso, setInCorso] = useState(false);
  const cambiata = nome.trim() !== nomePrima || ambito !== ambitoPrima || JSON.stringify(bozza) !== JSON.stringify(prima);
  const [lasciare, setLasciare] = useState(false);
  useSettingsDraftGuard(cambiata && !inCorso);
  useConfermaIndietro();

  const cambia = (nuova: Blocco[]) => {
    if (contaWidget(nuova) > MASSIMO_WIDGET && nuova.length >= bozza.length) toast.error(t("Questa dashboard è piena: togli qualcosa prima di aggiungere altro."));
    else setBozza(nuova);
  };
  const esegui = async (azione: () => Promise<unknown>, fatto: string) => {
    setInCorso(true);
    try {
      await azione();
      toast.success(fatto);
      chiudi();
    } catch {
      setInCorso(false);
      toast.error(t("Non salvata: riprova."));
    }
  };

  return (
    <div className="space-y-3">
      <div className="eic-barra-fissa">
        <div role="toolbar" aria-label={t("Modifica")} className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-2">
          {conNome
            ? <Input aria-label={t("Nome")} value={nome} maxLength={60} onChange={(e) => setNome(e.target.value)} className="h-8 w-56 font-semibold" />
            : <p className="px-1.5 text-sm font-bold">{t("Modifica «{nome}»", { nome: nomePrima })}</p>}
          <Button type="button" size="sm" variant="outline" onClick={() => setAggiungi(true)}><Plus aria-hidden="true" className="h-4 w-4" />{t("Aggiungi")}</Button>
          {ripristina && (
            <Button type="button" size="sm" variant="ghost" disabled={inCorso} onClick={() => void esegui(() => ripristina(ambito), t("Tornata com'era all'inizio."))}>
              <RotateCcw aria-hidden="true" className="h-4 w-4" />{t("Torna ai predefiniti")}
            </Button>
          )}
          <span className="flex-1" />
          {isAdmin && <ChiLaVede ambito={ambito} scegli={setAmbito} />}
          <Button type="button" size="sm" variant="ghost" onClick={() => { if (cambiata) setLasciare(true); else chiudi(); }}>{t("Annulla")}</Button>
          <Button type="button" size="sm" disabled={inCorso || !cambiata || !nome.trim()} onClick={() => void esegui(() => salva({ nome: nome.trim(), ambito, blocchi: bozza }), t("Dashboard salvata."))}>
            {inCorso && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}{t("Salva")}
          </Button>
        </div>
      </div>
      <AreeInUso blocchi={bozza} proprie={proprie}>
        {(aree) => (bozza.length === 0
          ? <PaginaVuota icona={Plus} azione={<Button type="button" size="sm" variant="outline" onClick={() => setAggiungi(true)}>{t("Aggiungi")}</Button>}>{t("Scegli i numeri e i riquadri da mettere qui.")}</PaginaVuota>
          : (
            <div className="grid items-start gap-3 xl:grid-cols-2">
              {bozza.map((b, i) => <InModifica key={b.id} blocco={b} primo={i === 0} ultimo={i === bozza.length - 1} aree={aree} tinta={tinta} cambia={(mossa) => cambia(mossa(bozza))} />)}
            </div>
          ))}
      </AreeInUso>
      <AggiungiRiquadro aperto={aggiungi} chiudi={() => setAggiungi(false)} blocchi={bozza} cambia={cambia} />
      <AlertDialog open={lasciare} onOpenChange={setLasciare}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Uscire senza salvare?")}</AlertDialogTitle>
            <AlertDialogDescription>{t("Hai modifiche non salvate.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Continua a modificare")}</AlertDialogCancel>
            <AlertDialogAction onClick={chiudi}>{t("Esci senza salvare")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
