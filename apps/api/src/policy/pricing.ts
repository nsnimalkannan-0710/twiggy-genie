import { FEE_CONFIG, HIGH_VALUE_THRESHOLD_INR } from '@twiggy/shared';

export interface PriceBreakdown {
  subtotal: number;
  packagingFee: number;
  deliveryFee: number;
  gst: number;
  total: number;
  requiresHighValueConfirmation: boolean;
}

export function calculateDeliveryFee(distanceKm: number): number {
  const safeDist = Number.isFinite(distanceKm) && distanceKm > 0 ? distanceKm : 0;
  if (safeDist <= FEE_CONFIG.baseDeliveryKm) {
    return FEE_CONFIG.baseDeliveryFeeInr;
  }
  const extraKm = Math.ceil(safeDist - FEE_CONFIG.baseDeliveryKm);
  return Math.min(
    FEE_CONFIG.maxDeliveryFeeInr,
    FEE_CONFIG.baseDeliveryFeeInr + extraKm * FEE_CONFIG.perExtraKmInr,
  );
}

export function calculateOrderTotals(
  items: ReadonlyArray<{ unitPrice: number; quantity: number }>,
  distanceKm: number,
): PriceBreakdown {
  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  if (subtotal <= 0) {
    return {
      subtotal: 0,
      packagingFee: 0,
      deliveryFee: 0,
      gst: 0,
      total: 0,
      requiresHighValueConfirmation: false,
    };
  }
  const packagingFee = FEE_CONFIG.packagingFeeInr;
  const deliveryFee = calculateDeliveryFee(distanceKm);
  const gst = Math.round((subtotal + packagingFee + deliveryFee) * FEE_CONFIG.gstRate);
  const total = subtotal + packagingFee + deliveryFee + gst;
  return {
    subtotal,
    packagingFee,
    deliveryFee,
    gst,
    total,
    requiresHighValueConfirmation: total > HIGH_VALUE_THRESHOLD_INR,
  };
}
