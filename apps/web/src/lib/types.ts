export type Diet = 'jain' | 'veg' | 'eggetarian' | 'nonveg';

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  diet: Diet;
  allergens: string[];
  defaultBudget: number | null;
  isEvalUser: boolean;
}

export interface ToolTrace {
  id: string;
  name: string;
  args: Record<string, unknown>;
  isError: boolean;
  result: unknown;
}

export interface PreviewData {
  confirmationId: string;
  expiresAt: string;
  requiresHighValueConfirmation: boolean;
  restaurant: { id: string; name: string; city: string; cuisine: string; isOpen: boolean };
  items: Array<{
    dishId: string;
    name: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  pricing: {
    subtotal: number;
    packagingFee: number;
    deliveryFee: number;
    gst: number;
    total: number;
    requiresHighValueConfirmation: boolean;
  };
  etaMinutes: number;
  deliveryAddress: string;
  warnings: string[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  toolTraces?: ToolTrace[];
  preview?: PreviewData | null;
}

export interface CartData {
  isEmpty: boolean;
  version: number;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    isOpen: boolean;
    rating: number;
  } | null;
  items: Array<{
    dishId: string;
    name: string;
    vegType: string;
    jainFriendly: boolean;
    spiceLevel: number;
    allergens: string[];
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  extraAllergens: string[];
  maxBudget: number | null;
  pricing: {
    subtotal: number;
    packagingFee: number;
    deliveryFee: number;
    gst: number;
    total: number;
    requiresHighValueConfirmation: boolean;
  };
  etaMinutes: number;
  deliveryAddress: string;
  warnings: string[];
}

export interface OrderData {
  orderId: string;
  status: 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';
  restaurant: { id: string; name: string; city: string };
  items: Array<{ dishId: string; name: string; quantity: number; unitPrice: number; lineTotal: number }>;
  pricing: { subtotal: number; packagingFee: number; deliveryFee: number; gst: number; total: number };
  etaMinutes: number;
  cancellable: boolean;
  cancelReason: string | null;
  createdAt: string;
  timeline: Array<{ status: string; note: string | null; timestamp: string }>;
}
