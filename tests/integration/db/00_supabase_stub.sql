-- Simula le parti di Supabase che lo schema usa: ruoli anon/authenticated,
-- schema auth con la tabella users e la funzione auth.uid() letta dal JWT.
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key, raw_user_meta_data jsonb default '{}');
create or replace function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
create table if not exists auth.identities (user_id uuid references auth.users(id) on delete cascade, provider text, identity_data jsonb);
