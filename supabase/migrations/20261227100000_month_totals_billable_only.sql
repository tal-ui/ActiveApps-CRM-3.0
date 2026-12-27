-- A month's money counts billable hours only, and a closed month stays closed.
--
-- Until now sub_total added up every hour on the month, billable or not, so a
-- month with internal work on it showed more money than would ever be invoiced.
-- total_hrs keeps meaning "all hours worked"; sub_total now means "to bill".
--
-- "Closed" is invoiced or paid. A closed month's totals describe what was
-- billed, so nothing recomputes them and no entry moves in or out. This
-- migration updates no rows: months already closed keep the figures they have.

create or replace function public.recompute_summary_totals(p_summary_id varchar)
returns void language plpgsql as $$
begin
  if p_summary_id is null then return; end if;
  update public.monthly_summaries ms set
    total_hrs  = sub.hrs,
    sub_total  = sub.amt,
    updated_at = public.epoch_ms()
  from (
    select
      coalesce(sum(te.duration), 0) as hrs,
      coalesce(sum(te.duration * coalesce(te.hourly_rate, 0))
        filter (where te.is_billable and not te.is_running), 0) as amt
    from public.time_entries te
    where te.monthly_summary_id = p_summary_id
      and coalesce(te.is_deleted, false) = false
  ) sub
  where ms.id = p_summary_id
    and coalesce(ms.status, 'draft') not in ('invoiced', 'paid');
end; $$;

-- Switching an entry between billable and not now changes the money.
drop trigger if exists trg_time_entry_summary_rollup on public.time_entries;
create trigger trg_time_entry_summary_rollup
after insert or delete or update of
  monthly_summary_id, duration, hourly_rate, is_deleted, is_billable, is_running
on public.time_entries
for each row execute function public.time_entry_summary_rollup_trg();

-- Hours edited while a month was closed did not move its totals. Reopening it
-- brings the totals up to date, or it would be billed from stale figures.
create or replace function public.reopened_month_recompute_trg()
returns trigger language plpgsql as $$
begin
  perform public.recompute_summary_totals(new.id);
  return null;
end; $$;

drop trigger if exists trg_reopened_month_recompute on public.monthly_summaries;
create trigger trg_reopened_month_recompute
after update of status on public.monthly_summaries
for each row
when (
  coalesce(old.status, 'draft') in ('invoiced', 'paid')
  and coalesce(new.status, 'draft') not in ('invoiced', 'paid')
)
execute function public.reopened_month_recompute_trg();

-- Nothing moves into or out of a closed month, whoever asks: the web app,
-- Maintenance, a list edit, or an older iOS build. Hours moved in would never
-- be billed, because the totals no longer follow; billed hours moved out would
-- be billed twice. A deleted month is no month, so leaving one is fine.
create or replace function public.guard_closed_month_entries_trg()
returns trigger language plpgsql as $$
declare
  v_name   varchar;
  v_status varchar;
begin
  if tg_op = 'UPDATE' then
    if new.monthly_summary_id is not distinct from old.monthly_summary_id then
      return new;
    end if;
    select name, status into v_name, v_status
      from public.monthly_summaries
     where id = old.monthly_summary_id
       and coalesce(is_deleted, false) = false
       and status in ('invoiced', 'paid');
    if found then
      raise exception '% is already %, so its hours stay where they are.',
        v_name, v_status;
    end if;
  end if;

  if new.monthly_summary_id is not null then
    select name, status into v_name, v_status
      from public.monthly_summaries
     where id = new.monthly_summary_id
       and coalesce(is_deleted, false) = false
       and status in ('invoiced', 'paid');
    if found then
      raise exception '% is already %. Leave the month empty or pick an open one.',
        v_name, v_status;
    end if;
  end if;
  return new;
end; $$;

drop trigger if exists trg_guard_closed_month_entries on public.time_entries;
create trigger trg_guard_closed_month_entries
before insert or update of monthly_summary_id on public.time_entries
for each row execute function public.guard_closed_month_entries_trg();

-- Where late hours go: the client's first open month after this one, created
-- when there is none. One place decides it, so the month page and the invoice
-- link cannot disagree. The new month keeps this month's agreed discount.
create or replace function public.next_open_month(p_summary_id varchar)
returns varchar language plpgsql set search_path = public as $$
declare
  v_src     public.monthly_summaries%rowtype;
  v_id      varchar;
  v_next    date;
  v_account varchar;
  v_owner   varchar;
begin
  select * into v_src from public.monthly_summaries where id = p_summary_id;
  if not found then
    raise exception 'This month no longer exists.';
  end if;
  if v_src.year is null or v_src.month is null
     or v_src.year !~ '^\d{4}$' or v_src.month !~ '^(0[1-9]|1[0-2])$' then
    raise exception '% has no month and year set, so the month after it is unknown.',
      v_src.name;
  end if;

  -- Two calls at once must not create the same month twice.
  select name into v_account from public.accounts
   where id = v_src.account_id for update;

  select id into v_id
    from public.monthly_summaries
   where account_id = v_src.account_id
     and coalesce(is_deleted, false) = false
     and coalesce(status, 'draft') not in ('invoiced', 'paid')
     and year ~ '^\d{4}$' and month ~ '^(0[1-9]|1[0-2])$'
     and year || month > v_src.year || v_src.month
   order by year || month
   limit 1;
  if found then return v_id; end if;

  select (to_date(max(year || month), 'YYYYMM') + interval '1 month')::date
    into v_next
    from public.monthly_summaries
   where account_id = v_src.account_id
     and coalesce(is_deleted, false) = false
     and year ~ '^\d{4}$' and month ~ '^(0[1-9]|1[0-2])$'
     and year || month >= v_src.year || v_src.month;
  v_next := coalesce(
    v_next,
    (to_date(v_src.year || v_src.month, 'YYYYMM') + interval '1 month')::date
  );

  select id into v_owner from public.profiles
   where auth_user_id = auth.uid() limit 1;

  insert into public.monthly_summaries
    (account_id, name, month, year, status, discount, currency,
     owner_id, created_by_id, created_at, updated_at)
  values
    (v_src.account_id,
     coalesce(v_account, 'Client') || ' — ' || to_char(v_next, 'FMMonth YYYY'),
     to_char(v_next, 'MM'), to_char(v_next, 'YYYY'), 'draft',
     coalesce(v_src.discount, 0), coalesce(v_src.currency, 'ILS'),
     coalesce(v_owner, v_src.owner_id), coalesce(v_owner, v_src.created_by_id),
     public.epoch_ms(), public.epoch_ms())
  returning id into v_id;
  return v_id;
end; $$;

-- New functions here are executable by everyone unless told otherwise, so
-- each one is closed by name. The trigger functions need no grant to fire.
revoke execute on function public.next_open_month(varchar)
  from public, anon, authenticated;
grant execute on function public.next_open_month(varchar) to authenticated;
revoke execute on function public.reopened_month_recompute_trg()
  from public, anon, authenticated;
revoke execute on function public.guard_closed_month_entries_trg()
  from public, anon, authenticated;
