import type { NextFunction, Request, Response } from 'express';
import type { User } from '@prisma/client';
import { extractBearerToken, resolveUserByToken } from './tokens.js';

export interface AuthenticatedRequest extends Request {
  user?: User;
  bearerToken?: string;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Missing Authorization: Bearer <token> header.' },
      });
      return;
    }
    const user = await resolveUserByToken(token);
    if (!user) {
      res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Invalid or revoked bearer token.' },
      });
      return;
    }
    req.user = user;
    req.bearerToken = token;
    next();
  } catch (err) {
    next(err);
  }
}
