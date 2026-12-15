import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Clock3, PhoneOutgoing } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type ModalitaEsito = "log" | "schedule" | "complete";
import { oraRoma, richiamo } from "./regolePopup";
const esiti = [
  ["answered", "Risposto"],
  ["no_answer", "Non risponde"],
  ["busy", "Occupato"],
  ["wrong_number", "Numero errato"],
  ["callback", "Da richiamare"],
];
interface Props {
  modo: ModalitaEsito;
  azienda: string;
  opportunita: string;
  contatto: string;
  nome: string;
  telefono: string;
  azione: string;
  data: string;
  preferenza: string;
  incaricati: Map<string, string>;
  proposto: string;
  chiudi: () => void;
  conferma: (azione: string, data: string) => void;
}

export function EsitoOpportunita(p: Props) {
  const t = useT();
  const client = useQueryClient();
  const [id] = useState(() => crypto.randomUUID());
  const [esito, setEsito] = useState(p.modo === "log" ? "answered" : p.modo);
  const [note, setNote] = useState("");
  const [errore, setErrore] = useState("");
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const [oggi] = useState(() => oraRoma(Date.now())[0]);
  const [, orario, persona] = p.azione.split(" · ");
  const [data, setData] = useState(p.data >= oggi ? p.data : oggi);
  const [ora, setOra] = useState(richiamo(p.azione) ? orario || "" : "");
  const [owner, setOwner] = useState(
    [...p.incaricati].find(([, n]) => n === persona)?.[0] ?? p.proposto,
  );
  const pianifica = esito === "callback" || esito === "schedule";
  const sostituisce = pianifica && !!p.azione && !richiamo(p.azione);
  function posticipa(minuti: number) {
    const [giorno, tempo] = oraRoma(new Date().getTime() + minuti * 60000);
    setData(giorno);
    setOra(tempo);
  }
  async function salva() {
    if (lock.current) return;
    const [giorno, adesso] = oraRoma(Date.now());
    if (
      pianifica &&
      (!data ||
        !ora ||
        data < giorno ||
        (data === giorno && ora <= adesso) ||
        !p.incaricati.has(owner))
    ) {
      setErrore(t("Scegli un incaricato e un orario futuro."));
      return;
    }
    lock.current = true;
    setSaving(true);
    setErrore("");
    try {

      const rpc = supabase.rpc.bind(supabase) as unknown as (
        fn: "esito_opportunita",
        args: Record<string, string | null>,
      ) => Promise<{ data: string | null; error: { message: string } | null }>;
      const result = await rpc("esito_opportunita", {
        p_company: p.azienda,
        p_contact: p.contatto,
        p_opp: p.opportunita,
        p_request: id,
        p_before: p.azione || null,
        p_before_date: p.data || null,
        p_outcome: esito,
        p_notes: note.trim(),
        p_date: pianifica ? data : null,
        p_time: pianifica ? ora : null,
        p_owner: pianifica ? owner : null,
      });
      if (result.error) throw new Error(result.error.message);
      for (const key of [
        "tasks",
        "marketing-contacts",
        "reg-notes",
        "reg-activities",
        "reg-calls",
        "unified_call_logs",
        "marketing-opportunities",
        "callcenter-coda",
        "callcenter-numeri",
        "opp-telefonate",
        "opp-promemoria",
        "sales-os",
      ]) {
        void client.invalidateQueries({ queryKey: [key] });
      }
      p.conferma(
        result.data ?? "",
        pianifica ? data : richiamo(p.azione) ? "" : p.data,
      );
      toast.success(
        t(
          pianifica
            ? "Richiamo pianificato"
            : esito === "complete"
              ? "Richiamo completato"
              : "Chiamata registrata",
        ),
      );
    } catch (e) {
      setErrore(
        t(
          e instanceof Error && e.message.startsWith("Riapri")
            ? "La prossima azione è cambiata. Riapri la scheda prima di riprovare."
            : "Salvataggio non confermato. Verifica il registro prima di riprovare.",
        ),
      );
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !lock.current) p.chiudi();
      }}
    >
      <DialogContent className="sm:max-w-[625px] max-h-[95dvh] overflow-y-auto">
        <DialogTitle className="flex items-center gap-2">
          <PhoneOutgoing className="w-5 h-5" />
          {t(
            p.modo === "log"
              ? "Registra chiamata"
              : p.modo === "complete"
                ? "Completa richiamo"
                : "Pianifica richiamo",
          )}
        </DialogTitle>
        <DialogDescription>
          {p.nome} · {p.telefono}
        </DialogDescription>
        <fieldset disabled={saving} className="space-y-4 min-w-0">
          {p.modo === "log" && (
            <div className="flex gap-2 flex-wrap">
              {esiti.map(([key, label]) => (
                <Button
                  key={key}
                  aria-pressed={esito === key}
                  size="sm"
                  variant={esito === key ? "default" : "outline"}
                  onClick={() => setEsito(key)}
                >
                  {t(label)}
                </Button>
              ))}
            </div>
          )}
          {pianifica && (
            <>
              {p.preferenza && (
                <div className="flex gap-2 text-sm bg-muted p-3 rounded-lg">
                  <Clock3 className="w-4 h-4" />
                  {t("Quando chiamare")} · {p.preferenza}
                </div>
              )}
              <div className="flex gap-2 flex-wrap">
                {[30, 60, 120].map((m) => (
                  <Button
                    key={m}
                    size="sm"
                    variant="outline"
                    onClick={() => posticipa(m)}
                  >
                    +{m} min
                  </Button>
                ))}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const giorno = new Date(oggi + "T12:00Z");
                    giorno.setUTCDate(giorno.getUTCDate() + 1);
                    setData(giorno.toISOString().slice(0, 10));
                    if (!ora) setOra("10:00");
                  }}
                >
                  {t("Domani")}
                </Button>
              </div>
              <div className="grid gap-3 sm:grid-cols-[1fr_0.8fr_1.2fr] text-sm">
                <label>
                  {t("Data richiamo")}
                  <Input
                    type="date"
                    lang="it"
                    min={oggi}
                    value={data}
                    onChange={(e) => setData(e.target.value)}
                  />
                </label>
                <label>
                  {t("Ora")}
                  <Input
                    type="time"
                    value={ora}
                    onChange={(e) => setOra(e.target.value)}
                  />
                </label>
                <label>
                  {t("Chi richiama")}
                  <select
                    className="block h-10 w-full border rounded-md px-2 bg-background"
                    value={owner}
                    onChange={(e) => setOwner(e.target.value)}
                  >
                    <option value="">{t("Seleziona")}</option>
                    {[...p.incaricati].map(([key, n]) => (
                      <option key={key} value={key}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {sostituisce && (
                <p className="text-sm text-amber-800">
                  {t("Il richiamo sostituirà la prossima azione")} · {p.azione}
                </p>
              )}
            </>
          )}
          {!pianifica && richiamo(p.azione) && (
            <p className="text-sm">
              {t("Il richiamo in programma sarà chiuso.")} {p.azione}
            </p>
          )}
          <label className="block text-sm font-medium">
            {t("Appunto")}
            <Textarea
              className="mt-1 min-h-24 font-normal"
              value={note}
              placeholder={t("Cosa avete concordato?")}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <div className="rounded-lg bg-muted/50 p-3 text-xs leading-relaxed text-muted-foreground">
            <p>{t("Se scrivi un appunto, lo ritrovi in Appunti di questa opportunità e nella scheda del contatto.")}</p>
            {pianifica && <p>{t("Il richiamo aggiorna la prossima azione e l’attività assegnata. Orario di Roma. Promemoria in app secondo le preferenze.")}</p>}
          </div>
        </fieldset>
        {errore && (
          <p role="alert" className="text-destructive text-sm">
            {errore}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={p.chiudi}>
            {t("Annulla")}
          </Button>
          <Button disabled={saving} onClick={salva}>
            {t(
              p.modo === "log"
                ? "Salva chiamata"
                : pianifica
                  ? "Salva richiamo"
                  : "Conferma",
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
