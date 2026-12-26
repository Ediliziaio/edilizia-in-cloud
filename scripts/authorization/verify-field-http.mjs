/** Only the caller's synthetic DB and loopback RPC client are accepted. */
export async function verifyFieldHttp(db, rpc, check, api) {
  const A = "a0000000-0000-4000-8000-000000000001",
    B = "a0000000-0000-4000-8000-000000000002",
    U = "70000000-0000-4000-8000-000000000001";
  const O = "70000000-0000-4000-8000-000000000002",
    F = "70000000-0000-4000-8000-000000000003",
    F2 = "70000000-0000-4000-8000-000000000004",
    E = "70000000-0000-4000-8000-000000000005",
    OB = "70000000-0000-4000-8000-000000000006",
    S = "70000000-0000-4000-8000-000000000007",
    S2 = "70000000-0000-4000-8000-000000000008";
  await db.query("INSERT INTO profiles(id,company_id) VALUES($1,$2)", [U, A]);
  await db.query("INSERT INTO user_roles VALUES($1,'employee')", [U]);
  await db.query(
    "INSERT INTO staff_permissions(user_id,company_id,must_change_password) VALUES($1,$2,false)",
    [U, A],
  );
  await db.query("INSERT INTO orders(id,company_id) VALUES($1,$3),($2,$4)", [
    O,
    OB,
    A,
    B,
  ]);
  await db.query(
    "INSERT INTO order_work_phases(id,company_id,order_id,name,position,importo_venduto) VALUES($1,$3,$4,$5,0,12345),($2,$3,$4,$6,1,67890)",
    [F, F2, A, O, "Fase assegnata", "Altra fase"],
  );
  await db.query(
    "INSERT INTO employees(id,company_id,user_id) VALUES($1,$2,$3)",
    [E, A, U],
  );
  await db.query(
    "INSERT INTO order_employees(order_id,employee_id,phase_id) VALUES($1,$2,$3)",
    [O, E, F],
  );
  await db.query(
    "INSERT INTO order_campo_assignments(company_id,order_id,user_id,da_lavori) VALUES($1,$2,$3,true)",
    [A, O, U],
  );
  await db.query(
    "INSERT INTO private.authorization_test_field_source(company_id,visible) VALUES($1,true),($2,true)",
    [A, B],
  );
  await db.query(
    "INSERT INTO order_work_subphases(id,phase_id,name) VALUES($1,$3,'Posa'),($2,$4,'Finitura')",
    [S, S2, F, F2],
  );
  await db.query(
    "INSERT INTO order_work_phase_voci(company_id,order_id,phase_id,subphase_id,quantita,unita) VALUES($1,$2,$3,$5,2,'m²'),($1,$2,$3,$5,3,'m²'),($1,$2,$4,$6,7,'kg')",
    [A, O, F, F2, S, S2],
  );
  const child = (name) =>
    rpc(`authorization_field_${name}`, { _order: O }, { subject: U });
  const read = (order = O) =>
    rpc("authorization_field_phases", { _order: order }, { subject: U });
  const existingPhases = () =>
    rpc("campo_mie_fasi", { p_order_id: O }, { subject: U });
  const existingQuantities = () =>
    rpc("campo_quantita_sottofasi", { p_order_id: O }, { subject: U });
  const existingRole = () =>
    rpc("campo_mio_ruolo", { p_order_id: O }, { subject: U });
  const quantitySignature = (rows) =>
    rows
      .map((row) => JSON.stringify([row.subphase_id, row.quantita, row.unita]))
      .sort()
      .join("\n");
  const progress = (extra = {}) =>
    rpc(
      "authorization_field_progress",
      { _company: A, _limit: 1, ...extra },
      { subject: U },
    );
  const progressChildren = (extra = {}) =>
    rpc(
      "authorization_field_progress_subphases",
      { _company: A, _phases: [F, F2], _limit: 1, ...extra },
      { subject: U },
    );
  const policy = (decision) =>
    JSON.stringify({
      version: 1,
      actions: {
        "trasversale.5.2": { decision, scope: "assigned" },
        "trasversale.5.3": { decision, scope: "assigned" },
      },
    });
  const inherited = await read();
  const sitePage = (extra = {}, identity = { subject: U }) =>
    rpc(
      "authorization_field_sites",
      { _company: A, _limit: 1, ...extra },
      identity,
    );
  const inheritedSites = await sitePage();
  const headers = (extra = {}, identity = { subject: U }) =>
    rpc(
      "authorization_field_site_headers",
      { _company: A, _orders: [O], ...extra },
      identity,
    );
  const inheritedHeaders = await headers();
  check(
    "Inherited progress headers keep the original four-field protected projection",
    inheritedHeaders.status === 200 &&
      inheritedHeaders.data.length === 1 &&
      inheritedHeaders.data[0].id === O &&
      Object.keys(inheritedHeaders.data[0]).length === 4,
  );
  check(
    "Unified site headers retain the native assignment sources and omit amounts",
    inheritedSites.status === 200 &&
      inheritedSites.data.mode === "inherit" &&
      inheritedSites.data.rows.length === 1 &&
      inheritedSites.data.rows[0].id === O &&
      inheritedSites.data.rows[0].sources.length === 2 &&
      !("reserved_amount" in inheritedSites.data.rows[0].order) &&
      !("commercial_pipeline_id" in inheritedSites.data.rows[0].order),
  );
  const anonymousSites = await sitePage({}, { anonymous: true });
  check(
    "Anonymous callers cannot request operational site headers",
    anonymousSites.status === 401 || anonymousSites.status === 403,
  );
  const unboundedSites = await rpc(
    "authorization_field_sites_override",
    { _company: A, _order: null, _after: null, _limit: null },
    { subject: U },
  );
  check(
    "The directly callable site helper also rejects an unbounded page",
    unboundedSites.status === 400 && unboundedSites.data.code === "22023",
  );
  await db.query(
    "UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['assigned'] WHERE action_id='trasversale.5.1'",
  );
  await db.query(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
    [
      JSON.stringify({
        version: 1,
        actions: {
          "trasversale.5.1": { decision: "allow", scope: "assigned" },
        },
      }),
      U,
      A,
    ],
  );
  await db.query(
    "UPDATE private.authorization_test_field_source SET visible=false WHERE company_id=$1",
    [A],
  );
  const assignedSites = await sitePage();
  const assignedHeaders = await headers();
  check(
    "Assigned progress headers remain operational without opening the private commercial source",
    assignedHeaders.status === 200 &&
      assignedHeaders.data.length === 1 &&
      assignedHeaders.data[0].id === O &&
      Object.keys(assignedHeaders.data[0]).length === 4,
  );
  const nativeAssignedSites = await rpc(
    "programmazione_miei_cantieri",
    {},
    { subject: U },
  );
  check(
    "The old scheduling endpoint shares the explicit operational header boundary",
    nativeAssignedSites.status === 200 &&
      nativeAssignedSites.data.length === 1 &&
      nativeAssignedSites.data[0].id === O &&
      nativeAssignedSites.data[0].user_id === U &&
      !("reserved_amount" in nativeAssignedSites.data[0]),
  );
  const hiddenRawOrders = await api("orders?select=id", { subject: U });
  check(
    "A positive operational header does not grant raw private-source order rows",
    hiddenRawOrders.status === 200 && hiddenRawOrders.data.length === 0,
  );
  check(
    "An explicit operational site header does not require the private CRM source",
    assignedSites.status === 200 &&
      assignedSites.data.mode === "assigned" &&
      assignedSites.data.rows.length === 1 &&
      assignedSites.data.rows[0].id === O &&
      assignedSites.data.rows[0].sources[0].kind === "operational" &&
      assignedSites.data.rows[0].is_capocantiere === false,
  );
  const foreignSite = await sitePage({ _company: B });
  check(
    "A foreign tenant cannot receive a site header from a persisted company rule",
    foreignSite.status === 200 && foreignSite.data.rows.length === 0,
  );
  await db.query(
    "UPDATE staff_permissions SET action_permissions=jsonb_set(action_permissions,'{actions,trasversale.5.1,decision}','\"deny\"') WHERE user_id=$1 AND company_id=$2",
    [U, A],
  );
  const deniedSites = await sitePage();
  const deniedHeaders = await headers();
  check(
    "A direct progress-header read cannot bypass a saved site denial",
    deniedHeaders.status === 403 && deniedHeaders.data.code === "42501",
  );
  const boundedHeaders = await headers({ _orders: null });
  check(
    "Progress headers reject an unbounded identifier set",
    boundedHeaders.status === 400 && boundedHeaders.data.code === "22023",
  );
  const reportPreflight = await rpc(
    "authorization_field_report_preflight",
    { _company: A, _order: O },
    { subject: U },
  );
  check(
    "Report assignment eligibility does not require the denied site-header read",
    reportPreflight.status === 200 &&
      reportPreflight.data.assigned === true &&
      reportPreflight.data.actor === U &&
      reportPreflight.data.company === A &&
      reportPreflight.data.order === O &&
      Object.keys(reportPreflight.data).length === 4,
  );
  const foreignReportPreflight = await rpc(
    "authorization_field_report_preflight",
    { _company: B, _order: OB },
    { subject: U },
  );
  check(
    "A persisted foreign rule cannot replace company membership in report preflight",
    foreignReportPreflight.status === 403,
  );
  const nullReportPreflight = await rpc(
    "authorization_field_report_preflight",
    { _company: A, _order: null },
    { subject: U },
  );
  check(
    "Report preflight rejects an unbounded order",
    nullReportPreflight.status === 400 &&
      nullReportPreflight.data.code === "22023",
  );
  const anonymousReportPreflight = await rpc(
    "authorization_field_report_preflight",
    { _company: A, _order: O },
    { anonymous: true },
  );
  check(
    "Anonymous report preflight remains unavailable",
    [401, 403].includes(anonymousReportPreflight.status),
  );
  const nativeDeniedSites = await rpc(
    "programmazione_miei_cantieri",
    {},
    { subject: U },
  );
  check(
    "The old scheduling endpoint cannot bypass an explicit operational site denial",
    nativeDeniedSites.status === 403 && nativeDeniedSites.data.code === "42501",
  );
  const futureDeniedSites = await rpc(
    "programmazione_miei_cantieri",
    { p_giorno: "2030-01-01" },
    { subject: U },
  );
  check(
    "A different schedule date cannot bypass the current site denial",
    futureDeniedSites.status === 403 && futureDeniedSites.data.code === "42501",
  );
  await db.query(
    "UPDATE private.authorization_test_field_source SET visible=true WHERE company_id=$1",
    [A],
  );
  const deniedRawOrders = await api("orders?select=id", { subject: U });
  check(
    "Direct order REST reads honor the operational denial even when native source RLS permits them",
    deniedRawOrders.status === 200 && deniedRawOrders.data.length === 0,
  );
  check(
    "An explicit site denial is an authorization error without a legacy projection",
    deniedSites.status === 403 && deniedSites.data.code === "42501",
  );
  await db.query(
    "UPDATE staff_permissions SET action_permissions=NULL WHERE user_id=$1 AND company_id=$2",
    [U, A],
  );
  await db.query(
    "UPDATE private.authorization_actions SET binding_ready=false,scope_options=ARRAY['legacy'] WHERE action_id='trasversale.5.1'",
  );
  await db.query(
    "UPDATE private.authorization_test_field_source SET visible=true WHERE company_id=$1",
    [A],
  );
  const oldInherited = await existingPhases();
  const roleInherited = await existingRole();
  check(
    "Existing role RPC retains the inherited responsibility source",
    roleInherited.status === 200 &&
      roleInherited.data.esiste_capo === true &&
      roleInherited.data.capocantiere === false,
  );
  check(
    "Existing phase timeline retains its inherited rows and team metadata",
    oldInherited.status === 200 &&
      oldInherited.data.length === 2 &&
      oldInherited.data.every((row) => row.squadra === "Legacy team"),
  );
  check(
    "Field facade inherits native RLS-visible phases",
    inherited.status === 200 && inherited.data.length === 2,
  );
  const firstProgress = await progress();
  const nextProgress = await progress({
    _after_position: firstProgress.data.next.position,
    _after_id: firstProgress.data.next.id,
  });
  check(
    "Progress pagination inherits ordered native RLS without duplicate rows",
    firstProgress.status === 200 &&
      firstProgress.data.rows[0].id === F &&
      nextProgress.status === 200 &&
      nextProgress.data.rows[0].id === F2 &&
      nextProgress.data.next === null,
  );
  const invalidProgress = await progress({ _limit: 1001 });
  check(
    "Oversized progress pages are rejected before reading data",
    invalidProgress.status === 400 && invalidProgress.data.code === "22023",
  );
  const childInherited = await child("subphases");
  const firstChildren = await progressChildren();
  const secondChildren = await progressChildren({
    _after_position: firstChildren.data.next.position,
    _after_id: firstChildren.data.next.id,
  });
  check(
    "Progress children retain native RLS and deterministic continuation",
    firstChildren.status === 200 &&
      firstChildren.data.rows[0].id === S &&
      secondChildren.status === 200 &&
      secondChildren.data.rows[0].id === S2 &&
      secondChildren.data.next === null,
  );
  const emptyChildren = await progressChildren({ _phases: [] });
  check(
    "Empty progress parent lists never mean all company phases",
    emptyChildren.status === 200 &&
      emptyChildren.data.rows.length === 0 &&
      emptyChildren.data.next === null,
  );
  const invalidChildren = await progressChildren({ _phases: null });
  check(
    "Null progress parent bounds are rejected explicitly",
    invalidChildren.status === 400 && invalidChildren.data.code === "22023",
  );
  check(
    "Child facade inherits parent/child RLS",
    childInherited.status === 200 && childInherited.data.length === 2,
  );
  await db.query(
    "UPDATE private.authorization_test_field_source SET children_visible=false WHERE company_id=$1",
    [A],
  );
  const hiddenChild = await child("subphases");
  check(
    "Child-only RLS denial is preserved",
    hiddenChild.status === 200 && hiddenChild.data.length === 0,
  );
  const quantityInherited = await child("quantities");
  const oldQuantityInherited = await existingQuantities();
  check(
    "Existing quantity RPC retains native inherited totals",
    oldQuantityInherited.status === 200 &&
      quantitySignature(oldQuantityInherited.data) ===
        quantitySignature(quantityInherited.data),
  );
  check(
    "Quantity facade preserves the native quantity RPC",
    quantityInherited.status === 200 &&
      quantityInherited.data.length === 2 &&
      quantityInherited.data[0].quantita === 5,
  );
  await db.query(
    "UPDATE private.authorization_test_field_source SET visible=false WHERE company_id=$1",
    [A],
  );
  const hidden = await read();
  check(
    "Invoker field facade preserves an inherited source denial",
    hidden.status === 200 && hidden.data.length === 0,
  );
  await db.query(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2",
    [policy("allow"), U],
  );
  const unready = await read();
  check(
    "Unready field binding cannot enable an override",
    unready.status === 403 && unready.data.code === "42501",
  );
  // Test the projection in isolation; production binding stays unready until
  // the complete field contract (old readers/report/storage) has passed.
  await db.query(
    "UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['assigned'] WHERE action_id IN('trasversale.5.2','trasversale.5.3')",
  );
  const assignedProgress = await progress();
  check(
    "Paged progress reads expose only the authoritative assigned phase",
    assignedProgress.status === 200 &&
      assignedProgress.data.rows.length === 1 &&
      assignedProgress.data.rows[0].id === F &&
      assignedProgress.data.next === null &&
      !("importo_venduto" in assignedProgress.data.rows[0]),
  );
  const assigned = await read();
  const report = (id, phases) =>
    api("campo_rapportini", {
      subject: U,
      method: "POST",
      body: {
        id,
        company_id: A,
        order_id: O,
        user_id: U,
        fasi_lavorate: phases,
      },
    });
  const goodReport = await report("70000000-0000-4000-8000-000000000090", [
    { phase_id: F, percentuale: 0, sottofasi_lavorate: [S] },
  ]);
  check(
    "Report payload accepts the authoritative assigned phase and child",
    goodReport.status === 201,
  );
  const staleReport = await report("70000000-0000-4000-8000-000000000091", [
    { phase_id: F2, percentuale: 0 },
  ]);
  check(
    "A queued report cannot write an unassigned phase through raw REST",
    staleReport.status === 403 && staleReport.data.code === "42501",
  );
  const forgedChild = await report("70000000-0000-4000-8000-000000000092", [
    { phase_id: F, percentuale: 0, sottofasi_lavorate: [S2] },
  ]);
  check(
    "Raw report write cannot borrow another phase’s child",
    forgedChild.status === 403 && forgedChild.data.code === "42501",
  );
  const storedReports = (
    await db.query("SELECT id FROM campo_rapportini WHERE user_id=$1", [U])
  ).rows;
  check(
    "Rejected queued reports leave no partial rows",
    storedReports.length === 1 &&
      storedReports[0].id === "70000000-0000-4000-8000-000000000090",
  );
  const savedProgressPolicy = (
    await db.query(
      "SELECT action_permissions FROM staff_permissions WHERE user_id=$1 AND company_id=$2",
      [U, A],
    )
  ).rows[0].action_permissions;
  await db.query(
    "UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['assigned'] WHERE action_id='trasversale.5.5'",
  );
  const progressRule = async (decision) =>
    db.query(
      "UPDATE staff_permissions SET action_permissions=jsonb_set(action_permissions,'{actions,trasversale.5.5}',$1::jsonb) WHERE user_id=$2 AND company_id=$3",
      [JSON.stringify({ decision, scope: "assigned" }), U, A],
    );
  const measured = [
    { phase_id: F, sottofasi_avanzate: [{ id: S, quantita: 2 }] },
  ];
  const ticks = [{ phase_id: F, percentuale: 100, sottofasi_fatte: [S] }];
  await progressRule("deny");
  const progressExplanation = (args = {}, options = {}) =>
    rpc(
      "authorization_field_progress_permissions",
      { _company: A, _order: O, _phases: [F, F2], ...args },
      { subject: U, ...options },
    );
  const deniedProgressExplanation = await progressExplanation();
  check(
    "Progress explanation distinguishes a denial without changing report authority",
    deniedProgressExplanation.status === 200 &&
      deniedProgressExplanation.data.mode === "explicit" &&
      deniedProgressExplanation.data.actor === U &&
      deniedProgressExplanation.data.phases.every(
        (row) => row.progress === false,
      ),
  );
  const foreignProgressExplanation = await progressExplanation({ _company: B });
  check(
    "Progress explanation rejects another company",
    foreignProgressExplanation.status === 403 &&
      foreignProgressExplanation.data.code === "42501",
  );
  const excessiveProgressExplanation = await progressExplanation({
    _phases: Array(1001).fill(F),
  });
  check(
    "Progress explanation bounds the requested phase set",
    excessiveProgressExplanation.status === 400 &&
      excessiveProgressExplanation.data.code === "22023",
  );
  const measuredDenied = await report(
    "70000000-0000-4000-8000-000000000093",
    measured,
  );
  check(
    "Raw report quantity declaration cannot bypass a progress denial",
    measuredDenied.status === 403 &&
      measuredDenied.data.code === "42501" &&
      measuredDenied.data.message.startsWith(
        "Non puoi dichiarare nuovi avanzamenti.",
      ),
  );
  const ticksAllowed = await report(
    "70000000-0000-4000-8000-000000000094",
    ticks,
  );
  check(
    "Report state ticks stay independent from quantitative progress",
    ticksAllowed.status === 201,
  );
  const hoursAllowed = await api(
    "campo_rapportini?id=eq.70000000-0000-4000-8000-000000000094",
    {
      subject: U,
      method: "PATCH",
      body: { ore_lavorate: 6, fasi_lavorate: ticks },
    },
  );
  check(
    "Hours correction keeps the unchanged phase payload under a progress denial",
    hoursAllowed.status === 204,
  );
  await progressRule("allow");
  const allowedProgressExplanation = await progressExplanation();
  check(
    "Progress explanation verifies the assigned phase separately from other visible phases",
    allowedProgressExplanation.status === 200 &&
      allowedProgressExplanation.data.order_progress === false &&
      allowedProgressExplanation.data.phases.length === 2 &&
      allowedProgressExplanation.data.phases.find((row) => row.id === F)
        ?.progress === true &&
      allowedProgressExplanation.data.phases.find((row) => row.id === F2)
        ?.progress === false,
  );
  check(
    "Progress explanation contains no personnel, commercial or financial row payload",
    Object.keys(allowedProgressExplanation.data).sort().join(",") ===
      "actor,company,mode,order,order_progress,phases,revision" &&
      allowedProgressExplanation.data.phases.every(
        (row) => Object.keys(row).sort().join(",") === "id,progress",
      ),
  );
  const measuredAllowed = await report(
    "70000000-0000-4000-8000-000000000095",
    measured,
  );
  check(
    "Assigned measured work retains its native report write",
    measuredAllowed.status === 201,
  );
  await progressRule("deny");
  const savedHours = await api(
    "campo_rapportini?id=eq.70000000-0000-4000-8000-000000000095",
    {
      subject: U,
      method: "PATCH",
      body: { ore_lavorate: 7, fasi_lavorate: measured },
    },
  );
  check(
    "Revoking new progress declarations does not erase the existing report during hours correction",
    savedHours.status === 204,
  );
  const storedMeasurements = (
    await db.query(
      "SELECT fasi_lavorate,ore_lavorate FROM campo_rapportini WHERE id=$1",
      ["70000000-0000-4000-8000-000000000095"],
    )
  ).rows[0];
  check(
    "Confirmed report hours and original measured declaration are both preserved",
    storedMeasurements.ore_lavorate === "7" &&
      JSON.stringify(storedMeasurements.fasi_lavorate) ===
        JSON.stringify(measured),
  );
  await db.query(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
    [JSON.stringify(savedProgressPolicy), U, A],
  );
  await db.query(
    "UPDATE private.authorization_actions SET binding_ready=false,scope_options=ARRAY['legacy'] WHERE action_id='trasversale.5.5'",
  );
  const inheritedProgressExplanation = await progressExplanation();
  check(
    "Removing an explicit progress rule returns to inheritance without inventing a grant",
    inheritedProgressExplanation.status === 200 &&
      inheritedProgressExplanation.data.mode === "inherit" &&
      inheritedProgressExplanation.data.order_progress === null &&
      inheritedProgressExplanation.data.phases.every(
        (row) => row.progress === null,
      ),
  );
  await db.query(
    "DELETE FROM campo_rapportini WHERE id IN('70000000-0000-4000-8000-000000000094','70000000-0000-4000-8000-000000000095')",
  );
  const oldAssigned = await existingPhases();
  await db.query(
    "UPDATE private.authorization_test_field_source SET visible=true,children_visible=true WHERE company_id=$1",
    [A],
  );
  const rawAssigned = await api("order_work_phases?select=id&order=id", {
    subject: U,
  });
  const rawChildAssigned = await api(
    "order_work_subphases?select=id&order=id",
    { subject: U },
  );
  check(
    "Direct REST phase reads honor the explicit assignment scope",
    rawAssigned.status === 200 &&
      rawAssigned.data.length === 1 &&
      rawAssigned.data[0].id === F,
  );
  check(
    "Direct REST child reads honor the same assigned parent",
    rawChildAssigned.status === 200 &&
      rawChildAssigned.data.length === 1 &&
      rawChildAssigned.data[0].id === S,
  );
  await db.query(
    "UPDATE private.authorization_test_field_source SET visible=false,children_visible=false WHERE company_id=$1",
    [A],
  );
  const assignedRole = await existingRole();
  check(
    "Explicit field role projects only the three actual responsibility booleans",
    assignedRole.status === 200 &&
      assignedRole.data.capocantiere === false &&
      assignedRole.data.esiste_capo === false &&
      assignedRole.data.caposquadra === false &&
      Object.keys(assignedRole.data).sort().join(",") ===
        "capocantiere,caposquadra,esiste_capo",
  );
  check(
    "Existing public phase RPC honors the explicit assignment scope",
    oldAssigned.status === 200 &&
      oldAssigned.data.length === 1 &&
      oldAssigned.data[0].id === F &&
      oldAssigned.data[0].tu === true &&
      !("importo_venduto" in oldAssigned.data[0]),
  );
  await db.query(
    "UPDATE order_campo_assignments SET is_capocantiere=true WHERE order_id=$1 AND user_id=$2",
    [O, U],
  );
  const coordinator = await existingPhases();
  const coordinatorRole = await existingRole();
  check(
    "Named operational coordination is still recognized with hidden CRM sources",
    coordinatorRole.status === 200 &&
      coordinatorRole.data.capocantiere === true &&
      coordinatorRole.data.esiste_capo === true,
  );
  check(
    "Coordination visibility does not mark unassigned work as personal execution",
    coordinator.status === 200 &&
      coordinator.data.length === 2 &&
      coordinator.data.find((row) => row.id === F2)?.tu === false,
  );
  await db.query(
    "UPDATE order_campo_assignments SET is_capocantiere=false WHERE order_id=$1 AND user_id=$2",
    [O, U],
  );
  check(
    "Verified operational projection contains only the assigned phase",
    assigned.status === 200 &&
      assigned.data.length === 1 &&
      assigned.data[0].id === F,
  );
  check(
    "Operational projection excludes financial and CRM fields",
    Object.keys(assigned.data[0]).sort().join(",") ===
      ["id", "name", "status", "percentuale", "end_date"].sort().join(","),
  );
  const childAssigned = await child("subphases");
  const assignedChildren = await progressChildren();
  check(
    "Progress children project only the authoritative assigned parent",
    assignedChildren.status === 200 &&
      assignedChildren.data.rows.length === 1 &&
      assignedChildren.data.rows[0].id === S &&
      assignedChildren.data.next === null &&
      !("internal_secret" in assignedChildren.data.rows[0]),
  );
  check(
    "Positive child projection follows its assigned parent",
    childAssigned.status === 200 &&
      childAssigned.data.length === 1 &&
      childAssigned.data[0].id === S &&
      !("internal_secret" in childAssigned.data[0]),
  );
  const quantityAssigned = await child("quantities");
  const commandPolicy = JSON.parse(policy("allow"));
  commandPolicy.actions["trasversale.5.4"] = {
    decision: "allow",
    scope: "assigned",
  };
  await db.query(
    "UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['assigned'] WHERE action_id IN('trasversale.5.4','trasversale.5.7')",
  );
  await db.query(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
    [JSON.stringify(commandPolicy), U, A],
  );
  commandPolicy.actions["trasversale.5.4"].decision = "deny";
  await db.query(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
    [JSON.stringify(commandPolicy), U, A],
  );
  await db.query(
    "UPDATE private.authorization_test_field_source SET visible=true,children_visible=true WHERE company_id=$1",
    [A],
  );
  const rawStateDenied = await api("order_work_phases?id=eq." + F, {
    subject: U,
    method: "PATCH",
    body: { status: "completata", percentuale: 100 },
  });
  check(
    "Raw phase REST writes respect the saved state denial",
    rawStateDenied.status === 403 && rawStateDenied.data.code === "42501",
  );
  const rawChildWriteDenied = await api("order_work_subphases?id=eq." + S, {
    subject: U,
    method: "PATCH",
    body: { fatta: true },
  });
  check(
    "Raw child REST writes cannot bypass the state command denial",
    rawChildWriteDenied.status === 403 &&
      rawChildWriteDenied.data.code === "42501",
  );
  commandPolicy.actions["trasversale.5.4"].decision = "allow";
  await db.query(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
    [JSON.stringify(commandPolicy), U, A],
  );
  await db.query(
    "UPDATE private.authorization_test_field_source SET visible=false,children_visible=false WHERE company_id=$1",
    [A],
  );
  const state = (complete, name = "authorization_field_state_command") =>
    rpc(
      name,
      { _kind: "subphase", _id: S, _complete: complete },
      { subject: U },
    );
  const completed = await state(true),
    inheritedReopen = await state(false);
  check(
    "An explicit state command completes only its assigned child",
    completed.status === 200 &&
      completed.data.complete === true &&
      completed.data.id === S &&
      Object.keys(completed.data).sort().join(",") === "complete,id,kind",
  );
  check(
    "An inherited reopen still requires native source authority",
    inheritedReopen.status === 403,
  );
  commandPolicy.actions["trasversale.5.7"] = {
    decision: "deny",
    scope: "assigned",
  };
  await db.query(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
    [JSON.stringify(commandPolicy), U, A],
  );
  const deniedDirectState = await state(
    false,
    "authorization_field_state_override",
  );
  check(
    "Calling the owned state entry directly cannot bypass a reopen denial",
    deniedDirectState.status === 403,
  );
  commandPolicy.actions["trasversale.5.7"].decision = "allow";
  await db.query(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
    [JSON.stringify(commandPolicy), U, A],
  );
  const reopened = await state(false);
  check(
    "An explicit reopen uses the same bounded command",
    reopened.status === 200 && reopened.data.complete === false,
  );
  await db.query(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
    [policy("allow"), U, A],
  );
  await db.query(
    "UPDATE private.authorization_actions SET binding_ready=false,scope_options=ARRAY['legacy'] WHERE action_id IN('trasversale.5.4','trasversale.5.7')",
  );
  const oldQuantityAssigned = await existingQuantities();
  check(
    "Existing public quantity RPC honors the explicit assignment scope",
    oldQuantityAssigned.status === 200 &&
      quantitySignature(oldQuantityAssigned.data) ===
        quantitySignature(quantityAssigned.data),
  );
  check(
    "Quantity projection has only assigned operational totals",
    quantityAssigned.status === 200 &&
      quantityAssigned.data.length === 1 &&
      quantityAssigned.data[0].subphase_id === S &&
      quantityAssigned.data[0].quantita === 5 &&
      quantityAssigned.data[0].unita === "m²" &&
      Object.keys(quantityAssigned.data[0]).sort().join(",") ===
        "quantita,subphase_id,unita",
  );
  const separated = JSON.parse(policy("allow"));
  separated.actions["trasversale.5.3"].decision = "deny";
  await db.query(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2",
    [JSON.stringify(separated), U],
  );
  const phaseStillAllowed = await read();
  const deniedChild = await child("subphases");
  const deniedProgressChild = await progressChildren();
  check(
    "Explicit child denial covers the progress page endpoint",
    deniedProgressChild.status === 403,
  );
  check(
    "Subphase denial does not revoke the allowed parent phase",
    phaseStillAllowed.status === 200 &&
      phaseStillAllowed.data.length === 1 &&
      deniedChild.status === 403,
  );
  const parentDenied = JSON.parse(policy("allow"));
  parentDenied.actions["trasversale.5.2"].decision = "deny";
  await db.query(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2",
    [JSON.stringify(parentDenied), U],
  );
  for (const name of ["subphase", "quantity"]) {
    const direct = await child(`${name}_override`);
    check(
      `Direct ${name} helper cannot bypass an explicit parent denial`,
      direct.status === 403 && direct.data.code === "42501",
    );
  }
  const oldParentDenied = await existingQuantities();
  const oldRoleDenied = await existingRole();
  await db.query(
    "UPDATE private.authorization_test_field_source SET visible=true,children_visible=true WHERE company_id=$1",
    [A],
  );
  const rawDenied = await api("order_work_phases?select=id", { subject: U });
  const rawChildDenied = await api("order_work_subphases?select=id", {
    subject: U,
  });
  check(
    "An explicit parent denial closes both direct REST table reads",
    rawDenied.status === 200 &&
      rawDenied.data.length === 0 &&
      rawChildDenied.status === 200 &&
      rawChildDenied.data.length === 0,
  );
  await db.query(
    "UPDATE private.authorization_test_field_source SET visible=false,children_visible=false WHERE company_id=$1",
    [A],
  );
  check(
    "Old responsibility entry cannot bypass an explicit phase denial",
    oldRoleDenied.status === 403 && oldRoleDenied.data.code === "42501",
  );
  check(
    "Existing quantity entry cannot bypass an explicit parent denial",
    oldParentDenied.status === 403 && oldParentDenied.data.code === "42501",
  );
  delete separated.actions["trasversale.5.3"];
  await db.query(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2",
    [JSON.stringify(separated), U],
  );
  const inheritedChild = await child("subphases");
  const oldInheritedChild = await existingQuantities();
  check(
    "Parent-only quantity scope preserves the original child RLS",
    oldInheritedChild.status === 200 && oldInheritedChild.data.length === 0,
  );
  check(
    "Parent phase grant does not invent an unrelated child grant",
    inheritedChild.status === 200 && inheritedChild.data.length === 0,
  );
  await db.query(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2",
    [policy("allow"), U],
  );
  await db.query("UPDATE profiles SET is_blocked=true WHERE id=$1", [U]);
  const blocked = await read();
  check("Field projection rechecks blocked identities", blocked.status === 403);
  await db.query("UPDATE profiles SET is_blocked=false WHERE id=$1", [U]);
  await db.query("DELETE FROM order_employees WHERE order_id=$1", [O]);
  const emptyProgress = await progress();
  const oldRevoked = await existingPhases();
  const oldQuantityRevoked = await existingQuantities();
  const oldRoleRevoked = await existingRole();
  check(
    "Old responsibility entry rechecks removed assignments",
    oldRoleRevoked.status === 403,
  );
  check(
    "Existing quantity entry rechecks removed assignments",
    oldQuantityRevoked.status === 403,
  );
  check(
    "Existing phase RPC rechecks removed assignments",
    oldRevoked.status === 403,
  );
  const revokedChildren = await progressChildren();
  check(
    "Progress child continuation rechecks removed assignments",
    revokedChildren.status === 200 &&
      revokedChildren.data.rows.length === 0 &&
      revokedChildren.data.next === null,
  );
  check(
    "Revoked assignments disappear from the next progress page",
    emptyProgress.status === 200 &&
      emptyProgress.data.rows.length === 0 &&
      emptyProgress.data.next === null,
  );
  const removed = await read();
  check(
    "Stale derived site access cannot replace a removed phase assignment",
    removed.status === 403,
  );
  for (const name of ["subphases", "quantities"]) {
    const revoked = await child(name);
    check(
      `Revoked assignment blocks ${name} without fallback`,
      revoked.status === 403 && revoked.data.code === "42501",
    );
  }
  await db.query(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2",
    [policy("deny"), U],
  );
  const denied = await read();
  const oldDenied = await existingPhases();
  check(
    "Explicit phase denial closes the old timeline RPC too",
    oldDenied.status === 403,
  );
  check(
    "Explicit field denial is an HTTP authorization error",
    denied.status === 403 && denied.data.code === "42501",
  );
  await db.query(
    "INSERT INTO staff_permissions(user_id,company_id,action_permissions) VALUES($1,$2,$3::jsonb)",
    [U, B, policy("allow")],
  );
  const foreign = await read(OB);
  check(
    "A foreign persisted rule cannot replace actual company membership",
    foreign.status === 403,
  );
  await db.query(
    "UPDATE private.authorization_actions SET binding_ready=false,scope_options=ARRAY['legacy'] WHERE action_id IN('trasversale.5.2','trasversale.5.3')",
  );
}
