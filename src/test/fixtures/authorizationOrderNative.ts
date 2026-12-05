import sources from "./authorization-order-native.json";

/** Pinned native bodies from a read-only metadata capture. Dependencies and
 * dispatch routing are synthetic here; the full-history fixture tests the real
 * helpers, policies and triggers separately. No business body is simplified. */
export function orderNativeEntrypoints() {
  return sources;
}
export function orderNativeDefinition(
  spec: (typeof sources)[number],
  oid: number,
) {
  const [name, types] = spec.signature.slice(0, -1).split("(");
  const args = types
    .split(",")
    .map((type, i) => `${spec.proargnames[i]} ${type}`)
    .join(",");
  const params = spec.proargnames.join(",");
  const result = ["change_order_status", "set_order_trashed"].includes(name)
    ? "void"
    : "jsonb";
  const call = (target: string) =>
    result === "void"
      ? `PERFORM ${target}(${params}); RETURN;`
      : `RETURN ${target}(${params});`;
  const old = spec.raw_name.replace("commercial_raw_rpc_", "");
  return `
    CREATE FUNCTION private.commercial_raw_rpc_${oid}(${args}) RETURNS ${result}
      LANGUAGE plpgsql SECURITY DEFINER SET search_path='public' AS $native$${spec.raw_source}$native$;
    REVOKE ALL ON FUNCTION private.commercial_raw_rpc_${oid}(${types}) FROM PUBLIC,anon,authenticated;
    CREATE FUNCTION public.commercial_guard_rpc_${oid}(${args}) RETURNS ${result}
      LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $guard$
      BEGIN INSERT INTO private.order_native_calls(entry_name) VALUES('${name}'); ${call(`private.commercial_raw_rpc_${oid}`)} END $guard$;
    REVOKE ALL ON FUNCTION public.commercial_guard_rpc_${oid}(${types}) FROM PUBLIC,anon;
    GRANT EXECUTE ON FUNCTION public.commercial_guard_rpc_${oid}(${types}) TO authenticated,service_role;
    CREATE FUNCTION private.commercial_rls_rpc_${oid}(${args}) RETURNS ${result}
      LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $reader$BEGIN ${call(`private.commercial_raw_rpc_${oid}`)} END $reader$;
    CREATE OR REPLACE FUNCTION public.${name}(${args}) RETURNS ${result}
      LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $dispatch$${spec.prosrc.replaceAll(old, String(oid))}$dispatch$;
    REVOKE ALL ON FUNCTION public.${name}(${types}) FROM PUBLIC,anon;
    GRANT EXECUTE ON FUNCTION public.${name}(${types}) TO authenticated,service_role;
  `;
}
