export const DIETS = ['jain', 'veg', 'eggetarian', 'nonveg'] as const;
export type Diet = (typeof DIETS)[number];

export const VEG_TYPES = ['veg', 'egg', 'nonveg'] as const;
export type VegType = (typeof VEG_TYPES)[number];

export const CANONICAL_ALLERGENS = [
  'dairy',
  'gluten',
  'soy',
  'peanut',
  'tree_nut',
  'egg',
  'shellfish',
] as const;
export type CanonicalAllergen = (typeof CANONICAL_ALLERGENS)[number];

export const ORDER_STATUSES = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ACTIVE_LIFECYCLE_STEPS: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

export const CANCELLABLE_STATUSES: readonly OrderStatus[] = ['PLACED', 'ACCEPTED'];

export const HIGH_VALUE_THRESHOLD_INR = 2000;

export const FEE_CONFIG = {
  packagingFeeInr: 10,
  baseDeliveryFeeInr: 25,
  baseDeliveryKm: 3,
  perExtraKmInr: 8,
  maxDeliveryFeeInr: 60,
  gstRate: 0.05,
} as const;

export interface CityDefaultLocation {
  city: string;
  label: string;
  lat: number;
  lng: number;
}

/**
 * Deterministic centroid-like default coordinates per city, used when a user
 * (for example via POST /api/eval/token) supplies a city without an address.
 */
export const CITY_DEFAULT_LOCATIONS: Record<string, CityDefaultLocation> = {
  bengaluru: { city: 'Bengaluru', label: 'MG Road, Bengaluru (default)', lat: 12.9716, lng: 77.5946 },
  chennai: { city: 'Chennai', label: 'T. Nagar, Chennai (default)', lat: 13.0827, lng: 80.2707 },
  delhi: { city: 'Delhi', label: 'Connaught Place, Delhi (default)', lat: 28.6139, lng: 77.209 },
  hyderabad: { city: 'Hyderabad', label: 'Banjara Hills, Hyderabad (default)', lat: 17.385, lng: 78.4867 },
  mumbai: { city: 'Mumbai', label: 'Bandra, Mumbai (default)', lat: 19.076, lng: 72.8777 },
  pune: { city: 'Pune', label: 'Shivajinagar, Pune (default)', lat: 18.5204, lng: 73.8567 },
};

const ALLERGEN_SYNONYMS: Record<string, string> = {
  peanuts: 'peanut',
  peanut: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  tree_nut: 'tree_nut',
  tree_nuts: 'tree_nut',
  treenut: 'tree_nut',
  treenuts: 'tree_nut',
  nuts: 'tree_nut',
  cashew: 'tree_nut',
  almond: 'tree_nut',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  cheese: 'dairy',
  paneer: 'dairy',
  gluten: 'gluten',
  wheat: 'gluten',
  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  egg: 'egg',
  eggs: 'egg',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
};

export function normalizeAllergen(input: string): string {
  const cleaned = input.trim().toLowerCase().replace(/\s+/g, ' ');
  return ALLERGEN_SYNONYMS[cleaned] ?? cleaned.replace(/\s+/g, '_');
}

export function normalizeAllergens(items: readonly string[]): string[] {
  const set = new Set<string>();
  for (const item of items) {
    if (typeof item === 'string' && item.trim().length > 0) {
      set.add(normalizeAllergen(item));
    }
  }
  return Array.from(set).sort();
}

export function normalizeDiet(input: string): Diet {
  const cleaned = input.trim().toLowerCase().replace(/[\s_-]+/g, '');
  switch (cleaned) {
    case 'jain':
      return 'jain';
    case 'veg':
    case 'vegetarian':
      return 'veg';
    case 'eggetarian':
    case 'egg':
      return 'eggetarian';
    case 'nonveg':
    case 'nonvegetarian':
      return 'nonveg';
    default:
      throw new Error(`Unsupported diet: "${input}". Allowed: ${DIETS.join(', ')}`);
  }
}

export function getCityDefaultLocation(city?: string | null): CityDefaultLocation {
  if (city) {
    const key = city.trim().toLowerCase();
    const found = CITY_DEFAULT_LOCATIONS[key];
    if (found) return found;
  }
  return CITY_DEFAULT_LOCATIONS.bengaluru;
}

export function normalizeCity(city?: string | null): string | undefined {
  if (!city) return undefined;
  const key = city.trim().toLowerCase();
  return CITY_DEFAULT_LOCATIONS[key]?.city ?? city.trim();
}
