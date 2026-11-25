ALTER TABLE public.financial_reports
  DROP CONSTRAINT IF EXISTS financial_reports_period_type_check;

ALTER TABLE public.financial_reports
  ADD CONSTRAINT financial_reports_period_type_check
  CHECK (period_type = ANY (ARRAY['monthly'::text, 'quarterly'::text, 'yearly'::text]));

CREATE OR REPLACE FUNCTION public.prepare_financial_report(_type text, _start date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  finish date;
  rid uuid;
  payload jsonb;
  fy_start_m integer;
  month_offset integer;
BEGIN
  IF NOT public.has_role(auth.uid(), 'treasurer')
     OR (public.has_role(auth.uid(), 'resident') AND NOT public.has_permission('finance.read')) THEN
    RAISE EXCEPTION 'Treasurer access required' USING ERRCODE = '42501';
  END IF;

  fy_start_m := (public.maintenance_rate(_start)).fy_start_month;

  IF _type = 'monthly' THEN
    finish := (_start + interval '1 month')::date;
  ELSIF _type = 'quarterly' THEN
    month_offset := ((extract(month FROM _start)::int - fy_start_m) % 12 + 12) % 12;
    IF month_offset NOT IN (0, 3, 6, 9) THEN
      RAISE EXCEPTION 'Invalid quarter start month';
    END IF;
    finish := (_start + interval '3 months')::date;
    finish := least(finish, (date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') + interval '1 month')::date);
  ELSIF _type = 'yearly' AND extract(month FROM _start)::int = fy_start_m THEN
    finish := (_start + interval '1 year')::date;
    finish := least(finish, (date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') + interval '1 month')::date);
  ELSE
    RAISE EXCEPTION 'Invalid report period';
  END IF;

  payload := public.financial_report_snapshot(_start, finish);

  INSERT INTO public.financial_reports(period_type, period_start, period_end, prepared_by, prepared_email, snapshot)
  VALUES (_type, _start, finish, auth.uid(), coalesce(auth.jwt()->>'email', auth.uid()::text), payload)
  RETURNING id INTO rid;

  RETURN rid;
END
$function$;