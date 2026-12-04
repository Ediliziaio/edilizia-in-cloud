import assert from "node:assert/strict";

/** Local PostgreSQL only. Real concurrent sessions, not Promise mocks. */
export async function verifyFieldPhotos(db, make) {
  const A = "a0000000-0000-4000-8000-000000000001",
    U = "af240000-0000-4000-8000-000000000010";
  const O = "af240000-0000-4000-8000-000000000001",
    F = "af240000-0000-4000-8000-000000000002";
  const one = await make(),
    two = await make();
  let checks = 0;
  const begin = async (c) => {
    await c.query("BEGIN");
    await c.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [U]);
    await c.query("SET LOCAL ROLE authenticated");
  };
  const command = (c, add = [], remove = []) =>
    c.query(
      "SELECT public.authorization_field_photo_command($1,$2,$3) AS confirmation",
      [F, add, remove],
    );
  const photos = async () =>
    (await db.query("SELECT foto_urls FROM order_work_phases WHERE id=$1", [F]))
      .rows[0].foto_urls;
  const pid = (await two.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
  const wait = async () => {
    for (let i = 0; i < 100; i++) {
      if (
        (
          await db.query(
            "SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1",
            [pid],
          )
        ).rows[0]?.wait_event_type === "Lock"
      )
        return;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw Error("Photo command did not reach the row lock");
  };
  try {
    await db.query("INSERT INTO profiles(id,company_id) VALUES($1,$2)", [U, A]);
    await db.query(
      "INSERT INTO user_roles(user_id,role) VALUES($1,'company_staff')",
      [U],
    );
    await db.query(
      "INSERT INTO staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_orders,can_edit_orders) VALUES($1,$2,false,true,true,true)",
      [U, A],
    );
    await db.query("INSERT INTO orders(id,company_id) VALUES($1,$2)", [O, A]);
    await db.query(
      "INSERT INTO order_work_phases(id,company_id,order_id) VALUES($1,$2,$3)",
      [F, A, O],
    );
    await db.query(
      "INSERT INTO private.authorization_test_field_source(company_id,visible,children_visible) VALUES($1,true,true) ON CONFLICT(company_id) DO UPDATE SET visible=true,children_visible=true",
      [A],
    );
    await begin(one);
    await command(one, ["first"]);
    await begin(two);
    const append = command(two, ["second"]);
    await wait();
    checks++;
    await one.query("COMMIT");
    assert.equal((await append).rows[0].confirmation.added, 1);
    checks++;
    await two.query("COMMIT");
    assert.deepEqual(await photos(), ["first", "second"]);
    checks++;
    await begin(one);
    await command(one, ["third"]);
    await begin(two);
    const remove = command(two, [], ["first"]);
    await wait();
    checks++;
    await one.query("COMMIT");
    assert.equal((await remove).rows[0].confirmation.removed, 1);
    checks++;
    await two.query("COMMIT");
    assert.deepEqual(await photos(), ["second", "third"]);
    checks++;
    await begin(one);
    assert.equal((await command(one, ["third"])).rows[0].confirmation.added, 0);
    checks++;
    await one.query("COMMIT");
    assert.deepEqual(await photos(), ["second", "third"]);
    checks++;
    await begin(one);
    await command(one, ["fourth"]);
    await begin(two);
    const revoked = command(two, ["forbidden"]).then(
      (value) => ({ value }),
      (error) => ({ error }),
    );
    await wait();
    checks++;
    await db.query(
      "UPDATE staff_permissions SET permessi_dettagliati=true,can_edit_orders=false WHERE user_id=$1 AND company_id=$2",
      [U, A],
    );
    assert.equal(
      (
        await db.query(
          "SELECT can_edit_orders FROM staff_permissions WHERE user_id=$1 AND company_id=$2",
          [U, A],
        )
      ).rows[0].can_edit_orders,
      false,
    );
    checks++;
    await one.query("COMMIT");
    assert.equal((await revoked).error?.code, "42501");
    checks++;
    await two.query("ROLLBACK");
    assert.deepEqual(await photos(), ["second", "third", "fourth"]);
    checks++;
  } finally {
    await one.query("ROLLBACK");
    await two.query("ROLLBACK");
    await db.query("DELETE FROM order_work_phases WHERE id=$1", [F]);
    await db.query("DELETE FROM orders WHERE id=$1", [O]);
    await db.query("DELETE FROM staff_permissions WHERE user_id=$1", [U]);
    await db.query("DELETE FROM user_roles WHERE user_id=$1", [U]);
    await db.query("DELETE FROM profiles WHERE id=$1", [U]);
  }
  return checks;
}
