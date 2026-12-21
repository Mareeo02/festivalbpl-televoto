create schema if not exists t;
grant usage on schema t to anon, authenticated;
create table if not exists t.risultati (n serial, nome text, ok boolean, dettaglio text);
grant all on t.risultati to anon, authenticated;
grant all on sequence t.risultati_n_seq to anon, authenticated;

-- Utenti di prova
insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000a1'),  -- admin
  ('00000000-0000-0000-0000-0000000000b1'),  -- pubblico 1
  ('00000000-0000-0000-0000-0000000000b2'),  -- pubblico 2
  ('00000000-0000-0000-0000-0000000000b3'),  -- pubblico 3
  ('00000000-0000-0000-0000-0000000000c1'),  -- giudice 1
  ('00000000-0000-0000-0000-0000000000c2')   -- giudice 2
on conflict do nothing;
insert into public.admins values ('00000000-0000-0000-0000-0000000000a1') on conflict do nothing;

create or replace function t.come(p_ruolo text, p_utente text default null) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_utente, ''), false);
  execute format('set role %I', p_ruolo);
end $$;
grant execute on function t.come(text, text) to anon, authenticated;

create or replace function t.ok(p_cond boolean, p_nome text, p_dettaglio text default null) returns void
language plpgsql as $$
begin
  insert into t.risultati (nome, ok, dettaglio) values (p_nome, coalesce(p_cond, false), p_dettaglio);
end $$;
grant execute on function t.ok(boolean, text, text) to anon, authenticated;

-- Esegue un'istruzione che DEVE fallire; se l'errore atteso arriva il test passa
create or replace function t.fallisce(p_sql text, p_nome text, p_stato text default null) returns void
language plpgsql as $$
begin
  execute p_sql;
  insert into t.risultati (nome, ok, dettaglio) values (p_nome, false, 'nessun errore');
exception when others then
  insert into t.risultati (nome, ok, dettaglio)
  values (p_nome, p_stato is null or sqlstate = p_stato, sqlstate || ' ' || sqlerrm);
end $$;
grant execute on function t.fallisce(text, text, text) to anon, authenticated;

-- Esegue un'istruzione che deve riuscire
create or replace function t.riesce(p_sql text, p_nome text) returns void
language plpgsql as $$
begin
  execute p_sql;
  insert into t.risultati (nome, ok) values (p_nome, true);
exception when others then
  insert into t.risultati (nome, ok, dettaglio) values (p_nome, false, sqlstate || ' ' || sqlerrm);
end $$;
grant execute on function t.riesce(text, text) to anon, authenticated;
