create table public.km16_next_course_profiles (
  owner_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  category text not null check (category in ('enfants', 'adolescents', 'adultes', 'noire')),
  primary key (owner_id, id)
);

alter table public.km16_next_course_profiles enable row level security;

revoke all on public.km16_next_course_profiles from public, anon, authenticated;
grant select, insert, delete on public.km16_next_course_profiles to authenticated;

create policy km16_manage_own_next_course_profiles
on public.km16_next_course_profiles
for all to authenticated
using (owner_id = (select auth.uid()) and (select auth.jwt()->>'is_anonymous') = 'false')
with check (owner_id = (select auth.uid()) and (select auth.jwt()->>'is_anonymous') = 'false');
