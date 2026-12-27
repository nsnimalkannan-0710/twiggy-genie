import crypto from 'node:crypto';
import type { PrismaClient, User } from '@prisma/client';
import { prisma as defaultPrisma } from '../db.js';

export function generateOpaqueToken(prefix = 'tg_'): string {
  return `${prefix}${crypto.randomBytes(32).toString('base64url')}`;
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export async function createSession(
  userId: string,
  db: PrismaClient = defaultPrisma,
): Promise<{ token: string; sessionId: string }> {
  const token = generateOpaqueToken('tg_');
  const tokenHash = hashToken(token);
  const session = await db.session.create({
    data: {
      userId,
      tokenHash,
    },
  });
  return { token, sessionId: session.id };
}

export async function resolveUserByToken(
  rawToken: string,
  db: PrismaClient = defaultPrisma,
): Promise<User | null> {
  if (!rawToken || rawToken.length < 10) return null;
  const tokenHash = hashToken(rawToken);
  const session = await db.session.findUnique({
    where: { tokenHash },
    include: { user: true },
  });
  if (!session) return null;
  if (session.revokedAt) return null;
  if (session.expiresAt && session.expiresAt.getTime() <= Date.now()) return null;
  return session.user;
}

export async function revokeToken(
  rawToken: string,
  db: PrismaClient = defaultPrisma,
): Promise<void> {
  const tokenHash = hashToken(rawToken);
  await db.session.updateMany({
    where: { tokenHash, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return match ? match[1].trim() : null;
}
