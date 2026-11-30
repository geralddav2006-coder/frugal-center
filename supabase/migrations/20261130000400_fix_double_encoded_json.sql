-- Repair JSON values that were saved double-encoded by the production database driver (a JSON
-- string containing JSON, e.g. "{\"mon\":...}" instead of {"mon":...}). The driver is fixed in
-- src/server/db/index.ts; this turns any such stored strings back into the objects they hold.
do $$
declare
  col record;
begin
  for col in
    select table_name, column_name from information_schema.columns
    where table_schema = 'public' and data_type = 'jsonb'
  loop
    execute format(
      'update public.%I set %I = (%I #>> ''{}'')::jsonb
       where jsonb_typeof(%I) = ''string'' and left(ltrim(%I #>> ''{}''), 1) in (''{'', ''['')',
      col.table_name, col.column_name, col.column_name, col.column_name, col.column_name);
  end loop;
end $$;
