-- Did I? — family sharing database
-- Already applied to the "did-i" Supabase project (Dec 5, 2026). Only run it again for a NEW project.

create extension if not exists pgcrypto;

-- ---------- tables ----------
create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Home',
  code text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  name text not null,
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  emoji text not null,
  label text not null,
  position int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.logs (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  item_id uuid not null references public.items(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  member_name text not null default '',
  ts timestamptz not null default now()
);
create index if not exists logs_household_ts on public.logs (household_id, ts desc);
create index if not exists items_household on public.items (household_id, position);

-- ---------- helper: is the signed-in user in this household? ----------
create or replace function public.is_member(hid uuid)
returns boolean
language sql security definer stable
set search_path = public
as $$
  select exists (select 1 from members where household_id = hid and user_id = auth.uid());
$$;

-- ---------- security (each family only sees its own data) ----------
alter table public.households enable row level security;
alter table public.members    enable row level security;
alter table public.items      enable row level security;
alter table public.logs       enable row level security;

create policy "read own household" on public.households
  for select using (public.is_member(id));

create policy "read family members" on public.members
  for select using (public.is_member(household_id));
create policy "change own name" on public.members
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "leave family" on public.members
  for delete using (user_id = auth.uid());

create policy "family manages buttons" on public.items
  for all using (public.is_member(household_id)) with check (public.is_member(household_id));

create policy "family reads logs" on public.logs
  for select using (public.is_member(household_id));
create policy "add own logs" on public.logs
  for insert with check (
    user_id = auth.uid()
    and public.is_member(household_id)
    and exists (select 1 from public.items i where i.id = item_id and i.household_id = logs.household_id)
  );
create policy "undo own logs" on public.logs
  for delete using (user_id = auth.uid());

-- ---------- create a family (gets a 6-letter join code) ----------
create or replace function public.create_household(p_name text, p_member text, p_items jsonb)
returns public.households
language plpgsql security definer
set search_path = public
as $$
declare
  h households;
  c text;
  k int;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if coalesce(trim(p_member), '') = '' then raise exception 'Please enter your name'; end if;

  loop
    c := '';
    for k in 1..6 loop
      -- no I, L, O, 0, 1 so codes are easy to read out loud
      c := c || substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1);
    end loop;
    exit when not exists (select 1 from households where code = c);
  end loop;

  insert into households (name, code)
  values (coalesce(nullif(trim(p_name), ''), 'Home'), c)
  returning * into h;

  insert into members (household_id, user_id, name) values (h.id, auth.uid(), trim(p_member));

  insert into items (household_id, emoji, label, position)
  select h.id, x->>'emoji', x->>'label', (o - 1)::int
  from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) with ordinality as t(x, o);

  return h;
end;
$$;

-- ---------- join a family with its code ----------
create or replace function public.join_household(p_code text, p_member text)
returns public.households
language plpgsql security definer
set search_path = public
as $$
declare
  h households;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if coalesce(trim(p_member), '') = '' then raise exception 'Please enter your name'; end if;

  select * into h from households where code = upper(trim(p_code));
  if not found then raise exception 'No family found with that code'; end if;

  insert into members (household_id, user_id, name) values (h.id, auth.uid(), trim(p_member))
  on conflict (household_id, user_id) do update set name = excluded.name;

  return h;
end;
$$;

revoke all on function public.create_household(text, text, jsonb) from public, anon;
revoke all on function public.join_household(text, text) from public, anon;
revoke all on function public.is_member(uuid) from public, anon;
grant execute on function public.is_member(uuid) to authenticated;
grant execute on function public.create_household(text, text, jsonb) to authenticated;
grant execute on function public.join_household(text, text) to authenticated;

-- ---------- live updates ----------
alter publication supabase_realtime add table public.logs, public.items;
