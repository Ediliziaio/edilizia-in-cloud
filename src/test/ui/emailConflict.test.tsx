import { it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CampaignChanged, CampaignConflict, saveEditorRevision } from "@/components/email-marketing/CampaignConflict";

const db = vi.hoisted(() => ({ from: vi.fn(), insert: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: db }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));

function setup(status = "draft") {
  const row: Record<string,string> = { company_id:"a", id:"c", updated_at:"1", status };
  db.from.mockImplementation(() => ({
    update(payload: Record<string,string>) {
      let matches = true;
      return {
        eq(k:string,v:string) { matches &&= row[k] === v; return this; },
        in(k:string,v:string[]) { matches &&= v.includes(row[k]); return this; },
        select() { return this; },
        maybeSingle() {
          if (!matches) return {data:null};
          Object.assign(row,payload,{updated_at:String(Number(row.updated_at)+1)});
          return {data:{updated_at:row.updated_at}};
        },
      };
    },
    insert:db.insert,
  }));
  return row;
}

it("blocca il secondo editor e i suoi salvataggi in coda", async () => {
  const row = setup();
  const first = {current:"1"}, second = {current:"1"};
  await saveEditorRevision("a","c",first,{name:"Nuova"});
  await expect(saveEditorRevision("a","c",second,{name:"Vecchia"})).rejects.toThrow(CampaignChanged);
  expect(row.name).toBe("Nuova");
  db.from.mockClear();
  await expect(saveEditorRevision("a","c",second,{name:"In coda"})).rejects.toThrow(CampaignChanged);
  expect(db.from).not.toHaveBeenCalled();
  await saveEditorRevision("a","c",first,{name:"Finale"});
  expect(row.name).toBe("Finale");
  expect(first.current).toBe("3");
});

it.each([["a","sending"],["b","draft"]])("protegge azienda e stato %s %s", async (company,status) => {
  const row = setup(status);
  await expect(saveEditorRevision(company,"c",{current:"1"},{name:"X"})).rejects.toThrow(CampaignChanged);
  expect(row.updated_at).toBe("1");
});

it("consente di riprovare il backup senza sovrascrivere la campagna", async () => {
  setup();
  db.insert.mockResolvedValueOnce({error:new Error("offline")}).mockResolvedValueOnce({error:null});
  render(<QueryClientProvider client={new QueryClient()}>
    <CampaignConflict companyId="a" campaignId="c" name="Bozza" kind="blocks" revision={1} read={() => [{id:"x"}]} />
  </QueryClientProvider>);
  fireEvent.click(screen.getByText("Salva versione ora"));
  fireEvent.click(await screen.findByText("Riprova"));
  expect(await screen.findByText("Versione salvata")).toBeTruthy();
  expect(db.from).toHaveBeenLastCalledWith("email_studio_items");
  expect(db.insert).toHaveBeenLastCalledWith({company_id:"a",campaign_id:"c",name:"Bozza",kind:"blocks",content:[{id:"x"}]});
});
