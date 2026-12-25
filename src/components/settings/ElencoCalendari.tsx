/**
 * L'elenco dei calendari di prenotazione: una riga sottile per calendario, senza scorrere di lato.
 *
 * Fino al 22/12/2026 era una tabella di tredici colonne: su un portatile il calendario esterno, l'account e gli
 * appuntamenti stavano fuori dallo schermo, e quello che mancava era solo scritto. Adesso ogni cosa che manca è un
 * pulsante che porta dove si completa, e sul telefono ogni calendario è una scheda. La usano l'azienda e il superadmin.
 */
import { CalendarDays, Copy, PartyPopper, Pencil, Share2, Trash2, Users, Video } from "lucide-react";
import { CalendarBrand } from "@/components/integrations/CalendarBrand";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Cosa manca a un calendario: `dove` decide che cosa apre il pulsante. */
export type Mancanza = { testo: string; dove: "scheda" | "link" | "orari" };

export type RigaCalendario = {
  id: string;
  nome: string;
  colore: string | null;
  tipo: string;
  tipoNome: string;
  meet: boolean;
  attivo: boolean;
  responsabile: string | null;
  durata: number;
  mancanze: Mancanza[];
  /** `false` finché gli orari non sono stati letti: senza, «Pronto» sarebbe una promessa. */
  verificato: boolean;
  slug: string | null;
  provider: "google" | "outlook" | "apple" | null;
  esternoNome: string | null;
  esternoAccount: string | null;
  /** `null` = conteggio non riuscito o ancora in lettura. */
  appuntamenti: number | null;
  sede: string;
  puoModificare: boolean;
  puoEliminare: boolean;
};

type Props = {
  righe: RigaCalendario[];
  attivazioneInCorso: boolean;
  onAttiva: (id: string, attivo: boolean) => void;
  onCompleta: (id: string, dove: Mancanza["dove"]) => void;
  onCondividi: (id: string) => void;
  onCopia: (id: string) => void;
  onModifica: (id: string) => void;
  onElimina: (id: string) => void;
  onShowroom?: (id: string) => void;
};

const COLORI_DI_SERIE = ["#2563eb", "#f97316", "#059669", "#9333ea", "#e11d48", "#0891b2"];
const PASTIGLIA = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium";
const TOCCO = "max-md:h-11 max-md:w-11";

export default function ElencoCalendari(props: Props) {
  const t = useT();
  const telefono = useIsMobile();
  const { righe, attivazioneInCorso, onAttiva, onCompleta, onCondividi, onCopia, onModifica, onElimina, onShowroom } = props;

  const nome = (r: RigaCalendario, i: number) => (
    <span className="flex min-w-0 items-center gap-2">
      <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: r.colore || COLORI_DI_SERIE[i % COLORI_DI_SERIE.length] }} />
      <span className={cn("truncate font-medium", !r.attivo && "text-muted-foreground")} title={[r.nome, r.sede].filter(Boolean).join(" · ")}>{r.nome}</span>
      {r.tipo !== "personal" && (
        <span role="img" aria-label={r.tipoNome} title={r.tipoNome} className={cn("grid size-5 shrink-0 place-items-center rounded-full", r.tipo === "team" ? "bg-violet-100 text-violet-700" : "bg-sky-100 text-sky-700")}>
          {r.tipo === "team" ? <Users className="size-3" /> : <PartyPopper className="size-3" />}
        </span>
      )}
      {r.meet && <Video role="img" aria-label={t("Meet")} className="size-3.5 shrink-0 text-emerald-600" />}
    </span>
  );

  const stato = (r: RigaCalendario) => {
    if (r.mancanze.length) {
      return (
        <span className="flex flex-wrap items-center gap-1 max-md:gap-2">
          <span className="text-xs text-orange-800 md:max-lg:sr-only">{`${t("Manca")}:`}</span>
          {r.mancanze.map((m) => r.puoModificare ? (
            <button key={m.testo} type="button" onClick={() => onCompleta(r.id, m.dove)} aria-label={`${r.nome}: ${m.testo}`}
              className={cn(PASTIGLIA, "bg-orange-100 text-orange-900 hover:bg-orange-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:relative max-md:h-7 max-md:before:absolute max-md:before:inset-x-0 max-md:before:-inset-y-2 max-md:before:content-['']")}>
              {m.testo}
            </button>
          ) : <span key={m.testo} className={cn(PASTIGLIA, "bg-orange-100 text-orange-900")}>{m.testo}</span>)}
        </span>
      );
    }
    if (!r.attivo) return <span className={cn(PASTIGLIA, "bg-muted text-muted-foreground")}>{t("Disattivato")}</span>;
    if (!r.verificato) return <span className="text-muted-foreground">—</span>;
    return <span className={cn(PASTIGLIA, "bg-emerald-100 text-emerald-800")}>{t("Pronto")}</span>;
  };

  const interruttore = (r: RigaCalendario) => (
    <Switch checked={r.attivo} aria-label={t("Attivo: {name}", { name: r.nome })} disabled={!r.puoModificare || attivazioneInCorso}
      onCheckedChange={(v) => onAttiva(r.id, v)}
      className="max-md:relative max-md:before:absolute max-md:before:-inset-x-1 max-md:before:-inset-y-2.5 max-md:before:content-['']" />
  );

  const condividi = (r: RigaCalendario) => (
    <Button variant="ghost" size="icon" onClick={() => onCondividi(r.id)} title={t("Condividi il link di prenotazione")} aria-label={t("Condividi il link di «{name}»", { name: r.nome })} className={cn("size-8", TOCCO)}>
      <Share2 className="size-4 text-blue-600" />
    </Button>
  );
  const modifica = (r: RigaCalendario) => (
    <Button variant="ghost" size="icon" disabled={!r.puoModificare} onClick={() => onModifica(r.id)} aria-label={t("Modifica «{name}»", { name: r.nome })} className={cn("size-8", TOCCO)}>
      <Pencil className="size-4" />
    </Button>
  );
  const showroom = (r: RigaCalendario) => onShowroom && (
    <Button variant="ghost" size="icon" disabled={!r.puoModificare} onClick={() => onShowroom(r.id)} aria-label={t("Configura prenotazioni showroom")} className={cn("size-8", TOCCO)}>
      <CalendarDays className="size-4" />
    </Button>
  );
  const logo = (r: RigaCalendario) => r.provider ? <CalendarBrand provider={r.provider} className="size-4" /> : <CalendarDays className="size-4 shrink-0" />;
  const esterno = (r: RigaCalendario) => [r.esternoNome || t("Collegato"), r.esternoAccount].filter((x, i, tutti) => x && tutti.indexOf(x) === i).join(" · ");

  if (telefono) {
    return (
      <ul className="space-y-2">
        {righe.map((r, i) => (
          <li key={r.id} className="rounded-lg border bg-card p-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 text-sm">{nome(r, i)}</div>
              {interruttore(r)}
            </div>
            <p className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
              <span className="truncate">{r.responsabile ?? t("Non assegnato")} · {t("{duration_minutes} min", { duration_minutes: String(r.durata ?? "") })}</span>
              {r.esternoNome !== null && <span className="inline-flex shrink-0" role="img" aria-label={esterno(r)}>{logo(r)}</span>}
            </p>
            <div className="mt-1 flex items-center justify-between gap-2">
              <div className="min-w-0">{stato(r)}</div>
              <div className="-mr-2 flex shrink-0">{showroom(r)}{condividi(r)}{modifica(r)}</div>
            </div>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="min-w-0 rounded-lg border bg-card">
      <Table className="w-full table-fixed [&_td]:!h-11 [&_td]:!px-2.5 [&_td]:!py-1 [&_th]:h-9 [&_th]:truncate [&_th]:px-2.5 [&_th]:text-xs">
        <TableHeader>
          <TableRow className="bg-muted/40 hover:bg-muted/40">
            <TableHead>{t("Nome")}</TableHead>
            <TableHead className="hidden w-[11%] lg:table-cell">{t("Responsabile")}</TableHead>
            <TableHead className="hidden w-[64px] lg:table-cell">{t("Durata")}</TableHead>
            <TableHead className="w-[178px] lg:w-[214px]">{t("Configurazione")}</TableHead>
            <TableHead className="hidden w-[116px] lg:table-cell">{t("Link")}</TableHead>
            <TableHead className="hidden w-[12%] min-[1400px]:table-cell">{t("Calendario esterno")}</TableHead>
            <TableHead className="hidden w-[108px] text-right min-[1400px]:table-cell">{t("Appuntamenti")}</TableHead>
            <TableHead className="w-[64px]">{t("Attivo")}</TableHead>
            <TableHead className={cn("text-right", onShowroom ? "w-[148px]" : "w-[116px]")}>{t("Azioni")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {righe.map((r, i) => (
            <TableRow key={r.id}>
              <TableCell>
                {nome(r, i)}
                <span className="block truncate pl-[18px] text-xs text-muted-foreground lg:hidden">{r.responsabile ?? t("Non assegnato")} · {t("{duration_minutes} min", { duration_minutes: String(r.durata ?? "") })}</span>
              </TableCell>
              <TableCell className="hidden truncate lg:table-cell" title={r.responsabile ?? undefined}>{r.responsabile ?? <span className="text-muted-foreground">{t("Non assegnato")}</span>}</TableCell>
              <TableCell className="hidden whitespace-nowrap tabular-nums lg:table-cell">{t("{duration_minutes} min", { duration_minutes: String(r.durata ?? "") })}</TableCell>
              <TableCell>{stato(r)}</TableCell>
              <TableCell className="hidden lg:table-cell">
                {r.slug ? (
                  <button type="button" onClick={() => onCopia(r.id)} title={`/prenota/${r.slug}`} aria-label={t("Copia il link di «{name}»", { name: r.nome })}
                    className="flex h-8 max-w-full items-center gap-1.5 rounded text-sm text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <Copy className="size-3.5 shrink-0" /><span className="truncate">{t("Copia link")}</span>
                  </button>
                ) : <span className="text-muted-foreground">{t("Nessun link")}</span>}
              </TableCell>
              <TableCell className="hidden min-[1400px]:table-cell">
                <button type="button" disabled={!r.puoModificare} onClick={() => onModifica(r.id)} title={r.esternoNome !== null ? esterno(r) : undefined}
                  className="flex h-8 max-w-full items-center gap-1.5 rounded text-left text-sm enabled:hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {r.esternoNome !== null ? <>{logo(r)}<span className="truncate">{esterno(r)}</span></> : <span className="text-muted-foreground">{t("Non collegato")}</span>}
                </button>
              </TableCell>
              <TableCell className="hidden text-right tabular-nums min-[1400px]:table-cell">{r.appuntamenti ?? "—"}</TableCell>
              <TableCell>{interruttore(r)}</TableCell>
              <TableCell>
                <div className="flex items-center justify-end">
                  {showroom(r)}{condividi(r)}{modifica(r)}
                  <Button variant="ghost" size="icon" disabled={!r.puoEliminare} onClick={() => onElimina(r.id)} aria-label={t("Elimina «{name}»", { name: r.nome })} className={cn("size-8 text-destructive hover:text-destructive", TOCCO)}>
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
