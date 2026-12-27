import { z } from 'zod';
import { DIETS, normalizeDiet } from './constants.js';

export const DietSchema = z
  .string()
  .transform((val, ctx) => {
    try {
      return normalizeDiet(val);
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Invalid diet "${val}". Must be one of: ${DIETS.join(', ')}`,
      });
      return z.NEVER;
    }
  });

export const SignupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  name: z.string().min(1).max(100),
  city: z.string().min(1).max(60).default('Bengaluru'),
  address: z.string().max(250).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  diet: DietSchema.default('veg'),
  allergens: z.array(z.string()).default([]),
  defaultBudget: z.number().int().positive().max(100000).optional(),
});

export const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const UpdateProfileSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  city: z.string().min(1).max(60).optional(),
  address: z.string().min(1).max(250).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  diet: DietSchema.optional(),
  allergens: z.array(z.string()).optional(),
  defaultBudget: z.number().int().positive().max(100000).nullable().optional(),
});

export const EvalTokenSchema = z.object({
  diet: DietSchema,
  allergens: z.array(z.string()).default([]),
  city: z.string().min(1).max(60),
  budget: z.number().int().positive().max(100000).optional(),
  name: z.string().min(1).max(100).optional(),
});

export const SearchRestaurantsInputSchema = z.object({
  query: z.string().max(120).optional(),
  city: z.string().max(60).optional(),
  cuisine: z.string().max(60).optional(),
  vegOnly: z.boolean().optional(),
  jainOnly: z.boolean().optional(),
  maxPrice: z.number().int().positive().max(10000).optional(),
  minRating: z.number().min(0).max(5).optional(),
  maxEtaMinutes: z.number().int().positive().max(180).optional(),
  minSpiceLevel: z.number().int().min(0).max(5).optional(),
  maxSpiceLevel: z.number().int().min(0).max(5).optional(),
  excludeAllergens: z.array(z.string()).optional(),
  includeClosed: z.boolean().optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

export const GetMenuInputSchema = z.object({
  restaurantId: z.string().min(1),
  query: z.string().max(120).optional(),
  vegOnly: z.boolean().optional(),
  jainOnly: z.boolean().optional(),
  maxPrice: z.number().int().positive().max(10000).optional(),
  minSpiceLevel: z.number().int().min(0).max(5).optional(),
  maxSpiceLevel: z.number().int().min(0).max(5).optional(),
  excludeAllergens: z.array(z.string()).optional(),
  respectProfile: z.boolean().optional(),
});

export const AddToCartInputSchema = z.object({
  dishId: z.string().min(1),
  quantity: z.number().int().min(1).max(50).default(1),
  requestAllergens: z.array(z.string()).optional(),
  requestBudget: z.number().int().positive().max(100000).optional(),
  replaceCart: z.boolean().optional(),
  notes: z.string().max(250).optional(),
});

export const UpdateCartItemInputSchema = z.object({
  dishId: z.string().min(1),
  quantity: z.number().int().min(0).max(50),
  requestAllergens: z.array(z.string()).optional(),
  requestBudget: z.number().int().positive().max(100000).nullable().optional(),
});

export const PreviewOrderInputSchema = z.object({
  requestAllergens: z.array(z.string()).optional(),
  requestBudget: z.number().int().positive().max(100000).optional(),
});

export const PlaceOrderInputSchema = z.object({
  confirmationId: z.string().min(1),
  confirmHighValue: z.boolean().optional(),
});

export const TrackOrderInputSchema = z.object({
  orderId: z.string().min(1),
});

export const CancelOrderInputSchema = z.object({
  orderId: z.string().min(1),
  reason: z.string().max(250).optional(),
});

export type PolicyViolationCode =
  | 'ALLERGEN_VIOLATION'
  | 'DIET_VIOLATION'
  | 'RESTAURANT_CLOSED'
  | 'UNSAFE_MISSING_METADATA'
  | 'BUDGET_EXCEEDED'
  | 'DIFFERENT_RESTAURANT'
  | 'CART_EMPTY'
  | 'CONFIRMATION_MISSING'
  | 'CONFIRMATION_INVALID'
  | 'CONFIRMATION_EXPIRED'
  | 'CONFIRMATION_USED'
  | 'CONFIRMATION_CART_CHANGED'
  | 'HIGH_VALUE_RECONFIRM_REQUIRED'
  | 'PRICE_CHANGED'
  | 'NOT_FOUND'
  | 'CANNOT_CANCEL';

export interface StructuredPolicyError {
  code: PolicyViolationCode;
  message: string;
  details?: Record<string, unknown>;
}
