BEGIN;

CREATE FUNCTION public.admin_recovery_recipient(_email text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.users u JOIN public.profiles p ON p.id = u.id
    WHERE lower(u.email) = lower(btrim(_email))
      AND u.email_confirmed_at IS NOT NULL
      AND NOT u.is_anonymous
      AND (u.banned_until IS NULL OR u.banned_until <= now())
      AND p.status = 'ACTIVE'
      AND public.is_staff(u.id)
  );
$$;
REVOKE ALL ON FUNCTION public.admin_recovery_recipient(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_recovery_recipient(text) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
