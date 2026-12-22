/** Cassa Edile: a chi si versano le ore e, per la persona, i file del mese da dare al consulente. Non invia niente. */
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Download } from "lucide-react";
import { OrderSelectCombobox } from "@/components/warehouse/OrderSelectCombobox";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePermissions } from "@/hooks/usePermissions";
import { useRegistroPersonale } from "@/hooks/useRegistroPersonale";
import { formatDateShort } from "@/lib/formatters";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { preparaExportEdile, ultimeVersioni, type CassaConfigurata, type RigaRegistro, type SnapshotEdile } from "@/lib/personale/registroEdile";
import { HrQueryError } from "./HrQueryError";
import { conDate, oggi, scriviRegistro } from "./registroUi";
import { useBozzaScheda } from "./scheda/bozze";
import { Campo, GrigliaCampi } from "./scheda/CampiScheda";

const CODICI: [string, string][] = [
  ["lavoro_totale_hr", "Ore lavorate"], ["ferie", "Ferie"], ["permesso_retribuito", "Permessi pagati"], ["permesso_non_retribuito_giustificato", "Permessi non pagati"],
  ["malattia", "Malattia"], ["infortunio", "Infortunio"], ["rol", "ROL"],
];
const FORMATI = { pdf: "PDF", xlsx: "Excel", csv: "CSV", json: "Dati originali" } as const;
const nomeMese = (mese: string) => new Intl.DateTimeFormat("it-IT", { month: "long", year: "numeric" }).format(new Date(mese + "-15T12:00:00"));
const nuova = (): CassaConfigurata => ({
  dal: oggi(), al: null, orderId: null, nome: "", codice: "", matricolaAzienda: "", matricolaLavoratore: "", piattaforma: "", versione: "", mappatura: {}, nonApplicabile: false, motivo: "",
});

export function CassaEdileSection({ company, profile }: { company: string; profile: string | null }) {
  const q = useRegistroPersonale(company, profile);
  const p = usePermissions();
  const modifica = !!p.canEditPersone && !p.solaLettura && !p.isLoading;
  const [modulo, setModulo] = useState<{ dati: CassaConfigurata; esistente: RigaRegistro | null } | null>(null);
  const [mese, setMese] = useState(() => oggi().slice(0, 7));
  const [scarica, setScarica] = useState(false);
  if (q.isLoading) return <p role="status" className="text-sm text-muted-foreground">Caricamento…</p>;
  if (q.isError) return <HrQueryError label="Cassa Edile non disponibile" onRetry={q.refetch} />;
  const righe = q.data ?? [];
  const casse = ultimeVersioni(righe.filter((r) => r.tipo === "cassa")) as RigaRegistro<CassaConfigurata>[];
  const file = righe.filter((r) => r.tipo === "export") as RigaRegistro<SnapshotEdile>[];
  const prepara = async () => {
    if (!mese) { toast.error("Scegli il mese."); return; }
    if (await scriviRegistro(q.save, "export", { mese }, crypto.randomUUID())) toast.success("File pronti");
  };
  const apriFile = async (r: RigaRegistro<SnapshotEdile>, formato: keyof typeof FORMATI) => {
    setScarica(true);
    try {
      const { scaricaRegistroEdile } = await import("@/lib/personale/esportazioniEdili");
      await scaricaRegistroEdile(r, formato);
    } catch (e) { toast.error(messaggioErrore(e, "File non scaricato. Riprova.")); }
    finally { setScarica(false); }
  };
  if (modulo) return <ModuloCassa key={modulo.esistente?.id ?? "nuova"} company={company} profile={profile} {...modulo} vedeCommesse={!!p.canViewOrders} save={q.save} onChiudi={() => setModulo(null)} />;
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        {casse.length === 0 && <p className="text-sm text-muted-foreground">Nessuna Cassa Edile inserita.</p>}
        {casse.map((r) => {
          const propria = r.profilo_id === profile;
          return (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
              <div>
                <p className="text-sm font-medium">{r.dati.nonApplicabile ? "Cassa Edile non prevista" : r.dati.nome}</p>
                <p className="text-xs text-muted-foreground">
                  Dal {formatDateShort(r.dati.dal)}{r.dati.al ? ` al ${formatDateShort(r.dati.al)}` : ""}{r.dati.orderId ? " · solo per una commessa" : ""}{profile && !r.profilo_id ? " · uguale per tutta l'azienda" : ""}
                </p>
              </div>
              {(profile !== null || propria) && <Button type="button" size="sm" variant="outline" disabled={!modifica}
                onClick={() => setModulo(propria ? { dati: structuredClone(r.dati), esistente: r } : { dati: { ...structuredClone(r.dati), matricolaLavoratore: "" }, esistente: null })}>
                {propria ? "Cambia" : "Cambia solo per questa persona"}
              </Button>}
            </div>
          );
        })}
        <Button type="button" size="sm" variant="outline" disabled={!modifica} onClick={() => setModulo({ dati: nuova(), esistente: null })}>
          {casse.length ? "Aggiungi un'altra Cassa" : "Inserisci Cassa Edile"}
        </Button>
      </div>
      {profile && (
        <div className="space-y-3 border-t pt-4">
          <div>
            <p className="text-sm font-medium">File per il consulente</p>
            <p className="text-xs text-muted-foreground">Ore, ferie e assenze del mese da scaricare. Non vengono inviate a nessuno.</p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1.5"><Label htmlFor="cassa-mese">Mese</Label><Input id="cassa-mese" type="month" value={mese} onChange={(e) => setMese(e.target.value)} /></div>
            <Button type="button" variant="outline" disabled={!modifica || q.save.isPending} onClick={() => void prepara()}>Prepara i file</Button>
          </div>
          {file.map((r) => {
            const { anomalie } = preparaExportEdile(r.dati);
            return (
              <div key={r.id} className="space-y-2 rounded-lg border p-3">
                <p className="text-sm font-medium">{nomeMese(r.dati.mese)} <span className="text-xs font-normal text-muted-foreground">preparato il {new Date(r.created_at).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" })}</span></p>
                {anomalie.length > 0 && (
                  <details className="text-xs text-amber-800">
                    <summary className="cursor-pointer">{anomalie.length === 1 ? "1 cosa da controllare" : `${anomalie.length} cose da controllare`}</summary>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">{anomalie.map((a) => <li key={a}>{conDate(a)}</li>)}</ul>
                  </details>
                )}
                <div className="flex flex-wrap gap-2">
                  {(Object.keys(FORMATI) as (keyof typeof FORMATI)[]).map((f) => (
                    <Button key={f} type="button" size="sm" variant="outline" disabled={scarica} onClick={() => void apriFile(r, f)}><Download className="mr-1 h-3 w-3" />{FORMATI[f]}</Button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ModuloCassa({ company, profile, dati, esistente, vedeCommesse, save, onChiudi }: {
  company: string; profile: string | null; dati: CassaConfigurata; esistente: RigaRegistro | null; vedeCommesse: boolean;
  save: ReturnType<typeof useRegistroPersonale>["save"]; onChiudi: () => void;
}) {
  const pre = profile ? "cassa" : "cassa-azienda";
  const [c, setC] = useState(dati);
  const richiesta = useRef<string | null>(null);
  useBozzaScheda(true, "Cassa Edile", "contratto");
  const cambia = (patch: Partial<CassaConfigurata>) => { richiesta.current = null; setC((x) => ({ ...x, ...patch })); };
  const testo = (chiave: "nome" | "codice" | "matricolaAzienda" | "matricolaLavoratore" | "piattaforma" | "versione" | "motivo", etichetta: string) => (
    <Campo id={`${pre}-${chiave}`} etichetta={etichetta}><Input value={c[chiave]} onChange={(e) => cambia({ [chiave]: e.target.value })} /></Campo>
  );
  const salva = async () => {
    const manca = !c.dal ? "Indica da quando vale." : c.nonApplicabile ? (c.motivo.trim() ? null : "Scrivi perché la Cassa Edile non è prevista.")
      : !c.nome.trim() || !c.codice.trim() || !c.matricolaAzienda.trim() ? "Servono nome, codice e matricola dell'azienda." : null;
    if (manca) { toast.error(manca); return; }
    richiesta.current ??= crypto.randomUUID();
    if (await scriviRegistro(save, "cassa", c, richiesta.current, esistente)) { toast.success("Cassa Edile salvata"); onChiudi(); }
  };
  return (
    <fieldset aria-label="Cassa Edile" disabled={save.isPending} className="space-y-4 rounded-lg border bg-muted/20 p-3">
      <div className="flex items-center gap-2">
        <Checkbox id={`${pre}-no`} checked={c.nonApplicabile} onCheckedChange={(v) => cambia({ nonApplicabile: v === true })} />
        <Label htmlFor={`${pre}-no`} className="font-normal">{profile ? "Per questa persona la Cassa Edile non è prevista" : "La Cassa Edile non è prevista"}</Label>
      </div>
      <GrigliaCampi>
        {c.nonApplicabile ? testo("motivo", "Perché") : <>
          {testo("nome", "Nome della Cassa")}
          {testo("codice", "Codice della Cassa")}
          {testo("matricolaAzienda", "Matricola dell'azienda")}
          {profile && testo("matricolaLavoratore", "Matricola del lavoratore")}
        </>}
        <Campo id={`${pre}-dal`} etichetta="Vale dal"><Input type="date" value={c.dal} onChange={(e) => cambia({ dal: e.target.value })} /></Campo>
        <Campo id={`${pre}-al`} etichetta="Fino al (facoltativo)"><Input type="date" value={c.al ?? ""} onChange={(e) => cambia({ al: e.target.value || null })} /></Campo>
      </GrigliaCampi>
      <details>
        <summary className="cursor-pointer text-sm">Dati per il consulente (facoltativi)</summary>
        <div className="mt-3 space-y-4">
          <div>
            <p className="mb-1.5 text-sm font-medium">Solo per una commessa</p>
            {vedeCommesse
              ? <OrderSelectCombobox companyId={company} value={c.orderId ?? undefined} filtroIniziale="all" ariaLabel="Commessa della Cassa Edile" onChange={(id) => cambia({ orderId: id || null })} />
              : <p className="text-xs text-muted-foreground">Per sceglierla serve il permesso Commesse.</p>}
            {c.orderId && <Button type="button" size="sm" variant="ghost" onClick={() => cambia({ orderId: null })}>Usa per tutte le commesse</Button>}
          </div>
          {!c.nonApplicabile && <>
            <GrigliaCampi>{testo("piattaforma", "Programma della Cassa")}{testo("versione", "Versione del file")}</GrigliaCampi>
            <div>
              <p className="mb-2 text-sm font-medium">Codici che usa la Cassa</p>
              <GrigliaCampi>
                {CODICI.map(([k, nome]) => (
                  <Campo key={k} id={`${pre}-codice-${k}`} etichetta={nome}><Input value={c.mappatura[k] ?? ""} maxLength={80} onChange={(e) => cambia({ mappatura: { ...c.mappatura, [k]: e.target.value } })} /></Campo>
                ))}
              </GrigliaCampi>
            </div>
          </>}
        </div>
      </details>
      <div className="flex gap-2">
        <Button type="button" size="sm" onClick={() => void salva()}>Salva Cassa Edile</Button>
        <Button type="button" size="sm" variant="outline" onClick={onChiudi}>Annulla</Button>
      </div>
    </fieldset>
  );
}
