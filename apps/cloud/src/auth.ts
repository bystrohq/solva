/**
 * Autenticación cloud.
 *
 * 1. `Authorization: Bearer <access_token>` de Supabase Auth.
 * 2. `auth.getUser(token)` valida la firma contra GoTrue (no hace falta el JWT
 *    secret en el server).
 * 3. `ensure_tenant()` (security definer) devuelve el tenant del usuario y
 *    crea profile/tenant/cuarto si es la primera vez.
 * 4. Las consultas de negocio usan un cliente con el JWT del usuario, así RLS
 *    sigue aplicando aunque el API tenga un bug.
 */
import type { Context } from 'hono'
import { z } from 'zod'
import {
  CloudTenantRoleSchema,
  CountrySiteSchema,
  CurrencySchema,
} from '@solva/shared'
import type { CloudTenantRole, CountrySite, Currency } from '@solva/shared'
import type { Env } from './env.js'
import { CloudHttpError } from './lib/errors.js'
import {
  createAnonClient,
  createUserClient,
  type CloudSupabaseClient,
} from './supabase.js'

export interface AuthContext {
  accessToken: string
  user: {
    id: string
    email?: string
    displayName?: string
  }
  tenant: {
    id: string
    name: string
    siteId: CountrySite
    currency: Currency
    role: CloudTenantRole
  }
  db: CloudSupabaseClient
}

export type AuthResolver = (c: Context) => Promise<AuthContext | null>

const TenantIdHeaderSchema = z.string().uuid()

const MISSING_RPC_CODES = new Set(['PGRST202', '42883'])

const EnsureTenantRowSchema = z.object({
  tenant_id: z.string().min(1),
  member_role: CloudTenantRoleSchema,
})

const TenantRowSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  site_id: CountrySiteSchema,
  currency: CurrencySchema,
})

export function readBearerToken(c: Context): string | null {
  const header = c.req.header('authorization') ?? ''
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  return match?.[1]?.trim() || null
}

export function parseTenantIdHeader(c: Context): string | undefined {
  const raw = c.req.header('x-tenant-id')?.trim()
  if (!raw) return undefined
  const parsed = TenantIdHeaderSchema.safeParse(raw)
  if (!parsed.success) {
    throw new CloudHttpError(
      400,
      'invalid_tenant_id',
      'El header `x-tenant-id` debe ser un UUID válido.',
    )
  }
  return parsed.data
}

export function requireRole(
  auth: AuthContext,
  allowed: readonly CloudTenantRole[],
): void {
  if (!allowed.includes(auth.tenant.role)) {
    throw new CloudHttpError(
      403,
      'forbidden',
      'No tenés permisos para esta acción.',
    )
  }
}

export function createAuthResolver(config: Env, admin: CloudSupabaseClient): AuthResolver {
  const anon = createAnonClient(config)

  return async (c) => {
    const token = readBearerToken(c)
    if (!token) {
      throw new CloudHttpError(401, 'unauthorized', 'Falta el token de sesión de Supabase.')
    }

    const requestedTenant = parseTenantIdHeader(c)

    const { data: userData, error: userError } = await anon.auth.getUser(token)
    if (userError || !userData.user) {
      throw new CloudHttpError(
        401,
        'invalid_token',
        'La sesión de Supabase expiró o no es válida. Volvé a iniciar sesión.',
      )
    }

    const user = userData.user
    const userClient = createUserClient(config, token)
    const ensured = await ensureTenant(userClient, admin, {
      id: user.id,
      ...(user.email ? { email: user.email } : {}),
      ...(metadataName(user.user_metadata) ? { displayName: metadataName(user.user_metadata) } : {}),
    })

    let tenantId = ensured.tenantId
    let role: CloudTenantRole = ensured.role

    if (requestedTenant && requestedTenant !== ensured.tenantId) {
      const { data: membership, error: membershipError } = await userClient
        .from('tenant_members')
        .select('tenant_id, role')
        .eq('tenant_id', requestedTenant)
        .eq('user_id', user.id)
        .maybeSingle()
      if (membershipError) {
        throw new CloudHttpError(
          503,
          'tenant_lookup_failed',
          'No se pudo verificar la membresía del espacio.',
        )
      }
      if (!membership) {
        throw new CloudHttpError(403, 'tenant_forbidden', 'No sos miembro de ese tenant.')
      }
      tenantId = requestedTenant
      role = CloudTenantRoleSchema.parse(membership.role)
    }

    const { data: tenantRow, error: tenantError } = await userClient
      .from('tenants')
      .select('id, name, site_id, currency')
      .eq('id', tenantId)
      .maybeSingle()
    if (tenantError || !tenantRow) {
      throw new CloudHttpError(409, 'tenant_missing', 'No se encontró el tenant de la sesión.')
    }
    const tenant = TenantRowSchema.parse(tenantRow)

    const { data: profile } = await userClient
      .from('profiles')
      .select('email, display_name')
      .eq('id', user.id)
      .maybeSingle()

    return {
      accessToken: token,
      user: {
        id: user.id,
        ...(typeof profile?.email === 'string' && profile.email
          ? { email: profile.email }
          : user.email
            ? { email: user.email }
            : {}),
        ...(typeof profile?.display_name === 'string' && profile.display_name
          ? { displayName: profile.display_name }
          : {}),
      },
      tenant: {
        id: tenant.id,
        name: tenant.name,
        siteId: tenant.site_id,
        currency: tenant.currency,
        role,
      },
      db: userClient,
    }
  }
}

async function ensureTenant(
  userClient: CloudSupabaseClient,
  admin: CloudSupabaseClient,
  user: { id: string; email?: string; displayName?: string },
): Promise<{ tenantId: string; role: CloudTenantRole }> {
  const { data, error } = await userClient.rpc('ensure_tenant')
  if (!error) {
    const rows = Array.isArray(data) ? data : data ? [data] : []
    const parsed = EnsureTenantRowSchema.safeParse(rows[0])
    if (parsed.success) {
      return { tenantId: parsed.data.tenant_id, role: parsed.data.member_role }
    }
    throw new CloudHttpError(
      503,
      'tenant_bootstrap_failed',
      'No se pudo inicializar el espacio del usuario.',
    )
  }

  // Only fall back to admin bootstrap when the ensure_tenant RPC migration has not been applied yet.
  const errorCode = typeof error.code === 'string' ? error.code : ''
  if (!MISSING_RPC_CODES.has(errorCode)) {
    throw new CloudHttpError(
      503,
      'tenant_bootstrap_failed',
      'No se pudo inicializar el espacio del usuario. Reintentá en unos segundos.',
    )
  }

  const { data: membership } = await admin
    .from('tenant_members')
    .select('tenant_id, role')
    .eq('user_id', user.id)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (membership) {
    return {
      tenantId: membership.tenant_id,
      role: CloudTenantRoleSchema.parse(membership.role),
    }
  }

  const display = user.displayName || user.email?.split('@')[0] || 'Mi cuenta'
  const { error: profileError } = await admin.from('profiles').upsert(
    {
      id: user.id,
      email: user.email ?? null,
      display_name: display,
    },
    { onConflict: 'id' },
  )
  if (profileError) {
    throw new CloudHttpError(500, 'tenant_bootstrap_failed', 'No se pudo crear el perfil.')
  }

  const { data: tenant, error: tenantError } = await admin
    .from('tenants')
    .insert({ name: `Consignación de ${display}` })
    .select('id')
    .single()
  if (tenantError || !tenant) {
    throw new CloudHttpError(500, 'tenant_bootstrap_failed', 'No se pudo crear el tenant.')
  }

  const { error: memberError } = await admin.from('tenant_members').insert({
    tenant_id: tenant.id,
    user_id: user.id,
    role: 'owner',
  })
  if (memberError) {
    throw new CloudHttpError(500, 'tenant_bootstrap_failed', 'No se pudo crear la membresía.')
  }

  await admin.from('rooms').insert({
    tenant_id: tenant.id,
    name: 'Mi cuarto',
    created_by: user.id,
  })

  return { tenantId: tenant.id, role: 'owner' }
}

function metadataName(metadata: Record<string, unknown> | undefined): string | undefined {
  if (!metadata) return undefined
  for (const key of ['full_name', 'name', 'display_name']) {
    const value = metadata[key]
    if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 120)
  }
  return undefined
}
