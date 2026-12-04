/** Only the caller's synthetic DB and loopback RPC client are accepted. */
export async function verifyFieldHttp(db, rpc, check) {
  const A = "a0000000-0000-4000-8000-000000000001",
    B = "a0000000-0000-4000-8000-000000000002",
    U = "70000000-0000-4000-8000-000000000001";
  const O = "70000000-0000-4000-8000-000000000002",
    F = "70000000-0000-4000-8000-000000000003",
    F2 = "70000000-0000-4000-8000-000000000004",
    E = "70000000-0000-4000-8000-000000000005",
    OB = "70000000-0000-4000-8000-000000000006";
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
    "INSERT INTO private.authorization_test_field_source VALUES($1,true),($2,true)",
    [A, B],
  );
  const read = (order = O) =>
    rpc("authorization_field_phases", { _order: order }, { subject: U });
  const policy = (decision) =>
    JSON.stringify({
      version: 1,
      actions: { "trasversale.5.2": { decision, scope: "assigned" } },
    });
  const inherited = await read();
  check(
    "Field facade inherits native RLS-visible phases",
    inherited.status === 200 && inherited.data.length === 2,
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
    "UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['assigned'] WHERE action_id='trasversale.5.2'",
  );
  const assigned = await read();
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
  await db.query("UPDATE profiles SET is_blocked=true WHERE id=$1", [U]);
  const blocked = await read();
  check("Field projection rechecks blocked identities", blocked.status === 403);
  await db.query("UPDATE profiles SET is_blocked=false WHERE id=$1", [U]);
  await db.query("DELETE FROM order_employees WHERE order_id=$1", [O]);
  const removed = await read();
  check(
    "Stale derived site access cannot replace a removed phase assignment",
    removed.status === 403,
  );
  await db.query(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2",
    [policy("deny"), U],
  );
  const denied = await read();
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
    "UPDATE private.authorization_actions SET binding_ready=false,scope_options=ARRAY['legacy'] WHERE action_id='trasversale.5.2'",
  );
}
