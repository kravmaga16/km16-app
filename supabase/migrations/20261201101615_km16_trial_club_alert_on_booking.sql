-- Alert the club when the participant secures a slot, once per trial dossier.
create or replace function public.km16_enqueue_trial_club_alert()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  trial record;
  alert_id text := 'trial-club:' || new.trial_order_id::text;
  reservation_time timestamp := new.created_at at time zone 'Europe/Paris';
begin
  select o.title, o.season_id into trial
  from public.km16_membership_orders o
  where o.id = new.trial_order_id and o.user_id = new.owner_id
    and o.livemode is true and o.total_cents = 0
    and o.product_id in ('essai', 'essai-saint-jean')
    and o.approval in ('pending', 'approved');

  if not found then
    return new;
  end if;

  insert into public.km16_scheduled_campaigns
    (id, send_on, season, subject, body, approved, prepared_at)
  values (
    alert_id, reservation_time::date, coalesce(trial.season_id, 'interne'),
    '[KM16] Nouvelle réservation de cours d’essai gratuit',
    concat_ws(E'\n', 'Un cours d’essai gratuit a été réservé.',
      'Participant : ' || trim(concat_ws(' ', new.first_name, new.last_name)),
      'Cours : ' || trial.title,
      'Réservé le : ' || to_char(reservation_time, 'DD/MM/YYYY à HH24:MI'),
      'Référence du dossier : ' || new.trial_order_id::text),
    false, now())
  on conflict (id) do nothing;

  insert into public.km16_scheduled_mail_deliveries (campaign_id, email)
  values (alert_id, 'contact@km16.fr')
  on conflict (campaign_id, email) do nothing;

  return new;
end;
$$;

revoke all on function public.km16_enqueue_trial_club_alert() from public, anon, authenticated;

drop trigger if exists km16_trial_club_alert_insert on public.km16_membership_orders;
create trigger km16_trial_club_alert_booking_insert
  after insert on public.km16_course_bookings
  for each row when (new.trial_order_id is not null and new.status = 'Inscrit')
  execute function public.km16_enqueue_trial_club_alert();
