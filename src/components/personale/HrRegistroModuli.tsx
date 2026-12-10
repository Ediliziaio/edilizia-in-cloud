import { useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { UniformSelect } from "@/components/ui/uniform-select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { oggiRoma } from "@/hooks/useOperai";
import type { DailyHoursController } from "@/hooks/useDailyHours";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { DAILY_HOURS_TYPES, type DailyHoursLine, type DailyHoursType, type DailyHoursUnassigned } from "@/lib/orders/dailyHours";
import { executeRegistroBatch, newRegistroBatchRow, registroBatchError, registroDays, registroRowFromLine, type RegistroBatchRow, type RegistroBatchResults } from "@/lib/orders/hrRegistroBatch";

const selectClass = "h-10 w-full rounded-md border bg-background px-2 text-sm";
const initialOptions = (orderId?: string) => ({
  employeeId: "", day: oggiRoma(), end: oggiRoma(), orderId: orderId ?? "", ordinary: "8", overtime: "", activity: "",
  hourType: undefined as DailyHoursType | undefined, note: "", weekdays: false,
});

export function HrRegistroTipologieOre() {
  const t = useT();
  return <><option value="">{t("Nessuna tipologia aggiuntiva")}</option>
    {Object.entries(DAILY_HOURS_TYPES).map(([type, label]) => <option value={type} key={type}>{t(label)}</option>)}
  </>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block space-y-1 text-sm"><span>{label}</span>{children}</label>;
}

export function HrRegistroBatchDialog({
  controller, orderId, corrections, onClose,
}: {
  controller: DailyHoursController;
  orderId?: string;
  corrections?: DailyHoursLine[];
  onClose: () => void;
}) {
  const t = useT();
  const correcting = !!corrections?.length;
  const [values, setValues] = useState(initialOptions(orderId));
  const [rows, setRows] = useState(() => corrections?.map(registroRowFromLine) ?? []);
  const [reason, setReason] = useState("");
  const [batchPerson, setBatchPerson] = useState("");
  const [team, setTeam] = useState("");
  const [apply, setApply] = useState<"ore" | "attivita" | "commessa" | "giorno" | "tipo">("attivita");
  const [preview, setPreview] = useState(false);
  const [results, setResults] = useState<RegistroBatchResults>({});
  const [busy, setBusy] = useState(false);
  const pendingRequest = useRef(false);
  const [error, setError] = useState("");
  const people = controller.data?.activePeople ?? [];
  const orders = controller.data?.orders ?? [];
  const personName = (id: string) => controller.data?.people.find(person => person.id === id)?.name ?? "";
  const orderName = (id: string) => orders.find(order => order.id === id)?.name ?? "";
  const attempted = Object.keys(results).length > 0;
  const failures = Object.values(results).filter(outcome => "error" in outcome).length;
  const committed = Object.keys(results).length - failures;
  const update = (id: string, patch: Partial<RegistroBatchRow>) => setRows(current => current.map(row => row.requestId === id ? { ...row, ...patch } : row));
  const selectedTeam = controller.teams?.find(candidate => candidate.id === team);
  const set = <K extends keyof typeof values>(key: K, value: (typeof values)[K]) => setValues(old => ({ ...old, [key]: value }));
  function add(employeeIds: string[], teamId?: string) {
    const days = registroDays(values.day, values.end, oggiRoma(), values.weekdays);
    if (!days.length || !employeeIds.length || !values.orderId) {
      setError(t("Scegli una commessa, le persone e un periodo valido di massimo 31 giorni."));
      return;
    }
    const existing = new Set(rows.map(row => `${row.employeeId}/${row.day}/${row.orderId}`));
    const additions = days.flatMap(day => employeeIds.filter(id => !existing.has(`${id}/${day}/${values.orderId}`))
      .map(employeeId => newRegistroBatchRow({ ...values, day, employeeId, teamId })));
    if (additions.length + rows.length > 320) {
      setError(t("Il gruppo può contenere al massimo 320 righe."));
      return;
    }
    setRows([...rows, ...additions]);
    setError("");
  }
  function applyAll() {
    setRows(old => old.map(row => {
      if (apply === "ore") return { ...row, ordinary: values.ordinary, overtime: values.overtime };
      if (apply === "attivita") return { ...row, activity: values.activity };
      if (apply === "commessa") return { ...row, orderId: values.orderId };
      if (apply === "tipo") return { ...row, hourType: values.hourType };
      return { ...row, day: values.day };
    }));
  }
  async function submit() {
    if (pendingRequest.current) return;
    pendingRequest.current = true;
    setBusy(true);
    try {
      setResults(await executeRegistroBatch(rows, results, reason, controller));
    } finally {
      pendingRequest.current = false;
      setBusy(false);
    }
  }
  const orderOptions = <><option value="">{t("Seleziona cantiere")}</option>{orders.map(order => <option key={order.id} value={order.id}>{order.name}</option>)}</>;
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-5xl">
      <DialogHeader>
        <DialogTitle>{correcting ? t(rows.length === 1 ? "Rettifica ore" : "Rettifica più registrazioni") : t("Inserimento rapido delle ore")}</DialogTitle>
        <DialogDescription>{t("Le ore straordinarie si aggiungono alle ordinarie nel totale lavorato.")}</DialogDescription>
      </DialogHeader>
      {!preview && <fieldset className="space-y-3">
        {!correcting && <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t("Cantiere / commessa")}><UniformSelect className={selectClass} value={values.orderId} disabled={!!orderId} onChange={e => set("orderId", e.target.value)}>{orderOptions}</UniformSelect></Field>
            <Field label={t("Dal")}><Input type="date" value={values.day} max={oggiRoma()} onChange={e => setValues(old => ({ ...old, day: e.target.value, end: e.target.value }))} /></Field>
            <Field label={t("Al")}><Input type="date" value={values.end} min={values.day} max={oggiRoma()} onChange={e => set("end", e.target.value)} /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={values.weekdays} onChange={e => set("weekdays",e.target.checked)} />{t("Solo giorni da lunedì a venerdì")}</label>
          <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_1fr_auto]">
            <Field label={t("Persona da aggiungere")}><UniformSelect className={selectClass} value={batchPerson} onChange={e => setBatchPerson(e.target.value)}>
              <option value="">{t("Seleziona dipendente")}</option>{people.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
            </UniformSelect></Field>
            <Button type="button" variant="outline" disabled={!batchPerson} onClick={() => add([batchPerson])}>{t("Aggiungi persona")}</Button>
            <Field label={t("Squadra")}><UniformSelect className={selectClass} value={team} onChange={e => setTeam(e.target.value)}>
              <option value="">{t("Seleziona squadra")}</option>{controller.teams?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </UniformSelect></Field>
            <Button type="button" variant="outline" disabled={!selectedTeam?.employeeIds.length} onClick={() => add(selectedTeam?.employeeIds ?? [], team)}>{t("Aggiungi squadra")}</Button>
          </div>
          {controller.teamsError && <p role="status" className="text-sm text-muted-foreground">{t("Le squadre non sono disponibili. Puoi scegliere le persone singolarmente.")}</p>}
        </>}
        {rows.length > 1 && <div className="flex flex-wrap items-end gap-2 rounded-lg border p-3">
          <Field label={t("Modifica comune")}><UniformSelect className={selectClass} value={apply} onChange={e => setApply(e.target.value as typeof apply)}>
            <option value="attivita">{t("Attività")}</option><option value="ore">{t("Ore")}</option>
            <option value="commessa">{t("Commessa")}</option><option value="giorno">{t("Data")}</option><option value="tipo">{t("Tipologia")}</option>
          </UniformSelect></Field>
          {apply === "attivita" && <Field label={t("Attività comune")}><Input value={values.activity} maxLength={500} onChange={e => set("activity",e.target.value)} /></Field>}
          {apply === "ore" && <><Field label={t("Ordinarie comuni")}><Input inputMode="decimal" value={values.ordinary} onChange={e => set("ordinary",e.target.value)} /></Field>
            <Field label={t("Straordinarie comuni")}><Input inputMode="decimal" value={values.overtime} onChange={e => set("overtime",e.target.value)} /></Field></>}
          {apply === "commessa" && <Field label={t("Commessa comune")}><UniformSelect className={selectClass} value={values.orderId} onChange={e => set("orderId",e.target.value)}>{orderOptions}</UniformSelect></Field>}
          {apply === "tipo" && <Field label={t("Tipologia comune")}><UniformSelect className={selectClass} value={values.hourType ?? ""} onChange={e => set("hourType",(e.target.value || undefined) as DailyHoursType | undefined)}><HrRegistroTipologieOre /></UniformSelect></Field>}
          {apply === "giorno" && <Field label={t("Data comune")}><Input type="date" max={oggiRoma()} value={values.day} onChange={e => set("day",e.target.value)} /></Field>}
          <Button type="button" variant="outline" onClick={applyAll}>{t("Applica a tutte le righe")}</Button>
        </div>}
        {rows.map((row, index) => <fieldset key={row.requestId} className="space-y-2 rounded-lg border p-3">
          <legend className="px-1 text-sm font-medium">{personName(row.employeeId) || t("Registrazione {n}", { n: index + 1 })}</legend>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_1.5fr_1fr_6rem_6rem]">
            <Field label={t("Data")}><Input type="date" max={oggiRoma()} value={row.day} onChange={e => update(row.requestId, { day: e.target.value })} /></Field>
            <Field label={t("Commessa")}><UniformSelect className={selectClass} value={row.orderId} disabled={!!orderId && !correcting} onChange={e => update(row.requestId, { orderId: e.target.value })}>{orderOptions}</UniformSelect></Field>
            <Field label={t("Dipendente")}><UniformSelect className={selectClass} value={row.employeeId} onChange={e => update(row.requestId, { employeeId: e.target.value, teamId: undefined })}>
              {!people.some(person => person.id === row.employeeId) && <option value={row.employeeId}>{personName(row.employeeId) || t("Seleziona dipendente")}</option>}
              {people.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
            </UniformSelect></Field>
            <Field label={t("Ordinarie")}><Input inputMode="decimal" value={row.ordinary} onChange={e => update(row.requestId, { ordinary: e.target.value })} /></Field>
            <Field label={t("Straordinarie")}><Input inputMode="decimal" value={row.overtime} onChange={e => update(row.requestId, { overtime: e.target.value })} /></Field>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Field label={t("Tipologia ore")}><UniformSelect className={selectClass} value={row.hourType ?? ""} onChange={e => update(row.requestId, { hourType: (e.target.value || undefined) as DailyHoursType | undefined })}><HrRegistroTipologieOre /></UniformSelect></Field>
            <Field label={t("Attività")}><Input value={row.activity} maxLength={500} onChange={e => update(row.requestId, { activity: e.target.value })} /></Field>
            <Field label={t("Note")}><Input value={row.note} maxLength={4000} onChange={e => update(row.requestId, { note: e.target.value })} /></Field>
            {!correcting && <Button type="button" variant="ghost" onClick={() => setRows(old => old.filter(entry => entry.requestId !== row.requestId))}>{t("Rimuovi riga")}</Button>}
          </div>
        </fieldset>)}
        {correcting && <div><Label htmlFor="hr-registro-reason">{t("Motivo della rettifica")}</Label><Textarea id="hr-registro-reason" value={reason} maxLength={2000} onChange={e => setReason(e.target.value)} /></div>}
      </fieldset>}
      {preview && <div className="space-y-2">
        {attempted && <p role="status">{t("{salvate} riuscite, {errori} da verificare", { salvate: committed, errori: failures })}</p>}
        <ol className="divide-y rounded-lg border">
          {rows.map(row => {
            const outcome = results[row.requestId];
            const previous = row.source;
            return <li key={row.requestId} className="space-y-1 p-3 text-sm">
              {previous && <div className="text-muted-foreground">{t("Prima")} {personName(previous.employeeId)} · {previous.day} · {orderName(previous.orderId)} · {previous.hours} h {previous.activity && `· ${previous.activity}`} {previous.hourType && `· ${t(DAILY_HOURS_TYPES[previous.hourType])}`}</div>}
              <div>{previous && `${t("Dopo")} `}{personName(row.employeeId)} · {row.day} · {orderName(row.orderId)} · {row.ordinary || "0"} h + {row.overtime || "0"} h {row.activity && `· ${row.activity}`} {row.hourType && `· ${t(DAILY_HOURS_TYPES[row.hourType])}`}</div>
              {outcome && <div className={"error" in outcome ? "text-destructive" : "text-muted-foreground"}>{"error" in outcome ? outcome.error : outcome.result.da_valorizzare ? t("Salvata, da valorizzare o approvare") : t("Confermata")}</div>}
            </li>;
          })}
        </ol>
      </div>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t("Chiudi")}</Button>
        {preview && !attempted && <Button type="button" variant="outline" disabled={busy} onClick={() => setPreview(false)}>{t("Torna alle righe")}</Button>}
        {!preview && <Button type="button" onClick={() => { const problem = registroBatchError(rows, oggiRoma(), reason); setError(problem ?? ""); if (!problem) setPreview(true); }}>{t("Verifica prima di salvare")}</Button>}
        {preview && (!attempted || failures > 0) && <Button type="button" disabled={busy} onClick={() => void submit()}>
          {busy ? t("Salvataggio…") : attempted ? t("Riprova le righe da verificare") : t("Conferma registrazioni")}
        </Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

export function HrRegistroAssignmentDialog({ controller, group, onClose }: {
  controller: DailyHoursController;
  group: DailyHoursUnassigned;
  onClose: () => void;
}) {
  const t = useT();
  const [ids, setIds] = useState(() => group.memberHours.map(() => ""));
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  async function save() {
    if (pending.current || !group.groupId) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await controller.assign({ reportId: group.reportId, version: group.updatedAt, orderId: group.orderId, groupId: group.groupId, employeeIds: ids, reason });
      onClose();
    } catch (error) {
      setError(error instanceof Error ? error.message : t("Attribuzione non riuscita."));
    } finally {
      setBusy(false);
      pending.current = false;
    }
  }
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto">
      <DialogHeader><DialogTitle>{t("Attribuisci le ore")}</DialogTitle><DialogDescription>{t("{ore} ore registrate nel rapportino originale del {giorno}. Il totale della commessa resta uguale.", { ore: group.hours, giorno: group.day })}</DialogDescription></DialogHeader>
      <fieldset disabled={busy} className="space-y-2">
        {ids.map((id, index) => <Field label={t("Persona {n} · {ore} h", { n: index + 1, ore: group.memberHours[index] })} key={index}>
          <UniformSelect className={selectClass} value={id} onChange={e => setIds(old => old.map((person, i) => i === index ? e.target.value : person))}>
            <option value="">{t("Seleziona dipendente")}</option>
            {controller.data?.activePeople.filter(person => person.id === id || !ids.includes(person.id)).map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
          </UniformSelect>
        </Field>)}
        <Field label={t("Motivo dell’attribuzione")}><Textarea maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} /></Field>
      </fieldset>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <DialogFooter><Button variant="outline" disabled={busy} onClick={onClose}>{t("Chiudi")}</Button>
        <Button disabled={busy || ids.some(id => !id) || !reason.trim()} onClick={() => void save()}>{t("Conferma attribuzione")}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
