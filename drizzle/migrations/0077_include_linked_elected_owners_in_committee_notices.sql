CREATE OR REPLACE FUNCTION public.is_committee_announcement_member(_user_id uuid, _society_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
SELECT _user_id IS NOT NULL AND _society_id IS NOT NULL
AND NOT public.has_role(_user_id, 'admin')
AND (
 EXISTS (SELECT 1 FROM public.society_committee sc WHERE sc.user_id = _user_id AND sc.society_id = _society_id AND sc.role IN ('president','secretary','treasurer'))
 OR EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = _user_id AND ur.role IN ('president','secretary','treasurer') AND NOT EXISTS (SELECT 1 FROM public.society_committee sc2 WHERE sc2.user_id = _user_id) AND _society_id = (SELECT id FROM public.societies WHERE code = 's1'))
 OR EXISTS (
   SELECT 1 FROM public.society_board b
   CROSS JOIN LATERAL jsonb_array_elements(b.members) m
   JOIN public.flats f ON f.id::text = m->>'flat_id' AND f.society_id = b.society_id
   WHERE b.society_id = _society_id AND f.resident_user_id = _user_id
 )
);
$$;
CREATE OR REPLACE FUNCTION public.committee_announcement_recipients(_society_id uuid)
RETURNS TABLE(user_id uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
WITH candidates AS (
 SELECT sc.user_id FROM public.society_committee sc WHERE sc.society_id = _society_id AND sc.role IN ('president','secretary','treasurer')
 UNION
 SELECT ur.user_id FROM public.user_roles ur WHERE ur.role IN ('president','secretary','treasurer') AND NOT EXISTS (SELECT 1 FROM public.society_committee sc2 WHERE sc2.user_id = ur.user_id) AND _society_id = (SELECT id FROM public.societies WHERE code = 's1')
 UNION
 SELECT f.resident_user_id FROM public.society_board b
 CROSS JOIN LATERAL jsonb_array_elements(b.members) m
 JOIN public.flats f ON f.id::text = m->>'flat_id' AND f.society_id = b.society_id
 WHERE b.society_id = _society_id
)
SELECT DISTINCT c.user_id FROM candidates c WHERE c.user_id IS NOT NULL AND public.is_committee_announcement_member(c.user_id, _society_id);
$$;
REVOKE ALL ON FUNCTION public.committee_announcement_recipients(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.committee_announcement_recipients(uuid) TO service_role;