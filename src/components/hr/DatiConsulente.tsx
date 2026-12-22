/**
 * «Compila in fila» i dati che servono al consulente: tutte le persone a cui manca il codice fiscale o la data di
 * assunzione, in una finestra sola. Invio scende alla persona sotto, un solo «Salva» per tutte.
 */
import { useMemo, useState, type KeyboardEvent } from "react";
import { ClipboardList, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAggiornaSchede } from "@/hooks/useAggiornaSchede";
import { oggiRoma } from "@/hooks/useOperai";
import { useAllHrProfili } from "@/hooks/useOrganigramma";
import { usePermissions } from "@/hooks/usePermissions";
import { formatDateShort } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { campiMancanti, cfDiAltraPersona, datiDaSalvare, erroriBozza, leggiElenco, nomePersona, senzaDatiConsulente, type BozzaDati, type CampoDati } from "@/lib/personale/datiConsulente";
import type { HrProfilo } from "@/types/hr";

const COLONNE = "sm:grid sm:grid-cols-[minmax(0,1fr)_13rem_10rem] sm:items-start sm:gap-3";

export function DatiConsulente() {
  const t = useT();
  const { data: profili } = useAllHrProfili();
  const permessi = usePermissions();
  const [aperto, setAperto] = useState(false);
  const n = useMemo(() => senzaDatiConsulente(profili ?? []).length, [profili]);
  const scrive = !permessi.isLoading && !permessi.solaLettura && !!(permessi.isAdmin || permessi.canEditPersone);
  if (!scrive || !profili || (!n && !aperto)) return null;
  return (
    <>
      {n > 0 && <Button type="button" size="sm" className="h-8 gap-1.5 px-2.5 text-xs" onClick={() => setAperto(true)}>
        <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />{t("Compila in fila ({n})", { n })}
      </Button>}
      {aperto && <Finestra profili={profili} onClose={() => setAperto(false)} />}
    </>
  );
}

function Finestra({ profili, onClose }: { profili: HrProfilo[]; onClose: () => void }) {
  const t = useT();
  const conferma = useConfirm();
  const salva = useAggiornaSchede();
  const oggi = oggiRoma();
  const [bozze, setBozze] = useState<Record<string, BozzaDati>>({});
  const [rifiutate, setRifiutate] = useState<Record<string, string>>({});
  const [elenco, setElenco] = useState("");
  const [incollando, setIncollando] = useState(false);
  const [esitoElenco, setEsitoElenco] = useState<{ prese: number; no: string[] } | null>(null);
  const persone = useMemo(() => senzaDatiConsulente(profili), [profili]);

  const scritte = persone.filter((p) => Object.values(bozze[p.id] ?? {}).some((v) => v?.trim()));
  const errori = useMemo(() => Object.fromEntries(persone.map((p) => [p.id, erroriBozza(p, bozze[p.id] ?? {}, profili, bozze, oggi)])), [persone, bozze, profili, oggi]);
  const pronte = scritte.filter((p) => !Object.keys(errori[p.id]).length);

  const scrivi = (id: string, campo: CampoDati, valore: string) => {
    setBozze((b) => ({ ...b, [id]: { ...b[id], [campo]: valore } }));
    setRifiutate(({ [id]: _via, ...altre }) => altre);
  };
  const chiudi = async () => {
    if (salva.isPending) return;
    if (scritte.length && !await conferma({
      title: t("Uscire senza salvare?"), description: t("Quello che hai scritto qui non è ancora salvato."),
      confirmLabel: t("Esci senza salvare"), cancelLabel: t("Continua a modificare"), variant: "destructive",
    })) return;
    onClose();
  };
  /** Invio scende alla persona sotto, sulla stessa colonna: così si compila in fila senza il mouse. */
  const scendi = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const campi = [...(e.currentTarget.closest("ul")?.querySelectorAll<HTMLInputElement>(`input[name="${e.currentTarget.name}"]`) ?? [])];
    campi[campi.indexOf(e.currentTarget) + 1]?.focus();
  };
  const incolla = () => {
    const { bozze: lette, nonRiconosciute } = leggiElenco(elenco, profili);
    setBozze((b) => {
      const n = { ...b };
      // Quello scritto a mano resta: l'elenco riempie solo le caselle vuote.
      for (const [id, v] of Object.entries(lette)) n[id] = { ...v, ...Object.fromEntries(Object.entries(b[id] ?? {}).filter(([, x]) => x?.trim())) };
      return n;
    });
    setEsitoElenco({ prese: Object.keys(lette).length, no: nonRiconosciute });
    setElenco("");
    setIncollando(false);
  };
  const invia = async () => {
    if (!pronte.length || salva.isPending) return;
    try {
      const { salvate, errori: no } = await salva.mutateAsync(pronte.map((p) => ({ profilo: p, dati: datiDaSalvare(p, bozze[p.id]) })));
      setBozze((b) => Object.fromEntries(Object.entries(b).filter(([id]) => !salvate.includes(id))));
      setRifiutate(no);
      if (salvate.length) toast.success(salvate.length === 1 ? t("1 scheda salvata") : t("{n} schede salvate", { n: salvate.length }));
      if (Object.keys(no).length) toast.error(t("{n} schede non salvate: il motivo è accanto al nome.", { n: Object.keys(no).length }));
    } catch { toast.error(t("Non sono riuscito a salvare. Riprova tra qualche secondo.")); }
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v) void chiudi(); }}>
      <DialogContent className="flex max-h-[92dvh] flex-col gap-3 overflow-hidden max-sm:h-[100dvh] max-sm:max-h-none sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("Dati per il consulente")}</DialogTitle>
          <DialogDescription>{t("Codice fiscale e data di assunzione di chi non li ha. Con Invio scendi alla persona sotto.")}</DialogDescription>
        </DialogHeader>

        {persone.length > 1 && <details className="shrink-0 rounded-lg border" open={incollando} onToggle={(e) => setIncollando(e.currentTarget.open)}>
          <summary className="flex min-h-10 cursor-pointer items-center px-3 text-sm font-medium">{t("Hai già un elenco? Incollalo")}</summary>
          <div className="space-y-2 border-t p-3">
            <Textarea rows={4} value={elenco} onChange={(e) => setElenco(e.target.value)} className="font-mono text-xs"
              aria-label={t("Elenco da incollare")} placeholder={t("Una persona per riga: nome, codice fiscale, data di assunzione")} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 flex-1 text-xs text-muted-foreground">{t("Le caselle si riempiono da sole e le controlli prima di salvare.")}</p>
              <Button type="button" size="sm" variant="outline" disabled={!elenco.trim()} onClick={incolla}>{t("Riempi le caselle")}</Button>
            </div>
          </div>
        </details>}
        {esitoElenco && <div role="status" className="shrink-0 space-y-1 rounded-lg border bg-muted/40 px-3 py-2 text-xs">
          <p className="font-medium">{esitoElenco.prese === 1 ? t("1 persona riempita dall'elenco") : t("{n} persone riempite dall'elenco", { n: esitoElenco.prese })}</p>
          {esitoElenco.no.length > 0 && <details>
            <summary className="cursor-pointer text-amber-800">{esitoElenco.no.length === 1 ? t("1 riga senza una persona sicura: scrivila a mano") : t("{n} righe senza una persona sicura: scrivile a mano", { n: esitoElenco.no.length })}</summary>
            <ul className="mt-1 max-h-24 space-y-0.5 overflow-y-auto font-mono">{esitoElenco.no.map((r, i) => <li key={i} className="truncate">{r}</li>)}</ul>
          </details>}
        </div>}

        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          {persone.length === 0 ? <p role="status" className="py-6 text-center text-sm text-muted-foreground">{t("Tutto a posto.")}</p> : <>
            <div aria-hidden="true" className={`hidden border-b px-2 pb-1 text-xs font-medium text-muted-foreground ${COLONNE}`}>
              <span>{t("Persona")}</span><span>{t("Codice Fiscale")}</span><span>{t("Data di assunzione")}</span>
            </div>
            <ul className="divide-y">
              {persone.map((p) => <Riga key={p.id} persona={p} bozza={bozze[p.id] ?? {}} errori={errori[p.id]} rifiuto={rifiutate[p.id]} fermo={salva.isPending} onScrivi={scrivi} onInvio={scendi} />)}
            </ul>
          </>}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
          {scritte.length > pronte.length && <p className="mr-auto text-xs text-destructive">{t("{n} da correggere", { n: scritte.length - pronte.length })}</p>}
          <Button type="button" variant="outline" disabled={salva.isPending} onClick={() => void chiudi()}>{t("Chiudi finestra")}</Button>
          <Button type="button" className="gap-2" disabled={!pronte.length || salva.isPending} onClick={() => void invia()}>
            {salva.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{pronte.length ? t("Salva ({n})", { n: pronte.length }) : t("Salva")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Riga({ persona: p, bozza, errori, rifiuto, fermo, onScrivi, onInvio }: {
  persona: HrProfilo; bozza: BozzaDati; errori: BozzaDati; rifiuto?: string; fermo: boolean;
  onScrivi: (id: string, campo: CampoDati, valore: string) => void; onInvio: (e: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const t = useT();
  const nome = nomePersona(p), mancano = campiMancanti(p);
  // Mentre si scrive, codice e anno sono incompleti: si dice che non tornano solo uscendo dal campo.
  const [attivo, setAttivo] = useState<CampoDati | null>(null);
  const cf = (bozza.codice_fiscale ?? "").replace(/\s+/g, "");
  const erroreCf = errori.codice_fiscale && (attivo !== "codice_fiscale" || cf.length >= 16) ? errori.codice_fiscale : undefined;
  const erroreData = attivo !== "data_assunzione" ? errori.data_assunzione : undefined;
  const dubbio = !errori.codice_fiscale && cf && cfDiAltraPersona(cf, p);
  const campo = (chiave: CampoDati, etichetta: string, gia: string, input: React.ReactNode) => (
    <div className="min-w-0 max-sm:mt-1.5">
      <span className="mb-0.5 block text-[11px] text-muted-foreground sm:hidden" aria-hidden="true">{etichetta}</span>
      {mancano.includes(chiave) ? input : <p className="truncate py-1.5 text-sm text-muted-foreground">{gia}</p>}
    </div>
  );
  return (
    <li className={`px-2 py-2 ${COLONNE}`}>
      <div className="min-w-0 sm:py-1">
        <p className="truncate text-sm font-medium leading-tight">{nome}</p>
        {p.mansione && <p className="truncate text-xs text-muted-foreground">{p.mansione}</p>}
        {rifiuto && <p role="alert" className="text-xs text-destructive">{t(rifiuto)}</p>}
      </div>
      {campo("codice_fiscale", t("Codice Fiscale"), p.codice_fiscale ?? "", <>
        <Input name="codice_fiscale" className="h-9 uppercase" autoComplete="off" maxLength={20} disabled={fermo} value={bozza.codice_fiscale ?? ""}
          aria-label={`${t("Codice Fiscale")} — ${nome}`} aria-invalid={!!erroreCf} onKeyDown={onInvio} onFocus={() => setAttivo("codice_fiscale")} onBlur={() => setAttivo(null)}
          onChange={(e) => onScrivi(p.id, "codice_fiscale", e.target.value)} />
        {erroreCf ? <p role="alert" className="mt-0.5 text-xs text-destructive">{t(erroreCf)}</p>
          : dubbio && <p className="mt-0.5 text-xs text-amber-800">{t("Le prime lettere non sono quelle di questa persona: controlla.")}</p>}
      </>)}
      {campo("data_assunzione", t("Data di assunzione"), p.data_assunzione ? formatDateShort(p.data_assunzione) : "", <>
        <Input name="data_assunzione" type="date" className="h-9" disabled={fermo} value={bozza.data_assunzione ?? ""}
          aria-label={`${t("Data di assunzione")} — ${nome}`} aria-invalid={!!erroreData} onKeyDown={onInvio} onFocus={() => setAttivo("data_assunzione")} onBlur={() => setAttivo(null)}
          onChange={(e) => onScrivi(p.id, "data_assunzione", e.target.value)} />
        {erroreData && <p role="alert" className="mt-0.5 text-xs text-destructive">{t(erroreData)}</p>}
      </>)}
    </li>
  );
}
