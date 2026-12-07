-- Uitnodigingslink = 1e maand gratis (Faisal 07-12-2026: "they get their 1st
-- month free, you get 2 weeks free for every salon that joins using your
-- referral link"; daarna gekozen: "Ja, maak het echt").
-- Tot nu toe kreeg een nieuwe salon met een uitnodigingscode buiten een actie
-- de gewone proef van 14 dagen plus 14 dagen tegoed op haar eerste betaalde
-- periode: de eerste afschrijving kwam dus al op dag 15. Nu is de gratis maand
-- haar PROEF: 30 dagen (of de actieduur als die langer is), zonder tegoed
-- erbovenop, dus de eerste betaling komt pas na een maand. Zo werkte het al
-- tijdens een actie (20260921153430_referral_actie_proefmaand). start-trial en
-- my_trial_days lezen new_salon_trial_days al; daar verandert niets.
-- De uitnodigende salon krijgt zoals altijd reward_days tegoed (14, tijdens een
-- actie de actieduur) na de eerste betaling van de nieuwe salon
-- (grant_referral_credit, ongewijzigd).
-- Salons die al eerder met een code begonnen houden hun tegoed (geen backfill).

comment on column public.referral_redemptions.new_salon_trial_days is 'Proefperiode van de nieuwe salon in dagen: 30 (1e maand gratis), of de actieduur als die langer is; geen tegoed erbovenop. start-trial en my_trial_days lezen dit. Leeg bij inwisselingen van vóór 07-12-2026 buiten een actie (toen 14 dagen proef + 14 dagen tegoed).';
comment on column public.referral_redemptions.reward_days is 'Tegoed in dagen voor de UITNODIGENDE salon, toegekend door grant_referral_credit na de eerste betaling van de nieuwe salon: 14, tijdens een actie de actieduur.';

CREATE OR REPLACE FUNCTION public.redeem_referral_code(p_new_profile_id uuid, p_code text)
 RETURNS TABLE(success boolean, referrer_name text, referrer_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_referrer_id uuid;
  v_referrer_name text;
  v_referrer_demo boolean;
  v_clean_code text;
  v_reward_days integer := 14;
  v_new_trial_days integer := 30;
  v_promo_id uuid;
  v_new_created timestamptz;
  v_new_referred_by uuid;
  v_inserted uuid;
BEGIN
  IF auth.uid() IS DISTINCT FROM p_new_profile_id
     AND current_setting('role') NOT IN ('service_role','postgres') THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  v_clean_code := upper(btrim(coalesce(p_code, '')));
  SELECT id, business_name, coalesce(is_demo, false)
    INTO v_referrer_id, v_referrer_name, v_referrer_demo
    FROM profiles WHERE referral_code = v_clean_code;

  IF v_referrer_id IS NULL OR v_referrer_id = p_new_profile_id OR v_referrer_demo THEN
    RETURN QUERY SELECT false, NULL::text, NULL::uuid;
    RETURN;
  END IF;

  -- Alleen een nieuw account: het oudste van profiel en login telt.
  SELECT least(p.created_at, u.created_at), p.referred_by
    INTO v_new_created, v_new_referred_by
    FROM profiles p
    LEFT JOIN auth.users u ON u.id = p.id
   WHERE p.id = p_new_profile_id;
  IF NOT FOUND OR v_new_referred_by IS NOT NULL
     OR v_new_created IS NULL OR v_new_created < now() - interval '2 hours' THEN
    RETURN QUERY SELECT false, NULL::text, NULL::uuid;
    RETURN;
  END IF;

  -- Lopende actie? Dan die beloning voor de uitnodiger, anders de vaste 14 dagen.
  SELECT p.id, p.reward_days INTO v_promo_id, v_reward_days
  FROM referral_promos p
  WHERE now() BETWEEN p.starts_at AND p.ends_at
  ORDER BY p.reward_days DESC, p.ends_at DESC
  LIMIT 1;
  IF v_reward_days IS NULL THEN v_reward_days := 14; END IF;
  -- De nieuwe salon: altijd haar 1e maand gratis; een langere actie telt mee,
  -- tot 90 dagen (CHECK op new_salon_trial_days en de grens in start-trial).
  IF v_promo_id IS NOT NULL THEN
    v_new_trial_days := LEAST(90, GREATEST(v_new_trial_days, v_reward_days));
  END IF;

  -- Eerst de inwisselrij: wie hem niet kan aanmaken (al ingewisseld, ook
  -- gelijktijdig), krijgt niets. referrer_credited_at blijft leeg tot
  -- grant_referral_credit().
  INSERT INTO referral_redemptions (new_profile_id, referrer_id, reward_days, promo_id, new_salon_trial_days, referrer_credited_at)
  VALUES (p_new_profile_id, v_referrer_id, v_reward_days, v_promo_id, v_new_trial_days, NULL)
  ON CONFLICT (new_profile_id) DO NOTHING
  RETURNING new_profile_id INTO v_inserted;
  IF v_inserted IS NULL THEN
    RETURN QUERY SELECT false, NULL::text, NULL::uuid;
    RETURN;
  END IF;

  -- De gratis maand is haar proef (zie start-trial), geen tegoed erbovenop.
  -- Loopt haar proef al, dan wordt die verlengd tot de maand vanaf het begin
  -- van de proef.
  UPDATE profiles
    SET referred_by = v_referrer_id,
        trial_ends_at = CASE WHEN subscription_status = 'trialing' AND current_period_start IS NOT NULL
                             THEN GREATEST(trial_ends_at, current_period_start + make_interval(days => v_new_trial_days))
                             ELSE trial_ends_at END,
        plan_expires_at = CASE WHEN subscription_status = 'trialing' AND current_period_start IS NOT NULL
                               THEN GREATEST(plan_expires_at, current_period_start + make_interval(days => v_new_trial_days))
                               ELSE plan_expires_at END
    WHERE id = p_new_profile_id;

  RETURN QUERY SELECT true, v_referrer_name, v_referrer_id;
END;
$function$;
