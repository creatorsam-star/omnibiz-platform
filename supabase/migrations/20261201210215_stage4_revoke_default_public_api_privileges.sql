-- Stage 4: remove broad default privileges from exposed public objects.
-- Public storefront operations are served through narrowly scoped Edge Functions.
do $$
declare r record;
begin
  for r in select schemaname, tablename from pg_tables where schemaname='public'
  loop
    execute format('revoke all privileges on table %I.%I from anon',r.schemaname,r.tablename);
    execute format('revoke truncate, references, trigger on table %I.%I from authenticated',r.schemaname,r.tablename);
  end loop;
end $$;
revoke execute on all functions in schema public from public, anon;
alter default privileges in schema public revoke execute on functions from public;
