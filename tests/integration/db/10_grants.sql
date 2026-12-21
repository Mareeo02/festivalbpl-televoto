-- Su Supabase i ruoli API hanno questi permessi sullo schema public
-- ("Grant API access to new tables automatically"). La sicurezza vera la fa la RLS.
grant usage on schema public to anon, authenticated;
grant all on all tables in schema public to anon, authenticated;
grant all on all sequences in schema public to anon, authenticated;
grant execute on all functions in schema public to anon, authenticated;
