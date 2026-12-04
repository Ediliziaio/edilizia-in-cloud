import assert from "node:assert/strict";

/** Local synthetic data. The controlled nested callback tests context reuse;
 * the separate full-history replay exercises the actual native rollup chain. */
export async function verifyFieldMutations(db) {
  const A = "a0000000-0000-4000-8000-000000000001",
    U = "af230000-0000-4000-8000-000000000010",
    O = "af230000-0000-4000-8000-000000000011";
  let checks = 0;
  const counters = async () =>
    Object.fromEntries(
      (
        await db.query(
          "SELECT p.proname,coalesce(s.calls,0)::int AS calls FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace LEFT JOIN pg_stat_xact_user_functions s ON s.funcid=p.oid WHERE n.nspname='private' AND p.proname IN('authorization_field_assignment_rows','authorization_build_snapshot','authorization_field_mutation_begin')",
        )
      ).rows.map((row) => [row.proname, row.calls]),
    );
  const identity = async () => {
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [U]);
    await db.query("SET LOCAL ROLE authenticated");
  };
  const policy = {
    version: 1,
    actions: Object.fromEntries(
      ["2", "3", "4", "7"].map((n) => [
        "trasversale.5." + n,
        { decision: "allow", scope: "assigned" },
      ]),
    ),
  };
  await db.query("BEGIN");
  try {
    await db.query("SET LOCAL track_functions='all'");
    await db.query("INSERT INTO profiles(id,company_id) VALUES($1,$2)", [U, A]);
    await db.query("INSERT INTO user_roles VALUES($1,'employee')", [U]);
    await db.query(
      "INSERT INTO staff_permissions(user_id,company_id,must_change_password,action_permissions) VALUES($1,$2,false,$3::jsonb)",
      [U, A, JSON.stringify(policy)],
    );
    await db.query("INSERT INTO orders(id,company_id) VALUES($1,$2)", [O, A]);
    await db.query(
      "INSERT INTO order_campo_assignments(company_id,order_id,user_id) VALUES($1,$2,$3)",
      [A, O, U],
    );
    await db.query(
      "INSERT INTO private.authorization_test_field_source(company_id,visible,children_visible) VALUES($1,true,true) ON CONFLICT(company_id) DO UPDATE SET visible=true,children_visible=true",
      [A],
    );
    await db.query(
      "UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['assigned'] WHERE action_id IN('trasversale.5.2','trasversale.5.3','trasversale.5.4','trasversale.5.7')",
    );
    await db.query(
      "CREATE TEMP TABLE field_mutation_rows AS SELECT gen_random_uuid() AS phase_id,gen_random_uuid() AS child_id,n FROM generate_series(1,200)n",
    );
    await db.query(
      "INSERT INTO order_work_phases(id,company_id,order_id,name,status,position) SELECT phase_id,$1,$2,'Synthetic phase','in_corso',n FROM field_mutation_rows",
      [A, O],
    );
    await db.query(
      "INSERT INTO order_work_subphases(id,phase_id,name,peso,position) SELECT child_id,phase_id,'Synthetic child',1,0 FROM field_mutation_rows",
    );
    // Deliberately controlled callback: one nested phase UPDATE per child, with
    // original physical state guards intact. No production function replacement.
    await db.query(
      "CREATE FUNCTION private.authorization_test_nested_state() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$BEGIN UPDATE public.order_work_phases SET status=CASE WHEN NEW.fatta THEN 'completata' ELSE 'in_corso' END,percentuale=CASE WHEN NEW.fatta THEN 100 ELSE 0 END WHERE id=NEW.phase_id;RETURN NEW;END$$",
    );
    await db.query(
      "REVOKE ALL ON FUNCTION private.authorization_test_nested_state() FROM PUBLIC,anon,authenticated,service_role",
    );
    await db.query(
      "CREATE TRIGGER test_nested_state AFTER UPDATE OF fatta ON order_work_subphases FOR EACH ROW EXECUTE FUNCTION private.authorization_test_nested_state()",
    );
    const before = await counters();
    await identity();
    const started = performance.now();
    const changed = await db.query(
      "UPDATE order_work_subphases SET fatta=true RETURNING id",
    );
    const elapsed = performance.now() - started;
    await db.query("RESET ROLE");
    const after = await counters();
    assert.equal(changed.rowCount, 200);
    checks++;
    assert.equal(
      after.authorization_field_assignment_rows -
        before.authorization_field_assignment_rows,
      1,
      "One source traversal for the outer write, not each child/parent",
    );
    checks++;
    assert.equal(
      after.authorization_field_mutation_begin -
        before.authorization_field_mutation_begin,
      201,
      "Outer child statement plus 200 nested parent statements",
    );
    checks++;
    assert.equal(
      (
        await db.query(
          "SELECT count(*)::int AS n FROM order_work_phases WHERE order_id=$1 AND status='completata'",
          [O],
        )
      ).rows[0].n,
      200,
    );
    checks++;
    assert.equal(
      (
        await db.query(
          "SELECT count(*)::int AS n FROM private.authorization_field_mutation_frames",
        )
      ).rows[0].n,
      0,
    );
    checks++;
    // No new snapshot/HR traversal for the unchanged native path.
    await db.query(
      "UPDATE staff_permissions SET action_permissions=NULL WHERE user_id=$1 AND company_id=$2",
      [U, A],
    );
    const legacyBefore = await counters();
    await identity();
    assert.equal(
      (
        await db.query(
          "UPDATE order_work_subphases SET fatta=false RETURNING id",
        )
      ).rowCount,
      200,
    );
    checks++;
    await db.query("RESET ROLE");
    const legacyAfter = await counters();
    assert.equal(
      legacyAfter.authorization_field_assignment_rows -
        legacyBefore.authorization_field_assignment_rows,
      0,
    );
    checks++;
    assert.equal(
      legacyAfter.authorization_build_snapshot -
        legacyBefore.authorization_build_snapshot,
      0,
    );
    checks++;
    policy.actions["trasversale.5.4"].decision = "deny";
    await db.query(
      "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
      [JSON.stringify(policy), U, A],
    );
    await identity();
    await db.query("SAVEPOINT denied_raw");
    await assert.rejects(
      () => db.query("UPDATE order_work_subphases SET fatta=true"),
      (error) => error.code === "42501",
    );
    checks++;
    await db.query(
      "ROLLBACK TO SAVEPOINT denied_raw;RELEASE SAVEPOINT denied_raw;RESET ROLE",
    );
    assert.equal(
      (
        await db.query(
          "SELECT count(*)::int AS n FROM order_work_subphases WHERE fatta",
        )
      ).rows[0].n,
      0,
    );
    checks++;
    assert.equal(
      (
        await db.query(
          "SELECT count(*)::int AS n FROM private.authorization_field_mutation_frames",
        )
      ).rows[0].n,
      0,
    );
    checks++;
    return {
      checks,
      rows: 200,
      nested_updates: 200,
      source_initializations:
        after.authorization_field_assignment_rows -
        before.authorization_field_assignment_rows,
      legacy_source_initializations: 0,
      legacy_snapshots: 0,
      execution_ms: Number(elapsed.toFixed(3)),
    };
  } finally {
    await db.query("ROLLBACK");
    await db.query("RESET ROLE");
  }
}
