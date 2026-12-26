/**
 * Una pianta nell'archivio: si riconosce dal disegno, poi dal nome, dal cliente e dalla commessa.
 * Tutta l'anteprima e il titolo aprono la pianta; le altre azioni stanno nel menu.
 */
import { useSezioniSpente } from "@/hooks/useSezioni";
import { Link } from "react-router-dom";
import { BriefcaseBusiness, FileDown, ImageIcon, Link2, MoreHorizontal, PenLine, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AnteprimaPianta } from "./AnteprimaPianta";
import { cn } from "@/lib/utils";
import { usePermissions } from "@/hooks/usePermissions";
import type { RigaPlanimetria } from "@/lib/planimetrie/archivio";
import type { AnteprimaPianta as Anteprima } from "@/lib/planimetrie/anteprime";
import {
  accessiCollegamenti,
  DEFINIZIONI_COLLEGAMENTI,
  type MappaCollegamenti,
  type TipoCollegamento,
} from "@/lib/planimetrie/collegamenti";
import { STATI_PIANTA } from "@/lib/planimetrie/elenco";
import { percorsiPlanimetrie, percorsoProgettoAssociato } from "@/lib/planimetrie/render/percorsi";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  pianta: RigaPlanimetria;
  anteprima?: Anteprima;
  loading: boolean;
  mappa?: MappaCollegamenti;
  list: boolean;
  returnTo: string;
  onAssocia?: () => void;
}

function RigaCollegamento({ riga, tipo, mappa, leggibile }: {
  riga: RigaPlanimetria; tipo: TipoCollegamento; mappa?: MappaCollegamenti; leggibile: boolean;
}) {
  const t = useT();
  const id = riga[DEFINIZIONI_COLLEGAMENTI[tipo].colonna];
  if (!id) return null;
  const Icona = tipo === "commessa" ? BriefcaseBusiness : tipo === "cliente" || tipo === "contatto" ? UserRound : Link2;
  const titolo = t(DEFINIZIONI_COLLEGAMENTI[tipo].titolo);
  const scelta = leggibile ? mappa?.[tipo][id] : undefined;
  return (
    <p className="flex min-w-0 items-center gap-1.5 text-xs text-foreground/80">
      <Icona className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      {scelta ? (
        scelta.percorso
          ? <Link to={scelta.percorso} aria-label={`${titolo}: ${scelta.nome}`} title={`${titolo}: ${scelta.nome}`} className="truncate hover:text-primary hover:underline">{scelta.nome}</Link>
          : <span className="truncate" title={`${titolo}: ${scelta.nome}`}>{scelta.nome}</span>
      ) : mappa || !leggibile
        ? <span className="truncate text-muted-foreground">{titolo}</span>
        : <span className="h-3 w-28 animate-pulse rounded bg-muted" aria-hidden="true" />}
    </p>
  );
}

export function PlanimetriaProjectCard({
  pianta: p,
  anteprima: a,
  loading,
  mappa,
  list,
  returnTo,
  onAssocia,
}: Props) {
  const t = useT();
  const accessi = accessiCollegamenti(usePermissions());
  const { spenta } = useSezioniSpente();
  const path = percorsoProgettoAssociato(p.id, returnTo);
  const date = new Date(p.updated_at);
  const giorniFa = Number.isFinite(date.getTime())
    ? Math.round((new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86_400_000)
    : null;
  const ora = giorniFa === null ? "" : date.toLocaleTimeString(intlCampo(), { hour: "2-digit", minute: "2-digit" });
  const updated = giorniFa === null
    ? t("Data non disponibile")
    : giorniFa === 0
      ? t("Modificata oggi alle {ora}", { ora })
      : giorniFa === 1
        ? t("Modificata ieri alle {ora}", { ora })
        : t("Modificata il {data}", { data: date.toLocaleDateString(intlCampo(), { day: "numeric", month: "short", year: "numeric" }) });
  const renderPath = `/azienda/render?${new URLSearchParams({ progetto: p.id, vista: "projects" })}`;
  const vuota = !!a && !a.tavola && a.stanze === 0;
  const stats = a?.tavola ? t("Tavola da ricalcare") : vuota ? t("Disegno da iniziare") : a
    ? `${a.piano} · ${t(a.stanze === 1 ? "{n} stanza" : "{n} stanze", { n: a.stanze })} · ${a.superficie.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })} m²${a.piani > 1 ? ` · ${t("{n} piani", { n: a.piani })}` : ""}`
    : t("Versione {numero}", { numero: String(p.versione_corrente) });
  // Davanti chi e quale lavoro; gli altri collegamenti solo se mancano quelli.
  const collegati = (["cliente", "contatto", "commessa", "preventivo", "computo"] as const).filter((tipo) =>
    p[DEFINIZIONI_COLLEGAMENTI[tipo].colonna] && !(tipo === "contatto" && p.customer_id)).slice(0, 2);
  const stato = (
    <Badge
      variant="outline"
      className={cn("shrink-0 bg-background text-[10px] font-medium",
        p.stato === "bozza" && "border-orange-300 text-orange-700 dark:border-orange-800 dark:text-orange-300",
        p.stato === "in_uso" && "border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300",
        p.stato === "archiviata" && "text-muted-foreground")}
    >
      {t(STATI_PIANTA[p.stato])}
    </Badge>
  );
  const riferimenti = (
    <div className="min-w-0 space-y-1">
      {collegati.length
        ? collegati.map((tipo) => <RigaCollegamento key={tipo} riga={p} tipo={tipo} mappa={mappa} leggibile={!!accessi[tipo]} />)
        : onAssocia
          ? <button type="button" onClick={onAssocia} aria-label={t("Associa {titolo}", { titolo: String(p.titolo ?? "") })} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary hover:underline"><Link2 className="h-3.5 w-3.5" />{t("Collega a un cliente o a una commessa")}</button>
          : <p className="text-xs text-muted-foreground">{t("Nessun collegamento")}</p>}
    </div>
  );
  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-muted-foreground" aria-label={t("Altre azioni per {titolo}", { titolo: String(p.titolo ?? "") })}>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {onAssocia && <DropdownMenuItem asChild><Link to={percorsiPlanimetrie.modifica(p.id)}><PenLine className="mr-2 h-4 w-4" />{t("Modifica il disegno")}</Link></DropdownMenuItem>}
        {onAssocia && <DropdownMenuItem onSelect={onAssocia}><Link2 className="mr-2 h-4 w-4" />{t("Collegamenti")}</DropdownMenuItem>}
        {!spenta("render") && <DropdownMenuItem asChild><Link to={renderPath}><ImageIcon className="mr-2 h-4 w-4" />{t("Render del progetto")}</Link></DropdownMenuItem>}
        <DropdownMenuItem asChild><Link to={percorsoProgettoAssociato(p.id, returnTo, true)}><FileDown className="mr-2 h-4 w-4" />{t("Fascicolo PDF")}</Link></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const titolo = (
    <h3 className="min-w-0 text-sm font-semibold leading-snug">
      <Link
        to={path}
        aria-label={t("Apri {titolo}", { titolo: String(p.titolo ?? "") })}
        className="line-clamp-2 rounded-sm hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {p.titolo}
      </Link>
    </h3>
  );
  const immagine = (
    <Link to={path} tabIndex={-1} aria-hidden="true" className={list ? "block w-28 shrink-0 overflow-hidden rounded-lg border sm:w-36" : "relative block border-b"}>
      <AnteprimaPianta anteprima={vuota ? undefined : a} titolo={p.titolo} caricando={loading} vuota={vuota} compact={list} className={list ? "h-20 p-1.5" : "h-52 p-3"} />
      {!list && a && a.piani > 1 && <span className="absolute bottom-2 right-2 rounded-md bg-white/90 px-2 py-0.5 text-[11px] font-medium text-slate-700 shadow-sm">{t("{n} piani", { n: a.piani })}</span>}
    </Link>
  );

  if (list) return (
    <article aria-label={p.titolo} className="flex items-center gap-3 p-3 transition-colors hover:bg-muted/30 sm:gap-4">
      {immagine}
      <div className="grid min-w-0 flex-1 gap-x-5 gap-y-1.5 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_170px] md:items-center">
        <div className="min-w-0 space-y-1">
          <div className="flex min-w-0 items-center gap-2">{titolo}{stato}</div>
          <p className="text-xs text-muted-foreground">{stats}</p>
        </div>
        {riferimenti}
        <p className="text-xs text-muted-foreground">{updated}</p>
      </div>
      {menu}
    </article>
  );
  return (
    <article aria-label={p.titolo} className="group flex h-full flex-col overflow-hidden rounded-xl border bg-card transition-colors hover:border-primary/40">
      {immagine}
      <div className="flex flex-1 flex-col gap-2 p-3.5 pb-2">
        <div className="flex items-start justify-between gap-2">{titolo}{stato}</div>
        <p className="text-xs text-muted-foreground">{stats}</p>
        {riferimenti}
        <div className="-mr-1.5 mt-auto flex items-center justify-between gap-2">
          <p className="min-w-0 truncate text-[11px] text-muted-foreground">{updated}</p>
          {menu}
        </div>
      </div>
    </article>
  );
}
