-- ============================================================================
-- МИГРАЦИЯ 142: Умные #-теги / карточки проектов (winlog_tags, winlog_tag_usages),
-- публичный бакет tag-avatars и доставка обращений из официального чата Winlog
-- основателю (@cernavation).
-- Полностью аддитивна и идемпотентна (без DROP / DELETE / TRUNCATE).
-- ============================================================================

-- 1. Таблица умных #-тегов и карточек проектов
CREATE TABLE IF NOT EXISTS public.winlog_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  slug text NOT NULL,
  slug_normalized text NOT NULL,
  display_name text NOT NULL,
  avatar_url text,
  description text NOT NULL DEFAULT '',
  location text NOT NULL DEFAULT '',
  links jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_public boolean NOT NULL DEFAULT true,
  usage_scope text NOT NULL DEFAULT 'owner_only' CHECK (usage_scope IN ('owner_only', 'everyone')),
  usage_count integer NOT NULL DEFAULT 0 CHECK (usage_count >= 0),
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT winlog_tags_slug_len_check CHECK (char_length(slug_normalized) BETWEEN 2 AND 32),
  CONSTRAINT winlog_tags_slug_norm_check CHECK (slug_normalized = lower(trim(slug))),
  CONSTRAINT winlog_tags_display_name_check CHECK (char_length(trim(display_name)) BETWEEN 1 AND 80),
  CONSTRAINT winlog_tags_description_len_check CHECK (char_length(coalesce(description, '')) <= 300),
  CONSTRAINT winlog_tags_location_len_check CHECK (char_length(coalesce(location, '')) <= 120),
  CONSTRAINT winlog_tags_links_array_check CHECK (jsonb_typeof(links) = 'array' AND jsonb_array_length(links) <= 5)
);

-- Защита от кражи чужих публичных #-ников и от дублей у одного владельца
CREATE UNIQUE INDEX IF NOT EXISTS winlog_tags_public_slug_uniq
  ON public.winlog_tags (slug_normalized)
  WHERE is_public = true;

CREATE UNIQUE INDEX IF NOT EXISTS winlog_tags_owner_slug_uniq
  ON public.winlog_tags (owner_id, slug_normalized);

CREATE INDEX IF NOT EXISTS idx_winlog_tags_owner_updated
  ON public.winlog_tags (owner_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_winlog_tags_public_scope
  ON public.winlog_tags (is_public, usage_scope, usage_count DESC);

ALTER TABLE public.winlog_tags ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'winlog_tags' AND policyname = 'winlog_tags_select_visible'
  ) THEN
    CREATE POLICY "winlog_tags_select_visible"
      ON public.winlog_tags
      FOR SELECT TO authenticated
      USING (is_public = true OR owner_id = (select auth.uid()));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'winlog_tags' AND policyname = 'winlog_tags_insert_own'
  ) THEN
    CREATE POLICY "winlog_tags_insert_own"
      ON public.winlog_tags
      FOR INSERT TO authenticated
      WITH CHECK ((select auth.uid()) = owner_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'winlog_tags' AND policyname = 'winlog_tags_update_own'
  ) THEN
    CREATE POLICY "winlog_tags_update_own"
      ON public.winlog_tags
      FOR UPDATE TO authenticated
      USING ((select auth.uid()) = owner_id)
      WITH CHECK ((select auth.uid()) = owner_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'winlog_tags' AND policyname = 'winlog_tags_delete_own'
  ) THEN
    CREATE POLICY "winlog_tags_delete_own"
      ON public.winlog_tags
      FOR DELETE TO authenticated
      USING ((select auth.uid()) = owner_id);
  END IF;
END $$;

-- 2. Персональная история использования тегов для умного ранжирования автокомплита
CREATE TABLE IF NOT EXISTS public.winlog_tag_usages (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  tag_id uuid NOT NULL REFERENCES public.winlog_tags(id) ON DELETE CASCADE,
  used_count integer NOT NULL DEFAULT 1 CHECK (used_count >= 1),
  last_used_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_winlog_tag_usages_user_recent
  ON public.winlog_tag_usages (user_id, last_used_at DESC, used_count DESC);

ALTER TABLE public.winlog_tag_usages ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'winlog_tag_usages' AND policyname = 'winlog_tag_usages_select_own'
  ) THEN
    CREATE POLICY "winlog_tag_usages_select_own"
      ON public.winlog_tag_usages
      FOR SELECT TO authenticated
      USING ((select auth.uid()) = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'winlog_tag_usages' AND policyname = 'winlog_tag_usages_insert_own'
  ) THEN
    CREATE POLICY "winlog_tag_usages_insert_own"
      ON public.winlog_tag_usages
      FOR INSERT TO authenticated
      WITH CHECK ((select auth.uid()) = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'winlog_tag_usages' AND policyname = 'winlog_tag_usages_update_own'
  ) THEN
    CREATE POLICY "winlog_tag_usages_update_own"
      ON public.winlog_tag_usages
      FOR UPDATE TO authenticated
      USING ((select auth.uid()) = user_id)
      WITH CHECK ((select auth.uid()) = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'winlog_tag_usages' AND policyname = 'winlog_tag_usages_delete_own'
  ) THEN
    CREATE POLICY "winlog_tag_usages_delete_own"
      ON public.winlog_tag_usages
      FOR DELETE TO authenticated
      USING ((select auth.uid()) = user_id);
  END IF;
END $$;

-- 3. Публичный бакет Storage для аватарок тегов и проектов (tag-avatars)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'tag-avatars',
  'tag-avatars',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/jpg']
)
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'tag_avatars_public_read'
  ) THEN
    CREATE POLICY "tag_avatars_public_read"
      ON storage.objects
      FOR SELECT
      USING (bucket_id = 'tag-avatars');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'tag_avatars_auth_insert'
  ) THEN
    CREATE POLICY "tag_avatars_auth_insert"
      ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'tag-avatars'
        AND (storage.foldername(name))[1] = (select auth.uid())::text
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'tag_avatars_auth_update'
  ) THEN
    CREATE POLICY "tag_avatars_auth_update"
      ON storage.objects
      FOR UPDATE TO authenticated
      USING (
        bucket_id = 'tag-avatars'
        AND (storage.foldername(name))[1] = (select auth.uid())::text
      )
      WITH CHECK (
        bucket_id = 'tag-avatars'
        AND (storage.foldername(name))[1] = (select auth.uid())::text
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'tag_avatars_auth_delete'
  ) THEN
    CREATE POLICY "tag_avatars_auth_delete"
      ON storage.objects
      FOR DELETE TO authenticated
      USING (
        bucket_id = 'tag-avatars'
        AND (storage.foldername(name))[1] = (select auth.uid())::text
      );
  END IF;
END $$;

-- 4. Аддитивные колонки для совместимости priday_messages и notifications + входящие основателя
ALTER TABLE public.priday_messages
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'support_user',
  ADD COLUMN IF NOT EXISTS meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS founder_read boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_priday_messages_user_created
  ON public.priday_messages (user_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_priday_messages_kind_created
  ON public.priday_messages (kind, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_priday_messages_founder_unread
  ON public.priday_messages (founder_read, created_at DESC)
  WHERE sender = 'user';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'priday_messages' AND policyname = 'priday_messages_founder_select'
  ) THEN
    CREATE POLICY "priday_messages_founder_select"
      ON public.priday_messages
      FOR SELECT TO authenticated
      USING (
        EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = (select auth.uid())
            AND ltrim(lower(trim(coalesce(p.username, ''))), '@') = 'cernavation'
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'priday_messages' AND policyname = 'priday_messages_founder_insert'
  ) THEN
    CREATE POLICY "priday_messages_founder_insert"
      ON public.priday_messages
      FOR INSERT TO authenticated
      WITH CHECK (
        EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = (select auth.uid())
            AND ltrim(lower(trim(coalesce(p.username, ''))), '@') = 'cernavation'
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'priday_messages' AND policyname = 'priday_messages_founder_update'
  ) THEN
    CREATE POLICY "priday_messages_founder_update"
      ON public.priday_messages
      FOR UPDATE TO authenticated
      USING (
        EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = (select auth.uid())
            AND ltrim(lower(trim(coalesce(p.username, ''))), '@') = 'cernavation'
        )
      )
      WITH CHECK (
        EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = (select auth.uid())
            AND ltrim(lower(trim(coalesce(p.username, ''))), '@') = 'cernavation'
        )
      );
  END IF;
END $$;

ALTER TABLE public.priday_messages REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'priday_messages'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.priday_messages;
    END IF;
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS data jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

NOTIFY pgrst, 'reload schema';
