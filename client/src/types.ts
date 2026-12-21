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

export interface RestaurantSummary {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  estimated_eta_minutes: number;
  starting_price: number;
  matching_dishes_count: number;
  sample_dishes: Array<{
    id: string;
    name: string;
    price: number;
    spice_level: number;
    eta_minutes: number;
  }>;
}

export interface MenuDish {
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
  eta_minutes: number;
  safe_for_user: boolean;
  safety_warnings: string[];
}

export interface RestaurantMenuResponse {
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    rating: number;
    open_hours: string;
    is_open: boolean;
    price_band: number;
    catalogue_note?: string;
  };
  dishes: MenuDish[];
}

export interface CartItem {
  dish_id: string;
  name: string;
  restaurant_id: string;
  restaurant_name: string;
  veg_type: string;
  jain_friendly?: boolean;
  spice_level: number;
  allergens?: string[];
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

export interface OrderPreview {
  confirmation_id: string;
  expires_at: string;
  requires_high_value_confirmation: boolean;
  high_value_warning: string | null;
  over_user_budget: boolean;
  budget_warning: string | null;
  delivery_address: string;
  cart: CartView;
}

export interface OrderRecord {
  id: string;
  restaurant_id?: string;
  restaurant_name: string;
  status: OrderStatus;
  items: CartItem[];
  subtotal?: number;
  delivery_fee?: number;
  total: number;
  delivery_address: string;
  eta_minutes: number;
  confirmation_id?: string;
  created_at: string;
  updated_at?: string;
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

export interface SuggestionsResponse {
  period: string;
  weather: { tempC: number; condition: string; tip: string };
  usual: { restaurant_name: string; items_summary: string; total: number } | null;
  prompts: string[];
}
