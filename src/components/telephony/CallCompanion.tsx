import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";
import { useSoftphoneOptional } from "./SoftphoneProvider";

type Suggestion = { summary: string; missing: string; next: string };
export function CallCompanion() {
  const phone = useSoftphoneOptional();
  const t = useT();
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4 text-sm">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <Sparkles className="size-5 text-primary" />
        {t("Silvio")} · {t("Assistente in chiamata")}
      </h2>
      {phone?.session ? (
        <Review
          key={phone.session.id}
          call={phone.session.id}
          contact={phone.session.contactId}
        />
      ) : (
        <p className="text-muted-foreground">
          {t(
            "Apri questa scheda durante una telefonata dal browser per prendere appunti e chiedere suggerimenti.",
          )}
        </p>
      )}
    </section>
  );
}

function Review({ call, contact }: { call: string; contact?: string }) {
  const t = useT(),
    company = useEffectiveCompanyId(),
    perm = usePermissions();
  const phone = useSoftphoneOptional();
  const [consent, setConsent] = useState(false);
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [recording, setRecording] = useState(false);
  const [uploads, setUploads] = useState(0);
  const [saved, setSaved] = useState(false);
  const [task, setTask] = useState(false);
  const alive = useRef(true);
  const stop = useRef<null | (() => void)>(null);
  const queue = useRef(Promise.resolve());
  const busy = useRef(0);
  const live = phone?.status === "active" && !phone.held;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      stop.current?.();
    };
  }, []);
  useEffect(() => {
    if (!live) stop.current?.();
  }, [live]);
  const details = useQuery({
    queryKey: ["phone-contact", company, contact],
    enabled: !!contact && !!company && perm.canViewMarketingContacts,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("marketing_contacts")
        .select("id,first_name,last_name")
        .eq("company_id", company!)
        .eq("id", contact!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  function enqueue(blob: Blob) {
    if (!alive.current || blob.size < 1000) return;
    busy.current++;
    setUploads(busy.current);
    queue.current = queue.current
      .then(async () => {
        if (!alive.current) return;
        const body = new FormData();
        body.append(
          "audio",
          blob,
          blob.type.includes("mp4") ? "voce.mp4" : "voce.webm",
        );
        const { data, error } = await supabase.functions.invoke<{
          text: string;
        }>("silvio-transcribe-audio", { body });
        if (error) throw error;
        if (alive.current && data?.text)
          setText((prev) => (prev + "\n" + data.text).trim().slice(0, 20000));
      })
      .catch(() => {
        if (alive.current) {
          stop.current?.();
          toast.error(t("Trascrizione non disponibile"));
        }
      })
      .finally(() => {
        busy.current--;
        if (alive.current) setUploads(busy.current);
      });
  }
  async function start() {
    if (!live || !consent || !phone || stop.current) return;
    let context: AudioContext | undefined;
    try {
      const streams = phone.audioStreams();
      if (
        streams.length !== 2 ||
        streams.some(
          (s) =>
            !s.getAudioTracks().some((track) => track.readyState === "live"),
        )
      )
        throw new Error();
      const ctx = new AudioContext();
      context = ctx;
      const dest = ctx.createMediaStreamDestination();
      for (const s of streams) ctx.createMediaStreamSource(s).connect(dest);
      let stopped = false;
      let timer: number;
      let recorder: MediaRecorder | undefined;
      const finish = () => {
        if (stopped) return;
        stopped = true;
        clearTimeout(timer);
        if (recorder?.state === "recording") recorder.stop();
        void ctx.close();
        stop.current = null;
        if (alive.current) {
          setRecording(false);
          setConsent(false);
        }
      };
      stop.current = finish;
      await ctx.resume();
      function chunk() {
        if (stopped) return;
        if (busy.current >= 3) {
          finish();
          toast.error(t("Trascrizione non disponibile"));
          return;
        }
        try {
          const r = new MediaRecorder(dest.stream);
          recorder = r;
          r.ondataavailable = (event) => enqueue(event.data);
          r.onerror = finish;
          r.start();
          timer = window.setTimeout(() => {
            if (!stopped) {
              r.stop();
              chunk();
            }
          }, 15000);
        } catch {
          finish();
          toast.error(t("Trascrizione non disponibile"));
        }
      }
      if (!stopped) {
        setRecording(true);
        chunk();
      }
    } catch {
      if (stop.current) stop.current();
      else if (context) void context.close();
      toast.error(t("Trascrizione non disponibile"));
    }
  }
  const summary = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke<Suggestion>(
        "centralino-assistente",
        { body: { company, call, text } },
      );
      if (error || !data) throw new Error();
      return data;
    },
    onSuccess: (data) => {
      if (!note) setNote(data.summary + "\n" + data.next);
    },
  });
  const save = useMutation({
    mutationFn: async (kind: "note" | "task") => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!company || !user || !note.trim()) throw new Error();
      if (kind === "note" && details.data) {
        const { error } = await supabase
          .from("marketing_contact_notes")
          .insert({
            company_id: company,
            contact_id: details.data.id,
            content: note.trim(),
            created_by: user.id,
          });
        if (error) throw error;
        setSaved(true);
      } else if (kind === "task") {
        const { error } = await supabase
          .from("tasks")
          .insert({
            company_id: company,
            contact_id: details.data?.id,
            created_by: user.id,
            assigned_to: user.id,
            title: "Seguito telefonata",
            notes: note.trim(),
            status: "da_fare",
            priority: "normale",
            due_date: new Intl.DateTimeFormat("sv-SE", {
              timeZone: "Europe/Rome",
            }).format(new Date()),
          });
        if (error) throw error;
        setTask(true);
      } else throw new Error();
    },
    onSuccess: () => toast.success(t("Salvato")),
    onError: () => toast.error(t("Salvataggio non riuscito")),
  });
  return (
    <>
      {details.data && (
        <Link
          className="block font-medium underline"
          to={"/azienda/marketing/contatti/" + details.data.id}
        >
          {details.data.first_name} {details.data.last_name} ·{" "}
          {t("Apri scheda CRM")}
        </Link>
      )}
      <p className="text-xs text-muted-foreground">
        {t(
          "La trascrizione invia segmenti audio di 15 secondi al servizio AI. Trascrizione e suggerimenti consumano credito. Le bozze si perdono lasciando la scheda o alla chiamata successiva.",
        )}
      </p>
      {live && (
        <>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={consent}
              disabled={recording}
              onChange={(e) => setConsent(e.target.checked)}
            />
            {t(
              "Ho informato gli interlocutori e ottenuto il consenso alla trascrizione.",
            )}
          </label>
          <Button
            variant={recording ? "destructive" : "outline"}
            disabled={!consent || perm.solaLettura}
            onClick={() => (recording ? stop.current?.() : void start())}
          >
            {t(recording ? "Ferma trascrizione" : "Avvia trascrizione")}
          </Button>
        </>
      )}
      {uploads > 0 && <p role="status">{t("Trascrizione in corso…")}</p>}
      <label className="block">
        {t("Trascrizione e appunti")}
        <textarea
          className="mt-1 w-full rounded-lg border bg-background p-3"
          rows={5}
          value={text}
          maxLength={20000}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <Button
        variant="outline"
        disabled={!text.trim() || summary.isPending || perm.solaLettura}
        onClick={() => summary.mutate()}
      >
        {t("Chiedi a Silvio")}
      </Button>
      {summary.isError && <p role="alert">{t("Riepilogo non disponibile")}</p>}
      {summary.data && (
        <div className="space-y-2 rounded-lg bg-muted p-3">
          <strong>{t("Bozza AI da verificare")}</strong>
          <p>{summary.data.summary}</p>
          <p>{summary.data.missing}</p>
          <p>{summary.data.next}</p>
        </div>
      )}
      <label className="block">
        {t("Nota da salvare")}
        <textarea
          className="mt-1 w-full rounded-lg border bg-background p-3"
          rows={3}
          value={note}
          maxLength={3000}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      {!perm.solaLettura && (
        <div className="flex flex-wrap gap-2">
          {details.data && perm.canEditMarketingContacts && (
            <Button
              disabled={saved || save.isPending || !note.trim()}
              onClick={() => save.mutate("note")}
            >
              {t(saved ? "Salvato" : "Salva nota CRM")}
            </Button>
          )}
          {perm.canEditOrders && (
            <Button
              variant="outline"
              disabled={task || save.isPending || !note.trim()}
              onClick={() => save.mutate("task")}
            >
              {t(task ? "Attività creata" : "Crea attività")}
            </Button>
          )}
        </div>
      )}
    </>
  );
}
