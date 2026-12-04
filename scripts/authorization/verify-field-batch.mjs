import assert from "node:assert/strict";

/** Local synthetic data only. Compare against the previous single-order
 * primitive before using this context in company-wide operational readers. */
export async function verifyFieldBatch(db) {
  const A = "a0000000-0000-4000-8000-000000000001";
  const U = "80000000-0000-4000-8000-000000000001";
  const E = "80000000-0000-4000-8000-000000000002";
  const H = "80000000-0000-4000-8000-000000000003";
  await db.query("BEGIN");
  try {
    await db.query("INSERT INTO profiles(id,company_id) VALUES($1,$2)", [U, A]);
    await db.query("INSERT INTO user_roles VALUES($1,'employee')", [U]);
    await db.query(
      "INSERT INTO employees(id,company_id,user_id) VALUES($1,$2,$3)",
      [E, A, U],
    );
    await db.query(
      "INSERT INTO hr_profili(id,company_id,user_id) VALUES($1,$2,$3)",
      [H, A, U],
    );
    await db.query(
      "CREATE TEMP TABLE field_batch_fixture AS SELECT gen_random_uuid() AS order_id,gen_random_uuid() AS phase_id,n%3 AS kind FROM generate_series(1,200)n",
    );
    await db.query(
      "INSERT INTO orders(id,company_id) SELECT order_id,$1 FROM field_batch_fixture",
      [A],
    );
    await db.query(
      "INSERT INTO order_work_phases(id,company_id,order_id) SELECT phase_id,$1,order_id FROM field_batch_fixture",
      [A],
    );
    await db.query(
      "INSERT INTO order_employees(order_id,employee_id,phase_id) SELECT order_id,$1,phase_id FROM field_batch_fixture WHERE kind=0",
      [E],
    );
    await db.query(
      "INSERT INTO order_campo_assignments(company_id,order_id,user_id) SELECT $1,order_id,$2 FROM field_batch_fixture WHERE kind=1",
      [A, U],
    );
    const orders = (
      await db.query(
        "SELECT array_agg(order_id) AS ids FROM field_batch_fixture",
      )
    ).rows[0].ids;
    const args = [A, U, orders, "2026-12-04"];
    const rows = (
      await db.query(
        "SELECT * FROM private.authorization_field_assignments($1,$2,$3::uuid[],$4::date)",
        args,
      )
    ).rows;
    assert.equal(rows.length, 200);
    assert.equal(rows.filter((row) => row.context.assigned).length, 133);
    const differences = await db.query(
      `WITH batch AS MATERIALIZED(SELECT * FROM private.authorization_field_assignments($1,$2,$3::uuid[],$4::date))
      SELECT b.order_id FROM batch b WHERE b.context IS DISTINCT FROM private.authorization_field_assignment($1,$2,b.order_id,$4::date)`,
      args,
    );
    assert.equal(differences.rows.length, 0);
    const source = (
      await db.query(
        "SELECT prosrc FROM pg_proc WHERE oid='private.authorization_field_assignments(uuid,uuid,uuid[],date)'::regprocedure",
      )
    ).rows[0].prosrc;
    const expression = source
      .replace(/\b_company\b/g, "$1::uuid")
      .replace(/\b_actor\b/g, "$2::uuid")
      .replace(/\b_orders\b/g, "$3::uuid[]")
      .replace(/\b_day\b/g, "$4::date");
    const plan = (
      await db.query(`EXPLAIN(ANALYZE,BUFFERS,FORMAT JSON) ${expression}`, args)
    ).rows[0]["QUERY PLAN"][0];
    const nodes = [];
    const visit = (node) => {
      nodes.push(node);
      for (const child of node.Plans ?? []) visit(child);
    };
    visit(plan.Plan);
    const contexts = nodes.filter((node) =>
      /^CTE (actor_scope|people|scoped_order)$/.test(
        node["Subplan Name"] ?? "",
      ),
    );
    assert.equal(contexts.length, 3);
    assert(contexts.every((node) => node["Actual Loops"] <= 1));
    assert.equal(plan.Plan["Actual Rows"], 200);
    // Exercise the paged child endpoint with enough rows to require three
    // requests. Count real function calls: snapshot/assignment setup belongs
    // to the request, never to each of the 4,000 child rows.
    await db.query("SET LOCAL track_functions='all'");
    await db.query(
      "UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['assigned'] WHERE action_id IN('trasversale.5.2','trasversale.5.3')",
    );
    await db.query(
      "INSERT INTO staff_permissions(user_id,company_id,action_permissions) VALUES($1,$2,$3::jsonb)",
      [
        U,
        A,
        JSON.stringify({
          version: 1,
          actions: {
            "trasversale.5.2": { decision: "allow", scope: "assigned" },
            "trasversale.5.3": { decision: "allow", scope: "assigned" },
          },
        }),
      ],
    );
    await db.query(
      "INSERT INTO order_work_subphases(id,phase_id,name,position) SELECT gen_random_uuid(),f.phase_id,'Child '||n,n FROM field_batch_fixture f CROSS JOIN generate_series(1,20)n",
    );
    const phaseIds = (
      await db.query(
        "SELECT array_agg(phase_id) AS ids FROM field_batch_fixture",
      )
    ).rows[0].ids;
    const counters = async () =>
      Object.fromEntries(
        (
          await db.query(
            "SELECT p.proname,coalesce(s.calls,0)::int AS calls FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace LEFT JOIN pg_stat_xact_user_functions s ON s.funcid=p.oid WHERE n.nspname='private' AND p.proname IN('authorization_build_snapshot','authorization_field_assignments','authorization_field_progress_child_context')",
          )
        ).rows.map((row) => [row.proname, row.calls]),
      );
    const before = await counters();
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [U]);
    await db.query("SET LOCAL ROLE authenticated");
    const found = new Set();
    let cursor = null,
      pages = 0;
    do {
      const page = (
        await db.query(
          "SELECT public.authorization_field_progress_subphases($1,$2::uuid[],$3,$4,1000) AS page",
          [A, phaseIds, cursor?.position ?? null, cursor?.id ?? null],
        )
      ).rows[0].page;
      for (const row of page.rows) {
        assert(!found.has(row.id));
        found.add(row.id);
      }
      cursor = page.next;
      pages++;
    } while (cursor);
    assert.equal(pages, 3);
    assert.equal(found.size, 2660);
    const childPlan = (
      await db.query(
        "EXPLAIN(ANALYZE,BUFFERS,FORMAT JSON) SELECT public.authorization_field_progress_subphases($1,$2::uuid[],NULL,NULL,1000)",
        [A, phaseIds],
      )
    ).rows[0]["QUERY PLAN"][0];
    await db.query("RESET ROLE");
    const after = await counters();
    for (const name of Object.keys(before))
      assert.equal(
        after[name] - before[name],
        pages + 1,
        `${name} must initialize once per request`,
      );
    await db.query(
      "INSERT INTO private.authorization_test_field_source(company_id,visible,children_visible) VALUES($1,true,true) ON CONFLICT(company_id) DO UPDATE SET visible=true,children_visible=true",
      [A],
    );
    // Stale derived access cannot replace the authoritative assignment source.
    await db.query(
      "INSERT INTO order_campo_assignments(company_id,order_id,user_id,da_lavori) SELECT $1,order_id,$2,true FROM field_batch_fixture WHERE kind<>1",
      [A, U],
    );
    // Cross the 200-order batch boundary without adding an authoritative
    // assignment: a derived access row is still not an operational grant.
    const extraOrder = (
      await db.query(
        "INSERT INTO orders(id,company_id) VALUES(gen_random_uuid(),$1) RETURNING id",
        [A],
      )
    ).rows[0].id;
    await db.query(
      "INSERT INTO order_work_phases(id,company_id,order_id) VALUES(gen_random_uuid(),$1,$2)",
      [A, extraOrder],
    );
    await db.query(
      "INSERT INTO order_campo_assignments(company_id,order_id,user_id,da_lavori) VALUES($1,$2,$3,true)",
      [A, extraOrder, U],
    );
    const rawCounters = async () =>
      Object.fromEntries(
        (
          await db.query(
            "SELECT p.proname,coalesce(s.calls,0)::int AS calls FROM pg_proc p LEFT JOIN pg_stat_xact_user_functions s ON s.funcid=p.oid WHERE p.proname IN('authorization_build_snapshot','authorization_field_assignments','authorization_field_table_context')",
          )
        ).rows.map((row) => [row.proname, row.calls]),
      );
    const rawRead = async () => {
      await db.query("SET LOCAL ROLE authenticated");
      const phases = (
        await db.query(
          "SELECT count(*)::int AS n FROM public.order_work_phases",
        )
      ).rows[0].n;
      const children = (
        await db.query(
          "SELECT count(*)::int AS n FROM public.order_work_subphases",
        )
      ).rows[0].n;
      const phasePlan = (
        await db.query(
          "EXPLAIN(ANALYZE,BUFFERS,FORMAT JSON) SELECT id FROM public.order_work_phases",
        )
      ).rows[0]["QUERY PLAN"][0];
      const childPlan = (
        await db.query(
          "EXPLAIN(ANALYZE,BUFFERS,FORMAT JSON) SELECT id FROM public.order_work_subphases",
        )
      ).rows[0]["QUERY PLAN"][0];
      await db.query("RESET ROLE");
      return {
        phases,
        children,
        phase_ms: phasePlan["Execution Time"],
        child_ms: childPlan["Execution Time"],
      };
    };
    await db.query(
      "UPDATE staff_permissions SET action_permissions=NULL WHERE user_id=$1 AND company_id=$2",
      [U, A],
    );
    const beforeInherited = await rawCounters();
    const rawInherited = await rawRead();
    const afterInherited = await rawCounters();
    assert.equal(rawInherited.phases, 201);
    assert.equal(rawInherited.children, 4000);
    assert.equal(
      afterInherited.authorization_build_snapshot -
        beforeInherited.authorization_build_snapshot,
      0,
    );
    assert.equal(
      afterInherited.authorization_field_assignments -
        beforeInherited.authorization_field_assignments,
      0,
    );
    await db.query(
      "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
      [
        JSON.stringify({
          version: 1,
          actions: {
            "trasversale.5.2": { decision: "allow", scope: "assigned" },
            "trasversale.5.3": { decision: "allow", scope: "assigned" },
          },
        }),
        U,
        A,
      ],
    );
    const rawExplicit = await rawRead(),
      afterExplicit = await rawCounters();
    assert.equal(rawExplicit.phases, 133);
    assert.equal(rawExplicit.children, 2660);
    const rawInitializations = Object.fromEntries(
      Object.keys(afterExplicit).map((name) => [
        name,
        afterExplicit[name] - afterInherited[name],
      ]),
    );
    assert(
      rawInitializations.authorization_field_table_context <= 16,
      "Raw context must initialize per request/relation, not per row",
    );
    assert(
      rawInitializations.authorization_build_snapshot <=
        rawInitializations.authorization_field_table_context,
    );
    assert(
      rawInitializations.authorization_field_assignments <=
        rawInitializations.authorization_field_table_context * 2,
    );
    // The unified site reader preserves old materialized sources in inherit
    // mode, but an explicitly assigned grant rechecks authoritative sources.
    await db.query(
      "UPDATE staff_permissions SET action_permissions=NULL WHERE user_id=$1 AND company_id=$2",
      [U, A],
    );
    const siteCounters = async () =>
      Object.fromEntries(
        (
          await db.query(
            "SELECT p.proname,coalesce(s.calls,0)::int AS calls FROM pg_proc p LEFT JOIN pg_stat_xact_user_functions s ON s.funcid=p.oid WHERE p.proname IN('authorization_build_snapshot','authorization_field_assignment_rows')",
          )
        ).rows.map((r) => [r.proname, r.calls]),
      );
    const sitePages = async () => {
      const ids = new Set();
      let after = null,
        n = 0;
      await db.query("SET LOCAL ROLE authenticated");
      try {
        do {
          const page = (
            await db.query(
              "SELECT public.authorization_field_sites($1,NULL,$2,50) AS page",
              [A, after],
            )
          ).rows[0].page;
          for (const row of page.rows) {
            assert(!ids.has(row.id));
            assert.equal(row.order.company_id, A);
            assert(!("reserved_amount" in row.order));
            ids.add(row.id);
          }
          after = page.next;
          n++;
        } while (after);
      } finally {
        await db.query("RESET ROLE");
      }
      return { ids, pages: n };
    };
    const siteBefore = await siteCounters(),
      siteInherited = await sitePages(),
      siteAfterInherited = await siteCounters();
    assert.equal(siteInherited.ids.size, 201);
    assert.equal(
      siteAfterInherited.authorization_build_snapshot -
        siteBefore.authorization_build_snapshot,
      0,
    );
    assert.equal(
      siteAfterInherited.authorization_field_assignment_rows -
        siteBefore.authorization_field_assignment_rows,
      0,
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
    const siteExplicit = await sitePages(),
      siteAfterExplicit = await siteCounters();
    assert.equal(siteExplicit.ids.size, 133);
    assert.equal(siteExplicit.pages, 3);
    const siteInitializations = Object.fromEntries(
      Object.keys(siteAfterExplicit).map((name) => [
        name,
        siteAfterExplicit[name] - siteAfterInherited[name],
      ]),
    );
    for (const count of Object.values(siteInitializations))
      assert.equal(count, siteExplicit.pages);
    await db.query("SET LOCAL ROLE authenticated");
    const sitePlan = (
      await db.query(
        "EXPLAIN(ANALYZE,BUFFERS,FORMAT JSON) SELECT public.authorization_field_sites($1,NULL,NULL,50)",
        [A],
      )
    ).rows[0]["QUERY PLAN"][0];
    await db.query("RESET ROLE");
    return {
      checks: 15,
      orders: 200,
      execution_ms: plan["Execution Time"],
      context_initializations: contexts.map((node) => ({
        name: node["Subplan Name"],
        loops: node["Actual Loops"],
      })),
      progress_children: {
        fixture_rows: 4000,
        visible_rows: found.size,
        pages,
        first_page_ms: childPlan["Execution Time"],
        initializations: Object.fromEntries(
          Object.keys(before).map((name) => [name, after[name] - before[name]]),
        ),
      },
      physical_reads: {
        inherited: rawInherited,
        explicit: rawExplicit,
        initializations: rawInitializations,
      },
      operational_sites: {
        inherited_rows: siteInherited.ids.size,
        assigned_rows: siteExplicit.ids.size,
        pages: siteExplicit.pages,
        first_page_ms: sitePlan["Execution Time"],
        initializations: siteInitializations,
      },
    };
  } finally {
    await db.query("ROLLBACK");
  }
}
