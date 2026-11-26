ALTER TABLE public.announcements
  ADD COLUMN IF NOT EXISTS audience text NOT NULL DEFAULT 'all'
  CHECK (audience IN ('all', 'committee'));

CREATE OR REPLACE FUNCTION public.is_committee_announcement_member(_user_id uuid, _society_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    _user_id IS NOT NULL
    AND _society_id IS NOT NULL
    AND NOT public.has_role(_user_id, 'admin')
    AND (
      EXISTS (
        SELECT 1
        FROM public.society_committee sc
        WHERE sc.user_id = _user_id
          AND sc.society_id = _society_id
          AND sc.role IN ('president', 'secretary', 'treasurer')
      )
      OR EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.user_id = _user_id
          AND ur.role IN ('president', 'secretary', 'treasurer')
          AND NOT EXISTS (SELECT 1 FROM public.society_committee sc2 WHERE sc2.user_id = _user_id)
          AND _society_id = (SELECT id FROM public.societies WHERE code = 's1')
      )
      OR EXISTS (
        SELECT 1
        FROM public.society_board sb,
             jsonb_array_elements(COALESCE(sb.members, '[]'::jsonb)) AS m
        WHERE sb.society_id = _society_id
          AND length(trim(COALESCE(m->>'name', ''))) > 0
          AND (
            EXISTS (
              SELECT 1
              FROM public.flats f
              WHERE f.society_id = _society_id
                AND f.resident_user_id = _user_id
                AND lower(regexp_replace(trim(f.resident_name), '\s+', ' ', 'g'))
                    = lower(regexp_replace(trim(m->>'name'), '\s+', ' ', 'g'))
            )
            OR (
              EXISTS (
                SELECT 1
                FROM public.flats f
                WHERE f.society_id = _society_id
                  AND f.resident_user_id = _user_id
              )
              AND EXISTS (
                SELECT 1
                FROM public.profiles p
                WHERE p.user_id = _user_id
                  AND lower(regexp_replace(trim(p.full_name), '\s+', ' ', 'g'))
                      = lower(regexp_replace(trim(m->>'name'), '\s+', ' ', 'g'))
              )
            )
          )
      )
    );
$$;

REVOKE ALL ON FUNCTION public.is_committee_announcement_member(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_committee_announcement_member(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.can_view_committee_announcements(_society_id uuid DEFAULT NULL)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_committee_announcement_member(
    auth.uid(),
    COALESCE(_society_id, public.current_society())
  );
$$;

REVOKE ALL ON FUNCTION public.can_view_committee_announcements(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_committee_announcements(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.committee_announcement_recipients(_society_id uuid)
RETURNS TABLE(user_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH candidates AS (
    SELECT sc.user_id
    FROM public.society_committee sc
    WHERE sc.society_id = _society_id
      AND sc.role IN ('president', 'secretary', 'treasurer')
    UNION
    SELECT ur.user_id
    FROM public.user_roles ur
    WHERE ur.role IN ('president', 'secretary', 'treasurer')
      AND NOT EXISTS (SELECT 1 FROM public.society_committee sc2 WHERE sc2.user_id = ur.user_id)
      AND _society_id = (SELECT id FROM public.societies WHERE code = 's1')
    UNION
    SELECT f.resident_user_id AS user_id
    FROM public.flats f
    WHERE f.society_id = _society_id
      AND f.resident_user_id IS NOT NULL
  )
  SELECT DISTINCT c.user_id
  FROM candidates c
  WHERE c.user_id IS NOT NULL
    AND public.is_committee_announcement_member(c.user_id, _society_id);
$$;

REVOKE ALL ON FUNCTION public.committee_announcement_recipients(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.committee_announcement_recipients(uuid) TO service_role;

DROP POLICY IF EXISTS "Committee announcements restricted to committee and board" ON public.announcements;
CREATE POLICY "Committee announcements restricted to committee and board"
ON public.announcements
AS RESTRICTIVE
FOR ALL
TO authenticated
USING (
  audience = 'all'
  OR public.can_view_committee_announcements(society_id)
)
WITH CHECK (
  audience = 'all'
  OR public.can_view_committee_announcements(society_id)
);

CREATE OR REPLACE FUNCTION public.approval_fields(_module text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
 SELECT CASE _module
 WHEN 'flats' THEN ARRAY['flat_number','resident_name','mobile','resident_user_id','billing_start','occupancy','tenant_name','tenant_phone','tenant_email','tenant_start','tenant_end']
 WHEN 'payments' THEN ARRAY['flat_id','amount','method','status','paid_on','month_covered','reference','notes']
 WHEN 'expenses' THEN ARRAY['expense_date','expense_month','category','description','amount','paid_by','method','notes']
 WHEN 'announcements' THEN ARRAY['title','category','description','event_date','event_time','location','expires_on','published','audience']
 WHEN 'fund_years' THEN ARRAY['opening_balance']
 WHEN 'society_settings' THEN ARRAY['society_name','monthly_amount','upi_id','payee_name','effective_month','due_day','fy_start_month','reminders_enabled','reminder_start_day','reminder_time','reminder_timezone','reminder_frequency','reminder_method','payment_notifications']
 WHEN 'complaints' THEN ARRAY['category','status','priority','assigned_to','due_on','progress_update','resolution_details','reopen_requested']
 WHEN 'gallery_albums' THEN ARRAY['event_name','event_date','description','published','cover_photo_id','deleted']
 WHEN 'gallery_photos' THEN ARRAY['album_id','upload_id','deleted']
 WHEN 'gallery_budget' THEN ARRAY['budget_bytes']
 WHEN 'recurring_expenses' THEN ARRAY['name','category','expected_amount','due_day','vendor','start_date','end_date','frequency','notes','requires_receipt','status']
 WHEN 'recurring_entries' THEN ARRAY['expected_amount','status','actual_amount','paid_on','payment_reference','method','notes']
 ELSE NULL END
$function$;