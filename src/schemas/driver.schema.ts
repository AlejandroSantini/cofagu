import { z } from 'zod';

export const driverSchema = z.object({
  name: z.string().min(2, 'El nombre debe tener al menos 2 caracteres'),
  dni: z.string().regex(/^\d{7,10}$/, 'DNI inválido (debe tener entre 7 y 10 dígitos sin puntos)'),
  // Opcional y sin formato fijo: llega escrito de muchas formas
  // ("20-23874870-5", "20.29795373.8", "20395796993") y así sale en la orden de carga.
  cuit: z.string().max(20, 'CUIT demasiado largo').optional(),
  phone: z.string().min(6, 'El teléfono debe tener al menos 6 caracteres'),
  carrierId: z.string().optional(),
});

export type DriverFormValues = z.infer<typeof driverSchema>;
