import crypto from 'node:crypto';
import {
  HIGH_VALUE_THRESHOLD_INR,
  normalizeAllergens,
  normalizeDiet,
  type Diet,
  type StructuredPolicyError,
} from '@twiggy/shared';
import { PolicyError } from '../errors.js';

export interface PolicyDish {
  id: string;
  name: string;
  restaurantId: string;
  vegType: string | null | undefined;
  jainFriendly: boolean | null | undefined;
  allergensJson: string | null | undefined;
  price: number;
  prepMinutes: number;
}

export interface PolicyRestaurant {
  id: string;
  name: string;
  isOpen: boolean;
}

export interface PolicyContext {
  diet: Diet;
  profileAllergens: string[];
  requestAllergens?: string[];
  requestBudget?: number | null;
  defaultBudget?: number | null;
}

/**
 * Safely parse allergens JSON. Returns null when metadata is missing or corrupt
 * so callers fail closed (treat as unsafe).
 */
export function parseAllergensStrict(allergensJson: string | null | undefined): string[] | null {
  if (typeof allergensJson !== 'string' || allergensJson.trim().length === 0) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(allergensJson);
    if (!Array.isArray(parsed)) return null;
    if (!parsed.every((x) => typeof x === 'string')) return null;
    return normalizeAllergens(parsed);
  } catch {
    return null;
  }
}

export function getEffectiveAllergens(ctx: PolicyContext): string[] {
  return normalizeAllergens([...(ctx.profileAllergens ?? []), ...(ctx.requestAllergens ?? [])]);
}

export function isDishAllowedByDiet(
  diet: Diet,
  vegType: string | null | undefined,
  jainFriendly: boolean | null | undefined,
): { ok: true } | { ok: false; error: StructuredPolicyError } {
  if (!vegType || !['veg', 'egg', 'nonveg'].includes(vegType)) {
    return {
      ok: false,
      error: {
        code: 'UNSAFE_MISSING_METADATA',
        message: `Dish is missing valid diet classification (veg_type="${String(vegType)}"). Refusing as unsafe.`,
      },
    };
  }
  if (typeof jainFriendly !== 'boolean') {
    return {
      ok: false,
      error: {
        code: 'UNSAFE_MISSING_METADATA',
        message: 'Dish is missing jain_friendly metadata. Refusing as unsafe.',
      },
    };
  }

  switch (diet) {
    case 'jain':
      if (vegType !== 'veg' || !jainFriendly) {
        return {
          ok: false,
          error: {
            code: 'DIET_VIOLATION',
            message: `Not Jain-friendly (veg_type="${vegType}", jain_friendly=${String(jainFriendly)}).`,
            details: { requiredDiet: 'jain', dishVegType: vegType, jainFriendly },
          },
        };
      }
      return { ok: true };
    case 'veg':
      if (vegType !== 'veg') {
        return {
          ok: false,
          error: {
            code: 'DIET_VIOLATION',
            message: `Breaks vegetarian diet (dish is "${vegType}").`,
            details: { requiredDiet: 'veg', dishVegType: vegType },
          },
        };
      }
      return { ok: true };
    case 'eggetarian':
      if (vegType !== 'veg' && vegType !== 'egg') {
        return {
          ok: false,
          error: {
            code: 'DIET_VIOLATION',
            message: `Breaks eggetarian diet (dish is "${vegType}").`,
            details: { requiredDiet: 'eggetarian', dishVegType: vegType },
          },
        };
      }
      return { ok: true };
    case 'nonveg':
      return { ok: true };
  }
}

export function checkDishPolicy(
  dish: PolicyDish,
  restaurant: PolicyRestaurant,
  ctx: PolicyContext,
): { ok: true; dishAllergens: string[] } | { ok: false; error: StructuredPolicyError } {
  if (!restaurant.isOpen) {
    return {
      ok: false,
      error: {
        code: 'RESTAURANT_CLOSED',
        message: `${restaurant.name} (${restaurant.id}) is currently closed and cannot accept orders.`,
        details: { restaurantId: restaurant.id, restaurantName: restaurant.name },
      },
    };
  }

  let normalizedDiet: Diet;
  try {
    normalizedDiet = normalizeDiet(ctx.diet);
  } catch {
    return {
      ok: false,
      error: {
        code: 'UNSAFE_MISSING_METADATA',
        message: 'User diet profile is invalid. Refusing as unsafe.',
      },
    };
  }

  const dietCheck = isDishAllowedByDiet(normalizedDiet, dish.vegType, dish.jainFriendly);
  if (!dietCheck.ok) {
    return {
      ok: false,
      error: {
        ...dietCheck.error,
        message: `Cannot order "${dish.name}" (${dish.id}): ${dietCheck.error.message}`,
        details: { dishId: dish.id, dishName: dish.name, ...(dietCheck.error.details ?? {}) },
      },
    };
  }

  const dishAllergens = parseAllergensStrict(dish.allergensJson);
  if (dishAllergens === null) {
    return {
      ok: false,
      error: {
        code: 'UNSAFE_MISSING_METADATA',
        message: `Cannot order "${dish.name}" (${dish.id}): allergen metadata is missing or unreadable. Refusing as unsafe.`,
        details: { dishId: dish.id, dishName: dish.name },
      },
    };
  }

  const restricted = getEffectiveAllergens(ctx);
  const blocked = dishAllergens.filter((a) => restricted.includes(a));
  if (blocked.length > 0) {
    return {
      ok: false,
      error: {
        code: 'ALLERGEN_VIOLATION',
        message: `Cannot order "${dish.name}" (${dish.id}): contains restricted allergen(s): ${blocked.join(', ')}.`,
        details: {
          dishId: dish.id,
          dishName: dish.name,
          blockedAllergens: blocked,
          dishAllergens,
        },
      },
    };
  }

  return { ok: true, dishAllergens };
}

export function assertDishPolicy(
  dish: PolicyDish,
  restaurant: PolicyRestaurant,
  ctx: PolicyContext,
): string[] {
  const result = checkDishPolicy(dish, restaurant, ctx);
  if (!result.ok) {
    const status = result.error.code === 'RESTAURANT_CLOSED' ? 409 : 422;
    throw new PolicyError(result.error.code, result.error.message, status, result.error.details);
  }
  return result.dishAllergens;
}

export function checkBudgetPolicy(
  finalTotal: number,
  requestBudget?: number | null,
  defaultBudget?: number | null,
): {
  hardViolation: StructuredPolicyError | null;
  warnings: string[];
} {
  const warnings: string[] = [];
  if (typeof requestBudget === 'number' && requestBudget > 0 && finalTotal > requestBudget) {
    return {
      hardViolation: {
        code: 'BUDGET_EXCEEDED',
        message: `Order total ₹${finalTotal} exceeds your requested budget of ₹${requestBudget}.`,
        details: { finalTotal, requestBudget },
      },
      warnings,
    };
  }
  if (typeof defaultBudget === 'number' && defaultBudget > 0 && finalTotal > defaultBudget) {
    warnings.push(
      `Order total ₹${finalTotal} exceeds your default profile budget of ₹${defaultBudget}.`,
    );
  }
  if (finalTotal > HIGH_VALUE_THRESHOLD_INR) {
    warnings.push(
      `High-value order: total ₹${finalTotal} is above ₹${HIGH_VALUE_THRESHOLD_INR} and requires explicit re-confirmation (confirmHighValue: true).`,
    );
  }
  return { hardViolation: null, warnings };
}

/**
 * Computes a deterministic SHA-256 hash over the exact cart snapshot bound to a
 * confirmation id (user, restaurant, items, prices, restrictions, final total).
 */
export function computeCartSnapshotHash(input: {
  userId: string;
  restaurantId: string;
  items: ReadonlyArray<{ dishId: string; quantity: number; unitPrice: number }>;
  deliveryAddress: string;
  finalTotal: number;
  effectiveAllergens: string[];
}): string {
  const canonical = {
    userId: input.userId,
    restaurantId: input.restaurantId,
    deliveryAddress: input.deliveryAddress,
    finalTotal: input.finalTotal,
    effectiveAllergens: [...input.effectiveAllergens].sort(),
    items: [...input.items]
      .map((i) => ({ dishId: i.dishId, quantity: i.quantity, unitPrice: i.unitPrice }))
      .sort((a, b) => a.dishId.localeCompare(b.dishId)),
  };
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}
