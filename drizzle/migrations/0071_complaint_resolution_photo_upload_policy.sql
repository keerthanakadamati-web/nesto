CREATE POLICY "Committee resolution photos upload"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'complaint-photos'
  AND (storage.foldername(name))[2] = 'resolution'
  AND lower(storage.extension(name)) = ANY (ARRAY['jpg', 'jpeg', 'png', 'webp'])
  AND public.has_permission('admin.write')
  AND EXISTS (
    SELECT 1
    FROM public.complaints c
    WHERE c.id::text = (storage.foldername(objects.name))[1]
      AND public.flat_in_current_society(c.flat_id)
  )
);