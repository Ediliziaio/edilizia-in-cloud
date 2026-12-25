import { useState } from "react";
import { CercaSezione, FiltriSezione } from "@/components/orders/SezioneCommessa";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import { cn } from "@/lib/utils";
import type { GruppoArticoli, VistaArticoli } from "@/lib/distinta/navigazioneArticoli";
import { normalizzaTesto } from "@/lib/distinta/generaDistinta";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Sulla riga della ricerca gli avvisi vanno a capo, sotto tutti i comandi. */
const SOTTO = "md:order-last md:w-full";
/** Oltre queste voci l'elenco si cerca: un computo può avere cento fasi. */
const TROPPE = 8;

export function NavigazioneArticoli({ vista, onVista, gruppi, scelto, onGruppo, totale, aggiornamento, errore, inRiga = false, className }: {
  vista: VistaArticoli; onVista: (v: VistaArticoli) => void; gruppi: GruppoArticoli[]; scelto: string;
  onGruppo: (id: string) => void; totale: number; aggiornamento?: boolean; errore?: boolean;
  /** Su tablet e telefono sta sulla riga della ricerca, con i gruppi in una tendina: di fianco non resterebbe posto alla tabella. */
  inRiga?: boolean;
  /** Per la colonna: dove fermarsi e quanto può essere alta, secondo le barre ferme della pagina. */
  className?: string;
}) {
  const t = useT();
  const etichetta = vista === "fasi" ? t("Tutte le fasi") : vista === "fornitori" ? t("Tutti i fornitori") : t("Tutti gli articoli");
  const tutti: GruppoArticoli = { id: "_tutti", nome: etichetta, articoli: Array(totale).fill("") };
  const voci = [tutti, ...gruppi];
  const [cerca, setCerca] = useState("");
  const conCerca = gruppi.length > TROPPE;
  const termini = conCerca ? normalizzaTesto(cerca).split(" ").filter(Boolean) : [];
  const trovati = gruppi.filter(g => { const nome = normalizzaTesto(g.nome); return termini.every(x => nome.includes(x)); });
  // La voce scelta resta in elenco anche se la ricerca non la trova: si deve sempre vedere cosa mostra la tabella.
  const inElenco = gruppi.filter(g => g.id === scelto || trovati.includes(g));
  const cosaCercare = vista === "fornitori" ? t("Cerca fornitore") : t("Cerca una fase");
  const voce = (g: GruppoArticoli) => {
    const attiva = scelto === g.id;
    return <button type="button" key={g.id} aria-current={attiva ? "true" : undefined} onClick={() => onGruppo(g.id)} title={g.nome}
      className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] leading-5",
        attiva ? "bg-orange-50 font-semibold text-orange-700 dark:bg-orange-950 dark:text-orange-300" : g.articoli.length ? "text-foreground hover:bg-muted" : "text-muted-foreground hover:bg-muted",
        // Ferma al bordo dell'elenco: scorrendo cento fasi quella scelta non sparisce.
        attiva && g !== tutti && "sticky bottom-0 top-0 z-10")}>
      <span className="min-w-0 flex-1 truncate">{g.nome}</span>
      {!!g.daOrdinare && <span className="size-1.5 shrink-0 rounded-full bg-orange-500" title={t("{n} da ordinare", { n: g.daOrdinare })} aria-hidden />}
      <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground">{g.articoli.length}</span>
    </button>;
  };
  return <aside aria-label={t("Navigazione degli articoli")} className={cn("min-w-0 space-y-2",
    inRiga ? "max-md:w-full md:contents md:space-y-0"
      : "rounded-xl border bg-card p-2 max-md:border-0 max-md:bg-transparent max-md:p-0 lg:sticky lg:top-3 lg:flex lg:max-h-[calc(100dvh-1.5rem)] lg:flex-col lg:self-start", className)}>
    <FiltriSezione<VistaArticoli> modi etichetta={t("Raggruppa articoli")} scelto={vista} onScegli={v => { setCerca(""); onVista(v); }}
      className={cn("max-md:w-full max-md:[&>button]:flex-1 max-md:[&>button]:justify-center", !inRiga && "w-full [&>button]:flex-1 [&>button]:justify-center lg:flex-nowrap lg:[&>button]:px-1")}
      voci={[{ valore: "fasi", nome: t("Fasi") }, { valore: "fornitori", nome: t("Fornitori") }, { valore: "magazzino", nome: t("Magazzino") }]} />
    {/* Dal telefono la tendina compare solo con molte fasi: con poche l'elenco è già diviso per gruppo con i titoli,
        ed era il quarto comando impilato sopra gli articoli (collaudo 23/11/2026). */}
    <OfficeSelect label={t("Scegli il gruppo di articoli")} value={scelto} onValueChange={onGruppo}
      className={cn("h-8 text-xs", inRiga ? cn("w-44 xl:w-56", conCerca ? "max-md:w-full" : "max-md:hidden") : "w-full max-md:hidden lg:hidden")}
      options={voci.map(g => ({ value: g.id, label: `${g.nome} (${g.articoli.length})` }))} />
    {aggiornamento && <p role="status" className={cn("px-1 text-xs text-muted-foreground", inRiga && SOTTO)}>{t("Verifico le disponibilità…")}</p>}
    {errore && <p role="alert" className={cn("px-1 text-xs text-orange-800", inRiga && SOTTO)}>{t("Disponibilità non verificabile. Apri il piano acquisti per riprovare.")}</p>}
    {!inRiga && <nav className="flex min-h-0 flex-col gap-1 max-lg:hidden" aria-label={vista === "fasi" ? t("Fasi degli articoli") : vista === "fornitori" ? t("Fornitori degli articoli") : t("Disponibilità degli articoli")}>
      {conCerca && <div className="flex shrink-0 [&>div]:min-w-0"><CercaSezione valore={cerca} onCambia={setCerca} etichetta={cosaCercare} suggerimento={cosaCercare} /></div>}
      {voce(tutti)}
      <div className="max-h-[65dvh] min-h-0 space-y-0.5 overflow-y-auto overscroll-contain [scrollbar-width:thin]">
        {inElenco.map(voce)}
        {trovati.length === 0 && termini.length > 0 && <p role="status" className="px-2 py-1.5 text-xs text-muted-foreground">{vista === "fornitori" ? t("Nessun fornitore trovato.") : t("Nessuna fase con questo nome.")}</p>}
      </div>
    </nav>}
    {vista === "magazzino" && <p className={cn("px-1 text-[11px] text-muted-foreground", inRiga && SOTTO)}>{t("La disponibilità può coprire solo una parte del fabbisogno. Il residuo si verifica nel piano acquisti.")}</p>}
  </aside>;
}
