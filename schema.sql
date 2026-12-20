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
