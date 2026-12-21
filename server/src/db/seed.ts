import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { getDb } from './schema.js';

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export function seedDatabase(db: DatabaseSync, datasetDir?: string): { restaurants: number; dishes: number } {
  const dir = datasetDir || path.resolve(process.cwd(), 'twiggy_genie_v1');
  const existingCount = (db.prepare('SELECT COUNT(*) as c FROM restaurants').get() as { c: number }).c;
  if (existingCount >= 120) {
    const dishCount = (db.prepare('SELECT COUNT(*) as c FROM dishes').get() as { c: number }).c;
    return { restaurants: existingCount, dishes: dishCount };
  }

  const restaurants: RawRestaurant[] = JSON.parse(
    fs.readFileSync(path.join(dir, 'restaurants.json'), 'utf8')
  );
  const dishes: RawDish[] = JSON.parse(
    fs.readFileSync(path.join(dir, 'dishes.json'), 'utf8')
  );

  const insertRestaurant = db.prepare(`
    INSERT OR REPLACE INTO restaurants (id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertDish = db.prepare(`
    INSERT OR REPLACE INTO dishes (id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN');
  try {
    for (const r of restaurants) {
      insertRestaurant.run(
        r.id,
        r.name,
        r.city,
        r.cuisine,
        r.description,
        r.lat,
        r.lng,
        r.rating,
        r.open_hours,
        r.is_open ? 1 : 0,
        r.price_band
      );
    }
    for (const d of dishes) {
      insertDish.run(
        d.id,
        d.restaurant_id,
        d.name,
        d.veg_type,
        d.jain_friendly ? 1 : 0,
        d.spice_level,
        JSON.stringify(d.allergens ?? []),
        d.price,
        d.prep_minutes,
        d.rating
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return { restaurants: restaurants.length, dishes: dishes.length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = getDb();
  const res = seedDatabase(db);
  console.log(`Seeded ${res.restaurants} restaurants and ${res.dishes} dishes.`);
}
