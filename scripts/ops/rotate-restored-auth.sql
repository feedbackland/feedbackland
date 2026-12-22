-- Only for intentional rotation on a private restore with all writers stopped.
-- Invoke with psql -X -v expected_database=... -v expected_board=... -f ...
\set ON_ERROR_STOP on
begin;
lock table settings in access exclusive mode;
select set_config('feedbackland.expected_database', :'expected_database', true) as target_database,
       set_config('feedbackland.expected_board', :'expected_board', true) as target_board
\gset
do $$
begin
  if current_database() <> current_setting('feedbackland.expected_database')
     or not exists (select 1 from settings where id = 1 and "setupCompletedAt" is not null
                    and "platformTitle" = current_setting('feedbackland.expected_board')) then
    raise exception 'Wrong database or board for restore rotation';
  end if;
end $$;

-- Pending reset and popup handoff records share auth_verification.
-- Pending Connect cookies are bound to both the old secret and the old session.
delete from auth_verification;
delete from admin_invites;
delete from auth_session;
delete from search_session;
-- Do not fall back to a previously generated secret after rotation.
update instance_secret set "authSecret" = null where id = 1;
commit;
