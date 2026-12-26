-- 適用済み（migration 名 mac_ai_relay）。MineAvatarCraft: AI の利用回数（日本時間の1日ごと）
create table public.mac_ai_log (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  day date not null default (now() at time zone 'Asia/Tokyo')::date,
  at timestamptz not null default now()
);
create index mac_ai_log_day_ip on public.mac_ai_log (day, ip_hash);
alter table public.mac_ai_log enable row level security;
revoke all on public.mac_ai_log from anon, authenticated;

create function public.mac_srv_use(p_ip text, p_limit int, p_total int) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare d date := (now() at time zone 'Asia/Tokyo')::date; mine int; everyone int; v_id bigint;
begin
  perform pg_advisory_xact_lock(hashtext('mac_ai_use'));
  delete from public.mac_ai_log where day < d - 1;
  select count(*) filter (where ip_hash = p_ip), count(*) into mine, everyone from public.mac_ai_log where day = d;
  if mine >= p_limit then return jsonb_build_object('ok', false, 'why', 'you'); end if;
  if everyone >= p_total then return jsonb_build_object('ok', false, 'why', 'all'); end if;
  insert into public.mac_ai_log (ip_hash) values (p_ip) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'left', p_limit - mine - 1);
end $$;

create function public.mac_srv_refund(p_id bigint) returns void
language sql security definer set search_path to '' as $$ delete from public.mac_ai_log where id = p_id $$;

create function public.mac_srv_keys() returns text[]
language sql security definer set search_path to '' as $$
  select coalesce(
    (select array_agg(decrypted_secret order by name) from vault.decrypted_secrets where name like 'mac\_gemini\_key\_%'),
    (select array_agg(decrypted_secret order by name) from vault.decrypted_secrets where name like 'mb\_gemini\_key\_%'),
    '{}') $$;

revoke all on function public.mac_srv_use(text,int,int), public.mac_srv_refund(bigint), public.mac_srv_keys() from public, anon, authenticated;
grant execute on function public.mac_srv_use(text,int,int), public.mac_srv_refund(bigint), public.mac_srv_keys() to service_role;
