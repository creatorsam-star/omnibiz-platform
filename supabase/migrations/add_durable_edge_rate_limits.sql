-- Durable fixed-window rate limits for public Edge Function endpoints.
create table if not exists public.edge_rate_limits (
  scope text not null check (length(scope) between 1 and 80),
  key_hash text not null check (key_hash ~ '^[a-f0-9]{64}$'),
  window_start timestamptz not null,
  request_count integer not null default 0 check (request_count >= 0),
  primary key (scope, key_hash, window_start)
);
alter table public.edge_rate_limits enable row level security;
revoke all on public.edge_rate_limits from public, anon, authenticated;
grant all on public.edge_rate_limits to service_role;

create or replace function public.consume_edge_rate_limit(
  p_scope text,
  p_key_hash text,
  p_limit integer,
  p_window_seconds integer default 60
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_window timestamptz;
  v_count integer;
begin
  if p_scope is null or length(p_scope) not between 1 and 80
     or p_key_hash is null or p_key_hash !~ '^[a-f0-9]{64}$'
     or p_limit < 1 or p_limit > 10000
     or p_window_seconds < 1 or p_window_seconds > 3600 then
    raise exception 'Invalid rate-limit parameters';
  end if;
  v_window := to_timestamp(floor(extract(epoch from clock_timestamp()) / p_window_seconds) * p_window_seconds);
  insert into public.edge_rate_limits(scope,key_hash,window_start,request_count)
  values (p_scope,p_key_hash,v_window,1)
  on conflict (scope,key_hash,window_start)
  do update set request_count = public.edge_rate_limits.request_count + 1
  returning request_count into v_count;
  delete from public.edge_rate_limits
  where scope = p_scope and window_start < clock_timestamp() - interval '2 days';
  return v_count <= p_limit;
end;
$$;
revoke all on function public.consume_edge_rate_limit(text,text,integer,integer) from public, anon, authenticated;
grant execute on function public.consume_edge_rate_limit(text,text,integer,integer) to service_role;
