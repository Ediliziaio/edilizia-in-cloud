import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// Exercise the actual CRM submit closure in isolation; a full contact screen
// also imports unrelated calendars, invoice and enrichment modules.
const source = readFileSync(
  "src/pages/azienda/marketing/MarketingContactDetail.tsx",
  "utf8",
);
const start = source.indexOf("  const sendWaLocale = async () => {");
const end = source.indexOf("\n  };", start) + 5;
const body = source.slice(start, end).replace(
  "effectiveCompany!.id",
  "effectiveCompany.id",
);
async function exercise(
  { failFirst = false, allowed = true, recordOnly = false }: {
    failFirst?: boolean;
    allowed?: boolean;
    recordOnly?: boolean;
  } = {},
) {
  const script = `let messageText='Ciao',waLocaleSending=false,failed=false;
 const contact={phone:'+393331111111'},companyWa={data:{record_only:${recordOnly},sessions:[{id:'s',state:'connected'}]}},effectiveCompany={id:'a'},id='contact',companyWaRequest={current:null},companyWaInFlight={current:false},companyWaScope={current:{companyId:'a',contactId:'contact'}},isPlatformContext=false,canSendCompanyLocal=${allowed},requests=[];
 const setWaLocaleSending=v=>waLocaleSending=v,setMessageText=v=>messageText=typeof v==='function'?v(messageText):v,toast={success:()=>{},error:()=>{}},tr=x=>x,queryClient={invalidateQueries:()=>{}};
 const companyWaInvoke=async(a,c,p)=>{requests.push(p.request_id);if(${failFirst}&&!failed){failed=true;throw new Error('timeout');}return {ok:true};};
 ${body}
 await sendWaLocale();messageText='Ciao';await sendWaLocale();return requests;`;
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  return new AsyncFunction(script)();
}
describe("CRM WhatsApp QR Code request identity", () => {
  it("uses a fresh request id for an intentional identical next message after success", async () => {
    const ids = await exercise();
    expect(ids).toHaveLength(2);
    expect(ids[0]).not.toBe(ids[1]);
  });
  it("keeps the same request id when an unchanged request is retried after a timeout", async () => {
    const ids = await exercise({ failFirst: true });
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
  });
  it("does not send for a viewer without an edit permission", async () => {
    expect(await exercise({ allowed: false })).toHaveLength(0);
  });
  it("does not send generically for a record-only operator", async () => {
    expect(await exercise({ allowed: true, recordOnly: true })).toHaveLength(0);
  });
  it("guards both conversation entry points with the company feature state", () => {
    const inbox = readFileSync(
      "src/pages/azienda/conversazioni/ConversazioniInbox.tsx",
      "utf8",
    );
    expect(inbox).toContain("companyWhatsappInboxAccess(companyId, localWaState.data, localPermissions)");
    expect(inbox).toContain("showCompanyLocal && localAccess.canRead");
    expect(inbox).toContain("canSend={localAccess.canSend}");
    expect(inbox).not.toContain("localPermissions.canEditMarketing ||");
  });
});

describe("CRM WhatsApp QR Code default and scope", () => {
  it("retains the configured Locale default for a telephone contact and email for an email-only contact", () => {
    const reset = source.match(
      /setMessageChannel\(!contact\.phone && contact\.email \? "email" : (?:"whatsapp"|null)\);/,
    )?.[0];
    const derived = source.match(
      /const preferLocal = .*;\s*const messageChannel = .*;/,
    )?.[0];
    expect(reset).toBeTruthy();
    expect(derived).toBeTruthy();
    const evaluate = new Function(
      "contact",
      "preferred",
      "recordOnly",
      `let selectedMessageChannel='sms';const setMessageChannel=v=>selectedMessageChannel=v;const companyWa={data:{preferred_provider:preferred,record_only:recordOnly}};${reset}${derived}return messageChannel;`,
    );
    expect(
      evaluate({ phone: "+393331111111", email: "a@example.test" }, "openwa"),
    ).toBe("whatsapp_locale");
    expect(evaluate({ phone: "+393331111111" }, "meta")).toBe("whatsapp");
    expect(evaluate({ phone: "+393331111111" }, "openwa", true)).toBe(
      "whatsapp",
    );
    const retainExplicit = new Function(
      `const selectedMessageChannel='whatsapp_locale';const companyWa={data:{preferred_provider:'openwa',record_only:true}};${derived}return messageChannel;`,
    );
    expect(retainExplicit()).toBe("whatsapp_locale");
    expect(evaluate({ phone: null, email: "a@example.test" }, "openwa")).toBe(
      "email",
    );
  });
  it("does not clear an identical draft after navigation to a different contact during an in-flight send", async () => {
    const script = `let messageText='Ciao',waLocaleSending=false;
    const contact={phone:'+393331111111'},companyWa={data:{sessions:[{id:'s',state:'connected'}]}},effectiveCompany={id:'a'},id='contact-a',companyWaRequest={current:null},companyWaInFlight={current:false},companyWaScope={current:{companyId:'a',contactId:'contact-a'}},isPlatformContext=false,canSendCompanyLocal=true;
    const setWaLocaleSending=v=>waLocaleSending=v,setMessageText=v=>messageText=typeof v==='function'?v(messageText):v,toast={success:()=>{},error:()=>{}},tr=x=>x,queryClient={invalidateQueries:()=>{}};
    let finish;const companyWaInvoke=()=>new Promise(r=>finish=()=>r({ok:true}));
    ${body}
    const pending=sendWaLocale();companyWaScope.current={companyId:'a',contactId:'contact-b'};messageText='Ciao';finish();await pending;return messageText;`;
    const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
    expect(await new AsyncFunction(script)()).toBe("Ciao");
  });
});
