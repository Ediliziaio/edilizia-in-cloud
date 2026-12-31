import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Plugin } from "vite";

const istruzioni = {
  migliora:
    "Riscrivi per rendere più chiaro cosa ottiene l'impresa e cosa deve indicare. Evita ripetizioni.",
  commerciale:
    "Metti in primo piano un vantaggio concreto e invita a chiedere una proposta senza promettere risultati.",
  settore:
    "Adatta il testo al mestiere indicato. Cita un esempio concreto di lavoro del settore nel titolo o nell'introduzione. Chi legge è l'impresa, non il suo cliente finale.",
};
let occupato = false;
export function copyLocale(): Plugin {
  return {
    name: "eic-copy-locale",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/copy-popup", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        const fine = (code: number, data: object = {}) => {
          res.statusCode = code;
          res.end(JSON.stringify(data));
        };
        const authorization = req.headers.authorization;
        if (
          req.method !== "POST" ||
          !authorization?.startsWith("Bearer ") ||
          !req.headers.referer?.startsWith("http://127.0.0.1:58985/")
        )
          return fine(403);
        try {
          const auth = await fetch(
            "http://127.0.0.1:58982/rpc/servizi_risultati",
            {
              method: "POST",
              headers: { authorization, "Content-Type": "application/json" },
              body: '{"giorni":7}',
              redirect: "error",
              signal: AbortSignal.timeout(10000),
            },
          );
          if (!auth.ok) return fine(403);
          await auth.body?.cancel();
          let body = "";
          req.setEncoding("utf8");
          for await (const chunk of req) {
            body += chunk;
            if (body.length > 5000) return fine(413);
          }
          const obj = JSON.parse(body);
          if (!Object.hasOwn(istruzioni, obj.modo)) return fine(400);
          const fields = [
            "settore",
            "servizio",
            "prestazione",
            "titolo",
            "intro",
            "descrizione",
            "invia",
          ];
          if (
            fields.some(
              (k) => typeof obj[k] !== "string" || obj[k].length > 800,
            )
          )
            return fine(400);
          if (occupato) return fine(429);
          const prompt =
            istruzioni[obj.modo as keyof typeof istruzioni] +
            (obj.contatto === true
              ? " Solo richiesta di contatto senza impegno, nessun acquisto. Invita a lasciare un recapito. Usa Richiedi un contatto per il pulsante."
              : "") +
            "\n" +
            JSON.stringify(Object.fromEntries(fields.map((k) => [k, obj[k]])));
          occupato = true;
          const proc = execFile(
            join(homedir(), "EIC-Piano-Servizi/lab/copy-popup"),
            [],
            { timeout: 65000, maxBuffer: 16000 },
            (error, out) => {
              occupato = false;
              if (error) return fine(error.code === 69 ? 503 : 502);
              try {
                const dto = JSON.parse(out);
                if (
                  ["titolo", "intro", "descrizione", "invia"].some(
                    (k) => typeof dto[k] !== "string" || !dto[k].trim(),
                  )
                )
                  return fine(502);
                fine(200, dto);
              } catch {
                fine(502);
              }
            },
          );
          proc.stdin?.on("error", () => {}).end(prompt);
          res.once("close", () => {
            if (!res.writableEnded) proc.kill();
          });
        } catch {
          fine(400);
        }
      });
    },
  };
}
