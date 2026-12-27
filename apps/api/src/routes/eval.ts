import crypto from 'node:crypto';
import { Router } from 'express';
import {
  EvalTokenSchema,
  getCityDefaultLocation,
  normalizeAllergens,
  normalizeCity,
} from '@twiggy/shared';
import { createSession } from '../auth/tokens.js';
import { prisma } from '../db.js';
import { sanitizeUserProfile } from '../services/commerce.js';

export const evalRouter = Router();

/**
 * Required evaluation contract:
 * POST /api/eval/token
 * Creates a FRESH user with the requested diet, allergens, city, and budget,
 * returning { token } usable directly as Bearer token on /mcp and REST API.
 */
evalRouter.post('/token', async (req, res, next) => {
  try {
    const parsed = EvalTokenSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid eval token payload. Expected { diet, allergens?, city, budget? }',
          details: parsed.error.flatten(),
        },
      });
      return;
    }

    const cityInfo = getCityDefaultLocation(parsed.data.city);
    const cityName = normalizeCity(parsed.data.city) ?? cityInfo.city;
    const uniqueSuffix = crypto.randomBytes(6).toString('hex');

    const user = await prisma.user.create({
      data: {
        email: `eval-${uniqueSuffix}@twiggy.local`,
        passwordHash: null,
        name: parsed.data.name ?? `Eval User ${uniqueSuffix.slice(0, 6)}`,
        city: cityName,
        address: cityInfo.label,
        lat: cityInfo.lat,
        lng: cityInfo.lng,
        diet: parsed.data.diet,
        allergensJson: JSON.stringify(normalizeAllergens(parsed.data.allergens)),
        defaultBudget: parsed.data.budget ?? null,
        isEvalUser: true,
      },
    });

    const { token } = await createSession(user.id);
    res.status(201).json({
      token,
      user: sanitizeUserProfile(user),
    });
  } catch (err) {
    next(err);
  }
});
