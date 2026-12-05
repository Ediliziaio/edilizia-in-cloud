import { localWhatsAppRpc } from "../../../dev/company-openwa-local/whatsappAuthorization";
import { createCompanyOpenWaHandler } from "../../../supabase/functions/_shared/companyOpenWaHandler";
import { createCompanyOpenWaWebhook } from "../../../supabase/functions/_shared/companyOpenWaWebhook";
import { authorizeCompanyOpenWa } from "../../../supabase/functions/_shared/companyOpenWaAuth";
import { companyOpenWaQueuePayload } from "../../../supabase/functions/_shared/companyOpenWaQueueMedia";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLocalDatabase } from "../../../dev/company-openwa-local/database";
import {
  handleLocalAutomation,
  initializeLocalAutomations,
  LOCAL_AUTOMATION_RECEIVED,
  localAutomationAdmin,
  recordLocalInboundAutomationEvent,
  tickLocalAutomations,
} from "../../../dev/company-openwa-local/automations";
import { dispatchCompanyOpenWaQueue } from "../../../supabase/functions/_shared/companyOpenWaQueue";
const A = "3f52a5ed-0b4f-4f8f-8b92-a13f3361e474",
  B = "d2000000-0000-4000-a000-000000000002",
  USER = "33333333-3333-4333-8333-333333333333",
  SESSION = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  CONTACT = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
let dataDir: string;
let x: Awaited<ReturnType<typeof openLocalDatabase>>, ctx: any;
function identity(data: unknown) {
  const q: any = {
    select: () => q,
    eq: () => q,
    maybeSingle: () => q,
    then: (resolve: any) =>
      Promise.resolve({ data, error: null as null }).then(resolve),
  };
  return q;
}
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "company-local-automation-"));
  x = await openLocalDatabase(dataDir);
  await initializeLocalAutomations(x.db, x.admin);
  await x.db.query(
    "INSERT INTO company_openwa_sessions(id,company_id,state,identity_verified,phone,provider_session_id) VALUES($1,$2,'connected',true,'393331234567','scoped-native')",
    [SESSION, A],
  );
  await x.db.query(
    "INSERT INTO marketing_contacts(id,company_id,phone,marketing_consent) VALUES($1,$2,$3,true)",
    [CONTACT, A, "+393330000000"],
  );
  const admin = {
    ...x.admin,
    from: (table: string) =>
      table === "profiles"
        ? identity({ id: USER, company_id: A, is_blocked: false })
        : table === "user_roles"
        ? identity([{ role: "company_admin" }])
        : x.admin.from(table),
    rpc: (name: string, args: any) =>
      name === "has_permission_for_company"
        ? Promise.resolve({ data: true, error: null as null })
        : x.admin.rpc(name, args),
  };
  admin.rpc=localWhatsAppRpc({...admin,rpc:admin.rpc.bind(admin)},{rpc:async()=>({data:{allowed:true,granted:false},error:null as null})},USER,A);
  ctx = { admin, userId: USER, companyId: A, verifiedAt: Date.now() };
});
afterEach(async () => {
  await x.close();
  await rm(dataDir, { recursive: true, force: true });
});
function graph(trigger = "manuale_whatsapp_locale", wait = false) {
  const t = crypto.randomUUID(),
    send = crypto.randomUUID(),
    w = crypto.randomUUID();
  return {
    name: "Locale promemoria",
    status: "published",
    nodes: [
      {
        id: t,
        node_type: "trigger",
        config_json: { item_id: trigger, sessione_locale: SESSION },
      },
      {
        id: send,
        node_type: "action",
        config_json: {
          item_id: "invia_whatsapp_locale_azienda",
          provider: "openwa",
          sessione_locale: SESSION,
          messaggio: "Messaggio operativo",
          finalita: "transactional",
          finestra_inizio: "00:00",
          finestra_fine: "23:59",
        },
      },
      ...(wait
        ? [{
          id: w,
          node_type: "action",
          config_json: {
            item_id: "attendi_risposta_whatsapp_locale",
            sessione_locale: SESSION,
            timeout_minuti: 60,
          },
        }]
        : []),
    ],
    connections: [
      { from_node_id: t, to_node_id: send },
      ...(wait ? [{ from_node_id: send, to_node_id: w }] : []),
    ],
  };
}
const save = (g: any = graph()) =>
  handleLocalAutomation(x.db, ctx, "automation_save", g) as Promise<any>;
async function due() {
  await x.db.query(
    "UPDATE automation_queue SET execute_at=now()-interval '1 second'",
  );
}
async function inbound(text = "Risposta", patch: any = {}) {
  const id = crypto.randomUUID();
  await x.admin.from("company_openwa_messages").insert({
    id,
    company_id: A,
    session_id: SESSION,
    contact_id: CONTACT,
    chat_id: "393330000000@c.us",
    provider_msg_id: `message-${id}`,
    direction: "inbound",
    status: "received",
    body: text,
    ...patch,
  });
  return id;
}
describe("Local persisted automation runner, separate from Meta", () => {
  it("saves the actual nodes/connections shape and scopes list to company", async () => {
    const f = await save();
    expect(f.flow.created_by).toBe(USER);
    expect(f.nodes).toHaveLength(2);
    expect(f.connections).toHaveLength(1);
    expect(
      (await handleLocalAutomation(x.db, ctx, "automation_list") as any).flows,
    ).toHaveLength(1);
    const other = {
      ...ctx,
      companyId: B,
      admin: {
        ...ctx.admin,
        rpc:localWhatsAppRpc(ctx.admin,{rpc:async()=>({data:{allowed:true,granted:false},error:null as null})},USER,B),
        from: (table: string) =>
          table === "profiles"
            ? identity({ id: USER, company_id: B, is_blocked: false })
            : ctx.admin.from(table),
      },
    };
    expect(
      (await handleLocalAutomation(x.db, other, "automation_list") as any)
        .flows,
    ).toHaveLength(0);
  });
  it("rejects Meta and legacy triggers/actions without converting or mutating them", async () => {
    for (const legacy of ["whatsapp_ricevuto", "whatsapp_message_received"]) {
      await expect(save(graph(legacy))).rejects.toThrow("Trigger Locale");
    }
    const g = graph();
    g.nodes[1].config_json.item_id = "invia_whatsapp";
    await expect(save(g)).rejects.toThrow("non supportata");
    expect((await x.db.query("SELECT * FROM automation_flows")).rows)
      .toHaveLength(0);
  });
  it("does not trust actor or company fields supplied by the request", async () => {
    const f = await save({
      ...graph(),
      created_by: crypto.randomUUID(),
      company_id: B,
    });
    expect(f.flow.created_by).toBe(USER);
    expect(f.flow.company_id).toBe(A);
    await expect(
      handleLocalAutomation(
        x.db,
        { ...ctx, verifiedAt: Date.now() - 61000 },
        "automation_list",
      ),
    ).rejects.toMatchObject({ status: 401 });
  });
  it("deduplicates manual event, enrollment and production queue source", async () => {
    const f = await save();
    const event_id = crypto.randomUUID(),
      input = { flow_id: f.flow.id, contact_id: CONTACT, event_id };
    const a = await handleLocalAutomation(
        x.db,
        ctx,
        "automation_run",
        input,
      ) as any,
      b = await handleLocalAutomation(
        x.db,
        ctx,
        "automation_run",
        input,
      ) as any;
    expect(a.run.id).toBe(b.run.id);
    await tickLocalAutomations(x.db, ctx);
    await due();
    await tickLocalAutomations(x.db, ctx);
    expect((await x.db.query("SELECT * FROM company_openwa_jobs")).rows)
      .toHaveLength(1);
    expect((await x.db.query("SELECT * FROM automation_queue")).rows)
      .toHaveLength(1);
  });
  it("advances only after the actual dispatcher marks the job sent", async () => {
    const f = await save();
    await handleLocalAutomation(x.db, ctx, "automation_run", {
      flow_id: f.flow.id,
      contact_id: CONTACT,
    });
    expect(await tickLocalAutomations(x.db, ctx)).toMatchObject({
      waiting: 1,
      completed: 0,
    });
    expect(
      (await x.db.query<any>("SELECT status FROM automation_queue")).rows[0]
        .status,
    ).toBe("pending");
    await dispatchCompanyOpenWaQueue(localAutomationAdmin(x.db, ctx.admin), {
      send: async () => ({ status: 200, body: { ok: true } }),
    });
    await due();
    expect(await tickLocalAutomations(x.db, ctx)).toMatchObject({
      completed: 1,
    });
    expect(
      (await x.db.query<any>("SELECT status FROM automation_enrollments"))
        .rows[0].status,
    ).toBe("completed");
  });
  it("does not retry or advance an ambiguous outcome", async () => {
    const f = await save();
    await handleLocalAutomation(x.db, ctx, "automation_run", {
      flow_id: f.flow.id,
      contact_id: CONTACT,
    });
    await tickLocalAutomations(x.db, ctx);
    let sent = 0;
    await dispatchCompanyOpenWaQueue(localAutomationAdmin(x.db, ctx.admin), {
      send: async () => {
        sent++;
        throw new Error("ambiguous timeout");
      },
    });
    await due();
    expect(await tickLocalAutomations(x.db, ctx)).toMatchObject({ failed: 1 });
    await dispatchCompanyOpenWaQueue(localAutomationAdmin(x.db, ctx.admin), {
      send: async () => {
        sent++;
        return { status: 200, body: { ok: true } };
      },
    });
    expect(sent).toBe(1);
    expect(
      (await x.db.query<any>("SELECT status FROM automation_enrollments"))
        .rows[0].status,
    ).toBe("failed");
  });
  it("emits inbound Locale only from a persisted company/session/provider message", async () => {
    const f = await save(graph("whatsapp_locale_azienda_ricevuto"));
    const id = await inbound("Risposta", {
      provider_msg_id: "true_393330000000@c.us_ABCD",
    });
    const a = await recordLocalInboundAutomationEvent(x.db, id),
      b = await recordLocalInboundAutomationEvent(x.db, id);
    expect(a.id).toBe(b.id);
    expect(a.source_key).not.toContain("393330000000");
    expect(a.source_key).not.toContain("ABCD");
    expect(a.source_key).toMatch(/^message:v2:[0-9a-f-]+:[0-9a-f]{64}:/);
    expect(a).toMatchObject({
      company_id: A,
      session_id: SESSION,
      event_type: LOCAL_AUTOMATION_RECEIVED,
      provider: "openwa",
    });
    expect(await tickLocalAutomations(x.db, ctx)).toMatchObject({
      enrolled: 1,
      waiting: 1,
    });
    expect(
      (await x.db.query<any>("SELECT flow_id FROM company_openwa_jobs")).rows[0]
        .flow_id,
    ).toBe(f.flow.id);
  });
  it("skips groups, LIDs, unmatched contacts and STOP automatic replies", async () => {
    await save(graph("whatsapp_locale_azienda_ricevuto"));
    for (
      const patch of [{ chat_id: "123@g.us" }, { chat_id: "123@lid" }, {
        contact_id: null as null,
      }]
    ) {
      expect(
        await recordLocalInboundAutomationEvent(
          x.db,
          await inbound("Test", patch),
        ),
      ).toBeNull();
    }
    await inbound("STOP");
    expect(await tickLocalAutomations(x.db, ctx)).toMatchObject({
      enrolled: 0,
    });
    expect((await x.db.query("SELECT * FROM company_openwa_jobs")).rows)
      .toHaveLength(0);
  });
  it("waits for a genuine scoped reply after sent, then completes", async () => {
    const f = await save(graph("manuale_whatsapp_locale", true));
    await handleLocalAutomation(x.db, ctx, "automation_run", {
      flow_id: f.flow.id,
      contact_id: CONTACT,
    });
    await tickLocalAutomations(x.db, ctx);
    await dispatchCompanyOpenWaQueue(localAutomationAdmin(x.db, ctx.admin), {
      send: async () => ({ status: 200, body: { ok: true } }),
    });
    await due();
    await tickLocalAutomations(x.db, ctx);
    await tickLocalAutomations(x.db, ctx);
    expect(
      (await x.db.query<any>("SELECT status FROM automation_enrollments"))
        .rows[0].status,
    ).toBe("active");
    await inbound("Va bene");
    await due();
    expect(await tickLocalAutomations(x.db, ctx)).toMatchObject({
      completed: 1,
    });
    expect(
      (await x.db.query<any>("SELECT status FROM automation_enrollments"))
        .rows[0].status,
    ).toBe("completed");
  });
  it("STOP terminates a waiting sequence without sending another message", async () => {
    const f = await save(graph("manuale_whatsapp_locale", true));
    await handleLocalAutomation(x.db, ctx, "automation_run", {
      flow_id: f.flow.id,
      contact_id: CONTACT,
    });
    await tickLocalAutomations(x.db, ctx);
    await dispatchCompanyOpenWaQueue(localAutomationAdmin(x.db, ctx.admin), {
      send: async () => ({ status: 200, body: { ok: true } }),
    });
    await due();
    await tickLocalAutomations(x.db, ctx);
    await tickLocalAutomations(x.db, ctx);
    await inbound("BASTA");
    await due();
    await tickLocalAutomations(x.db, ctx);
    expect(
      (await x.db.query<any>("SELECT status FROM automation_enrollments"))
        .rows[0].status,
    ).toBe("canceled");
    expect((await x.db.query("SELECT * FROM company_openwa_jobs")).rows)
      .toHaveLength(1);
  });
  it("rejects cross-tenant contacts and cyclic/disconnected graphs", async () => {
    const f = await save();
    await expect(
      handleLocalAutomation(x.db, ctx, "automation_run", {
        flow_id: f.flow.id,
        contact_id: crypto.randomUUID(),
      }),
    ).rejects.toThrow("Contatto");
    const g = graph();
    g.connections[0].to_node_id = g.nodes[0].id;
    await expect(save(g)).rejects.toThrow();
  });
  it("persists paused flow state and prohibits edits of already executed graph", async () => {
    const g = graph(), f = await save(g);
    await handleLocalAutomation(x.db, ctx, "automation_run", {
      flow_id: f.flow.id,
      contact_id: CONTACT,
    });
    await save({ ...g, id: f.flow.id, status: "draft" });
    expect(await tickLocalAutomations(x.db, ctx)).toMatchObject({
      completed: 0,
      waiting: 0,
    });
    g.nodes[1].config_json.messaggio = "Changed";
    await expect(save({ ...g, id: f.flow.id })).rejects.toThrow("Duplica");
  });
  it("runs both actual tenants through production dispatcher/handler and signed webhook, without a real gateway", async () => {
    const SB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      CB = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    await x.db.query(
      "INSERT INTO company_openwa_sessions(id,company_id,state,identity_verified,phone,provider_session_id) VALUES($1,$2,'connected',true,'393339876543','native-demo2')",
      [SB, B],
    );
    await x.db.query(
      "INSERT INTO marketing_contacts(id,company_id,phone,marketing_consent) VALUES($1,$2,$3,true)",
      [CB, B, "+393330000000"],
    );
    const contexts = [ctx, {
      ...ctx,
      companyId: B,
      admin: {
        ...ctx.admin,
        rpc:localWhatsAppRpc(ctx.admin,{rpc:async()=>({data:{allowed:true,granted:false},error:null as null})},USER,B),
        from: (table: string) =>
          table === "profiles"
            ? identity({ id: USER, company_id: B, is_blocked: false })
            : ctx.admin.from(table),
      },
    }];
    let transports = 0;
    const hook = createCompanyOpenWaWebhook({
      admin: x.admin,
      secret: async () => "TEST-ONLY-HMAC",
    });
    async function signed(session: string, id: string, body: string) {
      const raw = JSON.stringify({
        event: "message.received",
        session,
        data: { id, from: "393330000000@c.us", body },
      });
      const key = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode("TEST-ONLY-HMAC"),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"],
      );
      const signature = [
        ...new Uint8Array(
          await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)),
        ),
      ].map((b) => b.toString(16).padStart(2, "0")).join("");
      return hook(
        new Request("https://test-only/webhook", {
          method: "POST",
          headers: { "x-openwa-signature": signature },
          body: raw,
        }),
      );
    }
    for (const [index, current] of contexts.entries()) {
      const session = index === 0 ? SESSION : SB,
        contact = index === 0 ? CONTACT : CB,
        g = graph("manuale_whatsapp_locale", true);
      for (const n of g.nodes) n.config_json.sessione_locale = session;
      const f = await handleLocalAutomation(
        x.db,
        current,
        "automation_save",
        g,
      ) as any;
      const manual = {
        flow_id: f.flow.id,
        contact_id: contact,
        event_id: crypto.randomUUID(),
      };
      await handleLocalAutomation(x.db, current, "automation_run", manual);
      await handleLocalAutomation(x.db, current, "automation_run", manual);
      await tickLocalAutomations(x.db, current);
      const admin = localAutomationAdmin(x.db, current.admin);
      const handler = createCompanyOpenWaHandler({
        authenticate: async () => ({ admin, userId: USER }),
        authorize: authorizeCompanyOpenWa,
        superAdmin: async () => {},
        webhook: async () => ({
          url: "https://test-only/hook",
          secret: "test-only",
        }),
        remote: async (path, init) => {
          expect(path).toContain(
            index === 0 ? "scoped-native" : "native-demo2",
          );
          if ((init?.method ?? "GET") === "GET") {
            return {
              ok: true,
              status: 200,
              json: {
                status: "ready",
                phone: index === 0 ? "393331234567" : "393339876543",
              },
              text: "test-only status",
            };
          }
          expect(path).toContain("/messages/send-text");
          expect(init?.method).toBe("POST");
          transports++;
          return {
            ok: true,
            status: 200,
            json: { id: `test-provider-out-${index}` },
            text: "test-only transport",
          };
        },
      });
      const report = await dispatchCompanyOpenWaQueue(admin, {
        send: async (job) => {
          const response = await handler(
            new Request("https://test-only/company-openwa", {
              method: "POST",
              body: JSON.stringify(await companyOpenWaQueuePayload(admin, job)),
            }),
          );
          return { status: response.status, body: await response.json() };
        },
      });
      expect(report.sent, JSON.stringify((await x.db.query("SELECT company_id,status,error FROM company_openwa_jobs")).rows)).toBe(1);
      const outbound = (await x.db.query<any>(
        "SELECT * FROM company_openwa_messages WHERE company_id=$1 AND direction='outbound'",
        [current.companyId],
      )).rows;
      expect(outbound).toHaveLength(1);
      expect(outbound[0]).toMatchObject({
        session_id: session,
        status: "sent",
        provider: "openwa",
      });
      await due();
      await tickLocalAutomations(x.db, current);
      await tickLocalAutomations(x.db, current);
      // A valid signed reply belonging to the other tenant/session cannot complete this wait.
      expect(
        (await signed(
          index === 0 ? "native-demo2" : "scoped-native",
          `wrong-scope-${index}`,
          "Reply in another company",
        )).status,
      ).toBe(200);
      await x.db.query(
        "INSERT INTO automation_trigger_events(company_id,trigger_event,entity_id,payload) VALUES($1,'whatsapp_message_received',$2,$3)",
        [current.companyId, contact, {
          provider: "meta",
          text: "Meta reply is not Locale",
        }],
      );
      await due();
      await tickLocalAutomations(x.db, current);
      expect(
        (await x.db.query<any>(
          "SELECT status FROM automation_enrollments WHERE id=$1",
          [
            (await x.db.query<any>(
              "SELECT id FROM automation_enrollments WHERE flow_id=$1",
              [f.flow.id],
            )).rows[0].id,
          ],
        )).rows[0].status,
      ).toBe("active");
      const provider = index === 0 ? "scoped-native" : "native-demo2",
        inboundId = `correct-scope-${index}`;
      expect((await signed(provider, inboundId, "Scoped signed reply")).status)
        .toBe(200);
      expect((await signed(provider, inboundId, "Scoped signed reply")).status)
        .toBe(200);
      await due();
      await tickLocalAutomations(x.db, current);
      expect(
        (await x.db.query<any>(
          "SELECT status FROM automation_enrollments WHERE flow_id=$1",
          [f.flow.id],
        )).rows[0].status,
      ).toBe("completed");
      expect(
        (await x.db.query<any>(
          "SELECT * FROM company_openwa_messages WHERE session_id=$1 AND provider_msg_id=$2",
          [session, inboundId],
        )).rows,
      ).toHaveLength(1);
      const api = async (action: string, extra: Record<string, unknown> = {}) =>
        handler(
          new Request("https://test-only/company-openwa", {
            method: "POST",
            body: JSON.stringify({
              action,
              company_id: current.companyId,
              ...extra,
            }),
          }),
        );
      const threadResponse = await api("threads");
      expect(threadResponse.status).toBe(200);
      const threads = await threadResponse.json();
      expect(threads.threads).toHaveLength(1);
      expect(threads.threads[0]).toMatchObject({
        session_id: session,
        contact_id: contact,
        chat_id: "393330000000@c.us",
        body: "Scoped signed reply",
      });
      const conversation = await api("thread_messages", {
        session_id: session,
        chat_id: "393330000000@c.us",
      });
      expect(conversation.status).toBe(200);
      const history = await conversation.json();
      expect(
        history.messages.some((m: any) =>
          m.body === "Scoped signed reply" && m.direction === "inbound"
        ),
      ).toBe(true);
      expect(
        history.messages.some((m: any) =>
          m.body === "Messaggio operativo" && m.direction === "outbound"
        ),
      ).toBe(true);
      expect(
        history.messages.every((m: any) =>
          m.session_id === session && m.contact_id === contact
        ),
      ).toBe(true);
      expect(
        (await api("thread_messages", {
          session_id: index === 0 ? SB : SESSION,
          chat_id: "393330000000@c.us",
        })).status,
      ).toBe(404);
    }
    expect(transports).toBe(2);
    expect((await x.db.query("SELECT * FROM company_openwa_jobs")).rows)
      .toHaveLength(2);
  });

  it("allows incomplete Locale drafts, but requires a complete graph before publication", async () => {
    const f = await save({
      name: "Draft",
      status: "draft",
      nodes: [],
      connections: [],
    });
    expect(f.nodes).toEqual([]);
    await expect(
      save({
        id: f.flow.id,
        name: "Draft",
        status: "published",
        nodes: [],
        connections: [],
      }),
    ).rejects.toThrow("sequenza");
  });
  it("does not turn a revoked, unverified or suspended session message into a new event", async () => {
    for (
      const sql of [
        "UPDATE company_openwa_sessions SET identity_verified=false",
        "UPDATE company_openwa_sessions SET identity_verified=true,revocation_pending=true",
        "UPDATE company_openwa_sessions SET revocation_pending=false,revoked_at=now()",
      ]
    ) {
      await x.db.query(sql);
      expect(await recordLocalInboundAutomationEvent(x.db, await inbound()))
        .toBeNull();
    }
    await x.db.query("UPDATE company_openwa_sessions SET revoked_at=NULL");
    await x.db.query(
      "UPDATE company_openwa_access SET suspended=true WHERE company_id=$1",
      [A],
    );
    expect(await recordLocalInboundAutomationEvent(x.db, await inbound()))
      .toBeNull();
  });
  it("redacts only the purged source event and cancels its pending run/job, preserving another tenant", async () => {
    const SB = crypto.randomUUID(), CB = crypto.randomUUID();
    await x.db.query(
      "INSERT INTO company_openwa_sessions(id,company_id,state,identity_verified,phone,provider_session_id) VALUES($1,$2,'connected',true,'393339876543','retention-demo2')",
      [SB, B],
    );
    await x.db.query(
      "INSERT INTO marketing_contacts(id,company_id,phone,marketing_consent) VALUES($1,$2,$3,true)",
      [CB, B, "+393330000000"],
    );
    await save(graph("whatsapp_locale_azienda_ricevuto"));
    const a = await inbound("Private A"),
      b = await inbound("Private B", {
        company_id: B,
        session_id: SB,
        contact_id: CB,
      });
    const eventA = await recordLocalInboundAutomationEvent(x.db, a),
      eventB = await recordLocalInboundAutomationEvent(x.db, b);
    await tickLocalAutomations(x.db, ctx);
    expect(
      (await x.db.query<any>("SELECT status FROM company_openwa_jobs")).rows[0]
        .status,
    ).toBe("queued");
    await x.db.query("DELETE FROM company_openwa_messages WHERE id=$1", [a]);
    expect(
      (await x.db.query<any>(
        "SELECT body,stop,automation_origin FROM company_openwa_automation_events WHERE id=$1",
        [eventA.id],
      )).rows[0],
    ).toEqual({ body: null, stop: true, automation_origin: true });
    expect(
      (await x.db.query<any>(
        "SELECT body FROM company_openwa_automation_events WHERE id=$1",
        [eventB.id],
      )).rows[0].body,
    ).toBe("Private B");
    expect(
      (await x.db.query<any>("SELECT status FROM automation_enrollments"))
        .rows[0].status,
    ).toBe("canceled");
    expect(
      (await x.db.query<any>("SELECT status,body FROM company_openwa_jobs"))
        .rows[0],
    ).toEqual({ status: "cancelled", body: "[Eliminato per conservazione]" });
    expect(await tickLocalAutomations(x.db, ctx)).toMatchObject({
      enrolled: 0,
      waiting: 0,
    });
  });
  it("does not redirect an automatic reply to a contact phone changed after the inbound event", async () => {
    await save(graph("whatsapp_locale_azienda_ricevuto"));
    await recordLocalInboundAutomationEvent(x.db, await inbound());
    await x.db.query("UPDATE marketing_contacts SET phone=$1 WHERE id=$2", [
      "+393338888888",
      CONTACT,
    ]);
    expect(await tickLocalAutomations(x.db, ctx)).toMatchObject({ failed: 1 });
    expect((await x.db.query("SELECT * FROM company_openwa_jobs")).rows)
      .toHaveLength(0);
  });
  it("serializes source deletion with async event hashing and never resurrects body after purge", async () => {
    const id = await inbound("Sensitive during digest");
    let unblock: () => void = () => {}, reached: () => void = () => {};
    const pending = new Promise<void>((resolve) => {
        unblock = resolve;
      }),
      started = new Promise<void>((resolve) => {
        reached = resolve;
      });
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    const spy = vi.spyOn(crypto.subtle, "digest").mockImplementation(
      async (algorithm, data) => {
        reached();
        await pending;
        return digest(algorithm, data);
      },
    );
    try {
      const inserting = recordLocalInboundAutomationEvent(x.db, id);
      await started;
      let deleted = false;
      const deleting = x.db.query(
        "DELETE FROM company_openwa_messages WHERE id=$1",
        [id],
      ).then(() => {
        deleted = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(deleted).toBe(false);
      unblock();
      const event = await inserting;
      await deleting;
      expect(
        (await x.db.query<any>(
          "SELECT body,stop FROM company_openwa_automation_events WHERE id=$1",
          [event.id],
        )).rows[0],
      ).toEqual({ body: null, stop: true });
    } finally {
      unblock();
      spy.mockRestore();
    }
  });
  it("rejects a stale job insertion when the source event was redacted after enrollment", async () => {
    await save(graph("whatsapp_locale_azienda_ricevuto"));
    const message = await inbound("Retained only until purge");
    await recordLocalInboundAutomationEvent(x.db, message);
    await tickLocalAutomations(x.db, ctx);
    const job =
      (await x.db.query<any>("SELECT * FROM company_openwa_jobs")).rows[0];
    await x.db.query("DELETE FROM company_openwa_messages WHERE id=$1", [
      message,
    ]);
    const inserted = await x.admin.from("company_openwa_jobs").insert({
      ...job,
      id: crypto.randomUUID(),
      source_key: "stale-after-purge",
      status: "queued",
    });
    expect(inserted.error?.message).toContain("source_unavailable");
    expect(
      (await x.db.query<any>(
        "SELECT * FROM company_openwa_jobs WHERE source_key='stale-after-purge'",
      )).rows,
    ).toHaveLength(0);
  });
  it("recognizes a reply that arrives during provider send before the job is finalized", async () => {
    const f = await save(graph("manuale_whatsapp_locale", true));
    await handleLocalAutomation(x.db, ctx, "automation_run", {
      flow_id: f.flow.id,
      contact_id: CONTACT,
    });
    await tickLocalAutomations(x.db, ctx);
    await dispatchCompanyOpenWaQueue(localAutomationAdmin(x.db, ctx.admin), {
      send: async (job) => {
        await x.admin.from("company_openwa_messages").insert({
          company_id: A,
          session_id: SESSION,
          contact_id: CONTACT,
          chat_id: "393330000000@c.us",
          request_id: job.id,
          provider_msg_id: "out-immediate",
          direction: "outbound",
          status: "sent",
          body: job.body,
        });
        await inbound("Immediate provider reply");
        return { status: 200, body: { ok: true } };
      },
    });
    await due();
    await tickLocalAutomations(x.db, ctx);
    await tickLocalAutomations(x.db, ctx);
    expect(
      (await x.db.query<any>(
        "SELECT status FROM automation_enrollments WHERE flow_id=$1",
        [f.flow.id],
      )).rows[0].status,
    ).toBe("completed");
  });
});
