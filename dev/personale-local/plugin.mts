import {
  richiesteNelRegistro,
  type RichiestaFonte,
} from "../../src/lib/personale/richiesteNelRegistro.ts";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { loadEnv, type Plugin } from "vite";
import { verificaLeggibilitaPersonale } from "../../src/lib/documenti/leggibilitaPersonale.ts";
import { registroStore, type ComandoRegistro } from "./registro-store.mts";
import { contrattiStore } from "./store.mts";
import { validaContratto } from "../../src/lib/personale/contrattoApplicabile";
const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function personaleLocale(): Plugin {
  return {
    name: "personale-contratti-locale",
    apply: "serve",
    async configureServer(server) {
      const env = loadEnv(
        server.config.mode,
        server.config.root,
        "VITE_SUPABASE_",
      );
      if (!env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_PUBLISHABLE_KEY) return;
      const { DatabaseSync } = await import("node:sqlite");
      const dir = join(
        homedir(),
        ".local",
        "share",
        "edilizia-in-cloud",
        new URL(env.VITE_SUPABASE_URL).hostname,
      );
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const db = new DatabaseSync(join(dir, "personale-contratti.sqlite"));
      const store = contrattiStore(db);
      const registro = registroStore(db);
      db.exec(
        "create table if not exists file_personale(id text primary key,company_id text,profilo_id text,nome text,mime text,bytes integer,sha256 text)",
      );
      server.httpServer?.once("close", () => db.close());
      server.middlewares.use(
        "/api/locale/personale-contratti",
        async (req, res) => {
          res.setHeader("Content-Type", "application/json");
          res.setHeader("Cache-Control", "no-store");
          try {
            const params = new URL(req.url ?? "/", "http://localhost")
              .searchParams;
            const company = params.get("azienda"),
              profile = params.get("profilo");
            if (!uuid(company) || (profile !== null && !uuid(profile)))
              throw new HttpError(400, "Azienda o persona non valida");
            const token =
              req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
            if (!token)
              throw new HttpError(401, "Accedi per consultare i contratti");
            const client = createClient(
              env.VITE_SUPABASE_URL,
              env.VITE_SUPABASE_PUBLISHABLE_KEY,
              {
                global: { headers: { Authorization: "Bearer " + token } },
                auth: { persistSession: false, autoRefreshToken: false },
              },
            );
            const {
              data: { user },
              error,
            } = await client.auth.getUser(token);
            if (error || !user) throw new HttpError(401, "Sessione scaduta");
            const permission =
              req.method === "GET"
                ? "puo_vedere_persone"
                : "puo_modificare_persone";
            const check = await client.rpc(permission, { p_company: company });
            if (check.error)
              throw new HttpError(503, "Impossibile verificare i permessi");
            if (check.data !== true)
              throw new HttpError(403, "Accesso non consentito");
            if (profile) {
              const check = await client
                .from("hr_profili")
                .select("id")
                .eq("id", profile)
                .eq("company_id", company)
                .maybeSingle();
              if (check.error || !check.data)
                throw new HttpError(404, "Persona non disponibile");
            }
            if (req.method === "GET") {
              res.end(JSON.stringify(store.elenco(company, profile)));
              return;
            }
            if (req.method !== "POST")
              throw new HttpError(405, "Metodo non consentito");
            req.setEncoding("utf8");
            let raw = "";
            for await (const chunk of req) {
              raw += chunk;
              if (Buffer.byteLength(raw) > 40000)
                throw new HttpError(413, "Configurazione troppo estesa");
            }
            const body = JSON.parse(raw);
            if (!uuid(body.richiesta) || !Number.isSafeInteger(body.attesa))
              throw new HttpError(400, "Richiesta non valida");
            validaContratto({
              ...body.dati,
              id: "nuovo",
              companyId: company,
              profiloId: profile,
              dal: body.dal,
              al: null,
              revisione: 1,
            });
            res.end(
              JSON.stringify(
                store.salva(
                  company,
                  profile,
                  body.dal,
                  body.dati,
                  body.attesa,
                  body.richiesta,
                  user.id,
                ),
              ),
            );
          } catch (e) {
            res.statusCode = e instanceof HttpError ? e.status : 400;
            res.end(
              JSON.stringify({
                errore:
                  e instanceof Error
                    ? e.message
                    : "Configurazione non disponibile",
              }),
            );
          }
        },
      );
      server.middlewares.use("/api/locale/personale", async (req, res) => {
        res.setHeader("Cache-Control", "no-store");
        const json = (data: unknown, status = 200) => {
          res.statusCode = status;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(data));
        };
        try {
          const params = new URL(req.url ?? "/", "http://localhost")
            .searchParams;
          const company = params.get("azienda"),
            profile = params.get("profilo"),
            action = params.get("azione") ?? "registro";
          if (!uuid(company) || (profile !== null && !uuid(profile)))
            throw new HttpError(400, "Azienda o persona non valida");
          const token = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
          if (!token) throw new HttpError(401, "Accedi al gestionale");
          const client = createClient(
            env.VITE_SUPABASE_URL,
            env.VITE_SUPABASE_PUBLISHABLE_KEY,
            {
              global: { headers: { Authorization: "Bearer " + token } },
              auth: { persistSession: false, autoRefreshToken: false },
            },
          );
          const {
            data: { user },
            error,
          } = await client.auth.getUser(token);
          if (error || !user) throw new HttpError(401, "Sessione scaduta");
          const permission = await client.rpc(
            req.method === "GET"
              ? "puo_vedere_persone"
              : "puo_modificare_persone",
            { p_company: company },
          );
          if (permission.error)
            throw new HttpError(503, "Permessi non verificabili");
          if (permission.data !== true)
            throw new HttpError(403, "Accesso non consentito");
          if (profile) {
            const check = await client
              .from("hr_profili")
              .select("id")
              .eq("id", profile)
              .eq("company_id", company)
              .maybeSingle();
            if (check.error || !check.data)
              throw new HttpError(404, "Persona non disponibile");
          }
          const richiesteFonte = async (): Promise<RichiestaFonte[]> => {
            if (!profile) return [];
            const result: RichiestaFonte[] = [];
            for (let offset = 0; ; offset += 500) {
              const { data, error } = await client
                .from("hr_richieste")
                .select(
                  "id,company_id,profilo_id,tipo,stato,data_inizio,data_fine,ore_richieste,consumo_permessi,consumo_calendario,updated_at,created_at",
                )
                .eq("company_id", company)
                .eq("profilo_id", profile)
                .in("tipo", ["ferie", "permesso"])
                .order("id")
                .range(offset, offset + 499);
              if (error)
                throw new HttpError(503, "Richieste HR non disponibili");
              result.push(...(data as RichiestaFonte[]));
              if (data.length < 500) break;
            }
            return result;
          };
          if (req.method === "GET" && action === "registro") {
            json(
              richiesteNelRegistro(
                registro.elenco(company, profile),
                await richiesteFonte(),
                store.elenco(company, profile),
                company,
                profile,
              ),
            );
            return;
          }
          if (req.method === "GET" && action === "documenti") {
            json(
              registro
                .documenti(company)
                .filter((r) => !profile || r.profilo_id === profile),
            );
            return;
          }
          if (req.method === "GET" && action === "file") {
            const id = params.get("file");
            if (!uuid(id)) throw new HttpError(400, "File non valido");
            const file = db
              .prepare(
                "select * from file_personale where id=? and company_id=? and profilo_id is ?",
              )
              .get(id, company, profile);
            if (!file) throw new HttpError(404, "File non disponibile");
            const path = join(dir, "documenti", id);
            if (!existsSync(path))
              throw new HttpError(404, "Originale non presente sul disco");
            res.setHeader("Content-Type", String(file.mime));
            res.setHeader("X-Content-Type-Options", "nosniff");
            res.setHeader(
              "Content-Disposition",
              "attachment; filename*=UTF-8''" +
                encodeURIComponent(String(file.nome)),
            );
            res.end(readFileSync(path));
            return;
          }
          if (req.method !== "POST")
            throw new HttpError(405, "Metodo non consentito");
          const chunks: Buffer[] = [];
          let size = 0;
          const max = action === "upload" ? 15 * 1024 * 1024 : 1024 * 1024;
          for await (const chunk of req) {
            const b = Buffer.from(chunk);
            size += b.length;
            if (size > max)
              throw new HttpError(413, "File o richiesta troppo grande");
            chunks.push(b);
          }
          const raw = Buffer.concat(chunks);
          if (action === "upload") {
            if (!profile || !size)
              throw new HttpError(400, "Persona o file mancante");
            const name = decodeURIComponent(
              String(req.headers["x-file-name"] ?? "documento"),
            )
              .replace(/[\r\n]/g, "")
              .slice(0, 200);
            const ext = name.split(".").pop()?.toLowerCase();
            const types: Record<string, string> = {
              pdf: "application/pdf",
              png: "image/png",
              jpg: "image/jpeg",
              jpeg: "image/jpeg",
              webp: "image/webp",
              heic: "image/heic",
              heif: "image/heif",
              gif: "image/gif",
              avif: "image/avif",
              bmp: "image/bmp",
              tif: "image/tiff",
              tiff: "image/tiff",
              doc: "application/msword",
              docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
              xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
              xls: "application/vnd.ms-excel",
            };
            if (!ext || !types[ext])
              throw new HttpError(400, "Usa PDF, immagini, Word o Excel");
            const leggibilita = await verificaLeggibilitaPersonale(
              new File([raw], name, { type: types[ext] }),
            );
            const id = crypto.randomUUID();
            const files = join(dir, "documenti");
            mkdirSync(files, { recursive: true, mode: 0o700 });
            const { createHash } = await import("node:crypto");
            const hash = createHash("sha256").update(raw).digest("hex");
            writeFileSync(join(files, id), raw, { mode: 0o600, flag: "wx" });
            db.prepare("insert into file_personale values(?,?,?,?,?,?,?)").run(
              id,
              company,
              profile,
              name,
              types[ext],
              size,
              hash,
            );
            json({
              path: `locale:${company}/${profile}/${id}`,
              name,
              leggibilita,
              sha256: hash,
            });
            return;
          }
          if (action !== "registro")
            throw new HttpError(404, "Operazione non disponibile");
          const cmd = JSON.parse(raw.toString()) as ComandoRegistro;
          if (
            !["cassa", "movimento", "export", "documento", "regole"].includes(
              cmd.tipo,
            ) ||
            !uuid(cmd.entita) ||
            !uuid(cmd.richiesta) ||
            !Number.isSafeInteger(cmd.attesa) ||
            cmd.attesa < 0 ||
            !cmd.dati ||
            typeof cmd.dati !== "object" ||
            Array.isArray(cmd.dati)
          )
            throw new HttpError(400, "Comando non valido");
          if (cmd.tipo === "documento" && cmd.dati.file_path) {
            const path = String(cmd.dati.file_path);
            if (path.startsWith("locale:")) {
              const parts = path.slice(7).split("/");
              if (
                parts[0] !== company ||
                parts[1] !== profile ||
                !db
                  .prepare(
                    "select id from file_personale where id=? and company_id=? and profilo_id=?",
                  )
                  .get(parts[2], company, profile)
              )
                throw new HttpError(
                  400,
                  "Allegato non disponibile per questa persona",
                );
            } else if (!path.startsWith(company + "/" + profile + "/"))
              throw new HttpError(400, "Allegato non valido per la persona");
          }
          if (
            (cmd.tipo === "cassa" && cmd.dati.orderId) ||
            (cmd.tipo === "movimento" && Array.isArray(cmd.dati.giorni))
          ) {
            const ids =
              cmd.tipo === "cassa"
                ? [cmd.dati.orderId]
                : (cmd.dati.giorni as { orderId?: string }[])
                    .map((g) => g.orderId)
                    .filter(Boolean);
            for (const id of new Set(ids)) {
              if (!uuid(id)) throw new HttpError(400, "Commessa non valida");
              const order = await client
                .from("orders")
                .select("id")
                .eq("id", id)
                .eq("company_id", company)
                .maybeSingle();
              if (order.error || !order.data)
                throw new HttpError(403, "Commessa non accessibile");
            }
          }
          let fonti: {
            personaNome?: string;
            aziendaNome?: string;
            presenzeHr?: unknown[];
            richiesteHr?: unknown[];
            richiesteFonte?: RichiestaFonte[];
          } = {};
          if (cmd.tipo === "movimento" || cmd.tipo === "export")
            fonti.richiesteFonte = await richiesteFonte();
          if (cmd.tipo === "export") {
            const mese = String(cmd.dati.mese);
            if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mese))
              throw new HttpError(400, "Mese non valido");
            const fine =
              mese +
              "-" +
              new Date(
                Number(mese.slice(0, 4)),
                Number(mese.slice(5, 7)),
                0,
              ).getDate();
            const [persona, azienda, giornate, richieste] = await Promise.all([
              client
                .from("hr_profili")
                .select("nome,cognome")
                .eq("company_id", company)
                .eq("id", profile!)
                .single(),
              client
                .from("companies")
                .select("name")
                .eq("id", company)
                .single(),
              client
                .from("hr_giornate")
                .select(
                  "id,data,ore_lavorate,ore_straordinario,stato,anomalia,source",
                )
                .eq("company_id", company)
                .eq("profilo_id", profile!)
                .gte("data", mese + "-01")
                .lte("data", fine)
                .order("data")
                .limit(1000),
              client
                .from("hr_richieste")
                .select("id,tipo,data_inizio,data_fine,ore_richieste,stato")
                .eq("company_id", company)
                .eq("profilo_id", profile!)
                .lte("data_inizio", fine)
                .gte("data_fine", mese + "-01")
                .eq("stato", "approvata")
                .order("data_inizio")
                .limit(1000),
            ]);
            if (
              persona.error ||
              azienda.error ||
              giornate.error ||
              richieste.error
            )
              throw new HttpError(
                503,
                "Fonti HR non disponibili: esportazione non creata",
              );
            if (giornate.data.length >= 1000 || richieste.data.length >= 1000)
              throw new HttpError(400, "Troppe fonti HR: riduci il periodo");
            fonti = {
              ...fonti,
              personaNome: [persona.data.nome, persona.data.cognome]
                .filter(Boolean)
                .join(" "),
              aziendaNome: azienda.data.name,
              presenzeHr: giornate.data,
              richiesteHr: richieste.data,
            };
          }
          json(
            registro.scrivi(
              company,
              profile,
              cmd,
              user.id,
              store.elenco(company, profile),
              fonti,
            ),
          );
        } catch (e) {
          json(
            {
              errore:
                e instanceof Error ? e.message : "Operazione non riuscita",
            },
            e instanceof HttpError ? e.status : 400,
          );
        }
      });
    },
  };
}
