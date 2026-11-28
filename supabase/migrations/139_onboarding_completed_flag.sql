-- ============================================================================
-- MIGRATION 139: PROGRESSIVE SIGN-UP & PROFILE WIZARD ONBOARDING FLAG
-- Safe & idempotent: can be run repeatedly in Supabase SQL Editor.
-- ============================================================================

-- 1. Колонка готовности первичной настройки профиля (3-шагового мастера) и обложки
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS onboarding_completed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cover_url text,
  ADD COLUMN IF NOT EXISTS banner_image text;

-- 2. Бэкфилл: все уже существующие/заполненные аккаунты НЕ должны видеть мастер повторно
UPDATE public.profiles p
SET onboarding_completed = true
WHERE coalesce(p.onboarding_completed, false) = false
  AND (
    coalesce(p.tour_completed, false) = true
    OR coalesce((p.settings->>'tour_completed')::boolean, false) = true
    OR coalesce((p.settings->>'onboarding_completed')::boolean, false) = true
    OR coalesce((p.privacy->>'onboarding_completed')::boolean, false) = true
    OR coalesce(p.bio, '') <> ''
    OR coalesce(p.city, '') <> ''
    OR coalesce(p.country, '') <> ''
    OR coalesce(p.avatar_image, '') <> ''
    OR coalesce(p.avatar_url, '') <> ''
    OR lower(coalesce(p.username, '')) IN ('cernavation', 'elonmusk', 'ilonmusk')
    OR p.created_at < now() - interval '5 minutes'
    OR EXISTS (
      SELECT 1 FROM public.diary_days d WHERE d.user_id = p.id LIMIT 1
    )
  );

-- 3. Индекс для быстрой проверки онбординга
CREATE INDEX IF NOT EXISTS idx_profiles_onboarding_completed
  ON public.profiles (id, onboarding_completed);

NOTIFY pgrst, 'reload schema';
