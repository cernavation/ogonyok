-- ============================================================================
-- MIGRATION 143: GROUP INVITE LINKS (`chat_groups.invite_code`) & SELF-JOIN RPC
-- Safe, idempotent SQL migration for Supabase Postgres.
-- ============================================================================

-- 1. Колонка invite_code в public.chat_groups (идемпотентно)
ALTER TABLE public.chat_groups
  ADD COLUMN IF NOT EXISTS invite_code text;

-- 2. Генератор случайного 12-символьного кода [a-z0-9] для групп
CREATE OR REPLACE FUNCTION public.generate_group_invite_code()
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

    IF NOT EXISTS (
      SELECT 1 FROM public.chat_groups g WHERE lower(g.invite_code) = v_code
    ) AND NOT EXISTS (
      SELECT 1 FROM public.profiles p WHERE lower(p.invite_code) = v_code
    ) THEN
      RETURN v_code;
    END IF;
  END LOOP;
END;
$$;

-- 3. Очистка и нормализация существующих значений invite_code в chat_groups
UPDATE public.chat_groups
SET invite_code = CASE
  WHEN invite_code IS NULL OR btrim(invite_code) = '' THEN NULL
  WHEN lower(btrim(invite_code)) ~ '^[a-z0-9]{8,32}$' THEN lower(btrim(invite_code))
  ELSE NULL
END
WHERE invite_code IS NOT NULL;

WITH ranked AS (
  SELECT
    ctid,
    row_number() OVER (PARTITION BY lower(invite_code) ORDER BY created_at ASC, id::text ASC) AS rn
  FROM public.chat_groups
  WHERE invite_code IS NOT NULL
)
UPDATE public.chat_groups g
SET invite_code = public.generate_group_invite_code()
FROM ranked r
WHERE g.ctid = r.ctid
  AND r.rn > 1;

-- 4. Ограничение формата и частичный уникальный индекс (NULL разрешён, если ссылка отозвана/не создана)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.chat_groups'::regclass
      AND conname = 'chat_groups_invite_code_format_check'
  ) THEN
    ALTER TABLE public.chat_groups
      ADD CONSTRAINT chat_groups_invite_code_format_check
      CHECK (invite_code IS NULL OR invite_code ~ '^[a-z0-9]{8,32}$');
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_groups_invite_code_unique
  ON public.chat_groups (invite_code)
  WHERE invite_code IS NOT NULL;

-- 5. Триггер нормализации invite_code при вставке/обновлении chat_groups
CREATE OR REPLACE FUNCTION public.trg_chat_groups_normalize_invite_code()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.invite_code IS NULL OR btrim(NEW.invite_code) = '' THEN
    NEW.invite_code := NULL;
  ELSE
    NEW.invite_code := lower(btrim(NEW.invite_code));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS chat_groups_normalize_invite_code ON public.chat_groups;
CREATE TRIGGER chat_groups_normalize_invite_code
  BEFORE INSERT OR UPDATE OF invite_code ON public.chat_groups
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_chat_groups_normalize_invite_code();

-- 6. RPC генерации / перевыпуска / отзыва ссылки группы (только создатель и админы)
CREATE OR REPLACE FUNCTION public.rotate_group_invite_code(
  p_group_id uuid,
  p_revoke boolean DEFAULT false
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_next_code text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_group_id IS NULL OR NOT public.is_group_admin_or_owner(v_uid, p_group_id) THEN
    RAISE EXCEPTION 'Forbidden: only group owner or admins can manage invite links';
  END IF;

  IF coalesce(p_revoke, false) THEN
    UPDATE public.chat_groups
    SET invite_code = NULL,
        updated_at = now()
    WHERE id = p_group_id;
    RETURN NULL;
  END IF;

  v_next_code := public.generate_group_invite_code();

  UPDATE public.chat_groups
  SET invite_code = v_next_code,
      updated_at = now()
  WHERE id = p_group_id;

  RETURN v_next_code;
END;
$$;

REVOKE ALL ON FUNCTION public.rotate_group_invite_code(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rotate_group_invite_code(uuid, boolean) TO authenticated, service_role;

-- 7. RPC самостоятельного вступления в группу по действующей ссылке-приглашению
--    Позволяет вступить по ссылке даже если пользователь не в друзьях или скрыт из поиска,
--    при отсутствии взаимной блокировки с создателем группы.
CREATE OR REPLACE FUNCTION public.join_group_by_invite_code(p_invite_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_code text := lower(btrim(coalesce(p_invite_code, '')));
  v_group public.chat_groups%ROWTYPE;
  v_already_member boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'unauthorized');
  END IF;

  IF v_code !~ '^[a-z0-9]{8,32}$' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid');
  END IF;

  SELECT *
  INTO v_group
  FROM public.chat_groups g
  WHERE g.invite_code = v_code
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;

  IF v_group.creator_id IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.blocks b
    WHERE (b.blocker_id::text = v_uid::text AND b.blocked_id::text = v_group.creator_id::text)
       OR (b.blocker_id::text = v_group.creator_id::text AND b.blocked_id::text = v_uid::text)
  ) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'blocked');
  END IF;

  v_already_member := public.is_group_member(v_uid, v_group.id);

  IF NOT v_already_member THEN
    INSERT INTO public.chat_group_members (group_id, user_id, role)
    VALUES (v_group.id, v_uid, 'member')
    ON CONFLICT (group_id, user_id) DO NOTHING;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'already_member', v_already_member,
    'group_id', v_group.id,
    'title', v_group.title
  );
END;
$$;

REVOKE ALL ON FUNCTION public.join_group_by_invite_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_group_by_invite_code(text) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
