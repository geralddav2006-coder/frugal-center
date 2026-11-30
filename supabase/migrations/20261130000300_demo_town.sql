-- Demo town: a made-up place for showing Frugal Center end to end (claims and redemptions work).
-- It sits in a remote wooded area far from every real launch town, is hidden from the town
-- picker and /launch, and is entered only through /demo. Everything in it is labeled "Demo".
alter table public.launch_areas add column if not exists is_demo boolean not null default false;
alter table public.businesses add column if not exists is_demo boolean not null default false;

-- 00000 is not a real ZIP code, so it can never collide with a real town.
insert into public.launch_areas (zip, neighborhood, city, state, lat, lng, is_demo)
values ('00000', 'Willowbrook Falls', 'Willowbrook Falls', 'MA', 42.4400, -72.2600, true)
on conflict (zip) do update set is_demo = true;
