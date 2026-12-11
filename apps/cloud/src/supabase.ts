import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Env } from './env.js'
import type { Database } from './supabase-types.gen.js'

/**
 * Tres clientes con la misma URL:
 * - `admin`: service role, bypassa RLS. Sólo para tokens ML, OAuth states,
 *   bootstrap de tenant y eventos. Nunca se expone al navegador.
 * - `anon`: clave pública, sin sesión. Verifica el JWT con `auth.getUser`.
 * - `user`: clave pública + JWT del usuario. Todas las consultas de negocio
 *   pasan por acá para que RLS sea la última barrera.
 */
export type CloudSupabaseClient = SupabaseClient<Database, 'solva'>

const CLIENT_OPTIONS = {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
} as const

export function createAdminClient(config: Env): CloudSupabaseClient {
  return createClient<Database, 'solva'>(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY, {
    ...CLIENT_OPTIONS,
    db: { schema: 'solva' },
  })
}

export function createAnonClient(config: Env): CloudSupabaseClient {
  return createClient<Database, 'solva'>(config.SUPABASE_URL, config.SUPABASE_ANON_KEY, {
    ...CLIENT_OPTIONS,
    db: { schema: 'solva' },
  })
}

export function createUserClient(config: Env, accessToken: string): CloudSupabaseClient {
  return createClient<Database, 'solva'>(config.SUPABASE_URL, config.SUPABASE_ANON_KEY, {
    ...CLIENT_OPTIONS,
    db: { schema: 'solva' },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  })
}
