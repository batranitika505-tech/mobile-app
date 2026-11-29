-- ==============================================================================
-- JalRakshak: Groundwater Conservation Educational Application
-- Migration: Milestone 5.4.3 — Database Security & Privacy Hardening
--
-- Addresses:
-- 1. Leaderboard Display Name Privacy: Anonymizes default display names to
--    'Guardian ' || first 6 characters of user UUID (never exposes email prefix).
-- 2. Trigger Search Path Hardening: Sets search_path = pg_catalog, public, pg_temp
--    on SECURITY DEFINER trigger functions.
-- 3. Casual Progress Integrity: Enforces mathematically verified upper bounds on
--    game_progress (total_xp <= 5600, coins <= 1320, scenario/module/achievement limits).
-- 4. Leaderboard Profile Synchronization: Propagates profile display_name and
--    avatar_url updates to existing leaderboard standings without affecting scores.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. HARDEN handle_new_user() (Privacy & Search Path Protection)
-- ------------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
security definer
set search_path = pg_catalog, public, pg_temp
language plpgsql
as $$
declare
  v_full_name text;
  v_display_name text;
begin
  -- Extract and sanitize explicit full name metadata
  v_full_name := coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), '');

  -- Default to explicit display_name, fallback to explicit full_name,
  -- and fallback finally to anonymous 'Guardian <uuid6>' (NEVER email prefix)
  v_display_name := coalesce(
    nullif(trim(new.raw_user_meta_data->>'display_name'), ''),
    nullif(v_full_name, ''),
    'Guardian ' || substring(new.id::text from 1 for 6)
  );

  insert into public.profiles (id, email, full_name, display_name)
  values (
    new.id,
    new.email,
    v_full_name,
    v_display_name
  )
  on conflict (id) do update set
    email = excluded.email,
    full_name = case
      when nullif(excluded.full_name, '') is not null then excluded.full_name
      else profiles.full_name
    end,
    display_name = case
      -- Retain user's custom display name if already set and not an email leak
      when nullif(profiles.display_name, '') is not null
        and profiles.display_name not like split_part(coalesce(new.email, ''), '@', 1)
        and profiles.display_name <> coalesce(new.email, '')
      then profiles.display_name
      -- Use new explicit display name if provided
      when nullif(excluded.display_name, '') is not null then excluded.display_name
      -- Fallback to anonymized Guardian tag
      else 'Guardian ' || substring(new.id::text from 1 for 6)
    end,
    updated_at = timezone('utc'::text, now());

  return new;
end;
$$;

-- Ensure trigger remains attached
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Anonymize any existing profiles that had defaulted to email prefixes or emails
update public.profiles
set
  display_name = 'Guardian ' || substring(id::text from 1 for 6),
  updated_at = timezone('utc'::text, now())
where (display_name = split_part(email, '@', 1) or display_name = email)
  and (full_name is null or trim(full_name) = '');

-- ------------------------------------------------------------------------------
-- 2. LEADERBOARD PROFILE SYNCHRONIZATION TRIGGER
-- ------------------------------------------------------------------------------
-- Propagates display_name and avatar_url changes from public.profiles into
-- public.leaderboard_standings for users who already have active standings.
-- Does NOT insert new rows (zero-score standings are never created).
-- Does NOT touch verified_xp, verified_coins, or completion counters.
create or replace function public.sync_profile_to_leaderboard()
returns trigger
security definer
set search_path = pg_catalog, public, pg_temp
language plpgsql
as $$
declare
  v_new_display_name text;
begin
  -- Derive safe display name, never falling back to email
  v_new_display_name := coalesce(
    nullif(trim(new.display_name), ''),
    nullif(trim(new.full_name), ''),
    'Guardian ' || substring(new.id::text from 1 for 6)
  );

  -- Only update existing standings row; NEVER create a new row with 0 score
  update public.leaderboard_standings
  set
    display_name = v_new_display_name,
    avatar_url = new.avatar_url,
    updated_at = timezone('utc'::text, now())
  where user_id = new.id;

  return new;
end;
$$;

revoke all on function public.sync_profile_to_leaderboard() from public, anon, authenticated;

drop trigger if exists on_profile_updated_sync_leaderboard on public.profiles;
create trigger on_profile_updated_sync_leaderboard
  after update of display_name, full_name, avatar_url on public.profiles
  for each row
  when (
    old.display_name is distinct from new.display_name or
    old.full_name is distinct from new.full_name or
    old.avatar_url is distinct from new.avatar_url
  )
  execute procedure public.sync_profile_to_leaderboard();

-- Backfill existing leaderboard standings with sanitized profile display names and avatars
update public.leaderboard_standings ls
set
  display_name = coalesce(
    nullif(trim(p.display_name), ''),
    nullif(trim(p.full_name), ''),
    'Guardian ' || substring(p.id::text from 1 for 6)
  ),
  avatar_url = p.avatar_url,
  updated_at = timezone('utc'::text, now())
from public.profiles p
where ls.user_id = p.id;

-- ------------------------------------------------------------------------------
-- 3. CASUAL PROGRESS BOUNDARY CONSTRAINTS (game_progress)
-- ------------------------------------------------------------------------------
-- Boundaries derived from canonical gameplay catalog:
-- - Maximum XP: 16 scenarios * 350 max XP = 5,600 XP
-- - Maximum Coins: 16 scenarios * 35 max coins (560) + 10 achievements (760) = 1,320 Coins
-- - Maximum Scenarios: 16
-- - Maximum Modules: 4
-- - Maximum Achievements: 10

-- Sanitize any existing out-of-bounds rows before applying strict constraints
update public.game_progress
set
  total_xp = least(greatest(total_xp, 0), 5600),
  coins = least(greatest(coins, 0), 1320)
where total_xp < 0 or total_xp > 5600 or coins < 0 or coins > 1320;

-- Apply bounded check constraints
alter table public.game_progress
  drop constraint if exists chk_game_progress_xp,
  add constraint chk_game_progress_xp check (total_xp >= 0 and total_xp <= 5600);

alter table public.game_progress
  drop constraint if exists chk_game_progress_coins,
  add constraint chk_game_progress_coins check (coins >= 0 and coins <= 1320);

alter table public.game_progress
  drop constraint if exists chk_game_progress_scenarios_count,
  add constraint chk_game_progress_scenarios_count check (cardinality(completed_scenarios) <= 16);

alter table public.game_progress
  drop constraint if exists chk_game_progress_modules_count,
  add constraint chk_game_progress_modules_count check (cardinality(completed_modules) <= 4);

alter table public.game_progress
  drop constraint if exists chk_game_progress_achievements_count,
  add constraint chk_game_progress_achievements_count check (cardinality(achievements) <= 10);

-- ------------------------------------------------------------------------------
-- 5. EXPLICIT TABLE PERMISSION HARDENING
-- ------------------------------------------------------------------------------
-- Supabase default privileges can grant broad table permissions to API roles.
-- Remove those defaults from these private tables, then restore only the
-- operations explicitly required by the application.
--
-- Preserve trusted service_role access and table-owner privileges.

revoke all privileges on table public.game_progress
  from public, anon, authenticated;

revoke all privileges on table public.profiles
  from public, anon, authenticated;

-- Authenticated users need their own progress operations.
-- RLS policies continue to restrict rows to auth.uid() = user_id.
grant select, insert, update
  on table public.game_progress to authenticated;

-- Authenticated users can read their own profile and update only editable fields.
-- Profile creation remains handled by the signup trigger.
grant select on table public.profiles to authenticated;

grant update (full_name, display_name, avatar_url, updated_at)
  on table public.profiles to authenticated;

-- Preserve full table access for trusted backend operations.
-- The service_role key must never be exposed in the mobile app.
grant all privileges
  on table public.game_progress, public.profiles
  to service_role;
