import { describe, expect, it } from "vitest";
import {
  possibiliCopieDrive,riepilogoSpazioDrive,contaFileDrive,creaRicercaDrive,unisciPagineDrive,dataDrive,nomeBreveDrive,formatoDrive,ordinaDrive,
  buildMediaLibraryItem,
  buildDefaultFolderMatchQuery,
  buildMediaLibraryIntegrationCoverage,
  canAccessMediaLibrary,
  combineMediaLibrarySourceBatches,
  createMediaLibraryFolderSlug,
  filterMediaLibraryItemsForPermissions,
  mediaLibraryItemMatchesCustomFolder,
  mediaLibraryItemMatchesTab,
  mediaLibraryItemMatchesSearch,
  pickMediaLibraryDetailItem,
  raggruppaFileDrive,
  resolveMediaLibraryOpenTarget,
  summarizeMediaLibraryItems,
} from "@/lib/mediaLibrary";
import { leggiPagineDrive } from "@/lib/leggiPagineDrive";

const BASE_PERMISSIONS = {
  isAdmin: false,
  canViewOrders: false,
  canViewTickets: false,
  canViewCustomers: false,
  canViewBilling: false,
  canViewPrimaNota: false,
  canViewTesoreria: false,
  canViewCosts: false,
  canViewMarketing: false,
  canViewMarketingContacts: false,
  canViewMarketingOpportunities: false,
  canViewMarketingReports: false,
  canViewMarketingDashboard: false,
  canViewSettingsCustomization: false,
  canViewRenderAi: false,
  canViewWarehouse: false,
  canViewSicurezzaCantiere: false,
  canViewSubappaltatori: false,
  canViewGiornaleLavori: false,
};

describe("media library rules", () => {
  it("grants access to users that can see at least one document-producing area", () => {
    expect(canAccessMediaLibrary({ ...BASE_PERMISSIONS })).toBe(false);
    expect(canAccessMediaLibrary({ ...BASE_PERMISSIONS, canViewMarketingOpportunities: true })).toBe(true);
    expect(canAccessMediaLibrary({ ...BASE_PERMISSIONS, canViewBilling: true })).toBe(true);
    expect(canAccessMediaLibrary({ ...BASE_PERMISSIONS, canViewOrders: true })).toBe(true);
    expect(canAccessMediaLibrary({ ...BASE_PERMISSIONS, isAdmin: true })).toBe(true);
  });

  it("classifies sensitive and operational document types consistently", () => {
    expect(
      buildMediaLibraryItem({
        id: "doc-1",
        source: "ai_analysis",
        fileName: "contratto firmato.pdf",
        docType: "contratto",
        status: "success",
        createdAt: "2026-05-24T08:00:00Z",
        storageBucket: "documenti-smart",
        storagePath: "company/contratto.pdf",
      }),
    ).toMatchObject({
      category: "riservati",
      securityLevel: "confidential",
      areaLabel: "Legale e firme",
    });

    expect(
      buildMediaLibraryItem({
        id: "cmp-1",
        source: "computo",
        fileName: "computo metrico.xlsx",
        docType: "computo_metrico",
        status: "completed",
        createdAt: "2026-05-24T08:00:00Z",
      }),
    ).toMatchObject({
      category: "computi",
      securityLevel: "standard",
      areaLabel: "Computi metrici",
    });

    expect(
      buildMediaLibraryItem({
        id: "img-1",
        source: "attachment",
        fileName: "foto cantiere.jpg",
        docType: "foto_cantiere",
        status: "attached",
        createdAt: "2026-05-24T08:00:00Z",
      }),
    ).toMatchObject({
      category: "foto_media",
      areaLabel: "Cantieri",
    });
  });

  it("routes product sheets, financing documents, computi and render into dedicated drive folders", () => {
    expect(
      buildMediaLibraryItem({
        id: "product-sheet",
        source: "ai_analysis",
        fileName: "scheda prodotto infisso.pdf",
        docType: "scheda_tecnica",
        status: "success",
        createdAt: "2026-05-24T08:00:00Z",
      }),
    ).toMatchObject({ category: "prodotti", areaLabel: "Prodotti", securityLevel: "standard" });

    expect(
      buildMediaLibraryItem({
        id: "finance",
        source: "ai_analysis",
        fileName: "piano finanziario cliente.pdf",
        docType: "tabella_finanziamento",
        status: "success",
        createdAt: "2026-05-24T08:00:00Z",
      }),
    ).toMatchObject({ category: "finanziamenti", areaLabel: "Finanziamenti", securityLevel: "restricted" });

    expect(
      buildMediaLibraryItem({
        id: "render",
        source: "attachment",
        fileName: "render cucina.png",
        docType: "render",
        status: "attached",
        mimeType: "image/png",
        createdAt: "2026-05-24T08:00:00Z",
      }),
    ).toMatchObject({ category: "render", areaLabel: "Render" });
  });

  it("routes email, CRM, quote PDFs, site photos and HR documents into the right drive areas", () => {
    expect(
      buildMediaLibraryItem({
        id: "email-attachment",
        source: "email",
        fileName: "richiesta-cliente.pdf",
        docType: "email_attachment",
        status: "ready",
        createdAt: "2026-05-24T08:00:00Z",
      }),
    ).toMatchObject({ category: "crm", areaLabel: "Email e CRM", securityLevel: "standard" });

    expect(
      buildMediaLibraryItem({
        id: "quote-pdf",
        source: "quote_pdf",
        fileName: "PREV-2026-001.pdf",
        docType: "preventivo_pdf",
        status: "ready",
        createdAt: "2026-05-24T08:00:00Z",
      }),
    ).toMatchObject({ category: "preventivi", areaLabel: "Preventivi" });

    expect(
      buildMediaLibraryItem({
        id: "site-photo",
        source: "site_photo",
        fileName: "foto posa.jpg",
        docType: "foto_cantiere",
        mimeType: "image/jpeg",
        status: "ready",
        createdAt: "2026-05-24T08:00:00Z",
      }),
    ).toMatchObject({ category: "foto_media", areaLabel: "Cantieri" });

    expect(
      buildMediaLibraryItem({
        id: "hr-doc",
        source: "personnel_document",
        fileName: "durc subappaltatore.pdf",
        docType: "documento_subappaltatore",
        status: "ready",
        createdAt: "2026-05-24T08:00:00Z",
      }),
    ).toMatchObject({ category: "riservati", areaLabel: "Personale e accessi", securityLevel: "confidential" });
  });

  it("adds smart drive metadata for author, integration and document history", () => {
    const item = buildMediaLibraryItem({
      id: "analysis-1",
      source: "ai_analysis",
      fileName: "computo bagno.pdf",
      docType: "computo_metrico",
      status: "success",
      createdAt: "2026-05-24T08:00:00Z",
      updatedAt: "2026-05-24T08:03:00Z",
      actorId: "user-1",
      actorLabel: "Giulia Bianchi",
      actionLabel: "Analizzato da AI",
      integrationLabel: "Inbox documenti AI",
      linkedEntityLabel: "Preventivo PREV-001",
      linkedEntityTable: "quotes",
      linkedEntityId: "quote-1",
      metadataFacts: ["Parser: pdf", "Pagine: 8"],
    });

    expect(item).toMatchObject({
      actorId: "user-1",
      actorLabel: "Giulia Bianchi",
      actionLabel: "Analizzato da AI",
      integrationLabel: "Inbox documenti AI",
      linkedEntityId: "quote-1",
      metadataFacts: ["Parser: pdf", "Pagine: 8"],
    });
    expect(item.timeline).toEqual([
      {
        label: "Caricato",
        at: "2026-05-24T08:00:00Z",
        detail: "Giulia Bianchi",
        tone: "neutral",
      },
      {
        label: "Analizzato da AI",
        at: "2026-05-24T08:03:00Z",
        detail: "Inbox documenti AI",
        tone: "success",
      },
    ]);
    expect(mediaLibraryItemMatchesSearch(item, "Giulia")).toBe(true);
    expect(mediaLibraryItemMatchesSearch(item, "Inbox documenti")).toBe(true);
  });

  it("filters media by role-sensitive categories instead of leaking everything", () => {
    const items = [
      buildMediaLibraryItem({
        id: "crm",
        source: "ai_analysis",
        fileName: "preventivo cliente.pdf",
        docType: "preventivo",
        status: "success",
        createdAt: "2026-05-24T08:00:00Z",
      }),
      buildMediaLibraryItem({
        id: "invoice",
        source: "ai_analysis",
        fileName: "fattura.pdf",
        docType: "fattura",
        status: "success",
        createdAt: "2026-05-24T08:00:00Z",
      }),
      buildMediaLibraryItem({
        id: "contract",
        source: "ai_analysis",
        fileName: "contratto.pdf",
        docType: "contratto",
        status: "success",
        createdAt: "2026-05-24T08:00:00Z",
      }),
    ];

    expect(
      filterMediaLibraryItemsForPermissions(items, {
        ...BASE_PERMISSIONS,
        canViewMarketingOpportunities: true,
      }).map((item) => item.id),
    ).toEqual(["crm"]);

    expect(
      filterMediaLibraryItemsForPermissions(items, {
        ...BASE_PERMISSIONS,
        canViewMarketing: true,
      }).map((item) => item.id),
    ).toEqual(["crm"]);

    expect(
      filterMediaLibraryItemsForPermissions(items, {
        ...BASE_PERMISSIONS,
        canViewBilling: true,
      }).map((item) => item.id),
    ).toEqual(["invoice"]);

    expect(
      filterMediaLibraryItemsForPermissions(items, {
        ...BASE_PERMISSIONS,
        isAdmin: true,
      }).map((item) => item.id),
    ).toEqual(["crm", "invoice", "contract"]);
  });

  it("infers generic attachment visibility from the linked operational entity", () => {
    const orderAttachment = buildMediaLibraryItem({
      id: "order-attachment",
      source: "attachment",
      fileName: "verbale sopralluogo.pdf",
      docType: null,
      status: "attached",
      createdAt: "2026-05-24T08:00:00Z",
      linkedEntityLabel: "Commessa Milano",
      linkedEntityTable: "orders",
    });

    const invoiceAttachment = buildMediaLibraryItem({
      id: "invoice-attachment",
      source: "attachment",
      fileName: "fattura fornitore.pdf",
      docType: null,
      status: "attached",
      createdAt: "2026-05-24T08:00:00Z",
      linkedEntityLabel: "Fattura",
      linkedEntityTable: "invoices",
    });

    const opportunityAttachment = buildMediaLibraryItem({
      id: "opportunity-attachment",
      source: "attachment",
      fileName: "brief cliente.pdf",
      docType: null,
      status: "attached",
      createdAt: "2026-05-24T08:00:00Z",
      linkedEntityLabel: "Opportunita",
      linkedEntityTable: "opportunities",
    });

    expect(orderAttachment).toMatchObject({ category: "cantieri", areaLabel: "Cantieri" });
    expect(invoiceAttachment).toMatchObject({ category: "fiscale", areaLabel: "Finanza" });
    expect(opportunityAttachment).toMatchObject({ category: "crm", areaLabel: "CRM" });

    expect(
      filterMediaLibraryItemsForPermissions([orderAttachment], {
        ...BASE_PERMISSIONS,
        canViewMarketingOpportunities: true,
      }),
    ).toEqual([]);

    expect(
      filterMediaLibraryItemsForPermissions([invoiceAttachment], {
        ...BASE_PERMISSIONS,
        canViewBilling: true,
      }).map((item) => item.id),
    ).toEqual(["invoice-attachment"]);
  });

  it("keeps the manual cleanup queue focused on unresolved documents", () => {
    const linkedReady = buildMediaLibraryItem({
      id: "linked-ready",
      source: "attachment",
      fileName: "foto cantiere.jpg",
      docType: "foto_cantiere",
      status: "attached",
      createdAt: "2026-05-24T08:00:00Z",
      linkedEntityLabel: "Commessa Milano",
      linkedEntityTable: "orders",
    });

    const unlinkedAi = buildMediaLibraryItem({
      id: "unlinked-ai",
      source: "ai_analysis",
      fileName: "documento da sistemare.pdf",
      docType: "documento_generico",
      status: "success",
      createdAt: "2026-05-24T08:00:00Z",
    });

    const warning = buildMediaLibraryItem({
      id: "warning",
      source: "ai_analysis",
      fileName: "listino incerto.pdf",
      docType: "listino_prezzi",
      status: "review_required",
      createdAt: "2026-05-24T08:00:00Z",
    });

    expect(mediaLibraryItemMatchesTab(linkedReady, "da_classificare")).toBe(false);
    expect(mediaLibraryItemMatchesTab(unlinkedAi, "da_classificare")).toBe(true);
    expect(mediaLibraryItemMatchesTab(warning, "da_classificare")).toBe(true);
    expect(mediaLibraryItemMatchesTab(linkedReady, "collegati")).toBe(true);
  });

  it("keeps loading successful source batches when another archive source fails", () => {
    const ready = buildMediaLibraryItem({
      id: "ready",
      source: "computo",
      fileName: "computo pronto.pdf",
      docType: "computo_metrico",
      status: "completed",
      createdAt: "2026-05-24T08:00:00Z",
    });

    const result = combineMediaLibrarySourceBatches([
      { label: "Analisi AI", items: [], errorMessage: "permission denied" },
      { label: "Computi", items: [ready] },
      { label: "Allegati", items: [], errorMessage: null },
    ]);

    expect(result.items.map((item) => item.id)).toEqual(["ready"]);
    expect(result.warnings).toEqual(["Analisi AI: permission denied"]);
  });

  it("summarizes integration coverage so EiC Drive exposes missing upload pipelines", () => {
    const items = [
      buildMediaLibraryItem({
        id: "ai",
        source: "ai_analysis",
        fileName: "documento.pdf",
        docType: "documento_generico",
        status: "success",
        createdAt: "2026-05-24T08:00:00Z",
      }),
      buildMediaLibraryItem({
        id: "email",
        source: "email",
        fileName: "allegato email.pdf",
        docType: "email_attachment",
        status: "ready",
        createdAt: "2026-05-24T08:00:00Z",
      }),
      buildMediaLibraryItem({
        id: "render",
        source: "render",
        fileName: "render bagno.png",
        docType: "render",
        status: "completed",
        createdAt: "2026-05-24T08:00:00Z",
      }),
    ];

    const coverage = buildMediaLibraryIntegrationCoverage(items);
    const byKey = new Map(coverage.map((source) => [source.key, source]));

    expect(byKey.get("ai-inbox")).toMatchObject({ state: "connected", count: 1 });
    expect(byKey.get("email")).toMatchObject({ state: "connected", count: 1 });
    expect(byKey.get("render")).toMatchObject({ state: "connected", count: 1 });
    expect(byKey.get("firma-preventivi")).toMatchObject({ state: "missing", count: 0 });
  });

  it("knows whether a drive document opens from storage, external URL or still needs recovery", () => {
    const storageItem = buildMediaLibraryItem({
      id: "storage",
      source: "attachment",
      fileName: "contratto.pdf",
      docType: "contratto",
      status: "attached",
      createdAt: "2026-05-24T08:00:00Z",
      storageBucket: "documenti-smart",
      storagePath: "company/contratto.pdf",
    });
    const externalItem = buildMediaLibraryItem({
      id: "external",
      source: "render",
      fileName: "render finale.png",
      docType: "render",
      status: "completed",
      createdAt: "2026-05-24T08:00:00Z",
      externalUrl: "https://cdn.example.com/render.png",
    });
    const missingItem = buildMediaLibraryItem({
      id: "missing",
      source: "attachment",
      fileName: "orfano.pdf",
      docType: "documento_generico",
      status: "ready",
      createdAt: "2026-05-24T08:00:00Z",
    });

    expect(resolveMediaLibraryOpenTarget(storageItem)).toEqual({
      kind: "storage",
      storageBucket: "documenti-smart",
      storagePath: "company/contratto.pdf",
    });
    expect(resolveMediaLibraryOpenTarget(externalItem)).toEqual({
      kind: "external",
      url: "https://cdn.example.com/render.png",
    });
    expect(resolveMediaLibraryOpenTarget(missingItem)).toEqual({ kind: "missing" });
  });

  it("selects details only from the currently filtered view", () => {
    const invoice = buildMediaLibraryItem({
      id: "invoice",
      source: "ai_analysis",
      fileName: "fattura.pdf",
      docType: "fattura",
      status: "success",
      createdAt: "2026-05-24T09:00:00Z",
    });

    expect(pickMediaLibraryDetailItem([invoice], "quote")?.id).toBe("invoice");
    expect(pickMediaLibraryDetailItem([], "quote")).toBeNull();
  });

  it("matches search across file name, type, area and linked entity", () => {
    const item = buildMediaLibraryItem({
      id: "linked-computo",
      source: "computo",
      fileName: "01_COMPUTO CINISELLO.pdf",
      docType: "computo_metrico",
      status: "completed",
      createdAt: "2026-05-24T08:00:00Z",
      linkedEntityLabel: "Ristrutturazione bagno piano primo",
      linkedEntityTable: "quotes",
    });

    expect(mediaLibraryItemMatchesSearch(item, "")).toBe(true);
    expect(mediaLibraryItemMatchesSearch(item, "cinisello")).toBe(true);
    expect(mediaLibraryItemMatchesSearch(item, "computo_metrico")).toBe(true);
    expect(mediaLibraryItemMatchesSearch(item, "preventivi")).toBe(true);
    expect(mediaLibraryItemMatchesSearch(item, "bagno")).toBe(true);
    expect(mediaLibraryItemMatchesSearch(item, "fattura")).toBe(false);
  });

  it("matches user folders through smart keywords without leaking empty folders", () => {
    const product = buildMediaLibraryItem({
      id: "product",
      source: "ai_analysis",
      fileName: "scheda tecnica pompa di calore.pdf",
      docType: "scheda_tecnica",
      status: "success",
      createdAt: "2026-05-24T08:00:00Z",
    });
    const invoice = buildMediaLibraryItem({
      id: "invoice",
      source: "ai_analysis",
      fileName: "fattura fornitore.pdf",
      docType: "fattura",
      status: "success",
      createdAt: "2026-05-24T08:00:00Z",
    });

    expect(buildDefaultFolderMatchQuery("Prodotti")).toContain("scheda prodotto");
    expect(createMediaLibraryFolderSlug("Schede prodotti")).toMatch(/^schede-prodotti-[a-z0-9]+$/);
    expect(mediaLibraryItemMatchesCustomFolder(product, { name: "Prodotti", matchQuery: "scheda tecnica, catalogo" })).toBe(true);
    expect(mediaLibraryItemMatchesCustomFolder(invoice, { name: "Prodotti", matchQuery: "scheda tecnica, catalogo" })).toBe(false);
    expect(mediaLibraryItemMatchesCustomFolder(product, { name: "Cartella vuota", matchQuery: "" })).toBe(false);
  });

  it("summarizes drive state for KPI cards and cleanup queues", () => {
    const items = [
      buildMediaLibraryItem({
        id: "ready",
        source: "ai_analysis",
        fileName: "preventivo.pdf",
        docType: "preventivo",
        status: "success",
        createdAt: "2026-05-24T08:00:00Z",
      }),
      buildMediaLibraryItem({
        id: "review",
        source: "ai_analysis",
        fileName: "listino.pdf",
        docType: "listino_prezzi",
        status: "review_required",
        createdAt: "2026-05-24T08:00:00Z",
      }),
      buildMediaLibraryItem({
        id: "linked",
        source: "attachment",
        fileName: "foto.jpg",
        docType: "foto_cantiere",
        status: "attached",
        createdAt: "2026-05-24T08:00:00Z",
        linkedEntityLabel: "Commessa Milano",
      }),
    ];

    expect(summarizeMediaLibraryItems(items)).toMatchObject({
      total: 3,
      aiInbox: 2,
      reviewRequired: 1,
      linked: 1,
      reserved: 0,
    });
  });
});


describe("ricerca nell’archivio Drive", () => {
  it("trova anche i riferimenti più vecchi oltre la prima pagina", async () => {
    const files = ["Capitolato", "Verbale", "Révisione O-0043 di Rossi"].map((fileName, index) =>
      buildMediaLibraryItem({ id: String(index), source: "attachment", fileName, docType: "documento_generico" }));
    const pagina = async (da: number, a: number) => ({ data: files.slice(da, a + 1), error: null as null });
    const prima = await leggiPagineDrive(pagina, 2);
    expect(prima.altre).toBe(true);
    const completa = await leggiPagineDrive(pagina, 2, true);
    expect(completa.altre).toBe(false);
    expect(completa.data.filter(file => mediaLibraryItemMatchesSearch(file, "rossi revisione O/0043"))).toEqual([files[2]]);
  });

  it("conserva le righe già disponibili se una fonte si interrompe", async () => {
    const error = { message: "Timeout" };
    const errore = await leggiPagineDrive(async da =>
      da === 0 ? { data: [{ id: "primo" }], error: null } : { data: null, error }, 1, true);
    expect(errore).toEqual({ data: [{ id: "primo" }], error, altre: false });
  });

  it("riunisce le origini dello stesso oggetto e conserva i file omonimi", () => {
    const base = { fileName: "Verbale.pdf", docType: "documento_generico", storageBucket: "documenti-smart" };
    const analisi = buildMediaLibraryItem({ ...base, id: "analisi", source: "ai_analysis", storagePath: "verbale-a", linkedEntityLabel: "Pratica 7" });
    const commessa = buildMediaLibraryItem({ ...base, id: "commessa", source: "attachment", storagePath: "verbale-a", linkedEntityId: "commessa-1" });
    const omonimo = buildMediaLibraryItem({ ...base, id: "omonimo", source: "attachment", storagePath: "verbale-b" });
    expect(raggruppaFileDrive([analisi, commessa, omonimo]).map(file => file.id)).toEqual(["commessa", "omonimo"]);
    const risultati = raggruppaFileDrive([analisi, commessa, omonimo], file => mediaLibraryItemMatchesSearch(file, "Pratica 7"));
    expect(risultati).toHaveLength(1);
    expect(risultati[0]).toMatchObject({ id: "commessa", origins: [analisi.integrationLabel, commessa.integrationLabel] });
  });
});

it("Drive usa la data italiana e mantiene il nome originale per ricerca e apertura",()=>{
  expect(dataDrive("2026-03-29T22:15:00Z")).toBe("2026-03-30");
  expect(dataDrive("2026-12-01")).toBe("2026-12-01");
  expect(dataDrive(null)).toBe("");
  const file=buildMediaLibraryItem({id:"foto",source:"site_photo",fileName:"3f35353c-c68f-423f-a72c-56480559dd2c-foto-2.heic",status:"ready"});
  expect(nomeBreveDrive(file.fileName)).toBe("foto-2.heic");
  expect(formatoDrive(file)).toBe("Immagini");
  expect(mediaLibraryItemMatchesSearch(file,"3f35353c")).toBe(true);
  const secondo={...file,id:"2",fileName:"foto-10.heic",fileSize:900};
  const items=[secondo,file];
  expect(ordinaDrive(items,"nome")[0]).toBe(file);
  expect(ordinaDrive(items,"peso")[0]).toBe(secondo);
  expect(items[0]).toBe(secondo);
});

it("mantiene tutte le origini ricercabili anche dopo il completamento dell’archivio",()=>{
  const a=buildMediaLibraryItem({id:"a",source:"attachment",fileName:"foto.jpg",storageBucket:"foto",storagePath:"a.jpg",linkedEntityId:"1"});
  const b:typeof a={...a,id:"b",fileName:"Pràtica 120",linkedEntityId:null};
  const elenco=unisciPagineDrive([a],[a,b]);
  expect(elenco).toHaveLength(2);
  expect(contaFileDrive(elenco)).toBe(1);
  const cerca=creaRicercaDrive(elenco,"Immagini","recenti");
  expect(cerca("pratica 120")).toEqual(cerca("foto"));
  expect(cerca("pratica 120")).toHaveLength(1);
  expect(cerca("assente")).toHaveLength(0);
});

it("legge solo la coda della fonte e termina se la pagina si ripete",async()=>{
  const chiamate:number[]=[];
  const esito=await leggiPagineDrive(async da=>{
    chiamate.push(da);
    return {data:[{id:"a"},{id:"b"}],error:null};
  },2,true,undefined,80);
  expect(chiamate).toEqual([80,82]);
  expect(esito.data).toHaveLength(2);
  expect(esito.error).toBeTruthy();
});

it("conserva risultati esatti restringendo, cancellando e cambiando la ricerca",()=>{
  const righe=["Città di Roma","Cantù","Roma 24","Relazione"].map((fileName,i)=>buildMediaLibraryItem({id:String(i),source:"attachment",fileName}));
  const cerca=creaRicercaDrive(righe,"","recenti");
  for (const q of ["c","ci","citta","citta roma","c","cant","", "roma","roma 24","roma 25","rel"]) {
    expect(cerca(q)).toEqual(righe.filter(r=>mediaLibraryItemMatchesSearch(r,q)));
  }
});

it("esclude dimensioni ignote dalle copie e separa le dimensioni note",()=>{
  const righe=[12,13,12,null,null].map((fileSize,i)=>buildMediaLibraryItem({id:String(i),source:"attachment",fileName:"Prova.pdf",fileSize}));
  expect(possibiliCopieDrive(righe).map(r=>r.id)).toEqual(["0","2"]);
  expect(riepilogoSpazioDrive(righe)).toEqual({totale:37,ignoti:2,gruppi:[["PDF",37]]});
});
