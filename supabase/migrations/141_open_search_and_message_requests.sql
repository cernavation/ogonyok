-- ============================================================================
-- MIGRATION 141: OPEN GLOBAL SEARCH + MESSAGE REQUESTS (`public.message_requests`)
-- Safe, idempotent, uuid/text-safe SQL block for Supabase SQL Editor.
-- ============================================================================

-- 1. Сброс старого скрытия из поиска у всех существующих аккаунтов (открытый глобальный поиск)
UPDATE public.profiles
SET
  who_can_find = 'everyone',
  is_hidden_from_search = false,
  privacy = CASE
    WHEN privacy IS NULL THEN jsonb_build_object(
      'whoCanFind', 'everyone',
      'isHiddenFromSearch', false,
      'searchableByUsername', true
    )
    ELSE privacy || jsonb_build_object(
      'whoCanFind', 'everyone',
      'isHiddenFromSearch', false,
      'searchableByUsername', true
    )
  END
WHERE who_can_find <> 'everyone'
   OR coalesce(is_hidden_from_search, false) = true
   OR coalesce(privacy->>'whoCanFind', '') <> 'everyone'
   OR coalesce((privacy->>'isHiddenFromSearch')::boolean, false) = true
   OR coalesce((privacy->>'searchableByUsername')::boolean, true) = false;

-- 2. Обновлённый RPC search_profiles_v2: видны ВСЕ не-заблокированные пользователи,
--    а приватные записи/стрик для не-друзей скрываются на уровне ответа.
CREATE OR REPLACE FUNCTION public.search_profiles_v2(
  search_query text,
  page_limit integer DEFAULT 20,
  page_offset integer DEFAULT 0,
  viewer_id uuid DEFAULT auth.uid()
)
RETURNS TABLE (
  id uuid,
  username text,
  display_name text,
  avatar_url text,
  bio text,
  city text,
  streak integer,
  verified boolean,
  is_founder boolean,
  difficulty_level integer,
  friendship_status text,
  is_requester boolean,
  is_following boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  cleaned_query text;
  spaceless_query text;
BEGIN
  cleaned_query := lower(trim(regexp_replace(coalesce(search_query, ''), '^@', '')));
  spaceless_query := lower(regexp_replace(cleaned_query, '\s+', '', 'g'));

  RETURN QUERY
  SELECT
    p.id,
    p.username,
    p.display_name,
    coalesce(p.avatar_image, p.avatar_url) AS avatar_url,
    CASE
      WHEN viewer_id IS NOT NULL AND (viewer_id::text = p.id::text OR public.are_mutual_friends(viewer_id, p.id)) THEN p.bio
      WHEN coalesce(p.is_anonymous, false) = true
        OR coalesce((p.privacy->>'is_anonymous')::boolean, false) = true
        OR coalesce(p.privacy->>'profileVisibility', '') = 'private'
        OR coalesce(p.default_visibility, p.default_day_visibility, p.privacy->>'defaultDayVisibility', 'public') = 'private'
      THEN ''::text
      ELSE p.bio
    END AS bio,
    CASE
      WHEN viewer_id IS NOT NULL AND (viewer_id::text = p.id::text OR public.are_mutual_friends(viewer_id, p.id)) THEN p.city
      WHEN coalesce(p.is_anonymous, false) = true
        OR coalesce((p.privacy->>'is_anonymous')::boolean, false) = true
        OR coalesce(p.privacy->>'profileVisibility', '') = 'private'
        OR coalesce(p.default_visibility, p.default_day_visibility, p.privacy->>'defaultDayVisibility', 'public') = 'private'
      THEN ''::text
      ELSE p.city
    END AS city,
    CASE
      WHEN viewer_id IS NOT NULL AND (viewer_id::text = p.id::text OR public.are_mutual_friends(viewer_id, p.id)) THEN
        CASE
          WHEN coalesce((p.privacy->>'showStreakPublicly')::boolean, true) = false AND viewer_id::text <> p.id::text THEN 0
          ELSE coalesce(p.streak_count, p.streak, 0)
        END
      WHEN coalesce(p.is_anonymous, false) = true
        OR coalesce((p.privacy->>'is_anonymous')::boolean, false) = true
        OR coalesce(p.privacy->>'profileVisibility', '') = 'private'
        OR coalesce(p.default_visibility, p.default_day_visibility, p.privacy->>'defaultDayVisibility', 'public') = 'private'
        OR coalesce((p.privacy->>'showStreakPublicly')::boolean, true) = false
      THEN 0
      ELSE coalesce(p.streak_count, p.streak, 0)
    END AS streak,
    coalesce(p.verified, false) AS verified,
    coalesce(p.is_founder, false) AS is_founder,
    coalesce(p.level, 1) AS difficulty_level,
    coalesce(
      (
        SELECT
          CASE
            WHEN f.status::text = 'accepted' THEN 'accepted'
            WHEN f.status::text = 'pending' AND f.user_id::text = viewer_id::text THEN 'outgoing_pending'
            WHEN f.status::text = 'pending' AND f.friend_id::text = viewer_id::text THEN 'incoming_pending'
            ELSE 'none'
          END
        FROM public.friendships f
        WHERE (f.user_id::text = viewer_id::text AND f.friend_id::text = p.id::text)
           OR (f.friend_id::text = viewer_id::text AND f.user_id::text = p.id::text)
        LIMIT 1
      ),
      'none'
    ) AS friendship_status,
    coalesce(
      (
        SELECT f.user_id::text = viewer_id::text
        FROM public.friendships f
        WHERE (f.user_id::text = viewer_id::text AND f.friend_id::text = p.id::text)
           OR (f.friend_id::text = viewer_id::text AND f.user_id::text = p.id::text)
        LIMIT 1
      ),
      false
    ) AS is_requester,
    coalesce(
      (
        SELECT true
        FROM public.follows fl
        WHERE fl.follower_id::text = viewer_id::text AND fl.following_id::text = p.id::text
        LIMIT 1
      ),
      false
    ) AS is_following
  FROM public.profiles p
  WHERE
    (viewer_id IS NULL OR p.id::text <> viewer_id::text)
    AND (
      viewer_id IS NULL
      OR NOT EXISTS (
        SELECT 1 FROM public.blocks b
        WHERE (b.blocker_id::text = viewer_id::text AND b.blocked_id::text = p.id::text)
           OR (b.blocker_id::text = p.id::text AND b.blocked_id::text = viewer_id::text)
      )
    )
    AND (
      cleaned_query = ''
      OR lower(p.username) LIKE '%' || cleaned_query || '%'
      OR lower(p.display_name) LIKE '%' || cleaned_query || '%'
      OR (spaceless_query <> '' AND lower(p.username) LIKE '%' || spaceless_query || '%')
      OR (spaceless_query <> '' AND lower(p.display_name) LIKE '%' || spaceless_query || '%')
    )
  ORDER BY
    CASE
      WHEN lower(p.username) = cleaned_query THEN 1
      WHEN lower(p.username) = spaceless_query THEN 2
      WHEN lower(p.display_name) = cleaned_query THEN 3
      WHEN lower(p.username) LIKE cleaned_query || '%' THEN 4
      WHEN lower(p.display_name) LIKE cleaned_query || '%' THEN 5
      ELSE 6
    END,
    coalesce(p.streak_count, p.streak, 0) DESC,
    p.updated_at DESC
  LIMIT page_limit
  OFFSET page_offset;
END;
$$;

-- 3. Таблица запросов на переписку (public.message_requests)
CREATE TABLE IF NOT EXISTS public.message_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  intro_text text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT message_requests_no_self CHECK (sender_id <> recipient_id),
  CONSTRAINT message_requests_sender_recipient_key UNIQUE (sender_id, recipient_id)
);

CREATE INDEX IF NOT EXISTS idx_message_requests_recipient_status
  ON public.message_requests (recipient_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_message_requests_sender_status
  ON public.message_requests (sender_id, status, updated_at DESC);

-- 4. Хелпер проверки одобренного запроса на переписку (uuid/text-safe)
CREATE OR REPLACE FUNCTION public.has_accepted_message_request(uid_a uuid, uid_b uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.message_requests mr
    WHERE mr.status = 'accepted'
      AND (
        (mr.sender_id::text = uid_a::text AND mr.recipient_id::text = uid_b::text)
        OR (mr.sender_id::text = uid_b::text AND mr.recipient_id::text = uid_a::text)
      )
  );
$$;

-- 5. RLS-политики на public.message_requests
ALTER TABLE public.message_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "message_requests_select_participants" ON public.message_requests;
CREATE POLICY "message_requests_select_participants" ON public.message_requests
  FOR SELECT TO authenticated
  USING (
    auth.uid()::text = sender_id::text
    OR auth.uid()::text = recipient_id::text
  );

DROP POLICY IF EXISTS "message_requests_insert_sender" ON public.message_requests;
CREATE POLICY "message_requests_insert_sender" ON public.message_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid()::text = sender_id::text
    AND sender_id::text <> recipient_id::text
    AND status = 'pending'
    AND length(coalesce(intro_text, '')) <= 1000
    AND NOT EXISTS (
      SELECT 1 FROM public.blocks b
      WHERE (b.blocker_id::text = sender_id::text AND b.blocked_id::text = recipient_id::text)
         OR (b.blocker_id::text = recipient_id::text AND b.blocked_id::text = sender_id::text)
    )
  );

DROP POLICY IF EXISTS "message_requests_update_participants" ON public.message_requests;
CREATE POLICY "message_requests_update_participants" ON public.message_requests
  FOR UPDATE TO authenticated
  USING (
    auth.uid()::text = recipient_id::text
    OR auth.uid()::text = sender_id::text
  )
  WITH CHECK (
    (
      auth.uid()::text = recipient_id::text
      AND status IN ('pending', 'accepted', 'rejected')
    )
    OR (
      auth.uid()::text = sender_id::text
      AND status = 'pending'
      AND length(coalesce(intro_text, '')) <= 1000
    )
  );

DROP POLICY IF EXISTS "message_requests_delete_participants" ON public.message_requests;
CREATE POLICY "message_requests_delete_participants" ON public.message_requests
  FOR DELETE TO authenticated
  USING (
    auth.uid()::text = sender_id::text
    OR auth.uid()::text = recipient_id::text
  );

-- 6. Обновление RLS direct_messages_insert:
--    разрешаем отправку ЛС если НЕТ блокировки И выполнено одно из условий:
--    1) allow_messages_from = 'everyone'
--    2) пользователи — взаимные друзья (даже при «Только друзья» или «Только по запросу»)
--    3) есть одобренный запрос в public.message_requests (status = 'accepted')
DROP POLICY IF EXISTS "direct_messages_insert" ON public.direct_messages;
DROP POLICY IF EXISTS "direct_messages_insert_sender" ON public.direct_messages;
CREATE POLICY "direct_messages_insert" ON public.direct_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid()::text = author_id::text
    AND length(coalesce(body, '')) <= 4096
    AND (
      (
        recipient_id IS NOT NULL
        AND (
          recipient_id::text = auth.uid()::text
          OR (
            NOT EXISTS (
              SELECT 1 FROM public.blocks b
              WHERE (b.blocker_id::text = auth.uid()::text AND b.blocked_id::text = direct_messages.recipient_id::text)
                 OR (b.blocker_id::text = direct_messages.recipient_id::text AND b.blocked_id::text = auth.uid()::text)
            )
            AND EXISTS (
              SELECT 1 FROM public.profiles p
              WHERE p.id::text = direct_messages.recipient_id::text
                AND (
                  coalesce(p.allow_messages_from, p.who_can_message, p.privacy->>'allowMessagesFrom', p.privacy->>'whoCanMessage', 'everyone') = 'everyone'
                  OR public.are_mutual_friends(auth.uid(), direct_messages.recipient_id)
                  OR public.has_accepted_message_request(auth.uid(), direct_messages.recipient_id)
                )
            )
          )
        )
      )
      OR (
        recipient_id IS NULL
        AND thread_key LIKE 'group%'
        AND public.extract_group_uuid_from_thread_key(thread_key) IS NOT NULL
        AND public.is_group_member(auth.uid(), public.extract_group_uuid_from_thread_key(thread_key))
        AND (
          COALESCE(is_system, false) = true
          OR NOT EXISTS (
            SELECT 1 FROM public.chat_groups g
            WHERE g.id = public.extract_group_uuid_from_thread_key(thread_key)
              AND g.admins_only = true
          )
          OR public.is_group_admin_or_owner(auth.uid(), public.extract_group_uuid_from_thread_key(thread_key))
        )
      )
    )
  );

-- 7. Realtime для public.message_requests
ALTER TABLE public.message_requests REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1
       FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'message_requests'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.message_requests;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
