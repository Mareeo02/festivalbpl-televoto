-- =============================================================
--  FestivalBPL Televoto - schema del database (Supabase)
--  Incolla TUTTO questo file nel "SQL Editor" di Supabase e premi Run.
--  Si puo' rieseguire senza perdere dati (anche per aggiornare
--  una versione precedente).
-- =============================================================

-- ---------- Tabelle ----------

create table if not exists public.serate (
  id bigint generated always as identity primary key,
  numero int not null,
  nome text not null,
  televoto_aperto boolean not null default false,
  risultati_pubblici boolean not null default false,
  created_at timestamptz not null default now()
);
-- Giuria: apertura separata dal televoto e peso nella classifica (in %)
alter table public.serate add column if not exists giuria_aperta boolean not null default false;
alter table public.serate add column if not exists peso_giuria int not null default 60;
alter table public.serate drop constraint if exists serate_peso_giuria_check;
alter table public.serate add constraint serate_peso_giuria_check check (peso_giuria between 0 and 100);

create table if not exists public.cantanti (
  id bigint generated always as identity primary key,
  nome text not null,
  brano text,
  foto_url text,
  created_at timestamptz not null default now()
);

-- Quali cantanti sono in gara in quale serata
create table if not exists public.serata_cantanti (
  serata_id bigint not null references public.serate(id) on delete cascade,
  cantante_id bigint not null references public.cantanti(id) on delete cascade,
  ordine int not null default 0,
  primary key (serata_id, cantante_id)
);

-- Televoto: un voto per account Discord per serata
create table if not exists public.voti (
  id bigint generated always as identity primary key,
  serata_id bigint not null references public.serate(id) on delete cascade,
  cantante_id bigint not null references public.cantanti(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (serata_id, user_id),
  foreign key (serata_id, cantante_id)
    references public.serata_cantanti(serata_id, cantante_id) on delete cascade
);

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table if not exists public.giudici (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nome text not null,
  created_at timestamptz not null default now()
);

-- Voti della giuria: ogni giudice da' da 1 a 10 a ogni cantante
create table if not exists public.voti_giuria (
  id bigint generated always as identity primary key,
  serata_id bigint not null references public.serate(id) on delete cascade,
  cantante_id bigint not null references public.cantanti(id) on delete cascade,
  giudice_id uuid not null default auth.uid() references public.giudici(user_id) on delete cascade,
  punteggio int not null check (punteggio between 1 and 10),
  updated_at timestamptz not null default now(),
  unique (serata_id, cantante_id, giudice_id),
  foreign key (serata_id, cantante_id)
    references public.serata_cantanti(serata_id, cantante_id) on delete cascade
);

-- Punti bonus assegnati dall'admin (es. "Canzone con testo migliore")
create table if not exists public.bonus (
  id bigint generated always as identity primary key,
  serata_id bigint not null references public.serate(id) on delete cascade,
  cantante_id bigint not null references public.cantanti(id) on delete cascade,
  punti numeric(6,2) not null,
  motivo text not null,
  created_at timestamptz not null default now(),
  foreign key (serata_id, cantante_id)
    references public.serata_cantanti(serata_id, cantante_id) on delete cascade
);

-- ---------- Funzioni ----------

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.admins a where a.user_id = auth.uid());
$$;

create or replace function public.is_giudice()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.giudici g where g.user_id = auth.uid());
$$;

-- Apre il televoto di una serata e chiude tutte le altre
create or replace function public.apri_televoto(p_serata bigint)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Solo gli admin possono aprire il televoto';
  end if;
  update public.serate s set televoto_aperto = (s.id = p_serata) where s.id is not null;
end;
$$;

-- Apre la votazione della giuria di una serata e chiude le altre
create or replace function public.apri_giuria(p_serata bigint)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Solo gli admin possono aprire la giuria';
  end if;
  update public.serate s set giuria_aperta = (s.id = p_serata) where s.id is not null;
end;
$$;

-- Vecchia funzione, sostituita da classifica()
drop function if exists public.risultati(bigint);

-- Classifica completa di una serata (su 100 punti + bonus):
--   televoto: % dei voti del pubblico, pesata (100 - peso_giuria)%
--   giuria:   media dei voti 1-10 portata su 100, pesata peso_giuria%
--   bonus:    punti aggiunti dall'admin
-- Visibile agli admin, o a tutti se la serata ha "risultati_pubblici".
create or replace function public.classifica(p_serata bigint)
returns table (
  cantante_id bigint, nome text, brano text, foto_url text,
  voti_televoto bigint, perc_televoto numeric,
  media_giuria numeric, giudici_votanti bigint,
  punti_bonus numeric, motivi_bonus text,
  punteggio numeric
)
language plpgsql stable security definer set search_path = public
as $$
declare
  v_peso numeric;
  v_tot bigint;
begin
  if not (
    public.is_admin()
    or exists (select 1 from public.serate s where s.id = p_serata and s.risultati_pubblici)
  ) then
    raise exception 'Risultati non disponibili';
  end if;

  select s.peso_giuria into v_peso from public.serate s where s.id = p_serata;
  select count(*) into v_tot from public.voti v where v.serata_id = p_serata;

  return query
    with t as (
      select v.cantante_id as cid, count(*) as n
      from public.voti v where v.serata_id = p_serata group by v.cantante_id
    ), g as (
      select vg.cantante_id as cid, avg(vg.punteggio)::numeric as m, count(*) as n
      from public.voti_giuria vg where vg.serata_id = p_serata group by vg.cantante_id
    ), b as (
      select bo.cantante_id as cid, sum(bo.punti) as p,
             string_agg(bo.motivo || ' (+' || trim_scale(bo.punti)::text || ')', ', ' order by bo.id) as mot
      from public.bonus bo where bo.serata_id = p_serata group by bo.cantante_id
    ), base as (
      select c.id as cid, c.nome as cnome, c.brano as cbrano, c.foto_url as cfoto,
             coalesce(t.n, 0)::bigint as tn,
             case when v_tot > 0 then coalesce(t.n, 0) * 100.0 / v_tot else 0 end as tp,
             g.m as gm, coalesce(g.n, 0)::bigint as gn,
             coalesce(b.p, 0)::numeric as bp, b.mot as bmot
      from public.serata_cantanti sc
      join public.cantanti c on c.id = sc.cantante_id
      left join t on t.cid = c.id
      left join g on g.cid = c.id
      left join b on b.cid = c.id
      where sc.serata_id = p_serata
    )
    select base.cid, base.cnome, base.cbrano, base.cfoto,
           base.tn, round(base.tp, 1),
           round(base.gm, 2), base.gn,
           base.bp, base.bmot,
           round(base.tp * (100 - v_peso) / 100
                 + coalesce(base.gm, 0) * 10 * v_peso / 100
                 + base.bp, 2) as tot
    from base
    order by tot desc, base.cnome;
end;
$$;

-- ---------- Sicurezza (Row Level Security) ----------

alter table public.serate enable row level security;
alter table public.cantanti enable row level security;
alter table public.serata_cantanti enable row level security;
alter table public.voti enable row level security;
alter table public.admins enable row level security;
alter table public.giudici enable row level security;
alter table public.voti_giuria enable row level security;
alter table public.bonus enable row level security;

-- Serate, cantanti e abbinamenti: tutti leggono, solo gli admin modificano
drop policy if exists "serate_lettura" on public.serate;
drop policy if exists "serate_admin" on public.serate;
create policy "serate_lettura" on public.serate for select using (true);
create policy "serate_admin" on public.serate for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "cantanti_lettura" on public.cantanti;
drop policy if exists "cantanti_admin" on public.cantanti;
create policy "cantanti_lettura" on public.cantanti for select using (true);
create policy "cantanti_admin" on public.cantanti for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "serata_cantanti_lettura" on public.serata_cantanti;
drop policy if exists "serata_cantanti_admin" on public.serata_cantanti;
create policy "serata_cantanti_lettura" on public.serata_cantanti for select using (true);
create policy "serata_cantanti_admin" on public.serata_cantanti for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Televoto: ognuno vede solo il proprio voto, gli admin vedono tutto.
-- Si vota solo da loggati, solo per se stessi, solo a televoto aperto.
drop policy if exists "voti_lettura" on public.voti;
drop policy if exists "voti_inserimento" on public.voti;
drop policy if exists "voti_cancellazione_admin" on public.voti;
create policy "voti_lettura" on public.voti for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
create policy "voti_inserimento" on public.voti for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.serate s where s.id = serata_id and s.televoto_aperto)
  );
create policy "voti_cancellazione_admin" on public.voti for delete to authenticated
  using (public.is_admin());

-- Admin: ognuno puo' solo vedere se e' admin
drop policy if exists "admins_lettura" on public.admins;
create policy "admins_lettura" on public.admins for select to authenticated
  using (user_id = auth.uid());

-- Giudici: l'admin li gestisce, un giudice vede solo se stesso
drop policy if exists "giudici_lettura" on public.giudici;
drop policy if exists "giudici_admin" on public.giudici;
create policy "giudici_lettura" on public.giudici for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
create policy "giudici_admin" on public.giudici for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Voti giuria: il giudice vede e modifica solo i propri, a giuria aperta
drop policy if exists "voti_giuria_lettura" on public.voti_giuria;
drop policy if exists "voti_giuria_inserimento" on public.voti_giuria;
drop policy if exists "voti_giuria_modifica" on public.voti_giuria;
drop policy if exists "voti_giuria_cancellazione_admin" on public.voti_giuria;
create policy "voti_giuria_lettura" on public.voti_giuria for select to authenticated
  using (giudice_id = auth.uid() or public.is_admin());
create policy "voti_giuria_inserimento" on public.voti_giuria for insert to authenticated
  with check (
    giudice_id = auth.uid()
    and public.is_giudice()
    and exists (select 1 from public.serate s where s.id = serata_id and s.giuria_aperta)
  );
create policy "voti_giuria_modifica" on public.voti_giuria for update to authenticated
  using (
    giudice_id = auth.uid()
    and exists (select 1 from public.serate s where s.id = serata_id and s.giuria_aperta)
  )
  with check (
    giudice_id = auth.uid()
    and exists (select 1 from public.serate s where s.id = serata_id and s.giuria_aperta)
  );
create policy "voti_giuria_cancellazione_admin" on public.voti_giuria for delete to authenticated
  using (public.is_admin());

-- Bonus: solo gli admin (il pubblico li vede tramite la classifica)
drop policy if exists "bonus_admin" on public.bonus;
create policy "bonus_admin" on public.bonus for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- Serate iniziali ----------

insert into public.serate (numero, nome)
select v.numero, v.nome
from (values
  (1, 'Presentazione e audizioni'),
  (2, 'Duetti'),
  (3, 'Finale')
) as v(numero, nome)
where not exists (select 1 from public.serate);

-- =============================================================
--  FantaFestivalBPL (stile FantaSanremo)
--  Squadre di N cantanti con budget in calici di birra, un capitano a punti
--  doppi, leghe tra amici con codice invito, bonus/malus assegnati
--  dall'admin durante le serate.
-- =============================================================

alter table public.cantanti add column if not exists prezzo int not null default 15;
alter table public.cantanti drop constraint if exists cantanti_prezzo_check;
alter table public.cantanti add constraint cantanti_prezzo_check check (prezzo between 1 and 100);

-- Impostazioni del gioco: una sola riga
create table if not exists public.fanta_impostazioni (
  id int primary key default 1 check (id = 1),
  budget int not null default 100 check (budget between 1 and 1000),
  dimensione int not null default 5 check (dimensione between 1 and 20),
  squadre_aperte boolean not null default true
);
insert into public.fanta_impostazioni (id) values (1) on conflict do nothing;

create table if not exists public.fanta_squadre (
  id bigint generated always as identity primary key,
  user_id uuid not null unique default auth.uid() references auth.users(id) on delete cascade,
  nome text not null check (length(trim(nome)) between 1 and 40),
  allenatore text not null default '',
  capitano_id bigint references public.cantanti(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.fanta_squadra_cantanti (
  squadra_id bigint not null references public.fanta_squadre(id) on delete cascade,
  cantante_id bigint not null references public.cantanti(id) on delete cascade,
  primary key (squadra_id, cantante_id)
);

create table if not exists public.fanta_leghe (
  id bigint generated always as identity primary key,
  nome text not null check (length(trim(nome)) between 1 and 40),
  codice text not null unique,
  creatore uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.fanta_lega_membri (
  lega_id bigint not null references public.fanta_leghe(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (lega_id, user_id)
);

-- Catalogo bonus/malus (il "regolamento")
create table if not exists public.fanta_regole (
  id bigint generated always as identity primary key,
  descrizione text not null check (length(trim(descrizione)) between 1 and 120),
  punti int not null check (punti between -100 and 100 and punti <> 0),
  created_at timestamptz not null default now()
);

-- Bonus/malus assegnati a un cantante durante una serata
create table if not exists public.fanta_eventi (
  id bigint generated always as identity primary key,
  serata_id bigint references public.serate(id) on delete cascade,
  cantante_id bigint not null references public.cantanti(id) on delete cascade,
  regola_id bigint references public.fanta_regole(id) on delete set null,
  descrizione text not null,
  punti int not null,
  created_at timestamptz not null default now()
);

-- Un evento copia descrizione e punti dalla regola: se poi la regola cambia,
-- gli eventi gia' assegnati restano com'erano.
create or replace function public.fanta_evento_da_regola()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.regola_id is not null then
    select r.descrizione, r.punti into new.descrizione, new.punti
    from public.fanta_regole r where r.id = new.regola_id;
  end if;
  if new.descrizione is null or new.punti is null or new.punti = 0 then
    raise exception 'Evento senza regola valida';
  end if;
  return new;
end $$;
drop trigger if exists fanta_evento_da_regola on public.fanta_eventi;
create trigger fanta_evento_da_regola before insert on public.fanta_eventi
  for each row execute function public.fanta_evento_da_regola();

create or replace function public.fanta_is_membro(p_lega bigint)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.fanta_lega_membri m where m.lega_id = p_lega and m.user_id = auth.uid());
$$;

-- Salva (o sostituisce) la squadra dell'utente, controllando tutte le regole
create or replace function public.fanta_salva_squadra(
  p_nome text, p_cantanti bigint[], p_capitano bigint, p_allenatore text default ''
) returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_imp public.fanta_impostazioni;
  v_n int;
  v_costo int;
  v_id bigint;
begin
  if auth.uid() is null then raise exception 'Devi accedere con Discord'; end if;
  select * into v_imp from public.fanta_impostazioni where id = 1;
  if not v_imp.squadre_aperte then raise exception 'Le squadre sono chiuse'; end if;
  if p_nome is null or length(trim(p_nome)) = 0 then raise exception 'Dai un nome alla squadra'; end if;
  select count(distinct x), coalesce(sum(c.prezzo), 0) into v_n, v_costo
  from (select distinct unnest(p_cantanti) as x) t join public.cantanti c on c.id = t.x;
  if v_n <> v_imp.dimensione or coalesce(array_length(p_cantanti, 1), 0) <> v_imp.dimensione then
    raise exception 'La squadra deve avere esattamente % cantanti diversi', v_imp.dimensione;
  end if;
  if v_costo > v_imp.budget then
    raise exception 'Budget superato: % calici di birra su %', v_costo, v_imp.budget;
  end if;
  if p_capitano is null or not (p_capitano = any(p_cantanti)) then
    raise exception 'Il capitano deve essere uno dei cantanti della squadra';
  end if;

  insert into public.fanta_squadre (user_id, nome, allenatore, capitano_id, updated_at)
  values (auth.uid(), trim(p_nome), left(coalesce(p_allenatore, ''), 60), p_capitano, now())
  on conflict (user_id) do update
    set nome = excluded.nome, allenatore = excluded.allenatore,
        capitano_id = excluded.capitano_id, updated_at = now()
  returning id into v_id;

  delete from public.fanta_squadra_cantanti where squadra_id = v_id;
  insert into public.fanta_squadra_cantanti (squadra_id, cantante_id)
  select v_id, x from (select distinct unnest(p_cantanti) as x) t;
  return v_id;
end $$;

create or replace function public.fanta_crea_lega(p_nome text)
returns text language plpgsql security definer set search_path = public as $$
declare v_codice text; v_id bigint;
begin
  if auth.uid() is null then raise exception 'Devi accedere con Discord'; end if;
  if p_nome is null or length(trim(p_nome)) = 0 then raise exception 'Dai un nome alla lega'; end if;
  loop
    v_codice := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
    exit when not exists (select 1 from public.fanta_leghe where codice = v_codice);
  end loop;
  insert into public.fanta_leghe (nome, codice) values (trim(p_nome), v_codice) returning id into v_id;
  insert into public.fanta_lega_membri (lega_id, user_id) values (v_id, auth.uid());
  return v_codice;
end $$;

create or replace function public.fanta_unisciti_lega(p_codice text)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  if auth.uid() is null then raise exception 'Devi accedere con Discord'; end if;
  select id into v_id from public.fanta_leghe where codice = upper(trim(p_codice));
  if v_id is null then raise exception 'Codice lega non valido'; end if;
  insert into public.fanta_lega_membri (lega_id, user_id) values (v_id, auth.uid()) on conflict do nothing;
  return v_id;
end $$;

create or replace function public.fanta_esci_lega(p_lega bigint)
returns void language sql security definer set search_path = public as $$
  delete from public.fanta_lega_membri where lega_id = p_lega and user_id = auth.uid();
$$;

-- Classifica: generale (p_lega null) o di una lega di cui si fa parte.
-- Punti squadra = somma dei bonus/malus dei suoi cantanti, capitano x2.
create or replace function public.fanta_classifica(p_lega bigint default null)
returns table (squadra_id bigint, nome text, allenatore text, capitano_id bigint,
               cantanti bigint[], punti numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_lega is not null and not (public.fanta_is_membro(p_lega) or public.is_admin()) then
    raise exception 'Non fai parte di questa lega';
  end if;
  return query
    with pc as (
      select e.cantante_id as cid, sum(e.punti)::numeric as p from public.fanta_eventi e group by e.cantante_id
    )
    select s.id, s.nome, s.allenatore, s.capitano_id,
           array_agg(sc.cantante_id order by sc.cantante_id),
           coalesce(sum(coalesce(pc.p, 0) * case when sc.cantante_id = s.capitano_id then 2 else 1 end), 0)
    from public.fanta_squadre s
    join public.fanta_squadra_cantanti sc on sc.squadra_id = s.id
    left join pc on pc.cid = sc.cantante_id
    where p_lega is null
       or s.user_id in (select m.user_id from public.fanta_lega_membri m where m.lega_id = p_lega)
    group by s.id
    order by 6 desc, s.nome;
end $$;

-- Permessi
alter table public.fanta_impostazioni enable row level security;
alter table public.fanta_squadre enable row level security;
alter table public.fanta_squadra_cantanti enable row level security;
alter table public.fanta_leghe enable row level security;
alter table public.fanta_lega_membri enable row level security;
alter table public.fanta_regole enable row level security;
alter table public.fanta_eventi enable row level security;

drop policy if exists "fanta_imp_lettura" on public.fanta_impostazioni;
drop policy if exists "fanta_imp_admin" on public.fanta_impostazioni;
create policy "fanta_imp_lettura" on public.fanta_impostazioni for select using (true);
create policy "fanta_imp_admin" on public.fanta_impostazioni for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Le squadre sono pubbliche (come al FantaSanremo); si modificano solo con fanta_salva_squadra
drop policy if exists "fanta_squadre_lettura" on public.fanta_squadre;
drop policy if exists "fanta_squadre_admin" on public.fanta_squadre;
create policy "fanta_squadre_lettura" on public.fanta_squadre for select using (true);
create policy "fanta_squadre_admin" on public.fanta_squadre for delete to authenticated using (public.is_admin());

drop policy if exists "fanta_sc_lettura" on public.fanta_squadra_cantanti;
create policy "fanta_sc_lettura" on public.fanta_squadra_cantanti for select using (true);

-- Leghe e codici visibili solo ai membri (e agli admin)
drop policy if exists "fanta_leghe_membri" on public.fanta_leghe;
drop policy if exists "fanta_leghe_admin" on public.fanta_leghe;
create policy "fanta_leghe_membri" on public.fanta_leghe for select to authenticated
  using (public.fanta_is_membro(id) or public.is_admin());
create policy "fanta_leghe_admin" on public.fanta_leghe for delete to authenticated
  using (creatore = auth.uid() or public.is_admin());

drop policy if exists "fanta_membri_lettura" on public.fanta_lega_membri;
create policy "fanta_membri_lettura" on public.fanta_lega_membri for select to authenticated
  using (public.fanta_is_membro(lega_id) or public.is_admin());

drop policy if exists "fanta_regole_lettura" on public.fanta_regole;
drop policy if exists "fanta_regole_admin" on public.fanta_regole;
create policy "fanta_regole_lettura" on public.fanta_regole for select using (true);
create policy "fanta_regole_admin" on public.fanta_regole for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "fanta_eventi_lettura" on public.fanta_eventi;
drop policy if exists "fanta_eventi_admin" on public.fanta_eventi;
create policy "fanta_eventi_lettura" on public.fanta_eventi for select using (true);
create policy "fanta_eventi_admin" on public.fanta_eventi for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Regolamento iniziale ispirato al FantaSanremo (modificabile dal pannello)
insert into public.fanta_regole (descrizione, punti)
select v.d, v.p from (values
  ('Vince la serata', 50),
  ('Sul podio della serata', 25),
  ('Saluta il server o i giudici dal palco', 10),
  ('Nomina Lossy', 10),
  ('Abbraccia un ospite speciale', 10),
  ('Outfit a tema', 10),
  ('Fa ballare il pubblico', 15),
  ('Stona in modo evidente', -10),
  ('Dimentica il testo', -15),
  ('Arriva in ritardo sul palco', -5)
) as v(d, p)
where not exists (select 1 from public.fanta_regole);

-- ---------- Ruolo Fanta: chi puo' scrivere il regolamento bonus/malus ----------
-- L'utente lo chiede dalla pagina Fanta, l'admin lo approva dal pannello.
create table if not exists public.fanta_autori (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nome text not null,
  approvato boolean not null default false,
  created_at timestamptz not null default now()
);

create or replace function public.is_fanta()
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or exists (select 1 from public.fanta_autori a where a.user_id = auth.uid() and a.approvato);
$$;

create or replace function public.fanta_chiedi_ruolo()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Devi accedere con Discord'; end if;
  insert into public.fanta_autori (user_id, nome)
  select u.id, left(coalesce(u.raw_user_meta_data #>> '{custom_claims,global_name}',
                             u.raw_user_meta_data ->> 'full_name',
                             u.raw_user_meta_data ->> 'name', 'Utente'), 60)
  from auth.users u where u.id = auth.uid()
  on conflict (user_id) do nothing;
end $$;

alter table public.fanta_autori enable row level security;
drop policy if exists "fanta_autori_lettura" on public.fanta_autori;
drop policy if exists "fanta_autori_admin" on public.fanta_autori;
create policy "fanta_autori_lettura" on public.fanta_autori for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
create policy "fanta_autori_admin" on public.fanta_autori for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "fanta_regole_autori" on public.fanta_regole;
create policy "fanta_regole_autori" on public.fanta_regole for all to authenticated
  using (public.is_fanta()) with check (public.is_fanta());

-- ---------- Inviti al ruolo Fanta tramite nome utente Discord ----------
-- L'admin scrive il nome utente; al primo accesso alla pagina Fanta il ruolo
-- diventa attivo e l'invito viene consumato.
create table if not exists public.fanta_inviti (
  username text primary key check (username ~ '^[a-z0-9._]{2,32}$'),
  created_at timestamptz not null default now()
);
alter table public.fanta_inviti enable row level security;
drop policy if exists "fanta_inviti_admin" on public.fanta_inviti;
create policy "fanta_inviti_admin" on public.fanta_inviti for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Il nome si legge da auth.identities (scritto da Discord), non da
-- raw_user_meta_data, che l'utente potrebbe modificarsi da solo.
create or replace function public.fanta_usa_invito()
returns boolean language plpgsql security definer set search_path = public as $$
declare v_username text; v_nome text;
begin
  select lower(i.identity_data ->> 'full_name'),
         left(coalesce(i.identity_data #>> '{custom_claims,global_name}', i.identity_data ->> 'full_name'), 60)
    into v_username, v_nome
  from auth.identities i where i.user_id = auth.uid() and i.provider = 'discord' limit 1;
  delete from public.fanta_inviti where username = v_username;
  if not found then return false; end if;
  insert into public.fanta_autori (user_id, nome, approvato) values (auth.uid(), v_nome, true)
  on conflict (user_id) do update set approvato = true;
  return true;
end $$;
