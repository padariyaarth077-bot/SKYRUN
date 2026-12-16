BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.crm_refresh_signals ADD COLUMN notification_ids uuid[];

CREATE OR REPLACE FUNCTION public.crm_emit_notification_refresh() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.crm_refresh_signals(recipient_id, area, notification_ids)
    SELECT recipient_id, 'notifications', array_agg(id)
    FROM affected
    GROUP BY recipient_id;
  ELSIF TG_OP = 'UPDATE' THEN
    INSERT INTO public.crm_refresh_signals(recipient_id, area)
    SELECT DISTINCT a.recipient_id, 'notifications'
    FROM affected a JOIN previous p USING (id)
    WHERE a.read_at IS DISTINCT FROM p.read_at;
  ELSE
    INSERT INTO public.crm_refresh_signals(recipient_id, area)
    SELECT DISTINCT recipient_id, 'notifications' FROM affected;
  END IF;
  RETURN NULL;
END $$;

COMMIT;
