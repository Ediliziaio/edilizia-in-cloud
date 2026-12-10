/** Local-only scheduling around the production queue and maintenance cores. */
import type { PGlite } from "@electric-sql/pglite";
import {
  type CompanyOpenWaDeps,
  createCompanyOpenWaHandler,
} from "../../supabase/functions/_shared/companyOpenWaHandler.ts";
import {
  authorizeCompanyOpenWa,
  requireCompanyOpenWaSuperAdmin,
} from "../../supabase/functions/_shared/companyOpenWaAuth.ts";
import {
  type CompanyOpenWaJob,
  dispatchCompanyOpenWaQueue,
} from "../../supabase/functions/_shared/companyOpenWaQueue.ts";
import { companyOpenWaQueuePayload } from "../../supabase/functions/_shared/companyOpenWaQueueMedia.ts";
import { maintainCompanyOpenWa } from "../../supabase/functions/_shared/companyOpenWaOperations.ts";
import { reconcileCompanyOpenWa } from "../../supabase/functions/_shared/companyOpenWaReconcile.ts";

export interface LocalWorkerContext {
  // Hybrid routes identity/permission reads to the authenticated hosted reader;
  // feature writes and all worker RPCs remain in the local database.
  admin: any;
  reader: any;
  userId: string;
  verifiedAt: number;
}
interface Options {
  local: any;
  contexts: Map<string, LocalWorkerContext>;
  remote: CompanyOpenWaDeps["remote"];
  webhook: CompanyOpenWaDeps["webhook"];
  db: Pick<PGlite, "query" | "transaction">;
}
type Actor = { company_id: string; actor_id: string };
const readyActorsSql =
  `SELECT DISTINCT company_id,actor_id FROM company_openwa_jobs
  WHERE status IN ('queued','paused') AND available_at<=now()`;
const keyOf = (row: Actor) => `${row.company_id}|${row.actor_id}`;
const recent = (context: LocalWorkerContext | undefined, row: Actor) =>
  !!context && context.userId === row.actor_id &&
  Number.isFinite(context.verifiedAt) &&
  context.verifiedAt <= Date.now() && Date.now() - context.verifiedAt <= 60_000;

/** No user context is persisted. Reopening the local UI is required after expiry.
 * Missing context leaves jobs queued/paused; it never consumes or cancels them. */
export function startLocalWorkers(
  { local, contexts, remote, webhook, db }: Options,
): () => void {
  let stopped = false;
  const busy = { queue: false, maintenance: false, reconcile: false };

  const verify = async (actor: Actor) => {
    const context = contexts.get(keyOf(actor));
    if (!recent(context, actor)) return;
    const auth = await context!.reader.auth.getUser();
    if (auth.error || auth.data?.user?.id !== actor.actor_id) return;
    const company = await context!.reader.from("companies").select("id,status")
      .eq("id", actor.company_id).maybeSingle();
    if (
      company.error || company.data?.id !== actor.company_id ||
      typeof company.data.status !== "string"
    ) return;
    await db.query("UPDATE companies SET status=$1 WHERE id=$2", [
      company.data.status,
      actor.company_id,
    ]);
    return recent(context, actor) && contexts.get(keyOf(actor)) === context
      ? context
      : undefined;
  };
  const reconcile = async () => {
    const due = await db.query<{ company_id: string }>(
      `SELECT DISTINCT company_id FROM company_openwa_sessions
      WHERE revoked_at IS NULL AND next_check_at<=now()`,
    );
    if (!due.rows.length || stopped) return;
    const verified = new Map<
      string,
      { actor: Actor; context: LocalWorkerContext }
    >();
    for (const company of due.rows) {
      const entry = [...contexts.entries()].find(([key, context]) =>
        key === `${company.company_id}|${context.userId}` &&
        recent(context, {
          company_id: company.company_id,
          actor_id: context.userId,
        })
      );
      if (!entry) continue;
      const actor = {
        company_id: company.company_id,
        actor_id: entry[1].userId,
      };
      const context = await verify(actor);
      if (!context) continue;
      verified.set(company.company_id, { actor, context });
    }
    const stillVerified = () =>
      !stopped &&
      [...verified.values()].every(({ actor, context }) =>
        recent(context, actor) && contexts.get(keyOf(actor)) === context
      );
    if (!verified.size || !stillVerified()) return;
    // New due rows from another company cannot enter after preflight. Existing
    // session reads and updates stay restricted to the verified companies.
    const scopedLocal = {
      ...local,
      from: (table: string) => {
        const query = local.from(table);
        return table === "company_openwa_sessions"
          ? query.in("company_id", [...verified.keys()])
          : query;
      },
    };
    await reconcileCompanyOpenWa(scopedLocal, async (path, init) => {
      if (!stillVerified()) {
        throw new Error("Local reconciliation context expired");
      }
      return remote(path, init);
    });
  };
  const queue = async () => {
    const due = await db.query<Actor>(readyActorsSql);
    if (!due.rows.length || stopped) return;
    const verified = new Map<string, LocalWorkerContext>();
    // Fail the whole batch closed: claim_jobs has no actor filter. Checking only
    // its first candidate could consume somebody else's job after cancellation.
    for (const actor of due.rows) {
      const context = await verify(actor);
      if (!context) return;
      verified.set(keyOf(actor), context);
    }
    let selected: LocalWorkerContext | undefined;
    let selectedJob: CompanyOpenWaJob | undefined;
    const scoped = {
      from: (table: string) => {
        if (!selected) throw new Error("Local worker context unavailable");
        return selected.admin.from(table);
      },
      get auth() {
        if (!selected) throw new Error("Local worker context unavailable");
        return selected.admin.auth;
      },
      get storage() {
        if (!selected) throw new Error("Local worker context unavailable");
        return selected.admin.storage;
      },
      rpc: async (name: string, args: Record<string, unknown> = {}) => {
        if (name !== "company_openwa_claim_jobs") {
          if (!selected) throw new Error("Local worker context unavailable");
          return selected.admin.rpc(name, args);
        }
        if (stopped) return { data: [], error: null as null };
        return db.transaction(async (tx) => {
          // Recheck the complete due set atomically with the claim. Another UI
          // request may have enqueued/cancelled a job during the network checks.
          const current = await tx.query<Actor>(readyActorsSql);
          if (
            current.rows.some((actor) => {
              const context = verified.get(keyOf(actor));
              return !recent(context, actor) ||
                contexts.get(keyOf(actor)) !== context;
            }) || stopped
          ) return { data: [], error: null as null };
          const result = await tx.query<{ jobs: CompanyOpenWaJob[] }>(
            "SELECT public.company_openwa_claim_jobs($1::uuid,1) AS jobs",
            [args.p_token],
          );
          const jobs = result.rows[0]?.jobs ?? [];
          if (jobs.length > 1) throw new Error("Unexpected local claim size");
          if (jobs[0]) {
            selectedJob = jobs[0];
            selected = verified.get(keyOf(jobs[0]));
            if (!recent(selected, jobs[0])) {
              throw new Error("Local claim context changed");
            }
          }
          return { data: jobs, error: null as null };
        });
      },
    };
    await dispatchCompanyOpenWaQueue(scoped, {
      send: async (job) => {
        if (
          stopped || !selected || selectedJob?.id !== job.id ||
          !recent(selected, job) || contexts.get(keyOf(job)) !== selected
        ) {
          return {
            status: 503,
            body: {
              error: "Contesto locale scaduto. Riapri la pagina aziendale.",
            },
          };
        }
        const context = selected;
        const handler = createCompanyOpenWaHandler({
          authenticate: async () => ({
            admin: context.admin,
            readClient: context.reader,
            userId: job.actor_id,
          }),
          authorize: authorizeCompanyOpenWa,
          authorizeRecord: (a, u, c, p) =>
            authorizeCompanyOpenWa(a, u, c, p, { allowRowScoped: true }),
          superAdmin: requireCompanyOpenWaSuperAdmin,
          remote,
          webhook,
        });
        const response = await handler(
          new Request("http://127.0.0.1/local-company-openwa-worker", {
            method: "POST",
            body: JSON.stringify(
              await companyOpenWaQueuePayload(context.admin, job),
            ),
          }),
        );
        return {
          status: response.status,
          body: await response.json().catch(() => ({})),
        };
      },
    });
  };
  const run = async (kind: keyof typeof busy, work: () => Promise<unknown>) => {
    if (stopped || busy[kind]) return;
    busy[kind] = true;
    try {
      await work();
    } catch {
      console.warn(`[local-openwa] ${kind} unavailable; retrying later`);
    } finally {
      busy[kind] = false;
    }
  };
  const timers = [
    setInterval(() => {
      void run("queue", queue);
    }, 10_000),
    setInterval(() => {
      void run("reconcile", reconcile);
    }, 30_000),
    setInterval(() => {
      void run("maintenance", () => maintainCompanyOpenWa(local, remote));
    }, 60_000),
  ];
  for (const timer of timers) timer.unref?.();
  return () => {
    stopped = true;
    for (const timer of timers) clearInterval(timer);
  };
}
