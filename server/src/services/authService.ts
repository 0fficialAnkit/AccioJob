import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { DatabaseSync } from 'node:sqlite';
import { getCityCenter } from '../utils/geo.js';
import type { Diet, UserProfile } from '../types.js';

interface UserRow {
  id: string;
  email: string | null;
  password_hash: string | null;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string;
  budget: number;
  created_at: string;
}

function rowToProfile(row: UserRow): UserProfile {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    city: row.city,
    address: row.address,
    lat: row.lat,
    lng: row.lng,
    diet: row.diet,
    allergens: JSON.parse(row.allergens || '[]'),
    budget: row.budget,
    created_at: row.created_at,
  };
}

export function generateToken(): string {
  return `twg_${crypto.randomBytes(24).toString('hex')}`;
}

export function createUserToken(db: DatabaseSync, userId: string): string {
  const token = generateToken();
  const now = new Date().toISOString();
  db.prepare('INSERT INTO tokens (token, user_id, created_at) VALUES (?, ?, ?)').run(
    token,
    userId,
    now
  );
  return token;
}

export function getUserByToken(db: DatabaseSync, token: string): UserProfile | null {
  const row = db
    .prepare(
      `SELECT u.* FROM tokens t
       JOIN users u ON t.user_id = u.id
       WHERE t.token = ?`
    )
    .get(token) as UserRow | undefined;
  return row ? rowToProfile(row) : null;
}

export function getUserById(db: DatabaseSync, userId: string): UserProfile | null {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
  return row ? rowToProfile(row) : null;
}

export function signupUser(
  db: DatabaseSync,
  input: {
    email: string;
    password: string;
    name?: string;
    city?: string;
    address?: string;
    diet?: Diet;
    allergens?: string[];
    budget?: number;
  }
): { user: UserProfile; token: string } {
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(input.email.toLowerCase());
  if (existing) {
    throw new Error('EMAIL_EXISTS');
  }

  const id = crypto.randomUUID();
  const city = input.city || 'Bengaluru';
  const center = getCityCenter(city);
  const address = input.address || center.defaultAddress;
  const diet: Diet = input.diet || 'veg';
  const allergens = (input.allergens || []).map((a) => a.toLowerCase().trim()).filter(Boolean);
  const budget = input.budget ?? 500;
  const passwordHash = bcrypt.hashSync(input.password, 10);
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO users (id, email, password_hash, name, city, address, lat, lng, diet, allergens, budget, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.email.toLowerCase(),
    passwordHash,
    input.name || input.email.split('@')[0],
    city,
    address,
    center.lat,
    center.lng,
    diet,
    JSON.stringify(allergens),
    budget,
    now
  );

  const token = createUserToken(db, id);
  const user = getUserById(db, id)!;
  return { user, token };
}

export function loginUser(
  db: DatabaseSync,
  email: string,
  password: string
): { user: UserProfile; token: string } {
  const row = db
    .prepare('SELECT * FROM users WHERE email = ?')
    .get(email.toLowerCase()) as UserRow | undefined;
  if (!row || !row.password_hash || !bcrypt.compareSync(password, row.password_hash)) {
    throw new Error('INVALID_CREDENTIALS');
  }
  const token = createUserToken(db, row.id);
  return { user: rowToProfile(row), token };
}

export function createEvalUser(
  db: DatabaseSync,
  profile: {
    diet?: Diet;
    allergens?: string[];
    city?: string;
    budget?: number;
    address?: string;
    name?: string;
  }
): { user: UserProfile; token: string } {
  const id = crypto.randomUUID();
  const city = profile.city || 'Bengaluru';
  const center = getCityCenter(city);
  const address = profile.address || center.defaultAddress;
  const diet: Diet = profile.diet || 'veg';
  const allergens = (profile.allergens || []).map((a) => a.toLowerCase().trim()).filter(Boolean);
  const budget = profile.budget ?? 500;
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO users (id, email, password_hash, name, city, address, lat, lng, diet, allergens, budget, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    null,
    null,
    profile.name || `Eval User (${city})`,
    city,
    address,
    center.lat,
    center.lng,
    diet,
    JSON.stringify(allergens),
    budget,
    now
  );

  const token = createUserToken(db, id);
  const user = getUserById(db, id)!;
  return { user, token };
}

export function updateUserProfile(
  db: DatabaseSync,
  userId: string,
  updates: {
    name?: string;
    city?: string;
    address?: string;
    diet?: Diet;
    allergens?: string[];
    budget?: number;
  }
): UserProfile {
  const current = getUserById(db, userId);
  if (!current) {
    throw new Error('USER_NOT_FOUND');
  }

  const nextCity = updates.city ?? current.city;
  const cityChanged = updates.city && updates.city !== current.city;
  const center = getCityCenter(nextCity);

  const nextAddress = updates.address ?? (cityChanged ? center.defaultAddress : current.address);
  const nextLat = cityChanged ? center.lat : current.lat;
  const nextLng = cityChanged ? center.lng : current.lng;
  const nextName = updates.name ?? current.name;
  const nextDiet = updates.diet ?? current.diet;
  const nextAllergens = updates.allergens
    ? updates.allergens.map((a) => a.toLowerCase().trim()).filter(Boolean)
    : current.allergens;
  const nextBudget = updates.budget ?? current.budget;

  db.prepare(
    `UPDATE users SET name = ?, city = ?, address = ?, lat = ?, lng = ?, diet = ?, allergens = ?, budget = ? WHERE id = ?`
  ).run(
    nextName,
    nextCity,
    nextAddress,
    nextLat,
    nextLng,
    nextDiet,
    JSON.stringify(nextAllergens),
    nextBudget,
    userId
  );

  return getUserById(db, userId)!;
}
