import assert from "node:assert/strict";

/** Prove real trigger composition; no setting skips production enforcement. */
export async function verifyInheritedTrigger(db) {
  const company = "a0000000-0000-4000-8000-000000000001",
    actor = "10000000-0000-4000-8000-000000000002",
    admin = "10000000-0000-4000-8000-000000000001";
  const value = async (sql, args = []) =>
    Object.values((await db.query(sql, args)).rows[0])[0];
  const legacy = () =>
    value(
      "SELECT to_jsonb(s)-ARRAY['action_permissions','action_permissions_revision','updated_at'] FROM staff_permissions s WHERE user_id=$1 AND company_id=$2",
      [actor, company],
    );
  let checks = 0;
  await db.query("BEGIN");
  try {
    await db.query(
      "ALTER TABLE staff_permissions DISABLE TRIGGER trg_permessi_modifica_segue_visibilita",
    );
    await db.query(
      "UPDATE staff_permissions SET can_edit_marketing=true,can_edit_marketing_contacts=false,can_edit_marketing_opportunities=false WHERE user_id=$1",
      [actor],
    );
    await db.query(
      "ALTER TABLE staff_permissions ENABLE TRIGGER trg_permessi_modifica_segue_visibilita",
    );
    const before = await legacy();
    const save = async (patch, actions) => {
      const revision = await value(
        "SELECT action_permissions_revision FROM staff_permissions WHERE user_id=$1 AND company_id=$2",
        [actor, company],
      );
      await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [
        admin,
      ]);
      await db.query("SET LOCAL ROLE authenticated");
      try {
        return await value(
          "SELECT public.authorization_save_user($1,$2,$3,$4::jsonb,$5::jsonb)",
          [
            company,
            actor,
            revision,
            JSON.stringify(patch),
            JSON.stringify(actions),
          ],
        );
      } finally {
        await db.query("RESET ROLE");
      }
    };
    // Actions ship dormant: a restriction cannot be saved before activation.
    await db.query("SAVEPOINT dormant");
    await assert.rejects(
      db.query(
        "SELECT public.authorization_save_user($1,$2,(SELECT action_permissions_revision FROM staff_permissions WHERE user_id=$2 AND company_id=$1),'{}'::jsonb,$3::jsonb) FROM set_config('request.jwt.claim.sub',$4,true)",
        [
          company,
          actor,
          JSON.stringify({
            "trasversale.1.1": { decision: "deny", scope: "company" },
          }),
          admin,
        ],
      ),
      /non sono ancora disponibili/,
    );
    await db.query("ROLLBACK TO SAVEPOINT dormant");
    checks++;
    // Activated only inside this rolled-back transaction.
    await db.query(
      "UPDATE private.authorization_actions SET binding_ready=true WHERE action_id='trasversale.1.1'",
    );
    await save(
      {},
      { "trasversale.1.1": { decision: "deny", scope: "company" } },
    );
    assert.deepEqual(await legacy(), before);
    checks++;
    await save(
      {},
      { "trasversale.1.1": { decision: "inherit", scope: "legacy" } },
    );
    assert.deepEqual(await legacy(), before);
    checks++;
    await save({ can_view_orders: false }, {});
    assert.equal(
      await value(
        "SELECT can_edit_orders FROM staff_permissions WHERE user_id=$1",
        [actor],
      ),
      false,
    );
    checks++;
    await save({ sola_lettura: true }, {});
    assert.equal(
      await value(
        "SELECT can_manage_payments OR can_edit_settings_orders FROM staff_permissions WHERE user_id=$1",
        [actor],
      ),
      false,
    );
    checks++;
    return checks;
  } finally {
    await db.query("RESET ROLE;ROLLBACK");
  }
}
