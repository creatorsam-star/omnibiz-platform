-- Marketplace dispute notification preferences and idempotent delivery logs.
alter table public.notification_preferences
  add column if not exists email_marketplace_disputes boolean not null default true;

alter table public.notification_events
  add column if not exists source_event_id uuid;

alter table public.notification_events
  drop constraint if exists notification_events_event_type_check;

alter table public.notification_events
  add constraint notification_events_event_type_check
  check (event_type = any (array[
    'order_created','payment_received','customer_receipt','order_dispatched',
    'order_delivered','notification_failed','marketplace_dispute_opened',
    'marketplace_dispute_evidence_added','marketplace_dispute_seller_response',
    'marketplace_dispute_admin_update'
  ]::text[]));

alter table public.notification_events
  add constraint notification_events_source_event_channel_key
  unique (source_event_id, channel);

create index if not exists notification_events_business_created_idx
  on public.notification_events (business_id, created_at desc);

create or replace function public.save_marketplace_dispute_notification_preference(
  target_business uuid,
  enabled boolean
) returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not public.has_business_role(target_business,array['owner','admin']) then
    raise exception 'Owner or admin access required';
  end if;
  insert into public.notification_preferences(business_id,email_marketplace_disputes)
  values(target_business,enabled)
  on conflict (business_id) do update
    set email_marketplace_disputes=excluded.email_marketplace_disputes,
        updated_at=now();
  return true;
end;
$function$;
revoke all on function public.save_marketplace_dispute_notification_preference(uuid,boolean) from public,anon;
grant execute on function public.save_marketplace_dispute_notification_preference(uuid,boolean) to authenticated;
