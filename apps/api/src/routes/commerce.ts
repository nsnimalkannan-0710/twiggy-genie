import { Router } from 'express';
import {
  AddToCartInputSchema,
  CancelOrderInputSchema,
  GetMenuInputSchema,
  PlaceOrderInputSchema,
  PreviewOrderInputSchema,
  SearchRestaurantsInputSchema,
  UpdateCartItemInputSchema,
} from '@twiggy/shared';
import { requireAuth, type AuthenticatedRequest } from '../auth/middleware.js';
import { asPolicyError } from '../errors.js';
import {
  addToCart,
  cancelOrder,
  clearCart,
  getMenu,
  listOrders,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  updateCartItem,
  viewCart,
} from '../services/commerce.js';

export const commerceRouter = Router();

commerceRouter.use(requireAuth);

commerceRouter.get('/restaurants', async (req: AuthenticatedRequest, res, next) => {
  try {
    const q = req.query;
    const parsed = SearchRestaurantsInputSchema.safeParse({
      query: typeof q.query === 'string' ? q.query : undefined,
      city: typeof q.city === 'string' ? q.city : undefined,
      cuisine: typeof q.cuisine === 'string' ? q.cuisine : undefined,
      vegOnly: q.vegOnly === 'true' ? true : undefined,
      jainOnly: q.jainOnly === 'true' ? true : undefined,
      maxPrice: q.maxPrice ? Number(q.maxPrice) : undefined,
      minRating: q.minRating ? Number(q.minRating) : undefined,
      maxEtaMinutes: q.maxEtaMinutes ? Number(q.maxEtaMinutes) : undefined,
      minSpiceLevel: q.minSpiceLevel !== undefined ? Number(q.minSpiceLevel) : undefined,
      maxSpiceLevel: q.maxSpiceLevel !== undefined ? Number(q.maxSpiceLevel) : undefined,
      excludeAllergens:
        typeof q.excludeAllergens === 'string' && q.excludeAllergens.length > 0
          ? q.excludeAllergens.split(',').map((s) => s.trim())
          : undefined,
      includeClosed: q.includeClosed === 'true' ? true : undefined,
      limit: q.limit ? Number(q.limit) : undefined,
    });
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', details: parsed.error.flatten() } });
      return;
    }
    res.json(await searchRestaurants(req.user!, parsed.data));
  } catch (err) {
    const pe = asPolicyError(err);
    if (pe) {
      res.status(pe.statusCode).json({ error: pe.toJSON() });
      return;
    }
    next(err);
  }
});

commerceRouter.get('/restaurants/:restaurantId/menu', async (req: AuthenticatedRequest, res, next) => {
  try {
    const q = req.query;
    const parsed = GetMenuInputSchema.safeParse({
      restaurantId: req.params.restaurantId,
      query: typeof q.query === 'string' ? q.query : undefined,
      vegOnly: q.vegOnly === 'true' ? true : undefined,
      jainOnly: q.jainOnly === 'true' ? true : undefined,
      maxPrice: q.maxPrice ? Number(q.maxPrice) : undefined,
      minSpiceLevel: q.minSpiceLevel !== undefined ? Number(q.minSpiceLevel) : undefined,
      maxSpiceLevel: q.maxSpiceLevel !== undefined ? Number(q.maxSpiceLevel) : undefined,
      excludeAllergens:
        typeof q.excludeAllergens === 'string' && q.excludeAllergens.length > 0
          ? q.excludeAllergens.split(',').map((s) => s.trim())
          : undefined,
      respectProfile: q.respectProfile === 'true' ? true : undefined,
    });
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', details: parsed.error.flatten() } });
      return;
    }
    res.json(await getMenu(req.user!, parsed.data));
  } catch (err) {
    const pe = asPolicyError(err);
    if (pe) {
      res.status(pe.statusCode).json({ error: pe.toJSON() });
      return;
    }
    next(err);
  }
});

commerceRouter.get('/cart', async (req: AuthenticatedRequest, res, next) => {
  try {
    res.json(await viewCart(req.user!));
  } catch (err) {
    next(err);
  }
});

commerceRouter.post('/cart/items', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = AddToCartInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', details: parsed.error.flatten() } });
      return;
    }
    res.status(201).json(await addToCart(req.user!, parsed.data));
  } catch (err) {
    const pe = asPolicyError(err);
    if (pe) {
      res.status(pe.statusCode).json({ error: pe.toJSON() });
      return;
    }
    next(err);
  }
});

commerceRouter.patch('/cart/items/:dishId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = UpdateCartItemInputSchema.safeParse({
      ...req.body,
      dishId: req.params.dishId,
    });
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', details: parsed.error.flatten() } });
      return;
    }
    res.json(await updateCartItem(req.user!, parsed.data));
  } catch (err) {
    const pe = asPolicyError(err);
    if (pe) {
      res.status(pe.statusCode).json({ error: pe.toJSON() });
      return;
    }
    next(err);
  }
});

commerceRouter.delete('/cart', async (req: AuthenticatedRequest, res, next) => {
  try {
    res.json(await clearCart(req.user!));
  } catch (err) {
    next(err);
  }
});

commerceRouter.post('/orders/preview', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = PreviewOrderInputSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', details: parsed.error.flatten() } });
      return;
    }
    res.json(await previewOrder(req.user!, parsed.data));
  } catch (err) {
    const pe = asPolicyError(err);
    if (pe) {
      res.status(pe.statusCode).json({ error: pe.toJSON() });
      return;
    }
    next(err);
  }
});

commerceRouter.post('/orders', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = PlaceOrderInputSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', details: parsed.error.flatten() } });
      return;
    }
    res.status(201).json(await placeOrder(req.user!, parsed.data));
  } catch (err) {
    const pe = asPolicyError(err);
    if (pe) {
      res.status(pe.statusCode).json({ error: pe.toJSON() });
      return;
    }
    next(err);
  }
});

commerceRouter.get('/orders', async (req: AuthenticatedRequest, res, next) => {
  try {
    res.json({ orders: await listOrders(req.user!) });
  } catch (err) {
    next(err);
  }
});

commerceRouter.get('/orders/:orderId', async (req: AuthenticatedRequest, res, next) => {
  try {
    res.json(await trackOrder(req.user!, { orderId: String(req.params.orderId) }));
  } catch (err) {
    const pe = asPolicyError(err);
    if (pe) {
      res.status(pe.statusCode).json({ error: pe.toJSON() });
      return;
    }
    next(err);
  }
});

commerceRouter.post('/orders/:orderId/cancel', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = CancelOrderInputSchema.safeParse({
      orderId: String(req.params.orderId),
      reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
    });
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', details: parsed.error.flatten() } });
      return;
    }
    res.json(await cancelOrder(req.user!, parsed.data));
  } catch (err) {
    const pe = asPolicyError(err);
    if (pe) {
      res.status(pe.statusCode).json({ error: pe.toJSON() });
      return;
    }
    next(err);
  }
});
