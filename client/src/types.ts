export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';
export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export interface UserProfile {
  id: string;
  email: string | null;
  name: string;
  city: string;
  address: string;
  diet: Diet;
  allergens: string[];
  budget: number;
}

export interface CartItem {
  dish_id: string;
  name: string;
  restaurant_id: string;
  restaurant_name: string;
  veg_type: string;
  spice_level: number;
  price: number;
  quantity: number;
  line_total: number;
}

export interface CartView {
  restaurant_id: string | null;
  restaurant_name: string | null;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  total: number;
  estimated_eta_minutes: number | null;
}

export interface OrderRecord {
  id: string;
  restaurant_name: string;
  status: OrderStatus;
  items: CartItem[];
  total: number;
  delivery_address: string;
  eta_minutes: number;
  created_at: string;
}

export interface ToolTrace {
  name: string;
  args: Record<string, unknown>;
  result: unknown;
  is_error: boolean;
  duration_ms: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  tool_calls?: ToolTrace[];
  pending_confirmation_id?: string | null;
  requires_high_value_ack?: boolean;
}
