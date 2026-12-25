/** I riquadri di una persona che lavora in cantiere: li usano la scheda operaio e la pagina del Personale. */
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, Crown, FileText, HardHat, Truck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { messaggioErroreOperai, useSpostaOperaio, useSquadre, type SchedaOperaio } from "@/hooks/useOperai";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatDateIt } from "@/lib/formatters";
import { percorsoSquadra, SQUADRE_OPERAI } from "@/lib/manodopera/collegamentiSquadre";
import { cn } from "@/lib/utils";
import type { HrDocumentoStato } from "@/types/hrDocumenti";

const CATEGORIE_DOCUMENTO: Record<string, string> = {
  contratto: "Contratto",
  visita_medica: "Visita medica",
  corso_sicurezza: "Corso sicurezza",
  idoneita: "Idoneità",
  patente: "Patente",
  durc: "DURC",
  documento_identita: "Documento d'identità",
  permesso_soggiorno: "Permesso di soggiorno",
  unilav: "UNILAV",
  altro: "Documento",
};

/** La squadra della persona, coi compagni, e il cambio di squadra. */
export function SquadraOperaio({ s, modificabile }: { s: SchedaOperaio; modificabile: boolean }) {
  const t = useT();
  const p = s.scheda;
  const [sceltaSquadra, setSceltaSquadra] = useState<string | null>(null);
  const squadre = useSquadre(sceltaSquadra !== null);
  const sposta = useSpostaOperaio();
  if (!s.squadra && !p.lavora_in_cantiere) return null;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
      {s.squadra ? (
        <Link
          to={percorsoSquadra(SQUADRE_OPERAI, s.squadra.id)}
          className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border bg-white px-4 py-2.5 text-sm shadow-sm hover:border-orange-200"
          style={{ borderLeftWidth: 4, borderLeftColor: s.squadra.colore ?? "#94A3B8" }}
        >
          <span className="font-semibold text-slate-900">{s.squadra.nome}</span>
          {s.squadra.responsabile && (
            <span className="text-slate-600">
              <Crown className="mr-1 inline h-3.5 w-3.5 text-orange-600" aria-hidden="true" />
              {s.squadra.responsabile.id === p.id ? t("È il responsabile") : `${s.squadra.responsabile.nome} ${s.squadra.responsabile.cognome}`}
            </span>
          )}
          {s.squadra.compagni.length > 0 && (
            <span className="text-muted-foreground">
              {t("con")} {s.squadra.compagni.map((c) => `${c.nome} ${c.cognome}`).join(", ")}
            </span>
          )}
        </Link>
      ) : p.lavora_in_cantiere && (
        <p className="text-sm text-muted-foreground">
          {t("Non è in nessuna squadra.")} <Link to="/azienda/manodopera?tab=operai&vista=squadre" className="font-medium text-orange-700 hover:underline">{t("Vai alle squadre")}</Link>
        </p>
      )}

      {modificabile && <Button size="sm" variant="outline" onClick={() => setSceltaSquadra(s.squadra?.id ?? "nessuna")}>{s.squadra ? t("Cambia squadra") : t("Scegli squadra")}</Button>}
      </div>
      <Dialog open={sceltaSquadra !== null} onOpenChange={open => {if (!open && !sposta.isPending) setSceltaSquadra(null);}}>
        <DialogContent className="sm:max-w-md"><DialogHeader><DialogTitle>{t("Squadra di {nome}", { nome: String(p.nome ?? "") })}</DialogTitle>
          <DialogDescription>{t("La scelta aggiorna anche i cantieri assegnati tramite la squadra.")}</DialogDescription></DialogHeader>
          {squadre.isError ? <Button variant="outline" onClick={() => squadre.refetch()}>{t("Riprova a caricare le squadre")}</Button> :
            <Select value={sceltaSquadra ?? ""} onValueChange={setSceltaSquadra} disabled={!squadre.isSuccess || sposta.isPending}>
              <SelectTrigger aria-label={t("Squadra")}><SelectValue placeholder={t("Scegli la squadra")} /></SelectTrigger>
              <SelectContent><SelectItem value="nessuna">{t("Nessuna squadra")}</SelectItem>{squadre.data?.map(team => <SelectItem key={team.id} value={team.id}>{team.nome}</SelectItem>)}</SelectContent>
            </Select>}
          <DialogFooter><Button variant="outline" disabled={sposta.isPending} onClick={() => setSceltaSquadra(null)}>{t("Annulla")}</Button>
            <Button disabled={!sceltaSquadra || sceltaSquadra === (s.squadra?.id ?? "nessuna") || !squadre.isSuccess || sposta.isPending}
              onClick={() => sposta.mutate({profiloId: p.id, squadraId: sceltaSquadra === "nessuna" ? null : sceltaSquadra}, {
                onSuccess: () => {setSceltaSquadra(null); toast.success(t("Squadra aggiornata"));},
                onError: e => toast.error(messaggioErroreOperai(e, t("Impossibile aggiornare la squadra."))),
              })}>{t("Salva squadra")}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function Riquadro({ titolo, icona: Icona, children, destra }: {
  titolo: string;
  icona: typeof CalendarDays;
  children: ReactNode;
  destra?: ReactNode;
}) {
  return (
    <section className="rounded-xl border bg-white p-3 shadow-sm" aria-label={titolo}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Icona className="h-4 w-4 text-orange-600" aria-hidden="true" />{titolo}
        </h2>
        {destra}
      </div>
      {children}
    </section>
  );
}

export function Cantieri({ cantieri, linkCommesse, children }: { children: ReactNode; cantieri: SchedaOperaio["cantieri"]; linkCommesse: boolean }) {
  const t = useT();
  return (
    <Riquadro titolo={t("Cantieri")} icona={HardHat}>
      {cantieri.length > 0 && (
        <ul className="divide-y">
          {[...cantieri].sort((a, b) => Number(b.in_corso) - Number(a.in_corso)).map((c, i) => {
            const testo = [c.codice, c.cliente].filter(Boolean).join(" · ") || t("Commessa");
            return (
              <li key={`${c.order_id}-${i}`} className={cn("flex items-start justify-between gap-3 py-2", !c.in_corso && "opacity-60")}>
                <div className="min-w-0">
                  {linkCommesse ? (
                    <Link to={`/azienda/ordini/${c.order_id}`} className="block truncate text-sm font-medium text-slate-900 hover:text-orange-700 hover:underline">{testo}</Link>
                  ) : (
                    <span className="block truncate text-sm font-medium text-slate-900">{testo}</span>
                  )}
                  {(c.indirizzo || c.con_la_squadra) && (
                    <span className="block truncate text-xs text-muted-foreground">
                      {[c.con_la_squadra ? "con la squadra" : null, c.indirizzo].filter(Boolean).join(" · ")}
                    </span>
                  )}
                </div>
                <div className="shrink-0 text-right text-xs text-slate-500">
                  {c.capocantiere && (
                    <span className="mb-0.5 inline-flex items-center gap-1 font-medium text-orange-700"><Crown className="h-3 w-3" aria-hidden="true" />{t("Capocantiere")}</span>
                  )}
                  <span className="block tabular-nums">
                    {c.dal ? t("dal {data}", { data: formatDateIt(c.dal) }) : c.in_corso ? t("In corso") : ""}{c.al ? t(" al {valore}", { valore: formatDateIt(c.al) }) : ""}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {children}
    </Riquadro>
  );
}

export type DocumentoInElenco = Omit<SchedaOperaio["documenti"][number], "stato" | "data_rilascio"> & { stato: Exclude<HrDocumentoStato, "sostituito">; conFile?: boolean };
const PRIORITA: Record<DocumentoInElenco["stato"], number> = { scaduto: 0, in_scadenza: 1, da_verificare: 2, valido: 3, senza_scadenza: 4 };
const TONO_DOC: Record<DocumentoInElenco["stato"], { testo: string; classe: string }> = {
  da_verificare: { testo: "Da verificare", classe: "text-orange-700 font-medium" },
  scaduto: { testo: "Scaduto", classe: "text-red-600 font-medium" },
  in_scadenza: { testo: "In scadenza", classe: "text-orange-700 font-medium" },
  valido: { testo: "Valido", classe: "text-emerald-700" },
  senza_scadenza: { testo: "Senza scadenza", classe: "text-muted-foreground" },
};

export function Documenti({ documenti, destra, vuoto, onApriFile }: { onApriFile?: (id: string) => void; documenti: DocumentoInElenco[]; destra?: ReactNode; vuoto?: string }) {
  const t = useT();
  const [tutti, setTutti] = useState(false);
  const inOrdine = [...documenti].sort((a, b) => PRIORITA[a.stato] - PRIORITA[b.stato] || (a.data_scadenza ?? "").localeCompare(b.data_scadenza ?? ""));
  const visti = tutti ? inOrdine : inOrdine.slice(0, 8);
  return (
    <Riquadro
      titolo={t("Documenti e scadenze")}
      icona={FileText}
      destra={destra}
    >
      {documenti.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {vuoto ?? t("Nessun documento. Visita medica, corsi di sicurezza e patenti si caricano nel Personale, e l'avviso arriva prima che scadano.")}
        </p>
      ) : (
        <ul className="divide-y">
          {visti.map((d) => {
            const categoria = CATEGORIE_DOCUMENTO[d.categoria] ? t(CATEGORIE_DOCUMENTO[d.categoria]) : null;
            const nome = d.titolo || categoria || t("Documento");
            // Il tipo si ripete sotto solo se il titolo dice altro.
            const sotto = [categoria !== nome ? categoria : null, d.ente].filter(Boolean).join(" · ");
            return (
            <li key={d.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <div className="min-w-0">
                {d.conFile && onApriFile
                  ? <button type="button" title={t("Apri il documento")} className="block max-w-full truncate text-left font-medium text-slate-900 underline-offset-2 hover:text-orange-700 hover:underline" onClick={() => onApriFile(d.id)}>{nome}</button>
                  : <span className="block truncate font-medium text-slate-900">{nome}</span>}
                {sotto && <span className="block truncate text-xs text-muted-foreground">{sotto}</span>}
              </div>
              <div className="shrink-0 text-right text-xs">
                <span className={cn("block", TONO_DOC[d.stato].classe)}>{t(TONO_DOC[d.stato].testo)}</span>
                {d.data_scadenza && <span className="block tabular-nums text-slate-500">{formatDateIt(d.data_scadenza)}</span>}
              </div>
            </li>
            );
          })}
        </ul>
      )}
      {visti.length < inOrdine.length && (
        <button type="button" className="mt-1 text-xs font-medium text-orange-700 hover:underline" onClick={() => setTutti(true)}>
          {t("Mostra tutti ({n})", { n: String(inOrdine.length) })}
        </button>
      )}
    </Riquadro>
  );
}

export function Mezzi({ mezzi, linkMezzi }: { mezzi: SchedaOperaio["mezzi"]; linkMezzi: boolean }) {
  const t = useT();
  return (
    <Riquadro titolo={t("Mezzi e attrezzi in carico")} icona={Truck}>
      {mezzi.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("Niente in carico.")}</p>
      ) : (
        <ul className="divide-y">
          {mezzi.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="min-w-0">
                {linkMezzi ? (
                  <Link to={`/azienda/mezzi/${m.id}`} className="block truncate font-medium text-slate-900 hover:text-orange-700 hover:underline">{m.nome}</Link>
                ) : (
                  <span className="block truncate font-medium text-slate-900">{m.nome}</span>
                )}
                {m.su_mezzo && <span className="block truncate text-xs text-muted-foreground">{t("a bordo di {su_mezzo}", { su_mezzo: String(m.su_mezzo ?? "") })}</span>}
              </span>
              {(m.targa || m.codice) && <span className="shrink-0 font-mono text-xs text-slate-500">{m.targa ?? m.codice}</span>}
            </li>
          ))}
        </ul>
      )}
    </Riquadro>
  );
}
