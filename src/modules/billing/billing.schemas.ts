import { z } from 'zod';
import { PLAN_IDS } from '../../config/plans.js';

export const createCheckoutSchema = z.object({
  plan: z.enum(PLAN_IDS, {
    message: 'Bitte wähle ein gültiges Paket (Lite, Plus oder Premium).',
  }),
  email: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().email('Bitte eine gültige E-Mail-Adresse eingeben.').optional()
  ),
  acceptLegal: z
    .unknown()
    .transform((v) => v === true || v === 'true' || v === 'on')
    .refine((v) => v === true, {
      message:
        'Bitte bestätige die AGB, den AVV (Art. 28 DSGVO) und den Widerrufsverzicht bei sofortiger Bereitstellung.',
    }),
});

export const stripeCheckoutCompletedSessionSchema = z.object({
  id: z.string().min(1),
  customer: z.union([z.string(), z.object({ id: z.string() }), z.null()]).optional(),
  customer_details: z
    .object({
      email: z.string().trim().email().nullable().optional(),
      name: z.string().trim().nullable().optional(),
    })
    .nullable()
    .optional(),
  customer_email: z.string().trim().email().nullable().optional(),
  metadata: z.record(z.string(), z.string().optional()).nullable().optional(),
  line_items: z
    .object({
      data: z.array(
        z.object({
          price: z.object({ id: z.string() }).nullable().optional(),
        })
      ),
    })
    .nullable()
    .optional(),
});
