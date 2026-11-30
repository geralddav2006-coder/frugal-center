-- Sample businesses: made-up shops with made-up deals, shown publicly with a "Sample" label to
-- demonstrate the app (for example in videos). Always a preview listed as an example, so they are
-- never claimable, followable or counted as live deals, and nobody can take one over.
alter table public.businesses add column if not exists is_sample boolean not null default false;
alter table public.businesses add constraint businesses_sample_is_preview
  check (not is_sample or preview_token is not null);
