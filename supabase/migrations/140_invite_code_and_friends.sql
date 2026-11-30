-- ============================================================================
-- MIGRATION 140: UNIQUE INVITE CODES (`profiles.invite_code`) & FRIEND INVITES
-- Safe, idempotent, uuid/text-safe SQL block for Supabase SQL Editor.
-- ============================================================================

-- 1. Колонка уникального 12-символьного кода приглашения в public.profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS invite_code text;

-- 2. Генератор случайного 12-символьного кода [a-z0-9], никогда не совпадающего с username
CREATE OR REPLACE FUNCTION public.generate_winlog_invite_code(p_username text DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SET search_path = public
AS $$
DECLARE
  v_alphabet CONSTANT text := 'abcdefghijklmnopqrstuvwxyz0123456789';
  v_bytes bytea;
  v_code text;
  v_idx integer;
  v_byte integer;
  v_attempt integer := 0;
  v_lower_user text := lower(btrim(coalesce(p_username, '')));
BEGIN
  LOOP
    v_attempt := v_attempt + 1;
    v_bytes := decode(
      md5(gen_random_uuid()::text || ':' || clock_timestamp()::text || ':' || random()::text || ':' || v_attempt::text),
      'hex'
    );
    v_code := '';

    FOR v_idx IN 0..11 LOOP
      v_byte := get_byte(v_bytes, v_idx);
      v_code := v_code || substr(v_alphabet, (v_byte % 36) + 1, 1);
    END LOOP;

    IF v_code <> v_lower_user AND NOT EXISTS (
      SELECT 1 FROM public.profiles p WHERE lower(p.invite_code) = v_code
    ) THEN
      RETURN v_code;
    END IF;
  END LOOP;
END;
$$;

-- 3. Бэкфилл всем существующим профилям (и исправление пустых/совпадающих с username кодов)
UPDATE public.profiles
SET invite_code = public.generate_winlog_invite_code(username)
WHERE invite_code IS NULL
   OR btrim(invite_code) = ''
   OR lower(btrim(invite_code)) = lower(btrim(coalesce(username, '')))
   OR lower(btrim(invite_code)) !~ '^[a-z0-9]{8,32}$';

-- 4. Устранение возможных коллизий перед добавлением UNIQUE
WITH ranked AS (
  SELECT
    ctid,
    row_number() OVER (PARTITION BY lower(invite_code) ORDER BY id::text ASC) AS rn
  FROM public.profiles
  WHERE invite_code IS NOT NULL
)
UPDATE public.profiles p
SET invite_code = public.generate_winlog_invite_code(p.username)
FROM ranked r
WHERE p.ctid = r.ctid
  AND r.rn > 1;

-- 5. Нормализация к нижнему регистру
UPDATE public.profiles
SET invite_code = lower(btrim(invite_code))
WHERE invite_code IS NOT NULL
  AND invite_code <> lower(btrim(invite_code));

-- 6. Уникальное ограничение и индекс
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.profiles'::regclass
      AND conname = 'profiles_invite_code_key'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_invite_code_key UNIQUE (invite_code);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_profiles_invite_code
  ON public.profiles (invite_code);

-- 7. Триггер автогенерации invite_code для новых и обновляемых аккаунтов
CREATE OR REPLACE FUNCTION public.trg_profiles_ensure_invite_code()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.invite_code IS NULL
     OR btrim(NEW.invite_code) = ''
     OR lower(btrim(NEW.invite_code)) = lower(btrim(coalesce(NEW.username, '')))
     OR lower(btrim(NEW.invite_code)) !~ '^[a-z0-9]{8,32}$' THEN
    NEW.invite_code := public.generate_winlog_invite_code(NEW.username);
  ELSE
    NEW.invite_code := lower(btrim(NEW.invite_code));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_ensure_invite_code ON public.profiles;
CREATE TRIGGER profiles_ensure_invite_code
  BEFORE INSERT OR UPDATE OF invite_code, username ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_profiles_ensure_invite_code();

NOTIFY pgrst, 'reload schema';
