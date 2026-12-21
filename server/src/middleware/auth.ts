import type { Request, Response, NextFunction } from 'express';
import { getDb } from '../db/schema.js';
import { getUserByToken } from '../services/authService.js';
import type { UserProfile } from '../types.js';

export interface AuthenticatedRequest extends Request {
  user?: UserProfile;
  token?: string;
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  const queryToken = req.query.token;
  if (typeof queryToken === 'string' && queryToken.trim()) {
    return queryToken.trim();
  }
  return null;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Missing Bearer token' });
    return;
  }
  const db = getDb();
  const user = getUserByToken(db, token);
  if (!user) {
    res.status(401).json({ error: 'Invalid or expired token' });
    return;
  }
  req.user = user;
  req.token = token;
  next();
}
