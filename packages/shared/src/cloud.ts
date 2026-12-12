/**
 * Solva cloud — contrato aditivo v1.
 *
 * El modo local/Deska sigue usando `schemas.ts` sin cambios. Estas formas son
 * las que cruzan el borde HTTP entre la Web App y `apps/cloud` (Supabase Auth +
 * Postgres multi-tenant). Todo campo nuevo es opcional: no rompe v1.
 */
import { z } from 'zod'
import {
  BuyerQuestionSchema,
  CountrySiteSchema,
  CurrencySchema,
  IsoDateTimeSchema,
  ItemConditionSchema,
  MlConnectionStatusSchema,
  NegotiationToneSchema,
  RoomItemSchema,
} from './schemas.js'

export const CLOUD_SERVICE_NAME = 'solva-cloud' as const

/** `GET /health` del API cloud. `ml` es el estado del tenant de la sesión. */
export const CloudHealthResponseSchema = z.object({
  ok: z.literal(true),
  service: z.literal(CLOUD_SERVICE_NAME),
  contract: z.string(),
  uptimeSec: z.number().nonnegative(),
  supabase: z.object({
    configured: z.boolean(),
  }),
  ml: MlConnectionStatusSchema,
  auth: z.enum(['anonymous', 'authenticated']).optional(),
  now: IsoDateTimeSchema,
})
export type CloudHealthResponse = z.infer<typeof CloudHealthResponseSchema>

export const CloudTenantRoleSchema = z.enum(['owner', 'admin', 'member'])
export type CloudTenantRole = z.infer<typeof CloudTenantRoleSchema>

export const CloudTenantSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(120),
  siteId: CountrySiteSchema,
  currency: CurrencySchema,
  role: CloudTenantRoleSchema,
})
export type CloudTenant = z.infer<typeof CloudTenantSchema>

/** `GET /api/me`: quién soy, qué tenant estoy usando y cómo está ML. */
export const CloudMeSchema = z.object({
  user: z.object({
    id: z.string().min(1).max(64),
    email: z.string().max(320).optional(),
    displayName: z.string().max(120).optional(),
  }),
  tenant: CloudTenantSchema,
  ml: MlConnectionStatusSchema,
})
export type CloudMe = z.infer<typeof CloudMeSchema>

export const CloudRoomSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(120),
  imageUrl: z.string().max(2048).optional(),
  updatedAt: IsoDateTimeSchema,
})
export type CloudRoom = z.infer<typeof CloudRoomSchema>

export const CloudItemsResponseSchema = z.object({
  items: z.array(RoomItemSchema).max(500),
  rooms: z.array(CloudRoomSchema).max(50),
})
export type CloudItemsResponse = z.infer<typeof CloudItemsResponseSchema>

export const CloudQuestionsResponseSchema = z.object({
  questions: z.array(BuyerQuestionSchema).max(500),
})
export type CloudQuestionsResponse = z.infer<typeof CloudQuestionsResponseSchema>

/** `GET /api/ml/auth?format=json`: la URL de autorización para abrir en el navegador. */
export const CloudAuthUrlSchema = z.object({
  url: z.string().max(4096),
  expiresAt: IsoDateTimeSchema,
})
export type CloudAuthUrl = z.infer<typeof CloudAuthUrlSchema>

/** Ticket efímero para `EventSource` (no puede mandar Authorization). */
export const CloudEventTicketSchema = z.object({
  ticket: z.string().min(16).max(2048),
  expiresAt: IsoDateTimeSchema,
})
export type CloudEventTicket = z.infer<typeof CloudEventTicketSchema>

export const CloudSyncResultSchema = z.object({
  items: z.number().int().nonnegative(),
  questions: z.number().int().nonnegative(),
  syncedAt: IsoDateTimeSchema,
  partial: z.boolean().optional(),
  errors: z.number().int().nonnegative().optional(),
})
export type CloudSyncResult = z.infer<typeof CloudSyncResultSchema>

// ---------------------------------------------------------------------------
// Requests (validados con zod en el borde, nunca con casts)
// ---------------------------------------------------------------------------

export const CloudItemCreateSchema = z.object({
  roomId: z.string().min(1).max(64).optional(),
  name: z.string().trim().min(1).max(160),
  description: z.string().max(4000).optional(),
  brand: z.string().max(80).optional(),
  model: z.string().max(80).optional(),
  condition: ItemConditionSchema.optional(),
  quantity: z.number().int().min(1).max(999).optional(),
  price: z.number().nonnegative().optional(),
  imageUrl: z.string().max(2048).optional(),
  notes: z.string().max(2000).optional(),
})
export type CloudItemCreate = z.infer<typeof CloudItemCreateSchema>

export const CloudItemPatchSchema = CloudItemCreateSchema.partial().omit({ roomId: true })
export type CloudItemPatch = z.infer<typeof CloudItemPatchSchema>

export const CloudEvaluateInputSchema = z.object({
  price: z.number().positive().optional(),
  costBasis: z.number().nonnegative().optional(),
  size: z.enum(['small', 'medium', 'large']).optional(),
  condition: ItemConditionSchema.optional(),
  packagingCost: z.number().nonnegative().optional(),
  categoryId: z.string().trim().min(2).max(64).optional(),
})
export type CloudEvaluateInput = z.infer<typeof CloudEvaluateInputSchema>

export const CloudPublishInputSchema = z.object({
  price: z.number().positive().optional(),
  categoryId: z.string().trim().min(2).max(64).optional(),
  description: z.string().max(4000).optional(),
  pictures: z.array(z.string().max(2048)).max(12).optional(),
  listingTypeId: z.string().trim().min(1).max(40).optional(),
})
export type CloudPublishInput = z.infer<typeof CloudPublishInputSchema>

export const CloudReplyInputSchema = z.object({
  answer: z.string().trim().min(1).max(2000),
})
export type CloudReplyInput = z.infer<typeof CloudReplyInputSchema>

export const CloudPolicyInputSchema = z
  .object({
    itemId: z.string().min(1).max(64).nullable().optional(),
    floorPrice: z.number().nonnegative(),
    targetPrice: z.number().nonnegative(),
    maxAutoDiscountPct: z.number().min(0).max(80).default(15),
    minMarginPct: z.number().min(0).max(90).default(20),
    autoReply: z.boolean().default(false),
    tone: NegotiationToneSchema.default('friendly'),
    blockedTerms: z.array(z.string().max(40)).max(50).default([]),
  })
  .refine((policy) => policy.floorPrice <= policy.targetPrice, {
    message: 'floorPrice no puede ser mayor que targetPrice',
    path: ['floorPrice'],
  })
export type CloudPolicyInput = z.infer<typeof CloudPolicyInputSchema>
