import { useState } from "react";
import { Button } from "@/components/ui/button";
import { callFishAgent } from "@/lib/fishAgentProxy";

type Report = {
  checkedAt: string;
  checks: { label: string; ok: boolean; hint: string }[];
};

export function VerificaPassaggi({
  company,
  agent,
}: {
  company: string;
  agent: string;
}) {
  const [report, setReport] = useState<Report>();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  async function verify() {
    setReport(undefined);
    setFailed(false);
    setPending(true);
    try {
      const result = await callFishAgent<Report>(
        company,
        agent,
        "routing_check",
      );
      if (!Array.isArray(result?.checks) || !result.checks.length)
        throw Error();
      setReport(result);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="space-y-2 border-t pt-3 text-sm">
      <Button
        size="sm"
        variant="outline"
        type="button"
        disabled={pending}
        onClick={verify}
      >
        {pending ? "Verifica in corso…" : "Verifica senza chiamare"}
      </Button>
      {failed && (
        <p role="alert">Non riesco a verificare la configurazione. Riprova.</p>
      )}
      {report && (
        <div aria-live="polite">
          <p className="font-medium">
            {report.checks.filter((c) => c.ok).length} di {report.checks.length}{" "}
            controlli superati ·{" "}
            {new Date(report.checkedAt).toLocaleTimeString("it-IT")}
          </p>
          <ul className="divide-y">
            {report.checks.map((c) => (
              <li key={c.label} className="py-2">
                <div className="flex flex-wrap justify-between gap-1">
                  <span>{c.label}</span>
                  <b
                    className={
                      c.ok
                        ? "text-emerald-700 dark:text-emerald-400"
                        : "text-orange-800 dark:text-orange-300"
                    }
                  >
                    {c.ok ? "OK" : "Da controllare"}
                  </b>
                </div>
                {!c.ok && (
                  <p className="text-xs text-muted-foreground">{c.hint}</p>
                )}
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            Verifica della configurazione salvata. Lo squillo e la risposta
            vanno provati sulla linea. La disponibilità degli operatori cambia
            in tempo reale.
          </p>
        </div>
      )}
    </div>
  );
}
