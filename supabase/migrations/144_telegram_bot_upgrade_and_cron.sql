-- ============================================================================
-- МИГРАЦИЯ 144: ПОЛНОЦЕННЫЙ TELEGRAM-БОТ (@winlog_life_bot), ПРЕДПОЧТЕНИЯ
-- УВЕДОМЛЕНИЙ, SNOOZE, ЗАЩИТА СТРИКА И ПРОБУЖДАЮЩИЙ ПЛАНИРОВЩИК (pg_cron).
--
-- Полностью аддитивная и идемпотентная миграция (без DELETE / TRUNCATE / DROP).
-- Безопасна для uuid/text колонок и повторного выполнения в Supabase SQL Editor.
-- ============================================================================

-- 1. Расширяем public.profiles полями Telegram-бота, расписания и уведомлений
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS telegram_chat_id text,
  ADD COLUMN IF NOT EXISTS telegram_username text,
  ADD COLUMN IF NOT EXISTS telegram_reminder_time text DEFAULT '21:00',
  ADD COLUMN IF NOT EXISTS telegram_reminder_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS timezone text,
  ADD COLUMN IF NOT EXISTS telegram_last_reminded_date text,
  ADD COLUMN IF NOT EXISTS telegram_last_streak_guard_date text,
  ADD COLUMN IF NOT EXISTS telegram_snooze_until timestamptz,
  ADD COLUMN IF NOT EXISTS telegram_prefs jsonb NOT NULL DEFAULT '{"dailyReminder":true,"streakGuard":true,"friendPosts":true,"mentions":true,"tagUsage":true,"comments":true,"reactions":false,"directMessages":true,"followers":true,"officialNews":true,"quietModeSilent":true}'::jsonb;

-- 2. Индексы для быстрого поиска по chat_id, snooze и активным напоминаниям
CREATE INDEX IF NOT EXISTS idx_profiles_telegram_chat_id
  ON public.profiles (telegram_chat_id)
  WHERE telegram_chat_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_telegram_snooze
  ON public.profiles (telegram_snooze_until)
  WHERE telegram_snooze_until IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_telegram_reminders
  ON public.profiles (telegram_reminder_enabled, telegram_reminder_time)
  WHERE telegram_chat_id IS NOT NULL;

-- 3. Совместимость таблицы одноразовых ссылок public.telegram_links (code / used_at)
ALTER TABLE public.telegram_links
  ADD COLUMN IF NOT EXISTS code text,
  ADD COLUMN IF NOT EXISTS used_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS idx_telegram_links_code_uniq
  ON public.telegram_links (code)
  WHERE code IS NOT NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'telegram_links'
      AND column_name = 'token'
      AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE public.telegram_links ALTER COLUMN token DROP NOT NULL;
  END IF;
END $$;

-- 4. Включаем pg_cron и pg_net (если доступны на текущем тарифе Supabase)
--    и регистрируем тик каждые 2 минуты на /api/cron/telegram-reminders.
--    ВАЖНО: перед запуском в прод-БД замените YOUR_CRON_SECRET на значение
--    переменной CRON_SECRET (или fallback sha256(TELEGRAM_BOT_TOKEN || ':winlog-cron')[0..47]).
DO $$
DECLARE
  v_existing_job_id bigint;
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'pg_cron extension is not available: %', SQLERRM;
  END;

  BEGIN
    CREATE EXTENSION IF NOT EXISTS pg_net;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'pg_net extension is not available: %', SQLERRM;
  END;

  IF to_regclass('cron.job') IS NOT NULL AND EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'net' AND p.proname = 'http_get'
  ) THEN
    SELECT jobid INTO v_existing_job_id
    FROM cron.job
    WHERE jobname = 'winlog_telegram_reminders_tick'
    LIMIT 1;

    IF v_existing_job_id IS NOT NULL THEN
      PERFORM cron.unschedule(v_existing_job_id);
    END IF;

    PERFORM cron.schedule(
      'winlog_telegram_reminders_tick',
      '*/2 * * * *',
      $cron$
        SELECT net.http_get(
          'https://winlog.life/api/cron/telegram-reminders?secret=YOUR_CRON_SECRET'
        );
      $cron$
    );
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
