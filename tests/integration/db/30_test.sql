-- =============================================================
--  Integration test del database del FestivalBPL
--  Ogni controllo scrive una riga in t.risultati.
-- =============================================================
\set A  '''00000000-0000-0000-0000-0000000000a1'''
\set U1 '''00000000-0000-0000-0000-0000000000b1'''
\set U2 '''00000000-0000-0000-0000-0000000000b2'''
\set U3 '''00000000-0000-0000-0000-0000000000b3'''
\set G1 '''00000000-0000-0000-0000-0000000000c1'''
\set G2 '''00000000-0000-0000-0000-0000000000c2'''

-- ---------- Preparazione (come postgres) ----------
insert into public.cantanti (id, nome) overriding system value values (101,'Anna'),(102,'Bruno'),(103,'Carla'),(104,'Dario');
insert into public.serata_cantanti values (1,101,1),(1,102,2),(1,103,3),(2,101,1);
insert into public.giudici (user_id, nome) values (:G1,'Faya'),(:G2,'North');

-- ---------- Serate iniziali ----------
select t.ok((select count(*) from public.serate) = 3, 'schema: crea le 3 serate iniziali');
select t.ok((select string_agg(nome, '|' order by numero) from public.serate) = 'Presentazione e audizioni|Duetti|Finale', 'schema: nomi delle serate');
select t.ok((select bool_and(not televoto_aperto and not giuria_aperta and peso_giuria = 60) from public.serate), 'schema: serate chiuse e peso giuria 60 di default');

-- ---------- Ospite (anon) ----------
reset role; select t.come('anon');
select t.ok((select count(*) from public.serate) = 3, 'ospite: legge le serate');
select t.ok((select count(*) from public.cantanti) = 4, 'ospite: legge i cantanti');
select t.ok((select count(*) from public.serata_cantanti) = 4, 'ospite: legge chi è in gara');
select t.fallisce($$insert into public.voti (serata_id, cantante_id, user_id) values (1,101,'00000000-0000-0000-0000-0000000000b1')$$, 'ospite: non può votare');
select t.ok((select count(*) from public.voti) = 0, 'ospite: non vede i voti');
select t.ok((select count(*) from public.bonus) = 0, 'ospite: non vede i bonus');
select t.fallisce($$select * from public.classifica(1)$$, 'ospite: classifica nascosta se i risultati non sono pubblici', 'P0001');
update public.serate set televoto_aperto = true;
select t.ok((select count(*) from public.serate where televoto_aperto) = 0, 'ospite: un update sulle serate non ha effetto');

-- ---------- Utente normale ----------
reset role; select t.come('authenticated', :U1);
select t.ok(not public.is_admin(), 'utente: non è admin');
select t.ok(not public.is_giudice(), 'utente: non è giudice');
select t.fallisce($$insert into public.cantanti (nome) values ('Hacker')$$, 'utente: non aggiunge cantanti', '42501');
select t.fallisce($$select public.apri_televoto(1)$$, 'utente: non apre il televoto', 'P0001');
select t.fallisce($$select public.apri_giuria(1)$$, 'utente: non apre la giuria', 'P0001');
update public.serate set televoto_aperto = true;
select t.ok((select count(*) from public.serate where televoto_aperto) = 0, 'utente: un update sulle serate non ha effetto');
select t.fallisce($$insert into public.voti (serata_id, cantante_id) values (1,101)$$, 'utente: non vota a televoto chiuso', '42501');
select t.fallisce($$insert into public.admins values ('00000000-0000-0000-0000-0000000000b1')$$, 'utente: non si fa admin da solo', '42501');
select t.fallisce($$insert into public.giudici (user_id, nome) values ('00000000-0000-0000-0000-0000000000b1','io')$$, 'utente: non si fa giudice da solo', '42501');
select t.fallisce($$insert into public.bonus (serata_id,cantante_id,punti,motivo) values (1,101,99,'x')$$, 'utente: non assegna bonus', '42501');

-- ---------- Admin: apertura televoto ----------
reset role; select t.come('authenticated', :A);
select t.ok(public.is_admin(), 'admin: è admin');
select public.apri_televoto(2);
select public.apri_televoto(1);
select t.ok((select array_agg(numero order by numero) from public.serate where televoto_aperto) = '{1}', 'admin: apri_televoto lascia aperta una sola serata');
select t.fallisce($$update public.serate set peso_giuria = 101 where id = 1$$, 'admin: il peso giuria non supera 100', '23514');
select t.fallisce($$update public.serate set peso_giuria = -1 where id = 1$$, 'admin: il peso giuria non è negativo', '23514');

-- ---------- Televoto ----------
reset role; select t.come('authenticated', :U1);
select t.riesce($$insert into public.voti (serata_id, cantante_id) values (1,101)$$, 'televoto: un utente vota a televoto aperto');
select t.fallisce($$insert into public.voti (serata_id, cantante_id) values (1,102)$$, 'televoto: secondo voto nella stessa serata rifiutato', '23505');
select t.fallisce($$insert into public.voti (serata_id, cantante_id) values (2,101)$$, 'televoto: niente voto su una serata chiusa', '42501');
select t.fallisce($$insert into public.voti (serata_id, cantante_id, user_id) values (1,101,'00000000-0000-0000-0000-0000000000b2')$$, 'televoto: non si vota a nome di un altro', '42501');
select t.ok((select count(*) from public.voti) = 1, 'televoto: un utente vede solo il proprio voto');
reset role; select t.come('authenticated', :U2);
select t.fallisce($$insert into public.voti (serata_id, cantante_id) values (1,104)$$, 'televoto: niente voto a un cantante non in gara quella sera', '23503');
select t.riesce($$insert into public.voti (serata_id, cantante_id) values (1,101)$$, 'televoto: un secondo utente vota');
select t.ok((select count(*) from public.voti) = 1, 'televoto: il secondo utente non vede il voto del primo');
delete from public.voti;
reset role;
select t.ok((select count(*) from public.voti) = 2, 'televoto: un utente non può cancellare voti');
select t.come('authenticated', :U2);
reset role; select t.come('authenticated', :U3);
select t.riesce($$insert into public.voti (serata_id, cantante_id) values (1,102)$$, 'televoto: un terzo utente vota');

-- ---------- Giuria ----------
reset role; select t.come('authenticated', :G1);
select t.ok(public.is_giudice(), 'giuria: il giudice è riconosciuto');
select t.fallisce($$insert into public.voti_giuria (serata_id,cantante_id,punteggio) values (1,101,6)$$, 'giuria: niente voti a giuria chiusa', '42501');
reset role; select t.come('authenticated', :A);
select public.apri_giuria(1);
select t.ok((select array_agg(numero) from public.serate where giuria_aperta) = '{1}', 'giuria: apri_giuria apre una sola serata');
reset role; select t.come('authenticated', :U1);
select t.fallisce($$insert into public.voti_giuria (serata_id,cantante_id,punteggio) values (1,101,10)$$, 'giuria: chi non è giudice non vota in giuria', '42501');
reset role; select t.come('authenticated', :G1);
select t.riesce($$insert into public.voti_giuria (serata_id,cantante_id,punteggio) values (1,101,5),(1,102,9),(1,103,3)$$, 'giuria: il giudice vota tutti i cantanti');
select t.fallisce($$insert into public.voti_giuria (serata_id,cantante_id,punteggio) values (1,101,7)$$, 'giuria: un solo voto per cantante (duplicato rifiutato)', '23505');
select t.riesce($$insert into public.voti_giuria (serata_id,cantante_id,giudice_id,punteggio) values (1,101,'00000000-0000-0000-0000-0000000000c1',6)
  on conflict (serata_id,cantante_id,giudice_id) do update set punteggio = excluded.punteggio$$, 'giuria: il giudice cambia voto (upsert come fa il sito)');
select t.ok((select punteggio from public.voti_giuria where cantante_id = 101) = 6, 'giuria: il voto cambiato è salvato');
select t.fallisce($$update public.voti_giuria set punteggio = 11 where cantante_id = 101$$, 'giuria: voto oltre 10 rifiutato', '23514');
select t.fallisce($$update public.voti_giuria set punteggio = 0 where cantante_id = 101$$, 'giuria: voto sotto 1 rifiutato', '23514');
select t.fallisce($$insert into public.voti_giuria (serata_id,cantante_id,giudice_id,punteggio) values (1,101,'00000000-0000-0000-0000-0000000000c2',1)$$, 'giuria: non si vota a nome di un altro giudice', '42501');
reset role; select t.come('authenticated', :G2);
select t.riesce($$insert into public.voti_giuria (serata_id,cantante_id,punteggio) values (1,101,8),(1,102,7)$$, 'giuria: il secondo giudice vota');
select t.ok((select count(*) from public.voti_giuria) = 2, 'giuria: un giudice vede solo i propri voti');
update public.voti_giuria set punteggio = 1 where giudice_id = '00000000-0000-0000-0000-0000000000c1';
reset role;
select t.ok((select punteggio from public.voti_giuria where giudice_id = '00000000-0000-0000-0000-0000000000c1' and cantante_id = 101) = 6, 'giuria: un giudice non modifica i voti di un altro');

-- ---------- Bonus ----------
select t.come('authenticated', :A);
select t.riesce($$insert into public.bonus (serata_id,cantante_id,punti,motivo) values (1,102,5,'Canzone con testo migliore'),(1,103,-2,'Ritardo sul palco')$$, 'bonus: l''admin assegna bonus e penalità');
select t.fallisce($$insert into public.bonus (serata_id,cantante_id,punti,motivo) values (1,104,5,'x')$$, 'bonus: niente bonus a chi non è in gara quella sera', '23503');

-- ---------- Classifica ----------
-- Televoto: Anna 2, Bruno 1, Carla 0 (3 voti)
-- Giuria:   Anna (6+8)/2 = 7, Bruno (9+7)/2 = 8, Carla 3 (un solo giudice)
-- Peso 60:  Anna 66.67*0.4 + 70*0.6 = 68.67 | Bruno 33.33*0.4 + 80*0.6 + 5 = 66.33 | Carla 30*0.6 - 2 = 16
create temp table cl as select * from public.classifica(1);
select t.ok((select string_agg(nome, ',' order by punteggio desc) from cl) = 'Anna,Bruno,Carla', 'classifica: ordine con peso 60', (select string_agg(nome||'='||punteggio, ' ') from cl));
select t.ok((select punteggio from cl where nome='Anna') = 68.67, 'classifica: punteggio Anna 68.67');
select t.ok((select punteggio from cl where nome='Bruno') = 66.33, 'classifica: punteggio Bruno 66.33 (bonus incluso)');
select t.ok((select punteggio from cl where nome='Carla') = 16.00, 'classifica: punteggio Carla 16 (penalità inclusa)');
select t.ok((select perc_televoto from cl where nome='Anna') = 66.7, 'classifica: percentuale televoto arrotondata');
select t.ok((select media_giuria from cl where nome='Carla') = 3 and (select giudici_votanti from cl where nome='Carla') = 1, 'classifica: media e numero giudici');
select t.ok((select motivi_bonus from cl where nome='Bruno') = 'Canzone con testo migliore (+5)', 'classifica: motivo del bonus leggibile');
select t.ok((select count(*) from cl) = 3, 'classifica: solo i cantanti in gara quella sera');
select t.ok((select count(*) from public.classifica(2) where voti_televoto = 0 and punteggio = 0) = 1, 'classifica: serata senza voti dà zero, non errore');
drop table cl;

update public.serate set peso_giuria = 0 where id = 1;
select t.ok((select string_agg(nome||'='||punteggio, ' ' order by punteggio desc) from public.classifica(1)) = 'Anna=66.67 Bruno=38.33 Carla=-2.00', 'classifica: peso 0 = solo televoto + bonus', (select string_agg(nome||'='||punteggio, ' ' order by punteggio desc) from public.classifica(1)));
update public.serate set peso_giuria = 100 where id = 1;
select t.ok((select string_agg(nome||'='||punteggio, ' ' order by punteggio desc) from public.classifica(1)) = 'Bruno=85.00 Anna=70.00 Carla=28.00', 'classifica: peso 100 = solo giuria + bonus', (select string_agg(nome||'='||punteggio, ' ' order by punteggio desc) from public.classifica(1)));
update public.serate set peso_giuria = 60 where id = 1;

reset role; select t.come('authenticated', :U1);
select t.fallisce($$select * from public.classifica(1)$$, 'classifica: un utente non la vede se non è pubblica', 'P0001');
reset role; select t.come('authenticated', :A);
update public.serate set risultati_pubblici = true where id = 1;
reset role; select t.come('anon');
select t.ok((select count(*) from public.classifica(1)) = 3, 'classifica: con risultati pubblici la vede anche un ospite');
select t.fallisce($$select * from public.classifica(2)$$, 'classifica: le altre serate restano nascoste', 'P0001');

-- ---------- Chiusura giuria ----------
reset role; select t.come('authenticated', :A);
update public.serate set giuria_aperta = false where id = 1;
reset role; select t.come('authenticated', :G1);
update public.voti_giuria set punteggio = 10 where cantante_id = 103;
reset role;
select t.ok((select punteggio from public.voti_giuria where giudice_id = '00000000-0000-0000-0000-0000000000c1' and cantante_id = 103) = 3, 'giuria: a giuria chiusa i voti non si modificano');

-- ---------- Pulizie dell'admin ----------
select t.come('authenticated', :A);
delete from public.serata_cantanti where serata_id = 1 and cantante_id = 103;
reset role;
select t.ok(not exists (select 1 from public.voti_giuria where cantante_id = 103 and serata_id = 1)
        and not exists (select 1 from public.bonus where cantante_id = 103 and serata_id = 1), 'admin: togliere un cantante da una serata cancella i suoi voti e bonus');
select t.come('authenticated', :A);
delete from public.voti_giuria where serata_id = 1; delete from public.voti where serata_id = 1;
reset role;
select t.ok((select count(*) from public.voti where serata_id = 1) = 0 and (select count(*) from public.voti_giuria where serata_id = 1) = 0, 'admin: azzera voti di una serata');
select t.ok((select count(*) from public.bonus where serata_id = 1) = 1, 'admin: azzerare i voti lascia i bonus');
select t.come('authenticated', :A);
delete from public.giudici where user_id = '00000000-0000-0000-0000-0000000000c2';
reset role;
select t.ok(not exists (select 1 from public.giudici where user_id = '00000000-0000-0000-0000-0000000000c2'), 'admin: rimuove un giudice');
