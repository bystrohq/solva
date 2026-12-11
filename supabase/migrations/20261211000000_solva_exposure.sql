-- Solva cloud · exposición del schema por PostgREST.
--
-- Supabase sólo expone `public` por defecto. Para usar `solva` con
-- `@supabase/supabase-js` hay que agregarlo a `pgrst.db_schemas` y recargar la
-- configuración. Si el proyecto ya expone otros schemas, agregalos a la lista
-- (no los borres): la lista es la unión de lo que necesita cada app.
--
-- En el dashboard equivale a Settings → API → Exposed schemas.

do $$
begin
  alter role authenticator
    set pgrst.db_schemas = 'public, solva, graphql_public, storage';
  notify pgrst, 'reload config';
exception
  when insufficient_privilege then
    raise notice 'No se pudo cambiar pgrst.db_schemas; agregá solva en Settings → API → Exposed schemas.';
end;
$$;
