import { Router } from 'express';
import {
  getCityDefaultLocation,
  LoginSchema,
  normalizeAllergens,
  normalizeCity,
  SignupSchema,
  UpdateProfileSchema,
} from '@twiggy/shared';
import { requireAuth, type AuthenticatedRequest } from '../auth/middleware.js';
import { hashPassword, verifyPassword } from '../auth/passwords.js';
import { createSession, revokeToken } from '../auth/tokens.js';
import { prisma } from '../db.js';
import { sanitizeUserProfile } from '../services/commerce.js';

export const authRouter = Router();

authRouter.post('/signup', async (req, res, next) => {
  try {
    const parsed = SignupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Invalid signup payload', details: parsed.error.flatten() },
      });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      res.status(409).json({
        error: { code: 'EMAIL_EXISTS', message: 'An account with this email already exists.' },
      });
      return;
    }

    const cityInfo = getCityDefaultLocation(parsed.data.city);
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: hashPassword(parsed.data.password),
        name: parsed.data.name,
        city: normalizeCity(parsed.data.city) ?? cityInfo.city,
        address: parsed.data.address?.trim() || cityInfo.label,
        lat: parsed.data.lat ?? cityInfo.lat,
        lng: parsed.data.lng ?? cityInfo.lng,
        diet: parsed.data.diet,
        allergensJson: JSON.stringify(normalizeAllergens(parsed.data.allergens)),
        defaultBudget: parsed.data.defaultBudget ?? null,
        isEvalUser: false,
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

authRouter.post('/login', async (req, res, next) => {
  try {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Invalid login payload', details: parsed.error.flatten() },
      });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
      res.status(401).json({
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' },
      });
      return;
    }

    const { token } = await createSession(user.id);
    res.json({
      token,
      user: sanitizeUserProfile(user),
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.bearerToken) {
      await revokeToken(req.bearerToken);
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ user: sanitizeUserProfile(req.user!) });
});

authRouter.patch('/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = UpdateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Invalid profile update', details: parsed.error.flatten() },
      });
      return;
    }

    const current = req.user!;
    const nextCity = parsed.data.city ? normalizeCity(parsed.data.city) ?? parsed.data.city : current.city;
    const cityCoords = parsed.data.city ? getCityDefaultLocation(nextCity) : null;

    const updated = await prisma.user.update({
      where: { id: current.id },
      data: {
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.city !== undefined ? { city: nextCity } : {}),
        ...(parsed.data.address !== undefined ? { address: parsed.data.address } : {}),
        ...(parsed.data.lat !== undefined
          ? { lat: parsed.data.lat }
          : cityCoords
            ? { lat: cityCoords.lat }
            : {}),
        ...(parsed.data.lng !== undefined
          ? { lng: parsed.data.lng }
          : cityCoords
            ? { lng: cityCoords.lng }
            : {}),
        ...(parsed.data.diet !== undefined ? { diet: parsed.data.diet } : {}),
        ...(parsed.data.allergens !== undefined
          ? { allergensJson: JSON.stringify(normalizeAllergens(parsed.data.allergens)) }
          : {}),
        ...(parsed.data.defaultBudget !== undefined
          ? { defaultBudget: parsed.data.defaultBudget }
          : {}),
      },
    });

    res.json({ user: sanitizeUserProfile(updated) });
  } catch (err) {
    next(err);
  }
});
