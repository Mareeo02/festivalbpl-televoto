-- Ruolo Fanta: richiesta, approvazione e limiti
\set A  '''00000000-0000-0000-0000-0000000000a1'''
\set U1 '''00000000-0000-0000-0000-0000000000b1'''
\set U2 '''00000000-0000-0000-0000-0000000000b2'''
reset role;
update auth.users set raw_user_meta_data = '{"full_name":"mario.","custom_claims":{"global_name":"Mario"}}' where id = :U1;
select t.come('anon');
select t.fallisce($$select public.fanta_chiedi_ruolo()$$, 'ruolo fanta: un ospite non può chiederlo', 'P0001');
reset role; select t.come('authenticated', :U1);
select t.fallisce($$insert into public.fanta_autori values ('00000000-0000-0000-0000-0000000000b1','io',true)$$, 'ruolo fanta: nessuno se lo assegna da solo', '42501');
select public.fanta_chiedi_ruolo(); select public.fanta_chiedi_ruolo();
select t.ok((select count(*) from public.fanta_autori where nome = 'Mario' and not approvato) = 1, 'ruolo fanta: la richiesta prende il nome Discord e resta in attesa');
update public.fanta_autori set approvato = true;
select t.ok(not public.is_fanta(), 'ruolo fanta: nessuno si approva da solo');
select t.fallisce($$insert into public.fanta_regole (descrizione, punti) values ('Abusiva', 5)$$, 'ruolo fanta: in attesa non si scrivono regole', '42501');
reset role; select t.come('authenticated', :U2);
select t.ok((select count(*) from public.fanta_autori) = 0, 'ruolo fanta: un utente non vede le richieste altrui');
reset role; select t.come('authenticated', :A);
select t.ok(public.is_fanta(), 'ruolo fanta: l''admin lo ha già');
update public.fanta_autori set approvato = true where user_id = :U1;
reset role; select t.come('authenticated', :U1);
select t.riesce($$insert into public.fanta_regole (descrizione, punti) values ('Scritta da Mario', 5)$$, 'ruolo fanta: approvato, scrive una regola');
update public.fanta_regole set punti = -7 where descrizione = 'Scritta da Mario';
select t.ok((select punti from public.fanta_regole where descrizione = 'Scritta da Mario') = -7, 'ruolo fanta: modifica una regola');
delete from public.fanta_regole where descrizione = 'Scritta da Mario';
select t.ok(not exists (select 1 from public.fanta_regole where descrizione = 'Scritta da Mario'), 'ruolo fanta: elimina una regola');
select t.ok(not public.is_admin(), 'ruolo fanta: non è admin');
select t.fallisce($$insert into public.fanta_eventi (cantante_id, regola_id) select 101, min(id) from public.fanta_regole$$, 'ruolo fanta: non assegna punti ai cantanti', '42501');
select t.fallisce($$insert into public.cantanti (nome) values ('X')$$, 'ruolo fanta: non tocca i cantanti', '42501');
reset role; select t.come('authenticated', :A);
delete from public.fanta_autori where user_id = :U1;
reset role; select t.come('authenticated', :U1);
select t.ok(not public.is_fanta(), 'ruolo fanta: l''admin lo toglie');
reset role;

-- ---------- Inviti per nome utente Discord ----------
insert into auth.identities values
  (:U1, 'discord', '{"full_name":"mario.99","name":"mario.99#0","custom_claims":{"global_name":"Mario"}}'),
  (:U2, 'discord', '{"full_name":"luca","name":"luca#0"}');
select t.come('anon');
select t.fallisce($$insert into public.fanta_inviti values ('luca')$$, 'inviti fanta: un ospite non invita', '42501');
select t.ok(not public.fanta_usa_invito(), 'inviti fanta: un ospite non riscatta niente');
reset role; select t.come('authenticated', :A);
select t.riesce($$insert into public.fanta_inviti values ('mario.99')$$, 'inviti fanta: l''admin invita un nome utente');
select t.fallisce($$insert into public.fanta_inviti values ('Cannetta 🥂')$$, 'inviti fanta: un nome visualizzato non è valido', '23514');
reset role; update auth.users set raw_user_meta_data = '{"full_name":"mario.99"}' where id = :U2;
select t.come('authenticated', :U2);
select t.fallisce($$insert into public.fanta_inviti values ('luca')$$, 'inviti fanta: un utente non si invita da solo', '42501');
select t.ok((select count(*) from public.fanta_inviti) = 0, 'inviti fanta: un utente non vede gli inviti');
select public.fanta_usa_invito();
select t.ok(not public.is_fanta(), 'inviti fanta: cambiarsi il nome nel profilo non ruba l''invito');
reset role; select t.come('authenticated', :U1);
select public.fanta_chiedi_ruolo();
select t.ok(public.fanta_usa_invito(), 'inviti fanta: l''invitato riscatta l''invito');
select t.ok(public.is_fanta(), 'inviti fanta: e ha subito il ruolo, anche con richiesta in attesa');
reset role;
select t.ok((select count(*) from public.fanta_inviti) = 0, 'inviti fanta: l''invito usato sparisce');
delete from public.fanta_autori where user_id = :U1;
select t.come('authenticated', :U1);
select public.fanta_usa_invito();
select t.ok(not public.is_fanta(), 'inviti fanta: tolto il ruolo, non torna da solo');
reset role;
