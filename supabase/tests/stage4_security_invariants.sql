-- Run in Supabase SQL Editor or as part of the database test suite.
-- Read-only catalog assertions; raises an exception if a security invariant fails.
do $$
declare v_count integer;
begin
  select count(*) into v_count
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r' and not c.relrowsecurity;
  if v_count > 0 then raise exception 'FAIL: public tables without RLS: %',v_count; end if;

  select count(*) into v_count
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r'
    and has_table_privilege('anon',c.oid,'select,insert,update,delete,truncate,references,trigger');
  if v_count > 0 then raise exception 'FAIL: anon table privileges remain on % tables',v_count; end if;

  select count(*) into v_count
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and has_function_privilege('anon',p.oid,'execute');
  if v_count > 0 then raise exception 'FAIL: anon can execute % public functions',v_count; end if;

  select count(*) into v_count
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.prosecdef
    and has_function_privilege('authenticated',p.oid,'execute')
    and (p.proconfig is null or not ('search_path=""'=any(p.proconfig)));
  if v_count > 0 then raise exception 'FAIL: % authenticated-callable SECURITY DEFINER functions lack an empty pinned search_path',v_count; end if;

  select count(*) into v_count
  from pg_constraint f
  where f.contype='f' and f.connamespace='public'::regnamespace
    and not exists (
      select 1 from pg_index i
      where i.indrelid=f.conrelid and i.indisvalid and i.indisready
        and (select array_agg(x order by ord)
             from unnest(i.indkey::smallint[]) with ordinality u(x,ord)
             where ord<=cardinality(f.conkey))=f.conkey
    );
  if v_count > 0 then raise exception 'FAIL: % public foreign keys lack a leading-column index',v_count; end if;

  raise notice 'PASS: public RLS, anon grants, authenticated SECURITY DEFINER search_path and FK index invariants.';
end $$;
