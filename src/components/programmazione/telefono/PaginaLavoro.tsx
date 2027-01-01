/**
 * Un lavoro della giornata a tutto schermo, come un contatto in rubrica: in alto si chiama e si naviga, sotto ogni riga
 * dice com'è adesso e si tocca per cambiarla, in fondo si toglie. Prima erano dieci pulsanti uguali dentro la scheda.
 */
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronRight, FolderOpen, Navigation, Phone, Trash2, TriangleAlert, type LucideIcon } from "lucide-react";
import { giornoBreve, spostaGiorno, type CommessaGiorno, type Intervento } from "@/lib/programmazione/giornata";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import { RIGA, Schermata } from "./Schermata";
import { codiceSotto, nomeLavoro } from "./titoloLavoro";
import type { CosaCambiare } from "./usePaginaLavoro";

export function PaginaLavoro({ i, commessa: c, giorno, oggi, orario, chi, mezzi, problema, modificabile, prossimi, fine, onCambia, onSposta, onRipeti, onDettagli, onTogli, onChiudi }: {
  i: Intervento; commessa?: CommessaGiorno; giorno: string; oggi: string;
  orario: string; chi: string; mezzi: string; problema: string | null;
  modificabile: boolean;
  prossimi: string[];
  fine: string | null;
  onCambia: (cosa: CosaCambiare) => void;
  onSposta: () => void;
  onRipeti: (quanti: number | "fine") => void;
  onDettagli: () => void;
  onTogli: () => void;
  onChiudi: () => void;
}) {
  const t = useT();
  const [ripete, setRipete] = useState(false);
  const punto = i.punto ?? c?.punto, meta = punto ? `${punto.lat.toFixed(6)},${punto.lng.toFixed(6)}` : i.indirizzo;
  const sotto = [codiceSotto(i.titolo, i.codice), c?.cliente ? c.descrizione?.split("\n")[0].trim() : null].filter(Boolean).join(" · ");
  const rapide = [
    c?.telefono && <Rapida key="chiama" icona={Phone} href={`tel:${c.telefono}`}>{t("Chiama")}</Rapida>,
    meta && <Rapida key="naviga" icona={Navigation} href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(meta)}`} fuori>{t("Naviga")}</Rapida>,
    i.orderId && <Rapida key="commessa" icona={FolderOpen} a={`/azienda/ordini/${i.orderId}`}>{t("Commessa")}</Rapida>,
  ].filter(Boolean);
  const si = (f: () => void) => modificabile ? f : undefined;
  return <Schermata titolo={nomeLavoro(i.titolo, i.codice)} onIndietro={onChiudi}>
    {(sotto || i.indirizzo) && <div className="mb-4 space-y-0.5 text-[15px]">{sotto && <p className="break-words">{sotto}</p>}{i.indirizzo && <p className="break-words text-muted-foreground">{i.indirizzo}</p>}</div>}
    {rapide.length > 0 && <div className="mb-4 grid auto-cols-fr grid-flow-col gap-2">{rapide}</div>}
    {problema && <p className="mb-4 flex items-start gap-2 text-[15px] text-orange-800 dark:text-orange-300"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{problema}</p>}
    <div className="divide-y overflow-hidden rounded-xl border bg-card">
      <Riga nome={t("Chi ci va")} onClick={si(() => onCambia("chi"))} manca={!chi}>{chi || t("Ancora nessuno")}</Riga>
      <Riga nome={t("Orario")} onClick={si(() => onCambia("quando"))}>{orario}</Riga>
      <Riga nome={t("Mezzi")} onClick={si(() => onCambia("mezzi"))} vuoto={!mezzi}>{mezzi || t("Nessun mezzo")}</Riga>
      <Riga nome={t("Nota")} onClick={onDettagli} vuoto={!i.note}>{i.note || t("Dettagli e note")}</Riga>
    </div>
    {modificabile && <div className="mt-4 divide-y overflow-hidden rounded-xl border bg-card">
      <Riga nome={t("Giorno")} onClick={onSposta}>{giornoBreve(giorno)}</Riga>
      {prossimi.length > 0 && <Riga nome={t("Anche altri giorni")} aperto={ripete} onClick={() => setRipete((v) => !v)} />}
      {ripete && <div role="group" aria-label={t("Anche altri giorni")} className="grid gap-2 bg-muted p-2">
        <Scelta onClick={() => onRipeti(1)}>{prossimi[0] === spostaGiorno(oggi, 1) ? t("Anche domani") : t("Anche {giorno}", { giorno: giornoBreve(prossimi[0]) })}</Scelta>
        {[5, 10].map((n) => prossimi[n - 1] && <Scelta key={n} onClick={() => onRipeti(n)}>{t("Per {n} giorni, fino a {giorno}", { n, giorno: giornoBreve(prossimi[n - 1]) })}</Scelta>)}
        {fine && fine > giorno && <Scelta onClick={() => onRipeti("fine")}>{t("Fino a fine lavori, {giorno}", { giorno: giornoBreve(fine) })}</Scelta>}
      </div>}
    </div>}
    {modificabile && <button type="button" onClick={onTogli} className={cn(RIGA, "mt-4 justify-center text-[15px] font-semibold text-rose-700 dark:text-rose-300")}><Trash2 className="size-4" aria-hidden="true" />{t("Togli dalla giornata")}</button>}
  </Schermata>;
}

/** Com'è adesso e, se si può, la freccia per cambiarlo. */
function Riga({ nome, children, onClick, manca, vuoto, aperto }: { nome: string; children?: ReactNode; onClick?: () => void; manca?: boolean; vuoto?: boolean; aperto?: boolean }) {
  const dentro = <>
    <span className={cn("shrink-0 text-[15px]", children ? "w-24 text-muted-foreground" : "flex-1")}>{nome}</span>
    {children && <span className={cn("line-clamp-3 min-w-0 flex-1 break-words text-[15px] font-semibold", manca && "text-orange-800 dark:text-orange-300", vuoto && "font-normal text-muted-foreground")}>{children}</span>}
    {onClick && (aperto === undefined ? <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" /> : <ChevronDown className={cn("size-5 shrink-0 text-muted-foreground transition-transform", aperto && "rotate-180")} aria-hidden="true" />)}
  </>;
  const classe = "flex min-h-14 w-full items-center gap-3 px-3 py-2.5 text-left";
  return onClick ? <button type="button" aria-expanded={aperto} onClick={onClick} className={cn(classe, "active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring")}>{dentro}</button> : <div className={classe}>{dentro}</div>;
}

const Scelta = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => <button type="button" onClick={onClick} className={cn(RIGA, "min-h-12 text-[15px] font-medium")}>{children}</button>;

function Rapida({ icona: Icona, children, a, href, fuori }: { icona: LucideIcon; children: ReactNode; a?: string; href?: string; fuori?: boolean }) {
  const classe = "flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-xl border bg-card px-1 text-[13px] font-semibold active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const dentro = <><Icona className="size-5 text-primary" aria-hidden="true" /><span className="max-w-full truncate">{children}</span></>;
  return a ? <Link to={a} className={classe}>{dentro}</Link> : <a href={href} className={classe} {...(fuori ? { target: "_blank", rel: "noreferrer" } : {})}>{dentro}</a>;
}
