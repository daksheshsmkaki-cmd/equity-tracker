-- Private workbook storage (Supabase Storage) and scheduled monitoring.

-- Private bucket: objects are stored under "<workspace_id>/<sha256>.xlsx" and served only through signed URLs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('workbooks', 'workbooks', false, 26214400, array['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do nothing;

create policy workbooks_member_read on storage.objects for select
  using (bucket_id = 'workbooks' and public.is_member(((storage.foldername(name))[1])::uuid));
create policy workbooks_member_insert on storage.objects for insert
  with check (bucket_id = 'workbooks' and public.is_member(((storage.foldername(name))[1])::uuid));
create policy workbooks_member_delete on storage.objects for delete
  using (bucket_id = 'workbooks' and public.is_member(((storage.foldername(name))[1])::uuid));

-- Scheduled monitoring via pg_cron + pg_net calling the deployed app's cron endpoint.
-- Run manually after setting the two settings below (requires the pg_cron and pg_net extensions):
--   alter database postgres set app.monitor_url = 'https://YOUR-APP/api/cron/monitor';
--   alter database postgres set app.cron_secret = 'YOUR_CRON_SECRET';
--   select cron.schedule('equity-tracker-monitor', '0 */6 * * *', $$
--     select net.http_get(
--       url := current_setting('app.monitor_url'),
--       headers := jsonb_build_object('Authorization', 'Bearer ' || current_setting('app.cron_secret'))
--     );
--   $$);
