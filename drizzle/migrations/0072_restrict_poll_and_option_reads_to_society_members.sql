DROP POLICY IF EXISTS "Signed-in read polls" ON public.society_polls;
CREATE POLICY "Society members read polls"
ON public.society_polls
FOR SELECT
TO authenticated
USING (
  society_id = public.current_society()
  AND (
    public.is_society_member()
    OR EXISTS (
      SELECT 1
      FROM public.flats f
      WHERE f.resident_user_id = auth.uid()
        AND f.society_id = society_polls.society_id
    )
  )
);

DROP POLICY IF EXISTS "Signed-in read poll options" ON public.society_poll_options;
CREATE POLICY "Society members read poll options"
ON public.society_poll_options
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.society_polls p
    WHERE p.id = society_poll_options.poll_id
      AND p.society_id = public.current_society()
      AND (
        public.is_society_member()
        OR EXISTS (
          SELECT 1
          FROM public.flats f
          WHERE f.resident_user_id = auth.uid()
            AND f.society_id = p.society_id
        )
      )
  )
);