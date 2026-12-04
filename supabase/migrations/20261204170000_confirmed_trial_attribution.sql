alter table public.km16_membership_orders add column trial_source_page text check (trial_source_page ~ '^[a-z0-9][a-z0-9-]{0,99}$');
create view public.km16_confirmed_trials_by_page with (security_invoker = true) as
select o.trial_source_page as source_page, count(distinct b.trial_order_id) as confirmed_bookings
from public.km16_course_bookings b join public.km16_membership_orders o on o.id = b.trial_order_id
where b.status = 'Inscrit' and o.trial_source_page is not null
group by o.trial_source_page;
revoke all on public.km16_confirmed_trials_by_page from public, anon, authenticated;
grant select on public.km16_confirmed_trials_by_page to service_role;