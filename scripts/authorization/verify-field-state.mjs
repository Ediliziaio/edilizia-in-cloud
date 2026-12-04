import assert from "node:assert/strict";

/** Local fixture only. Two real PostgreSQL sessions exercise lock wait/recheck,
 * not a timing mock or a production account. */
export async function verifyFieldStateConcurrency(db, make) {
  const A = "a0000000-0000-4000-8000-000000000001",
    U = "90000000-0000-4000-8000-000000000001",
    O = "90000000-0000-4000-8000-000000000002",
    F = "90000000-0000-4000-8000-000000000003",
    S = "90000000-0000-4000-8000-000000000004",
    E = "90000000-0000-4000-8000-000000000005",
    O2 = "90000000-0000-4000-8000-000000000006";
  const policy = {
    version: 1,
    actions: {
      "trasversale.5.4": { decision: "allow", scope: "assigned" },
      "trasversale.5.7": { decision: "deny", scope: "assigned" },
    },
  };
  const priorSource = (
    await db.query(
      "SELECT visible,children_visible FROM private.authorization_test_field_source WHERE company_id=$1",
      [A],
    )
  ).rows[0];
  const one = await make(),
    two = await make();
  const begin = async (client) => {
    await client.query("BEGIN");
    await client.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [
      U,
    ]);
    await client.query("SET LOCAL ROLE authenticated");
  };
  const command = (client) =>
    client.query(
      "SELECT public.authorization_field_state_command('subphase',$1,false) AS result",
      [S],
    );
  const waitForLock = async (pid) => {
    for (let i = 0; i < 100; i++) {
      const row = (
        await db.query(
          "SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1",
          [pid],
        )
      ).rows[0];
      if (row?.wait_event_type === "Lock") return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw Error("Competing state command did not reach its expected lock");
  };
  try {
    await db.query("INSERT INTO profiles(id,company_id) VALUES($1,$2)", [U, A]);
    await db.query("INSERT INTO user_roles VALUES($1,'employee')", [U]);
    await db.query(
      "INSERT INTO staff_permissions(user_id,company_id,action_permissions) VALUES($1,$2,$3::jsonb)",
      [U, A, JSON.stringify(policy)],
    );
    await db.query(
      "UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['assigned'] WHERE action_id IN('trasversale.5.4','trasversale.5.7')",
    );
    await db.query("INSERT INTO orders(id,company_id) VALUES($1,$3),($2,$3)", [
      O,
      O2,
      A,
    ]);
    await db.query(
      "INSERT INTO order_work_phases(id,company_id,order_id) VALUES($1,$2,$3)",
      [F, A, O],
    );
    await db.query(
      "INSERT INTO order_work_subphases(id,phase_id) VALUES($1,$2)",
      [S, F],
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
      "INSERT INTO private.authorization_test_field_source(company_id,visible,children_visible) VALUES($1,false,false) ON CONFLICT(company_id) DO UPDATE SET visible=false,children_visible=false",
      [A],
    );
    const pid = (await two.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
    await begin(one);
    await one.query(
      "SELECT public.authorization_field_state_command('subphase',$1,true)",
      [S],
    );
    await begin(two);
    const waiting = command(two).then(
      (value) => ({ value }),
      (error) => ({ error }),
    );
    await waitForLock(pid);
    await one.query("COMMIT");
    assert.equal(
      (await waiting).error?.code,
      "42501",
      "Reopen must classify the state after the lock wait",
    );
    await two.query("ROLLBACK");
    assert.equal(
      (
        await db.query("SELECT fatta FROM order_work_subphases WHERE id=$1", [
          S,
        ])
      ).rows[0].fatta,
      true,
    );
    // Permission changes use the same company lock as authorization_save_user.
    await one.query("BEGIN");
    await one.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('authorization-company:'||$1,0))",
      [A],
    );
    policy.actions["trasversale.5.4"].decision = "deny";
    await one.query(
      "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
      [JSON.stringify(policy), U, A],
    );
    await begin(two);
    const revoked = command(two).then(
      (value) => ({ value }),
      (error) => ({ error }),
    );
    await waitForLock(pid);
    await one.query("COMMIT");
    assert.equal(
      (await revoked).error?.code,
      "42501",
      "A waiting writer must read the committed authority",
    );
    await two.query("ROLLBACK");
    assert.equal(
      (
        await db.query("SELECT fatta FROM order_work_subphases WHERE id=$1", [
          S,
        ])
      ).rows[0].fatta,
      true,
    );
    // The physical statement producer must also read a permission revocation
    // committed while it waits on the company lock, rather than cache the old
    // policy from the statement's initial snapshot.
    policy.actions["trasversale.5.4"].decision = "allow";
    await db.query(
      "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
      [JSON.stringify(policy), U, A],
    );
    await db.query(
      "UPDATE private.authorization_test_field_source SET visible=true,children_visible=true WHERE company_id=$1",
      [A],
    );
    await one.query("BEGIN");
    await one.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('authorization-company:'||$1,0))",
      [A],
    );
    policy.actions["trasversale.5.4"].decision = "deny";
    await one.query(
      "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
      [JSON.stringify(policy), U, A],
    );
    await begin(two);
    const rawRevoked = two
      .query("UPDATE order_work_subphases SET fatta=false WHERE id=$1", [S])
      .then(
        (value) => ({ value }),
        (error) => ({ error }),
      );
    await waitForLock(pid);
    await one.query("COMMIT");
    assert.equal(
      (await rawRevoked).error?.code,
      "42501",
      "A direct writer must recheck the committed action after the lock wait",
    );
    await two.query("ROLLBACK");
    assert.equal(
      (
        await db.query(
          "SELECT count(*)::int AS n FROM private.authorization_field_mutation_frames",
        )
      ).rows[0].n,
      0,
    );
    assert.equal(
      (
        await db.query("SELECT fatta FROM order_work_subphases WHERE id=$1", [
          S,
        ])
      ).rows[0].fatta,
      true,
    );
    await db.query(
      "UPDATE private.authorization_test_field_source SET visible=false,children_visible=false WHERE company_id=$1",
      [A],
    );
    // A structural change while waiting is an application conflict (HTTP409),
    // not SQL40001: PostgREST must not retry a stale application intent.
    policy.actions["trasversale.5.4"].decision = "allow";
    policy.actions["trasversale.5.7"].decision = "allow";
    await db.query(
      "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
      [JSON.stringify(policy), U, A],
    );
    await one.query("BEGIN");
    await one.query(
      "SELECT id FROM order_work_subphases WHERE id=$1 FOR UPDATE",
      [S],
    );
    await begin(two);
    const moved = command(two).then(
      (value) => ({ value }),
      (error) => ({ error }),
    );
    await waitForLock(pid);
    await one.query("UPDATE order_work_phases SET order_id=$1 WHERE id=$2", [
      O2,
      F,
    ]);
    await one.query("COMMIT");
    assert.equal(
      (await moved).error?.code,
      "PT409",
      "A stale parent must return a bounded application conflict without gateway retry",
    );
    await two.query("ROLLBACK");
    assert.equal(
      (
        await db.query("SELECT fatta FROM order_work_subphases WHERE id=$1", [
          S,
        ])
      ).rows[0].fatta,
      true,
    );
    const modes = (
      await db.query(
        "SELECT prosecdef,has_function_privilege('anon',oid,'EXECUTE') AS anonymous,has_function_privilege('service_role',oid,'EXECUTE') AS service FROM pg_proc WHERE oid='public.authorization_field_state_command(text,uuid,boolean)'::regprocedure",
      )
    ).rows[0];
    assert.deepEqual(modes, {
      prosecdef: false,
      anonymous: false,
      service: false,
    });
    return 5;
  } finally {
    await one.query("ROLLBACK");
    await two.query("ROLLBACK");
    await db.query("DELETE FROM order_work_subphases WHERE id=$1", [S]);
    await db.query("DELETE FROM order_work_phases WHERE id=$1", [F]);
    await db.query("DELETE FROM order_campo_assignments WHERE order_id=$1", [
      O,
    ]);
    await db.query("DELETE FROM order_employees WHERE order_id=$1", [O]);
    await db.query("DELETE FROM employees WHERE id=$1", [E]);
    await db.query("DELETE FROM orders WHERE id IN($1,$2)", [O, O2]);
    await db.query("DELETE FROM staff_permissions WHERE user_id=$1", [U]);
    await db.query("DELETE FROM user_roles WHERE user_id=$1", [U]);
    await db.query("DELETE FROM profiles WHERE id=$1", [U]);
    await db.query(
      "UPDATE private.authorization_actions SET binding_ready=false,scope_options=ARRAY['legacy'] WHERE action_id IN('trasversale.5.4','trasversale.5.7')",
    );
    if (priorSource)
      await db.query(
        "UPDATE private.authorization_test_field_source SET visible=$1,children_visible=$2 WHERE company_id=$3",
        [priorSource.visible, priorSource.children_visible, A],
      );
    else
      await db.query(
        "DELETE FROM private.authorization_test_field_source WHERE company_id=$1",
        [A],
      );
  }
}
