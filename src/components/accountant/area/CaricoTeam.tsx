/**
 * «Lavoro e sostituzioni» nella pagina Team: quanto lavoro ha ognuno, chi sostituisce chi, e i tre comandi
 * del titolare e degli amministratori: sostituzione temporanea, passaggio del lavoro, disattivazione.
 * Il server ricontrolla ruolo, colleghi e date (proposta 20291217140000).
 */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { riquadro, Scelta, StatoLettura } from "@/components/accountant/area/comuni";
import { useAccountantFirm } from "@/hooks/accountant/useAccountantPortalData";
import { useAzioneStudio, useCaricoColleghi, useColleghiDisattivati, useSostituzioni, useStudioColleghi, type CaricoCollega } from "@/hooks/accountant/useAreaStudio";
import { codiceUltimoMese, periodoDaCodice } from "@/lib/commercialista/chiusuraPeriodo";
import type { CollegaStudio } from "@/lib/commercialista/clientiStudio";
import { dataBreve, giornoIso } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

const RUOLI: Record<string, string> = { owner: "Titolare", admin: "Amministratore", collaborator: "Collaboratore", viewer: "Lettore" };
type Pannello = { chi: string; tipo: "sostituzione" | "passa" | "disattiva" } | null;
const conta = (n: number, uno: string, tanti: string) => `${n} ${n === 1 ? uno : tanti}`;
const esitoPassaggio = (e: unknown) => {
  const x = (e ?? {}) as { clienti?: number; attivita?: number; controlli?: number };
  return `${conta(x.clienti ?? 0, "cliente", "clienti")}, ${conta(x.attivita ?? 0, "attività", "attività")}, ${conta(x.controlli ?? 0, "controllo", "controlli")}`;
};

/** Chi può essere disattivato da chi: mai sé stessi né il titolare; un amministratore solo dal titolare. */
export function puoDisattivare(io: CollegaStudio | undefined, c: CollegaStudio) {
  if (!io || c.sono_io || c.ruolo === "owner") return false;
  return io.ruolo === "owner" || (io.ruolo === "admin" && c.ruolo !== "admin");
}

function FormSostituzione({ c, colleghi, chiudi }: { c: CollegaStudio; colleghi: CollegaStudio[]; chiudi: () => void }) {
  const crea = useAzioneStudio("studio_crea_sostituzione");
  const oggi = giornoIso(new Date());
  const [sostituto, setSostituto] = useState(""), [dal, setDal] = useState(oggi), [al, setAl] = useState(""), [motivo, setMotivo] = useState("");
  const candidati = colleghi.filter((x) => x.user_id !== c.user_id && x.ruolo !== "viewer");
  const valido = !!sostituto && !!dal && !!al && al >= dal && al >= oggi;
  return (
    <form className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_9.5rem_9.5rem_minmax(0,1fr)_auto] sm:items-end"
      onSubmit={(e) => { e.preventDefault(); crea.mutate({ p_assente: c.user_id, p_sostituto: sostituto, p_dal: dal, p_al: al, p_motivo: motivo }, { onSuccess: () => { toast.success("Sostituzione salvata"); chiudi(); } }); }}>
      <label className="grid gap-1 text-xs">Chi lo sostituisce
        <Scelta aria-label={`Chi sostituisce ${c.nome}`} value={sostituto} onChange={(e) => setSostituto(e.target.value)}><option value="">Scegli…</option>{candidati.map((x) => <option key={x.user_id} value={x.user_id}>{x.nome}</option>)}</Scelta>
      </label>
      <label className="grid gap-1 text-xs">Dal<Input aria-label={`Sostituzione di ${c.nome} dal`} type="date" value={dal} onChange={(e) => setDal(e.target.value)} className="h-9" /></label>
      <label className="grid gap-1 text-xs">Al<Input aria-label={`Sostituzione di ${c.nome} al`} type="date" value={al} min={dal || oggi} onChange={(e) => setAl(e.target.value)} className="h-9" /></label>
      <label className="grid gap-1 text-xs">Motivo<Input aria-label={`Motivo della sostituzione di ${c.nome}`} value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} placeholder="Ferie, malattia…" className="h-9" /></label>
      <Button size="sm" className="h-9" disabled={!valido || crea.isPending}>Salva</Button>
      <p className="text-xs text-muted-foreground sm:col-span-5">Nei giorni scelti, chi sostituisce trova i clienti di {c.nome} fra i suoi e può verificarne i controlli. Non si sposta niente: alla fine torna tutto com’era.</p>
    </form>
  );
}

function FormPassa({ c, colleghi, carico, disattiva, chiudi }: { c: CollegaStudio; colleghi: CollegaStudio[]; carico: CaricoCollega | undefined; disattiva: boolean; chiudi: () => void }) {
  const qc = useQueryClient();
  const { data: firm } = useAccountantFirm();
  const passa = useAzioneStudio(disattiva ? "studio_disattiva_collega" : "studio_passa_lavoro");
  const [a, setA] = useState(""), [cosa, setCosa] = useState({ clienti: true, attivita: true, controlli: true });
  const candidati = colleghi.filter((x) => x.user_id !== c.user_id && x.ruolo !== "viewer");
  const qualcosa = !!a && (disattiva || cosa.clienti || cosa.attivita || cosa.controlli), verso = a === "nessuno" ? null : a;
  const nomeA = candidati.find((x) => x.user_id === a)?.nome;
  const manda = () => passa.mutate(
    disattiva ? { p_utente: c.user_id, p_a: verso } : { p_da: c.user_id, p_a: verso, p_clienti: cosa.clienti, p_attivita: cosa.attivita, p_controlli: cosa.controlli },
    { onSuccess: (esito) => {
      toast.success(disattiva ? `${c.nome} è disattivato. Passati: ${esitoPassaggio(esito)}.` : `Passati a ${nomeA ?? "nessuno"}: ${esitoPassaggio(esito)}.`);
      if (disattiva) void qc.invalidateQueries({ queryKey: ["accountant", "team", firm?.id] });
      chiudi();
    } });
  const voci = [
    { k: "clienti" as const, label: `Clienti che segue${carico ? ` (${carico.clienti})` : ""}` },
    { k: "attivita" as const, label: `Attività aperte${carico ? ` (${carico.attivita_aperte})` : ""}` },
    { k: "controlli" as const, label: `Controlli della revisione non conclusi${carico ? ` (${carico.controlli_aperti} del mese scorso)` : ""}` },
  ];
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid min-w-0 flex-[1_1_14rem] gap-1 text-xs">{disattiva ? "A chi passa il suo lavoro" : "A chi"}
          <Scelta aria-label={`A chi passa il lavoro di ${c.nome}`} value={a} onChange={(e) => setA(e.target.value)}><option value="">Scegli…</option><option value="nessuno">Nessuno: restano senza responsabile</option>{candidati.map((x) => <option key={x.user_id} value={x.user_id}>{x.nome}</option>)}</Scelta>
        </label>
        <Button size="sm" variant={disattiva ? "destructive" : "default"} className="h-9" disabled={!qualcosa || passa.isPending} onClick={manda}>
          {disattiva ? `Disattiva ${c.nome}` : "Passa il lavoro"}
        </Button>
      </div>
      {disattiva ? (
        <p className="text-xs text-muted-foreground">{c.nome} non potrà più entrare nello studio né leggere i clienti. Clienti, attività aperte e controlli non conclusi passano a {nomeA ?? "nessuno"}; le sue sostituzioni si chiudono. Le note restano dello studio. Si può riattivare da «Colleghi disattivati», in fondo a questa sezione; il lavoro passato non torna da solo.</p>
      ) : (
        <fieldset className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <legend className="sr-only">Cosa passare</legend>
          {voci.map((v) => <label key={v.k} className="flex items-center gap-1.5"><input type="checkbox" className="size-4 accent-blue-600" checked={cosa[v.k]} onChange={(e) => setCosa((x) => ({ ...x, [v.k]: e.target.checked }))} />{v.label}</label>)}
        </fieldset>
      )}
    </div>
  );
}

/** Chi è stato disattivato, con «Riattiva»: torna col ruolo che aveva, senza un invito nuovo. Il lavoro si ripassa a mano. */
function ColleghiDisattivati({ io }: { io: CollegaStudio | undefined }) {
  const elenco = useColleghiDisattivati(true), riattiva = useAzioneStudio("studio_riattiva_collega");
  const righe = elenco.data ?? [];
  if (elenco.assente || (elenco.isSuccess && righe.length === 0)) return null;
  return (
    <div className="border-t p-3 sm:px-4">
      <h3 className="text-sm font-semibold">Colleghi disattivati</h3>
      {elenco.isError ? <p role="alert" className="mt-1 text-sm text-amber-800 dark:text-amber-300">Elenco non letto. <button type="button" className="font-medium underline" onClick={() => void elenco.refetch()}>Riprova</button></p> : (
        <ul className="mt-1 space-y-1 text-sm">
          {righe.map((c) => {
            const puo = io?.ruolo === "owner" || (io?.ruolo === "admin" && c.ruolo !== "admin" && c.ruolo !== "owner");
            return (
              <li key={c.user_id} className="flex flex-wrap items-baseline gap-x-2">
                <b className="font-medium">{c.nome}</b>
                <span className="text-xs text-muted-foreground">{RUOLI[c.ruolo] ?? c.ruolo}{!puo ? " · lo riattiva il titolare" : ""}</span>
                {puo && <Button size="sm" variant="ghost" className="h-7 px-2 print:hidden" aria-label={`Riattiva ${c.nome}`} disabled={riattiva.isPending}
                  onClick={() => riattiva.mutate({ p_utente: c.user_id }, { onSuccess: () => toast.success(`${c.nome} è di nuovo attivo nello studio. Il lavoro gli si ripassa da «Passa il lavoro».`) })}>Riattiva</Button>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function CaricoTeam() {
  const colleghi = useStudioColleghi(), sostituzioni = useSostituzioni(), annulla = useAzioneStudio("studio_annulla_sostituzione");
  const mese = periodoDaCodice(codiceUltimoMese())!;
  const carico = useCaricoColleghi(mese.dal, mese.al);
  const [pannello, setPannello] = useState<Pannello>(null);
  const nomi = new Map(colleghi.colleghi.map((c) => [c.user_id, c.nome]));
  const perId = new Map((carico.data ?? []).map((c) => [c.user_id, c]));
  const oggi = giornoIso(new Date());
  const io = colleghi.io, comanda = colleghi.puoAssegnare && !sostituzioni.assente;
  const numero = (n: number | undefined) => (carico.isSuccess ? n ?? 0 : "—");
  const apri = (chi: string, tipo: NonNullable<Pannello>["tipo"]) => setPannello((p) => (p?.chi === chi && p.tipo === tipo ? null : { chi, tipo }));

  return (
    <section aria-labelledby="carico-team" className={cn(riquadro, "overflow-hidden")}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b p-3 sm:px-4">
        <h2 id="carico-team" className="text-base font-semibold">Lavoro e sostituzioni</h2>
        <p className="text-xs text-muted-foreground">Controlli aperti di {mese.label.toLowerCase()}</p>
      </div>
      <StatoLettura q={colleghi}>
        {sostituzioni.assente && <p className="border-b p-3 text-sm text-muted-foreground sm:px-4">Sostituzioni e passaggi di lavoro non sono ancora attivi su questo server.</p>}
        {carico.isError && !carico.assente && <p role="alert" className="border-b p-3 text-sm text-amber-800 dark:text-amber-300 sm:px-4">Il carico di lavoro non è stato letto. <button type="button" className="font-medium underline" onClick={() => void carico.refetch()}>Riprova</button></p>}
        <ul className="divide-y">
          {colleghi.colleghi.map((c) => {
            const k = perId.get(c.user_id), aperto = pannello?.chi === c.user_id ? pannello.tipo : null;
            return (
              <li key={c.user_id} className="p-3 sm:px-4">
                <div className="grid gap-x-4 gap-y-1 md:grid-cols-[minmax(0,1fr)_16rem_20rem] md:items-center">
                  <div className="min-w-0">
                    <p className="font-medium">{c.nome}{c.sono_io && <span className="font-normal text-muted-foreground"> (tu)</span>}</p>
                    <p className="text-xs text-muted-foreground">{RUOLI[c.ruolo] ?? c.ruolo}
                      {c.sostituito_da && <span className="text-amber-800 dark:text-amber-300"> · assente fino al {dataBreve(c.assente_al!)}, lo sostituisce {nomi.get(c.sostituito_da) ?? "un collega"}</span>}
                      {!!c.sostituisce?.length && <> · sostituisce {c.sostituisce.map((x) => nomi.get(x) ?? "un collega").join(", ")}</>}
                    </p>
                  </div>
                  {c.ruolo === "viewer" || carico.assente ? <span className="hidden md:block" /> : (
                    <dl className="grid max-w-[16rem] grid-cols-[4rem_minmax(0,1fr)_4rem] gap-x-3 text-sm tabular-nums">
                      <div><dt className="text-xs text-muted-foreground">Clienti</dt><dd>{numero(k?.clienti)}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Attività</dt><dd>{numero(k?.attivita_aperte)}{!!k?.attivita_in_ritardo && <span className="text-red-700 dark:text-red-300"> · {k.attivita_in_ritardo} in ritardo</span>}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Controlli</dt><dd>{numero(k?.controlli_aperti)}</dd></div>
                    </dl>
                  )}
                  {comanda && c.ruolo !== "viewer" && (
                    <div className="flex flex-wrap gap-1 print:hidden md:justify-end">
                      {!c.sono_io && <Button size="sm" variant={aperto === "sostituzione" ? "secondary" : "ghost"} aria-expanded={aperto === "sostituzione"} onClick={() => apri(c.user_id, "sostituzione")}>Sostituzione</Button>}
                      <Button size="sm" variant={aperto === "passa" ? "secondary" : "ghost"} aria-expanded={aperto === "passa"} onClick={() => apri(c.user_id, "passa")}>Passa il lavoro</Button>
                      {puoDisattivare(io, c) && <Button size="sm" variant={aperto === "disattiva" ? "secondary" : "ghost"} className="text-red-700 dark:text-red-300" aria-expanded={aperto === "disattiva"} onClick={() => apri(c.user_id, "disattiva")}>Disattiva</Button>}
                    </div>
                  )}
                  {comanda && c.ruolo === "viewer" && puoDisattivare(io, c) && (
                    <div className="flex print:hidden md:justify-end"><Button size="sm" variant={aperto === "disattiva" ? "secondary" : "ghost"} className="text-red-700 dark:text-red-300" aria-expanded={aperto === "disattiva"} onClick={() => apri(c.user_id, "disattiva")}>Disattiva</Button></div>
                  )}
                </div>
                {aperto && (
                  <div className="mt-2 rounded-lg border bg-muted/30 p-3">
                    {aperto === "sostituzione" ? <FormSostituzione c={c} colleghi={colleghi.colleghi} chiudi={() => setPannello(null)} />
                      : <FormPassa key={aperto} c={c} colleghi={colleghi.colleghi} carico={k} disattiva={aperto === "disattiva"} chiudi={() => setPannello(null)} />}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {!sostituzioni.assente && (sostituzioni.data ?? []).length > 0 && (
          <div className="border-t p-3 sm:px-4">
            <h3 className="text-sm font-semibold">Sostituzioni</h3>
            <ul className="mt-1 space-y-1 text-sm">
              {(sostituzioni.data ?? []).map((s) => {
                const finita = s.al < oggi, inCorso = s.dal <= oggi && !finita;
                return (
                  <li key={s.id} className={cn("flex flex-wrap items-baseline gap-x-2", finita && "text-muted-foreground")}>
                    <span><b className="font-medium">{nomi.get(s.sostituto) ?? "Ex collega"}</b> sostituisce <b className="font-medium">{nomi.get(s.assente) ?? "ex collega"}</b></span>
                    <span className="tabular-nums">dal {dataBreve(s.dal)} al {dataBreve(s.al)}</span>
                    <span className="text-xs text-muted-foreground">{finita ? "finita" : inCorso ? "in corso" : "programmata"}{s.motivo ? ` · ${s.motivo}` : ""}{s.creata_da ? ` · decisa da ${s.creata_da}` : ""}</span>
                    {comanda && !finita && <Button size="sm" variant="ghost" className="h-7 px-2 print:hidden" aria-label={`Annulla la sostituzione di ${nomi.get(s.assente) ?? "ex collega"}`} disabled={annulla.isPending} onClick={() => annulla.mutate({ p_id: s.id }, { onSuccess: () => toast.success("Sostituzione annullata") })}>Annulla</Button>}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {comanda && <ColleghiDisattivati io={io} />}
      </StatoLettura>
    </section>
  );
}
