-- =============================================================
--  Integration test del FantaFestivalBPL
-- =============================================================
\set A  '''00000000-0000-0000-0000-0000000000a1'''
\set U1 '''00000000-0000-0000-0000-0000000000b1'''
\set U2 '''00000000-0000-0000-0000-0000000000b2'''
\set U3 '''00000000-0000-0000-0000-0000000000b3'''
reset role;
-- Cantanti e prezzi (budget 100, squadra da 5)
insert into public.cantanti (id, nome, prezzo) overriding system value values (201,'Elio',10),(202,'Fabio',40),(203,'Gina',15)
  on conflict (id) do nothing;
insert into public.cantanti (id, nome) overriding system value values (101,'Anna'),(102,'Bruno'),(103,'Carla'),(104,'Dario')
  on conflict (id) do nothing;
update public.cantanti set prezzo = 30 where id = 101;
update public.cantanti set prezzo = 25 where id = 102;
update public.cantanti set prezzo = 20 where id = 103;
update public.cantanti set prezzo = 15 where id = 104;

select t.ok((select budget = 100 and dimensione = 5 and squadre_aperte from public.fanta_impostazioni), 'fanta: impostazioni iniziali 100 calici di birra, 5 cantanti, squadre aperte');
select t.ok((select count(*) from public.fanta_regole) = 10, 'fanta: regolamento iniziale di 10 bonus/malus, non duplicato rilanciando lo schema');
select t.ok((select prezzo from public.cantanti where id = 103) = 20, 'fanta: ogni cantante ha un prezzo');

-- ---------- Ospite ----------
select t.come('anon');
select t.fallisce($$select public.fanta_salva_squadra('X', array[101,102,103,104,201]::bigint[], 101)$$, 'fanta ospite: non crea squadre senza login', 'P0001');
select t.ok((select count(*) from public.fanta_regole) = 10, 'fanta ospite: legge il regolamento');
select t.ok((select count(*) from public.fanta_leghe) = 0, 'fanta ospite: non vede le leghe');

-- ---------- Squadra: regole ----------
reset role; select t.come('authenticated', :U1);
select t.fallisce($$select public.fanta_salva_squadra('X', array[101,102,103,104]::bigint[], 101)$$, 'fanta squadra: 4 cantanti rifiutati', 'P0001');
select t.fallisce($$select public.fanta_salva_squadra('X', array[101,101,102,103,104]::bigint[], 101)$$, 'fanta squadra: cantanti doppi rifiutati', 'P0001');
select t.fallisce($$select public.fanta_salva_squadra('X', array[101,102,103,104,202]::bigint[], 101)$$, 'fanta squadra: budget superato (130 su 100) rifiutato', 'P0001');
select t.fallisce($$select public.fanta_salva_squadra('X', array[101,102,103,104,201]::bigint[], 203)$$, 'fanta squadra: capitano fuori squadra rifiutato', 'P0001');
select t.fallisce($$select public.fanta_salva_squadra('X', array[101,102,103,104,999]::bigint[], 101)$$, 'fanta squadra: cantante inesistente rifiutato', 'P0001');
select t.fallisce($$select public.fanta_salva_squadra('  ', array[101,102,103,104,201]::bigint[], 101)$$, 'fanta squadra: nome vuoto rifiutato', 'P0001');
select t.riesce($$select public.fanta_salva_squadra('I Cucchiai', array[101,102,103,104,201]::bigint[], 101, 'Mario')$$, 'fanta squadra: squadra valida da 100 calici di birra esatti salvata');
select t.riesce($$select public.fanta_salva_squadra('I Cucchiai', array[101,102,103,203,201]::bigint[], 102, 'Mario')$$, 'fanta squadra: la squadra si può modificare');
select t.ok((select array_agg(cantante_id order by cantante_id) from public.fanta_squadra_cantanti) = '{101,102,103,201,203}' and (select capitano_id from public.fanta_squadre) = 102, 'fanta squadra: la modifica sostituisce cantanti e capitano', (select array_agg(cantante_id) from public.fanta_squadra_cantanti)::text);
select t.riesce($$select public.fanta_salva_squadra('I Cucchiai', array[101,102,103,104,201]::bigint[], 101, 'Mario')$$, 'fanta squadra: ritorno alla prima formazione');
select t.fallisce($$insert into public.fanta_squadre (nome) values ('Furbetti')$$, 'fanta squadra: non si scrive direttamente nella tabella', '42501');
select t.fallisce($$insert into public.fanta_squadra_cantanti values (1, 202)$$, 'fanta squadra: non si aggiunge un cantante aggirando il budget', '42501');
select t.fallisce($$insert into public.fanta_eventi (cantante_id, regola_id) values (101, 1)$$, 'fanta: un utente non assegna bonus', '42501');
update public.fanta_impostazioni set squadre_aperte = false;
reset role;
select t.ok((select squadre_aperte from public.fanta_impostazioni), 'fanta: un utente non chiude le squadre');

reset role; select t.come('authenticated', :U2);
select t.riesce($$select public.fanta_salva_squadra('Bari Boys', array[102,101,103,104,201]::bigint[], 102)$$, 'fanta squadra: secondo utente crea la sua squadra');
reset role; select t.come('authenticated', :U3);
select t.riesce($$select public.fanta_salva_squadra('Outsider', array[203,201,103,104,102]::bigint[], 203)$$, 'fanta squadra: terzo utente crea la sua squadra');
select t.ok((select count(*) from public.fanta_squadre) = 3, 'fanta squadra: le squadre di tutti sono visibili');
update public.fanta_squadre set nome = 'Hackerata' where nome = 'I Cucchiai';
reset role;
select t.ok(exists (select 1 from public.fanta_squadre where nome = 'I Cucchiai'), 'fanta squadra: nessuno modifica la squadra di un altro');

-- ---------- Squadre chiuse ----------
select t.come('authenticated', :A);
update public.fanta_impostazioni set squadre_aperte = false;
reset role; select t.come('authenticated', :U1);
select t.fallisce($$select public.fanta_salva_squadra('I Cucchiai', array[101,102,103,104,203]::bigint[], 101)$$, 'fanta: a squadre chiuse non si modifica', 'P0001');
reset role; select t.come('authenticated', :A);
update public.fanta_impostazioni set squadre_aperte = true;

-- ---------- Bonus/malus ----------
select t.riesce($$insert into public.fanta_regole (descrizione, punti) values ('Cita il Capitano', 20)$$, 'fanta admin: aggiunge una regola');
select t.fallisce($$insert into public.fanta_regole (descrizione, punti) values ('Niente', 0)$$, 'fanta admin: regola da 0 punti rifiutata', '23514');
insert into public.fanta_eventi (serata_id, cantante_id, regola_id) select 1, 101, id from public.fanta_regole where descrizione = 'Nomina Lossy';
insert into public.fanta_eventi (serata_id, cantante_id, regola_id) select 1, 102, id from public.fanta_regole where descrizione = 'Vince la serata';
insert into public.fanta_eventi (serata_id, cantante_id, regola_id) select 1, 103, id from public.fanta_regole where descrizione = 'Stona in modo evidente';
select t.ok((select string_agg(descrizione||'='||punti, ',' order by id) from public.fanta_eventi) = 'Nomina Lossy=10,Vince la serata=50,Stona in modo evidente=-10', 'fanta admin: gli eventi copiano testo e punti dalla regola');
select t.fallisce($$insert into public.fanta_eventi (cantante_id, descrizione) values (101, 'senza punti')$$, 'fanta admin: evento senza regola né punti rifiutato', 'P0001');
update public.fanta_regole set punti = 99 where descrizione = 'Nomina Lossy';
select t.ok((select punti from public.fanta_eventi where descrizione = 'Nomina Lossy') = 10, 'fanta: cambiare una regola non cambia gli eventi già assegnati');

-- ---------- Classifica ----------
-- Anna +10, Bruno +50, Carla -10, capitano x2
-- I Cucchiai (cap. Anna): 20 + 50 - 10 = 60 | Bari Boys (cap. Bruno): 10 + 100 - 10 = 100 | Outsider (cap. Gina 0): 50 - 10 = 40
reset role; select t.come('anon');
select t.ok((select string_agg(nome||'='||punti, ' ' order by punti desc) from public.fanta_classifica()) = 'Bari Boys=100 I Cucchiai=60 Outsider=40',
  'fanta classifica: punti con capitano doppio, visibile a tutti', (select string_agg(nome||'='||punti, ' ' order by punti desc) from public.fanta_classifica()));

-- ---------- Modifica di una regola gia' assegnata ----------
reset role; select t.come('authenticated', :U1);
update public.fanta_regole set punti = 77 where descrizione = 'Vince la serata';
update public.fanta_eventi set punti = 77 where descrizione = 'Vince la serata';
reset role;
select t.ok((select punti from public.fanta_regole where descrizione = 'Vince la serata') = 50
        and (select punti from public.fanta_eventi where descrizione = 'Vince la serata') = 50, 'fanta: un utente non modifica regole né bonus assegnati');
select t.come('authenticated', :A);
update public.fanta_eventi set punti = 60 where descrizione = 'Vince la serata';
select t.ok((select punti from public.fanta_classifica() where nome = 'Bari Boys') = 120, 'fanta admin: correggere un bonus assegnato aggiorna la classifica');
update public.fanta_eventi set punti = 50 where descrizione = 'Vince la serata';

-- ---------- Leghe ----------
reset role; select t.come('authenticated', :U1);
create temp table cod (c text, id bigint); grant all on cod to authenticated, anon;
insert into cod (c) select public.fanta_crea_lega('Amici del Bar');
update cod set id = (select id from public.fanta_leghe);
select t.ok((select c ~ '^[0-9A-F]{6}$' from cod), 'fanta leghe: creata con un codice di 6 caratteri');
select t.ok((select count(*) from public.fanta_leghe) = 1, 'fanta leghe: chi la crea ne fa parte');
reset role; select t.come('authenticated', :U3);
select t.ok((select count(*) from public.fanta_leghe) = 0, 'fanta leghe: chi non è dentro non vede la lega né il codice');
select t.fallisce($$select public.fanta_unisciti_lega('ZZZZZZ')$$, 'fanta leghe: codice sbagliato rifiutato', 'P0001');
select t.fallisce($$select * from public.fanta_classifica((select id from cod))$$, 'fanta leghe: niente classifica di una lega altrui');
reset role; select t.come('authenticated', :U2);
select public.fanta_unisciti_lega(lower((select c from cod)));
select t.ok((select count(*) from public.fanta_lega_membri) = 2, 'fanta leghe: si entra con il codice (anche minuscolo)');
select public.fanta_unisciti_lega((select c from cod));
select t.ok((select count(*) from public.fanta_lega_membri) = 2, 'fanta leghe: rientrare non duplica');
select t.ok((select string_agg(nome, ',' order by punti desc) from public.fanta_classifica((select id from public.fanta_leghe))) = 'Bari Boys,I Cucchiai', 'fanta leghe: classifica solo dei membri');
select public.fanta_esci_lega((select id from public.fanta_leghe));
select t.ok((select count(*) from public.fanta_leghe) = 0, 'fanta leghe: si esce dalla lega');
reset role;
select t.ok((select count(*) from public.fanta_lega_membri) = 1, 'fanta leghe: uscendo resta solo il creatore');

-- ---------- Cascate ----------
delete from public.cantanti where id = 103;
select t.ok(not exists (select 1 from public.fanta_eventi where cantante_id = 103)
        and not exists (select 1 from public.fanta_squadra_cantanti where cantante_id = 103), 'fanta: eliminare un cantante toglie i suoi eventi e lo toglie dalle squadre');
