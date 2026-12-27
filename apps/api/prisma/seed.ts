import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { normalizeAllergens } from '@twiggy/shared';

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
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '../../../data/twiggy_genie_v1');

const prisma = new PrismaClient();

export async function seedDatabase(client: PrismaClient = prisma): Promise<{ restaurants: number; dishes: number }> {
  const restaurantsRaw: RawRestaurant[] = JSON.parse(
    fs.readFileSync(path.join(dataDir, 'restaurants.json'), 'utf-8'),
  );
  const dishesRaw: RawDish[] = JSON.parse(
    fs.readFileSync(path.join(dataDir, 'dishes.json'), 'utf-8'),
  );

  for (const r of restaurantsRaw) {
    await client.restaurant.upsert({
      where: { id: r.id },
      update: {
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: r.description,
        lat: r.lat,
        lng: r.lng,
        rating: r.rating,
        openHours: r.open_hours,
        isOpen: r.is_open,
        priceBand: r.price_band,
      },
      create: {
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: r.description,
        lat: r.lat,
        lng: r.lng,
        rating: r.rating,
        openHours: r.open_hours,
        isOpen: r.is_open,
        priceBand: r.price_band,
      },
    });
  }

  // Batch upserts in chunks for fast SQLite seeding
  const chunkSize = 200;
  for (let i = 0; i < dishesRaw.length; i += chunkSize) {
    const chunk = dishesRaw.slice(i, i + chunkSize);
    await client.$transaction(
      chunk.map((d) =>
        client.dish.upsert({
          where: { id: d.id },
          update: {
            restaurantId: d.restaurant_id,
            name: d.name,
            vegType: d.veg_type,
            jainFriendly: d.jain_friendly,
            spiceLevel: d.spice_level,
            allergensJson: JSON.stringify(normalizeAllergens(d.allergens ?? [])),
            price: d.price,
            prepMinutes: d.prep_minutes,
            rating: d.rating,
          },
          create: {
            id: d.id,
            restaurantId: d.restaurant_id,
            name: d.name,
            vegType: d.veg_type,
            jainFriendly: d.jain_friendly,
            spiceLevel: d.spice_level,
            allergensJson: JSON.stringify(normalizeAllergens(d.allergens ?? [])),
            price: d.price,
            prepMinutes: d.prep_minutes,
            rating: d.rating,
          },
        }),
      ),
    );
  }

  return { restaurants: restaurantsRaw.length, dishes: dishesRaw.length };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  seedDatabase()
    .then((counts) => {
      console.log(`Seeded ${counts.restaurants} restaurants and ${counts.dishes} dishes.`);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
