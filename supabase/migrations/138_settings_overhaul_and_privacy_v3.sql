-- ============================================================================
-- MIGRATION 138: SETTINGS OVERHAUL, PRIVACY V3, COOL-DOWNS & TELEGRAM CRON
-- Safe & idempotent: can be run repeatedly in Supabase SQL Editor.
-- ============================================================================

-- 1. Новые поля профиля, лимитов смен, приватности и Telegram-напоминаний
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS age integer,
  ADD COLUMN IF NOT EXISTS username_changed_at timestamptz,
  ADD COLUMN IF NOT EXISTS level_changes_used integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS level_changed_at timestamptz,
  ADD COLUMN IF NOT EXISTS telegram_chat_id text,
  ADD COLUMN IF NOT EXISTS telegram_reminder_time text DEFAULT '21:00',
  ADD COLUMN IF NOT EXISTS telegram_reminder_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS timezone text,
  ADD COLUMN IF NOT EXISTS default_visibility text NOT NULL DEFAULT 'public',
  ADD COLUMN IF NOT EXISTS default_day_visibility text NOT NULL DEFAULT 'public',
  ADD COLUMN IF NOT EXISTS default_group_id text,
  ADD COLUMN IF NOT EXISTS show_in_leaderboard text NOT NULL DEFAULT 'everyone',
  ADD COLUMN IF NOT EXISTS in_leaderboard boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS who_can_find text NOT NULL DEFAULT 'everyone',
  ADD COLUMN IF NOT EXISTS who_can_message text NOT NULL DEFAULT 'everyone',
  ADD COLUMN IF NOT EXISTS allow_messages_from text NOT NULL DEFAULT 'everyone',
  ADD COLUMN IF NOT EXISTS allow_group_invites_from text NOT NULL DEFAULT 'friends',
  ADD COLUMN IF NOT EXISTS who_can_see_online text NOT NULL DEFAULT 'friends',
  ADD COLUMN IF NOT EXISTS is_hidden_from_search boolean NOT NULL DEFAULT false;

-- 2. Расширяем CHECK-ограничения (безопасно пересоздаём, чтобы поддержать 'everyone' и 'group')
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_allow_group_invites_from_check'
  ) THEN
    ALTER TABLE public.profiles DROP CONSTRAINT profiles_allow_group_invites_from_check;
  END IF;
  ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_allow_group_invites_from_check
    CHECK (allow_group_invites_from IN ('everyone', 'friends', 'nobody'));

  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_show_in_leaderboard_check'
  ) THEN
    ALTER TABLE public.profiles DROP CONSTRAINT profiles_show_in_leaderboard_check;
  END IF;
  ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_show_in_leaderboard_check
    CHECK (show_in_leaderboard IN ('everyone', 'friends', 'nobody'));

  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_default_visibility_check'
  ) THEN
    ALTER TABLE public.profiles DROP CONSTRAINT profiles_default_visibility_check;
  END IF;
  ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_default_visibility_check
    CHECK (default_visibility IN ('private', 'friends', 'group', 'public'));

  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_who_can_find_check'
  ) THEN
    ALTER TABLE public.profiles DROP CONSTRAINT profiles_who_can_find_check;
  END IF;
  ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_who_can_find_check
    CHECK (who_can_find IN ('everyone', 'friends', 'nobody'));

  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_who_can_see_online_check'
  ) THEN
    ALTER TABLE public.profiles DROP CONSTRAINT profiles_who_can_see_online_check;
  END IF;
  ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_who_can_see_online_check
    CHECK (who_can_see_online IN ('everyone', 'friends', 'nobody'));
END $$;

-- 3. Бэкфилл существующих значений без потери настроек
UPDATE public.profiles
SET
  show_in_leaderboard = CASE
    WHEN coalesce(in_leaderboard, true) = false OR coalesce((privacy->>'hideFromLeaderboards')::boolean, false) = true THEN 'nobody'
    WHEN coalesce(privacy->>'showInLeaderboard', '') IN ('everyone', 'friends', 'nobody') THEN privacy->>'showInLeaderboard'
    ELSE show_in_leaderboard
  END,
  default_visibility = CASE
    WHEN coalesce(default_day_visibility, '') IN ('private', 'friends', 'group', 'public') THEN default_day_visibility
    ELSE default_visibility
  END,
  is_hidden_from_search = (who_can_find = 'nobody' OR coalesce(is_hidden_from_search, false) = true)
WHERE true;

-- 4. Обновляем RLS на chat_group_members: учитываем 'everyone' | 'friends' | 'nobody'
DROP POLICY IF EXISTS "chat_group_members_insert" ON public.chat_group_members;
CREATE POLICY "chat_group_members_insert" ON public.chat_group_members
  FOR INSERT TO authenticated
  WITH CHECK (
    (
      user_id = auth.uid()
      AND EXISTS (
        SELECT 1 FROM public.chat_groups g
        WHERE g.id = chat_group_members.group_id AND g.creator_id = auth.uid()
      )
    )
    OR (
      public.is_group_admin_or_owner(auth.uid(), group_id)
      AND NOT EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = chat_group_members.user_id
          AND (
            coalesce(p.allow_group_invites_from, p.privacy->>'allowGroupInvitesFrom', 'friends') = 'nobody'
            OR (
              coalesce(p.allow_group_invites_from, p.privacy->>'allowGroupInvitesFrom', 'friends') = 'friends'
              AND NOT public.are_mutual_friends(auth.uid(), chat_group_members.user_id)
            )
          )
      )
    )
  );

-- 5. Индекс для быстрого поиска пользователей для Telegram-крона
CREATE INDEX IF NOT EXISTS idx_profiles_telegram_reminders
  ON public.profiles (telegram_reminder_enabled, telegram_reminder_time)
  WHERE telegram_chat_id IS NOT NULL;

NOTIFY pgrst, 'reload schema';
