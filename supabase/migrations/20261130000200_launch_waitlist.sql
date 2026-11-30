-- Local demand and launch waitlist.
-- People (no account needed) join a town's waitlist with their interests and the local
-- businesses they want deals from. Admins see demand per town and track recruitment.
-- Server-only: every table below has RLS on with no policies, and the public API roles
-- have no privileges, so emails are never readable by browsers, customers or merchants.

create table public.waitlist_signups (
  id uuid primary key default gen_random_uuid(),
  email text not null check (char_length(email) between 3 and 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  first_name text check (char_length(first_name) <= 60),
  town text not null check (char_length(town) between 1 and 80),
  state text not null check (state ~ '^[A-Z]{2}$'),
  zip text check (zip ~ '^[0-9]{5}$'),
  -- Normalized town identifier, e.g. "MA:lynnfield". One signup per email per town.
  location_key text not null check (location_key ~ '^[A-Z]{2}:[a-z0-9-]{1,80}$'),
  lat double precision,
  lng double precision,
  interests text[] not null default '{}',
  notify_consent boolean not null default false,
  consent_at timestamptz,
  unsubscribed_at timestamptz,
  -- First-touch attribution: utm_* and referrer, captured when they signed up.
  attribution jsonb not null default '{}'::jsonb,
  confirmation_sent_at timestamptz,
  first_deals_notified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index waitlist_signups_email_town on public.waitlist_signups (lower(email), location_key);
create index waitlist_signups_town_idx on public.waitlist_signups (location_key, created_at desc);

-- One row per requested business per town, however many people asked for it.
create table public.business_leads (
  id uuid primary key default gen_random_uuid(),
  location_key text not null,
  town text not null,
  state text not null,
  name text not null check (char_length(name) between 2 and 80),
  normalized_name text not null check (char_length(normalized_name) between 1 and 80),
  lat double precision,
  lng double precision,
  status text not null default 'not_contacted'
    check (status in ('not_contacted', 'contacted', 'interested', 'onboarding', 'live', 'declined')),
  business_id uuid references public.businesses (id) on delete set null,
  live_notified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (location_key, normalized_name)
);
create index business_leads_business_idx on public.business_leads (business_id);

create table public.business_requests (
  id uuid primary key default gen_random_uuid(),
  signup_id uuid not null references public.waitlist_signups (id) on delete cascade,
  lead_id uuid not null references public.business_leads (id) on delete cascade,
  business_name text not null check (char_length(business_name) between 2 and 80),
  business_location text check (char_length(business_location) <= 120),
  normalized_name text not null,
  created_at timestamptz not null default now(),
  -- The same person asking twice for the same business counts once.
  unique (signup_id, lead_id)
);
create index business_requests_lead_idx on public.business_requests (lead_id);

-- First-party funnel events for the launch page and empty marketplace.
create table public.analytics_events (
  id bigint generated always as identity primary key,
  name text not null check (name in (
    'launch_page_view', 'location_submitted', 'waitlist_flow_started', 'categories_selected',
    'business_requested', 'waitlist_signup_completed', 'empty_marketplace_cta_clicked', 'launch_page_cta_clicked')),
  session_id text check (char_length(session_id) <= 64),
  location_key text,
  props jsonb not null default '{}'::jsonb,
  attribution jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index analytics_events_name_idx on public.analytics_events (name, created_at desc);

alter table public.waitlist_signups enable row level security;
alter table public.business_leads enable row level security;
alter table public.business_requests enable row level security;
alter table public.analytics_events enable row level security;
revoke all on public.waitlist_signups, public.business_leads, public.business_requests, public.analytics_events
  from anon, authenticated;
