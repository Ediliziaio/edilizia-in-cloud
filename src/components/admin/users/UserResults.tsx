import { ChevronLeft, ChevronRight, MonitorSmartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Riquadro, MotivoBadge, RuoliInRiga, StatoBadge, UltimoAccesso } from "@/components/admin/users/UserBadges";
import { TitoloColonna } from "@/components/admin/company/ClientCells";
import { RimandaAccesso, UserRowActions } from "@/components/admin/users/UserRowActions";
import { COLONNE_UTENTI, larghezzaStato, minimaUtenti, type ColonnaUtente } from "@/components/admin/users/colonneUtenti";
import { UserBulkBar } from "@/components/admin/users/UserBulkBar";
import type { RichiestaInsieme } from "@/components/admin/users/UserBulkDialog";
import type { AzioniUtente } from "@/components/admin/users/useAzioniUtente";
import { useIsMobile } from "@/hooks/use-mobile";
import { dataCompleta, etichettaScheda, nomeMotivo, nomePersona, PAGE_SIZE, testoSessioni, type OrdineUtenti, type VistaUtenti } from "@/lib/admin/userDirectory";
import { cn } from "@/lib/utils";
import type { AdminUserRow } from "@/hooks/superadmin/useAdminUsers";

interface Ordinamento { ordine: OrdineUtenti; verso: "asc" | "desc"; onOrdina: (campo: OrdineUtenti) => void }

interface Selezione { scelti: Set<string>; onScelti: (scelti: Set<string>) => void }

interface Azioni { azioni: AzioniUtente; vista: VistaUtenti; ripiego: () => void }

/** In «Da controllare» conta il perché, altrove lo stato. */
function StatoOMotivo({ utente, vista }: { utente: AdminUserRow; vista: VistaUtenti }) {
  const motivi = utente.motivi_controllo ?? [];
  return vista === "da_controllare" && motivi.length > 0 ? <MotivoBadge motivi={motivi} /> : <StatoBadge utente={utente} />;
}

function Schede({ righe, onApri, azioni, vista, ripiego }: { righe: AdminUserRow[]; onApri: (id: string) => void } & Azioni) {
  return (
    <ul className="space-y-1.5">
      {righe.map((u) => (
          <li key={u.id} className="flex items-stretch gap-1.5">
            <button type="button" data-utente={u.id} aria-label={vista === "da_controllare" ? `${etichettaScheda(u)}. Da controllare: ${(u.motivi_controllo ?? []).map((m) => nomeMotivo(m).breve).join(", ")}` : etichettaScheda(u)} onClick={() => onApri(u.id)}
              className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg border bg-card px-2.5 py-2 text-left active:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Riquadro utente={u} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-semibold">{nomePersona(u)}</span>
                  <span className="shrink-0"><StatoOMotivo utente={u} vista={vista} /></span>
                </span>
                <span className="mt-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="flex min-w-0 items-center gap-2"><span className="shrink-0"><RuoliInRiga ruoli={u.ruoli ?? []} /></span><span className="truncate">{u.azienda_nome ?? "Senza azienda"}</span><Sessioni numero={u.sessioni_attive} /></span>
                  <span className="shrink-0"><UltimoAccesso utente={u} /></span>
                </span>
              </span>
            </button>
            {vista === "mai_entrati" && <RimandaAccesso utente={u} azioni={azioni} ripiego={ripiego} soloIcona className="w-11 rounded-lg max-md:h-full" />}
          </li>
      ))}
    </ul>
  );
}

function Sessioni({ numero }: { numero: number }) {
  if (numero === 0) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-emerald-800 dark:text-emerald-300" title={testoSessioni(numero)}>
      <MonitorSmartphone aria-hidden="true" className="h-3.5 w-3.5" />
      <span aria-hidden="true">{numero}</span><span className="sr-only">{testoSessioni(numero)}</span>
    </span>
  );
}

const giorno = (iso: string) => new Date(iso).toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric" });

/** Ogni persona sta su una riga sola. Nome e stato ci sono sempre, le altre colonne le sceglie chi guarda. */
function Tabella({ righe, onApri, ordine, verso, onOrdina, azioni, vista, ripiego, scelti, onScelti, colonne }: { righe: AdminUserRow[]; onApri: (id: string) => void; colonne: ColonnaUtente[] } & Ordinamento & Azioni & Selezione) {
  const quanti = righe.filter((u) => scelti.has(u.id)).length;
  const cambia = (id: string) => { const n = new Set(scelti); if (!n.delete(id)) n.add(id); onScelti(n); };
  const maiEntrati = vista === "mai_entrati";
  const stretto = useIsMobile(1024);
  const col = (key: ColonnaUtente) => colonne.includes(key);
  const larga = (key: ColonnaUtente) => COLONNE_UTENTI.find((c) => c.key === key)?.larghezza;
  const ordina = (campo: OrdineUtenti) => ({ campo, attivo: ordine, verso, onOrdina });
  return (
    <Table aria-label="Elenco utenti" style={{ minWidth: minimaUtenti(colonne, vista, azioni.superadmin && !stretto) }} className="table-fixed [&_td]:whitespace-nowrap [&_td]:px-2 [&_td]:py-1 [&_th]:whitespace-nowrap [&_th]:h-9 [&_th]:px-2">
      <TableHeader className="bg-slate-50/95 dark:bg-slate-900/70 [&_th]:text-[11px] [&_th]:font-semibold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-slate-600 dark:[&_th]:text-slate-400">
        <TableRow className="border-b-2 border-slate-200 hover:bg-transparent dark:border-slate-700">
          {azioni.superadmin && (
            <TableHead className="hidden w-9 lg:table-cell">
              <Checkbox aria-label="Seleziona tutti in questa pagina" className="block"
                checked={quanti === 0 ? false : quanti === righe.length ? true : "indeterminate"}
                onCheckedChange={() => onScelti(quanti === righe.length ? new Set() : new Set(righe.map((u) => u.id)))} />
            </TableHead>
          )}
          <TitoloColonna {...ordina("nome")}>Persona</TitoloColonna>
          {col("email") && <TitoloColonna {...ordina("email")}>Email</TitoloColonna>}
          {col("telefono") && <TitoloColonna larghezza={larga("telefono")}>Telefono</TitoloColonna>}
          {col("azienda") && <TitoloColonna {...ordina("azienda")}>Azienda</TitoloColonna>}
          {col("ruolo") && <TitoloColonna larghezza={larga("ruolo")}>Ruolo</TitoloColonna>}
          {col("accesso") && <TitoloColonna {...ordina("accesso")} larghezza={larga("accesso")} title={maiEntrati ? "Da quanto esiste l’account" : "Ultimo accesso"}>{maiEntrati ? "Attesa" : "Accesso"}</TitoloColonna>}
          {col("creato") && <TitoloColonna larghezza={larga("creato")} title="Quando è stato creato l’account">Creato il</TitoloColonna>}
          <TitoloColonna larghezza={larghezzaStato(vista)}>{vista === "da_controllare" ? "Motivo" : "Stato"}</TitoloColonna>
          <TableHead className={cn("text-right", maiEntrati && azioni.superadmin ? "w-[76px] lg:w-[120px] xl:w-[172px]" : "w-[76px]")}><span className="sr-only">Azioni</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {righe.map((u) => (
          <TableRow key={u.id} className="cursor-pointer" data-state={scelti.has(u.id) ? "selected" : undefined} onClick={() => onApri(u.id)}>
            {azioni.superadmin && (
              // Tutta la cella seleziona: un clic poco preciso non deve aprire la scheda.
              <TableCell className="hidden lg:table-cell" onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) cambia(u.id); }}>
                <Checkbox aria-label={`Seleziona ${nomePersona(u)}`} className="block" checked={scelti.has(u.id)} onCheckedChange={() => cambia(u.id)} />
              </TableCell>
            )}
            <TableCell>
              <div className="flex min-w-0 items-center gap-2">
                <Riquadro utente={u} piccolo />
                <button type="button" data-utente={u.id} aria-label={`Apri scheda di ${nomePersona(u)}`} title={u.nome && u.email ? `${u.nome} · ${u.email}` : nomePersona(u)}
                  className="truncate rounded text-left font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={(e) => { e.stopPropagation(); onApri(u.id); }}>{nomePersona(u)}</button>
              </div>
            </TableCell>
            {col("email") && (
              <TableCell><p className="truncate text-sm text-muted-foreground" title={u.email ?? undefined}>{(u.nome && u.email) || "—"}</p></TableCell>
            )}
            {col("telefono") && <TableCell><p className="truncate text-sm tabular-nums" title={u.telefono ?? undefined}>{u.telefono || "—"}</p></TableCell>}
            {col("azienda") && <TableCell><p className="truncate text-sm" title={u.azienda_nome ?? undefined}>{u.azienda_nome ?? "—"}</p></TableCell>}
            {col("ruolo") && <TableCell><RuoliInRiga ruoli={u.ruoli ?? []} /></TableCell>}
            {col("accesso") && <TableCell><UltimoAccesso utente={u} /></TableCell>}
            {col("creato") && <TableCell className="text-xs text-muted-foreground" title={dataCompleta(u.creato_il)}>{giorno(u.creato_il)}</TableCell>}
            <TableCell><span className="flex items-center gap-2"><StatoOMotivo utente={u} vista={vista} /><Sessioni numero={u.sessioni_attive} /></span></TableCell>
            <TableCell>
              <div className="flex items-center justify-end">
                {/* Sotto i 1024 lo spazio serve al nome: la stessa voce è nel menu. */}
                {maiEntrati && <span className="hidden lg:inline-flex"><RimandaAccesso utente={u} azioni={azioni} ripiego={ripiego} /></span>}
                <UserRowActions utente={u} azioni={azioni} ripiego={ripiego} />
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function UserResults({ righe, totale, pagina, onPagina, onApri, azioni, vista, ripiego, scelti, onScelti, onChiediInsieme, colonne, ...ordinamento }: {
  righe: AdminUserRow[]; totale: number; pagina: number; colonne: ColonnaUtente[]; onPagina: (pagina: number) => void; onApri: (id: string) => void; onChiediInsieme: (richiesta: RichiestaInsieme) => void;
} & Ordinamento & Azioni & Selezione) {
  const telefono = useIsMobile();
  const pagine = Math.max(1, Math.ceil(totale / PAGE_SIZE));
  const paginazione = pagine > 1 && (
    <div className={cn("flex items-center justify-between text-sm text-muted-foreground", telefono ? "px-2 py-1" : "border-t px-4 py-3")}>
      <span className="text-xs">{(pagina - 1) * PAGE_SIZE + 1}–{Math.min(pagina * PAGE_SIZE, totale)} di {totale.toLocaleString("it-IT")}</span>
      <div className="flex items-center gap-1">
        <Button type="button" variant={telefono ? "outline" : "ghost"} size="icon" className={telefono ? "h-11 w-11" : "h-8 w-8"}
          aria-label="Pagina utenti precedente" disabled={pagina <= 1} onClick={() => onPagina(pagina - 1)}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <span className="px-2 tabular-nums">{pagina} / {pagine}</span>
        <Button type="button" variant={telefono ? "outline" : "ghost"} size="icon" className={telefono ? "h-11 w-11" : "h-8 w-8"}
          aria-label="Pagina utenti successiva" disabled={pagina >= pagine} onClick={() => onPagina(pagina + 1)}>
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
  if (telefono) return <div className="space-y-2"><Schede righe={righe} onApri={onApri} azioni={azioni} vista={vista} ripiego={ripiego} />{paginazione}</div>;
  return (
    <Card>
      <CardContent className="relative p-0">
        <UserBulkBar righe={righe} azioni={azioni} scelti={scelti} onScelti={onScelti} onChiedi={onChiediInsieme} ripiego={ripiego} />
        <Tabella colonne={colonne} scelti={scelti} onScelti={onScelti} righe={righe} onApri={onApri} azioni={azioni} vista={vista} ripiego={ripiego} {...ordinamento} />
        {paginazione}
      </CardContent>
    </Card>
  );
}
