import { z } from 'zod';

export const downloadZipSchema = z.object({
  photoIds: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((v) => (Array.isArray(v) ? v : v ? [v] : [])),
});
