-- Insel-Quest: Mitteilungen (Web Push). Ergänzt schema.sql, darf mehrmals laufen.
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

-- Geräte, die Mitteilungen erhalten (ein Eintrag pro iPhone)
create table if not exists public.push_subs (
  endpoint   text primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  family_id  uuid not null references public.families (id) on delete cascade,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subs_user on public.push_subs (user_id);

-- Was wann gesendet wurde (verhindert Doppeltes, zeigt «zuletzt gesendet»)
create table if not exists public.push_log (
  id         bigserial primary key,
  family_id  uuid not null references public.families (id) on delete cascade,
  day        date not null,
  kind       text not null,
  text       text,
  by         text,
  auto       boolean not null default false,
  sent       int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists push_log_family_day on public.push_log (family_id, day);

-- Schlüssel für Mitteilungen; nur der Server (Edge Function) liest sie
create table if not exists public.push_config (
  id            int primary key default 1 check (id = 1),
  vapid_public  text,
  vapid_private jsonb,
  cron_secret   text not null default (md5(gen_random_uuid()::text || clock_timestamp()::text) || md5(gen_random_uuid()::text))
);
insert into public.push_config (id) values (1) on conflict (id) do nothing;

alter table public.push_subs   enable row level security;
alter table public.push_log    enable row level security;
alter table public.push_config enable row level security;
revoke all on public.push_subs, public.push_log, public.push_config from anon, authenticated;
grant select on public.push_log to authenticated;
drop policy if exists push_log_read on public.push_log;
create policy push_log_read on public.push_log for select to authenticated using (family_id = public.my_family() and public.is_parent());

-- Gerät für Mitteilungen anmelden oder abmelden
create or replace function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public as $$
declare f uuid := public.my_family();
begin
  if auth.uid() is null or f is null then raise exception 'nicht verbunden'; end if;
  insert into public.push_subs (endpoint, user_id, family_id, p256dh, auth)
  values (p_endpoint, auth.uid(), f, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, family_id = excluded.family_id, p256dh = excluded.p256dh, auth = excluded.auth;
end $$;

create or replace function public.push_unsubscribe(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from public.push_subs where endpoint = p_endpoint and user_id = auth.uid();
$$;

-- Öffentlicher Schlüssel für das Anmelden im Browser
create or replace function public.push_public_key()
returns text language sql stable security definer set search_path = public as $$
  select vapid_public from public.push_config where id = 1;
$$;

-- Eltern: Welche Geräte haben Mitteilungen eingeschaltet?
create or replace function public.push_devices()
returns table (role text, device text, since timestamptz)
language sql stable security definer set search_path = public as $$
  select m.role, m.device, min(s.created_at)
  from public.push_subs s join public.members m on m.user_id = s.user_id
  where m.family_id = public.my_family() and public.is_parent()
  group by m.user_id, m.role, m.device;
$$;

-- Hat dieses Gerät Mitteilungen eingeschaltet?
create or replace function public.push_mine()
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.push_subs where user_id = auth.uid();
$$;

revoke all on function public.push_subscribe(text, text, text), public.push_unsubscribe(text), public.push_public_key(), public.push_devices(), public.push_mine() from public, anon;
grant execute on function public.push_subscribe(text, text, text), public.push_unsubscribe(text), public.push_public_key(), public.push_devices(), public.push_mine() to authenticated;

-- Zeitplan: alle 5 Minuten prüft der Server, ob eine Erinnerung fällig ist
select cron.unschedule(jobid) from cron.job where jobname = 'iq-push-reminders';
select cron.schedule('iq-push-reminders', '*/5 * * * *', $job$
  select net.http_post(
    url := 'https://ilgwdcmusksujnodcrch.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron', (select cron_secret from public.push_config where id = 1)),
    body := '{"action":"cron"}'::jsonb,
    timeout_milliseconds := 20000
  );
$job$);
