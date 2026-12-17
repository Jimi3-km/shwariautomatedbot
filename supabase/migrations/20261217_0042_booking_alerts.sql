-- A booking is news: it goes in the bell and to the owner's phone, like an order.
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications
  add constraint notifications_kind_check
  check (kind in ('new_order', 'new_booking', 'payment_claim', 'payment_verified', 'needs_human',
                  'posts_to_approve', 'post_published', 'post_failed',
                  'invoice_paid', 'invoice_overdue'));

-- On for every business, like the other alerts.
alter table public.tenants alter column alert_kinds set default array[
  'payment_claim', 'new_order', 'new_booking', 'needs_human', 'payment_verified',
  'posts_to_approve', 'post_failed', 'post_published', 'invoice_paid', 'invoice_overdue'
];

update public.tenants
   set alert_kinds = array_append(alert_kinds, 'new_booking')
 where alert_kinds is not null
   and not ('new_booking' = any (alert_kinds));
