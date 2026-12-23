-- VibePlan database (Neon Postgres). Safe to run again: psql "$DATABASE_URL" -f db/schema.sql
create extension if not exists vector;

create table if not exists deals (
  id               text primary key,          -- {channel_name}:{message_id}, the scraper's dedup key
  title            text not null,
  category         text not null,
  description      text,
  image_url        text,
  price            text,
  time_info        text,
  location         text,
  discount         text,
  vibe             text,
  tags             text[] not null default '{}',
  source_link      text,
  channel_name     text,
  message_id       bigint,
  posted_at        timestamptz,
  expires_on       date,                      -- last day to show the deal, in Singapore time; null = no limit
  lat              float8,                    -- null when unknown, never a guessed point
  lng              float8,
  embedding_model  text,
  embedding        vector(1024),              -- bge-m3; the app embeds queries with the same model
  created_at       timestamptz not null default now()
);
-- No vector index on purpose: at this size an exact scan takes milliseconds and never misses a match.

create table if not exists saved_activities (
  session_id  text not null,
  deal_id     text not null references deals (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (session_id, deal_id)
);

create table if not exists itinerary_history (
  id              uuid primary key default gen_random_uuid(),
  session_id      text not null,
  query           text not null,
  itinerary       jsonb not null,
  constraints     jsonb,
  retrieval_mode  text not null,
  created_at      timestamptz not null default now()
);
create index if not exists itinerary_history_session_idx on itinerary_history (session_id, created_at desc);

-- One row per itinerary request and limit key. The app deletes rows older than its window.
create table if not exists rate_limit_hits (
  key     text not null,
  hit_at  timestamptz not null default now()
);
create index if not exists rate_limit_hits_key_idx on rate_limit_hits (key, hit_at);
