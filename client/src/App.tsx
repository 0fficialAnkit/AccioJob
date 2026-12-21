import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  CloudSun,
  Copy,
  Flame,
  History,
  KeyRound,
  MapPin,
  Mic,
  MicOff,
  Minus,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Store,
  Terminal,
  Trash2,
  User,
  Users,
  UtensilsCrossed,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import { RichText } from './components/RichText';
import type {
  CartView,
  ChatMessage,
  Diet,
  OrderPreview,
  OrderRecord,
  RestaurantMenuResponse,
  RestaurantSummary,
  SuggestionsResponse,
  ToolTrace,
  UserProfile,
} from './types';

type NavTab = 'chat' | 'explore' | 'orders' | 'group' | 'mcp';

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];
const CUISINES = ['All', 'South Indian', 'North Indian', 'Biryani', 'Chinese', 'Street Food', 'Seafood', 'Healthy', 'Desserts'];
const ALLERGENS = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'];
const ORDER_STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;

const MCP_TOOLS = [
  { name: 'search_restaurants', desc: 'Filter open restaurants by city, cuisine, price, ETA, spice, rating, veg/jain.' },
  { name: 'get_menu', desc: 'Fetch dishes for a restaurant_id with per-user safety flags & warnings.' },
  { name: 'add_to_cart', desc: 'Add dish_id to cart; enforces diet, allergen, and closed-restaurant guardrails.' },
  { name: 'view_cart', desc: 'Inspect items, subtotal, delivery fee, total, and live ETA.' },
  { name: 'preview_order', desc: 'Snapshot cart and issue a short-lived confirmation_id (flags > ₹2,000).' },
  { name: 'place_order', desc: 'Commit order using a valid, unused confirmation_id from preview_order.' },
  { name: 'track_order', desc: 'Track status of an order_id or list recent user orders.' },
  { name: 'cancel_order', desc: 'Cancel an order while in PLACED or ACCEPTED status.' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('chat');
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('twiggy_token'));
  const [user, setUser] = useState<UserProfile | null>(null);
  const [cart, setCart] = useState<CartView | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [suggestions, setSuggestions] = useState<SuggestionsResponse | null>(null);
  const [sseConnected, setSseConnected] = useState(false);

  // Toast feedback
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'info') => {
    setToast({ type, message });
    window.setTimeout(() => setToast((t) => (t?.message === message ? null : t)), 3500);
  };

  // Chat state
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: "Welcome to **Twiggy Genie**! Tell me what you're craving in **English or Hinglish** — for example, *\"order something spicy under 300 in 30 mins\"*. I enforce your diet, allergen, and ₹2,000 confirmation guardrails in code on every tool call.",
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [activeTool, setActiveTool] = useState<string | null>(null);
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});
  const [listening, setListening] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(false);

  // Explore Restaurants state
  const [restaurants, setRestaurants] = useState<RestaurantSummary[]>([]);
  const [loadingRestaurants, setLoadingRestaurants] = useState(false);
  const [exploreQuery, setExploreQuery] = useState('');
  const [exploreCuisine, setExploreCuisine] = useState('All');
  const [exploreMaxPrice, setExploreMaxPrice] = useState(600);
  const [exploreMaxEta, setExploreMaxEta] = useState(45);
  const [exploreIncludeClosed, setExploreIncludeClosed] = useState(false);
  const [selectedMenu, setSelectedMenu] = useState<RestaurantMenuResponse | null>(null);
  const [loadingMenu, setLoadingMenu] = useState(false);

  // Modals
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [authForm, setAuthForm] = useState({
    email: '',
    password: '',
    name: '',
    city: 'Bengaluru',
    diet: 'veg' as Diet,
  });
  const [authError, setAuthError] = useState<string | null>(null);

  // Order Preview / Confirmation Modal
  const [orderPreview, setOrderPreview] = useState<OrderPreview | null>(null);
  const [highValChecked, setHighValChecked] = useState(false);
  const [placingOrder, setPlacingOrder] = useState(false);

  // Group Orders
  const [groupOrderId, setGroupOrderId] = useState<string | null>(() => {
    const p = new URLSearchParams(window.location.search);
    return p.get('group');
  });
  const [groupData, setGroupData] = useState<{
    group: { id: string; title: string; restaurant_id: string | null };
    items: Array<{ id: string; participant_name: string; dish_id: string; dish_name: string; price: number; quantity: number; restaurant_name: string }>;
  } | null>(null);
  const [groupGuestName, setGroupGuestName] = useState('');
  const [groupDishId, setGroupDishId] = useState('D0001');
  const [groupQty, setGroupQty] = useState(1);
  const [groupRestaurants, setGroupRestaurants] = useState<Array<{ id: string; name: string; city: string; cuisine: string; rating: number }>>([]);
  const [groupSelectedRestId, setGroupSelectedRestId] = useState('R001');
  const [groupDishes, setGroupDishes] = useState<Array<{ id: string; name: string; veg_type: string; jain_friendly: boolean; spice_level: number; price: number }>>([]);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyText = (key: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    showToast('Copied to clipboard', 'success');
    window.setTimeout(() => setCopiedKey(null), 1500);
  };

  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, activeTool]);

  useEffect(() => {
    if (groupOrderId) {
      setActiveTab('group');
    }
  }, []);

  // Bootstrap user
  useEffect(() => {
    if (!token) {
      createDemoUser();
    } else {
      fetchProfileAndCart(token);
    }
  }, []);

  // Load suggestions whenever user profile changes
  useEffect(() => {
    if (!token || !user) return;
    fetch('/api/suggestions', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setSuggestions(d))
      .catch(() => {});
  }, [token, user?.city, user?.diet, user?.budget, orders.length]);

  // SSE live order tracking
  useEffect(() => {
    if (!token) return;
    const es = new EventSource(`/api/orders/stream?token=${encodeURIComponent(token)}`);
    es.onopen = () => setSseConnected(true);
    es.onerror = () => setSseConnected(false);
    es.addEventListener('snapshot', (e) => {
      const list = JSON.parse((e as MessageEvent).data) as OrderRecord[];
      setOrders(list);
    });
    es.addEventListener('order_update', (e) => {
      const updated = JSON.parse((e as MessageEvent).data) as OrderRecord;
      setOrders((prev) => {
        const idx = prev.findIndex((o) => o.id === updated.id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = updated;
          return copy;
        }
        return [updated, ...prev];
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `track-${updated.id}-${updated.status}-${Date.now()}`,
          role: 'system',
          text: `Live Update: Order ${updated.id} (${updated.restaurant_name}) is now ${updated.status.replace(/_/g, ' ')}`,
        },
      ]);
    });
    return () => {
      setSseConnected(false);
      es.close();
    };
  }, [token]);

  // Fetch restaurants when switching to Explore or filters change
  useEffect(() => {
    if (!token || activeTab !== 'explore') return;
    loadRestaurants();
  }, [token, activeTab, exploreCuisine, exploreMaxPrice, exploreMaxEta, exploreIncludeClosed, user?.city, user?.diet]);

  // Load group order details
  useEffect(() => {
    if (!groupOrderId) return;
    fetch(`/api/group-orders/${groupOrderId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) {
          setGroupData(d);
          if (d.group?.restaurant_id) setGroupSelectedRestId(d.group.restaurant_id);
        }
      })
      .catch(() => {});
  }, [groupOrderId]);

  // Load public restaurant list for Group Order picker
  useEffect(() => {
    if (activeTab !== 'group') return;
    fetch('/api/catalog/restaurants')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.restaurants?.length) {
          setGroupRestaurants(d.restaurants);
          setGroupSelectedRestId((prev) => prev || d.restaurants[0].id);
        }
      })
      .catch(() => {});
  }, [activeTab]);

  // Load dishes for selected Group Order restaurant
  useEffect(() => {
    if (activeTab !== 'group' || !groupSelectedRestId) return;
    fetch(`/api/catalog/restaurants/${groupSelectedRestId}/dishes`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.dishes?.length) {
          setGroupDishes(d.dishes);
          setGroupDishId(d.dishes[0].id);
        }
      })
      .catch(() => {});
  }, [activeTab, groupSelectedRestId]);

  async function createDemoUser() {
    const res = await fetch('/api/eval/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500, name: 'Ankit (Demo)' }),
    });
    const data = await res.json();
    localStorage.setItem('twiggy_token', data.token);
    setToken(data.token);
    setUser(data.profile);
    fetchCart(data.token);
  }

  async function fetchProfileAndCart(t: string) {
    const res = await fetch('/api/profile', { headers: { Authorization: `Bearer ${t}` } });
    if (!res.ok) {
      localStorage.removeItem('twiggy_token');
      createDemoUser();
      return;
    }
    const data = await res.json();
    setUser(data.user);
    fetchCart(t);
  }

  async function fetchCart(t: string) {
    const res = await fetch('/api/cart', { headers: { Authorization: `Bearer ${t}` } });
    if (res.ok) setCart(await res.json());
  }

  async function loadRestaurants(queryOverride?: string) {
    if (!token) return;
    setLoadingRestaurants(true);
    try {
      const qs = new URLSearchParams();
      const q = queryOverride ?? exploreQuery;
      if (q.trim()) qs.set('query', q.trim());
      if (exploreCuisine !== 'All') qs.set('cuisine', exploreCuisine);
      qs.set('max_price', String(exploreMaxPrice));
      qs.set('max_eta_minutes', String(exploreMaxEta));
      qs.set('open_only', exploreIncludeClosed ? 'false' : 'true');
      qs.set('limit', '30');

      const res = await fetch(`/api/restaurants?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setRestaurants(data.restaurants || []);
      }
    } finally {
      setLoadingRestaurants(false);
    }
  }

  async function openRestaurantMenu(restaurantId: string) {
    if (!token) return;
    setLoadingMenu(true);
    try {
      const res = await fetch(`/api/restaurants/${restaurantId}/menu`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setSelectedMenu(await res.json());
      } else {
        showToast('Failed to load restaurant menu', 'error');
      }
    } finally {
      setLoadingMenu(false);
    }
  }

  async function handleAddToCart(dishId: string, quantity = 1) {
    if (!token) return;
    const res = await fetch('/api/cart/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ dish_id: dishId, quantity }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(`${data.code || 'BLOCKED'}: ${data.error}`, 'error');
      return;
    }
    setCart(data);
    showToast('Added to cart', 'success');
  }

  async function updateCartQty(dishId: string, qty: number) {
    if (!token) return;
    const res = await fetch(`/api/cart/items/${dishId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ quantity: qty }),
    });
    if (res.ok) setCart(await res.json());
  }

  async function handleClearCart() {
    if (!token) return;
    const res = await fetch('/api/cart', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      setCart(await res.json());
      showToast('Cart cleared', 'info');
    }
  }

  async function handleOpenCheckout() {
    if (!token) return;
    const res = await fetch('/api/orders/preview', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(`${data.code || 'ERROR'}: ${data.error}`, 'error');
      return;
    }
    setHighValChecked(false);
    setOrderPreview(data);
  }

  async function handleConfirmOrderModal() {
    if (!token || !orderPreview) return;
    if (orderPreview.requires_high_value_confirmation && !highValChecked) {
      showToast('Please check the box to confirm this order over ₹2,000', 'error');
      return;
    }
    setPlacingOrder(true);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          confirmation_id: orderPreview.confirmation_id,
          confirm_high_value: orderPreview.requires_high_value_confirmation ? highValChecked : false,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(`${data.code || 'ERROR'}: ${data.error}`, 'error');
        return;
      }
      setOrderPreview(null);
      fetchCart(token);
      showToast(`Order ${data.order.id} placed!`, 'success');
      setActiveTab('orders');
    } finally {
      setPlacingOrder(false);
    }
  }

  async function handleSend(overrideText?: string) {
    const text = (overrideText ?? input).trim();
    if (!text || !token || sending) return;
    if (!overrideText) setInput('');
    if (activeTab !== 'chat') setActiveTab('chat');

    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: 'user', text };
    const assistantId = `a-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      userMsg,
      { id: assistantId, role: 'assistant', text: '', tool_calls: [] },
    ]);
    setSending(true);

    const streamedTools: ToolTrace[] = [];
    let finalReply = '';
    let pendingConf: string | null = null;
    let highVal = false;

    const patchAssistant = (patch: Partial<ChatMessage>) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, ...patch } : m))
      );
    };

    try {
      const resp = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message: text, session_id: token }),
      });

      const reader = resp.body?.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (reader) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';

        for (const block of parts) {
          const lines = block.split('\n');
          const evLine = lines.find((l) => l.startsWith('event: '));
          const dataLine = lines.find((l) => l.startsWith('data: '));
          if (!evLine || !dataLine) continue;
          const ev = evLine.slice(7).trim();
          const payload = JSON.parse(dataLine.slice(6));

          if (ev === 'tool_start') {
            setActiveTool(payload.name);
          } else if (ev === 'tool_result') {
            streamedTools.push(payload);
            setActiveTool(null);
            patchAssistant({ tool_calls: [...streamedTools] });
          } else if (ev === 'token') {
            finalReply += payload.text;
            patchAssistant({ text: finalReply });
          } else if (ev === 'cart_update') {
            setCart(payload);
          } else if (ev === 'done') {
            finalReply = payload.reply || finalReply;
            pendingConf = payload.pending_confirmation_id || null;
            highVal = Boolean(payload.requires_high_value_ack);
            patchAssistant({
              text: finalReply || 'Done.',
              tool_calls: [...streamedTools],
              pending_confirmation_id: pendingConf,
              requires_high_value_ack: highVal,
            });
          }
        }
      }

      if (ttsEnabled && finalReply && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(finalReply.replace(/[*#`]/g, '')));
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        { id: `err-${Date.now()}`, role: 'assistant', text: 'Sorry, something went wrong. Please try again.' },
      ]);
    } finally {
      setSending(false);
      setActiveTool(null);
    }
  }

  function startVoiceInput() {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any })
        .SpeechRecognition || (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast('Speech recognition is not supported in this browser.', 'error');
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onresult = (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => {
      const transcript = e.results[0][0].transcript;
      setInput(transcript);
      handleSend(transcript);
    };
    rec.start();
  }

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    const endpoint = authMode === 'login' ? '/api/auth/login' : '/api/auth/signup';
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(authForm),
    });
    const data = await res.json();
    if (!res.ok) {
      setAuthError(data.error || 'Authentication failed');
      return;
    }
    localStorage.setItem('twiggy_token', data.token);
    setToken(data.token);
    setUser(data.user);
    setShowAuthModal(false);
    setSelectedMenu(null);
    setMessages([
      {
        id: `welcome-${Date.now()}`,
        role: 'assistant',
        text: `Signed in as **${data.user.name}** (${data.user.diet.toUpperCase()} • ${data.user.city}). How can I help with your next meal?`,
      },
    ]);
    fetchCart(data.token);
    showToast(`Welcome, ${data.user.name}!`, 'success');
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !user) return;
    const res = await fetch('/api/profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        name: user.name,
        city: user.city,
        address: user.address,
        diet: user.diet,
        allergens: user.allergens,
        budget: Number(user.budget),
      }),
    });
    if (res.ok) {
      const data = await res.json();
      setUser(data.user);
      setShowProfileModal(false);
      setSelectedMenu(null);
      showToast('Profile & guardrails updated', 'success');
    }
  }

  async function createGroupOrder() {
    if (!token) return;
    const res = await fetch('/api/group-orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ title: `${user?.name || 'Team'}'s Group Order` }),
    });
    if (res.ok) {
      const data = await res.json();
      setGroupOrderId(data.id);
      window.history.replaceState({}, '', `?group=${data.id}`);
      showToast(`Group order ${data.id} created`, 'success');
    }
  }

  async function addGroupItem(e: React.FormEvent) {
    e.preventDefault();
    if (!groupOrderId || !groupGuestName.trim()) return;
    const res = await fetch(`/api/group-orders/${groupOrderId}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ participant_name: groupGuestName, dish_id: groupDishId, quantity: groupQty }),
    });
    if (!res.ok) {
      showToast('Invalid dish ID or group order', 'error');
      return;
    }
    const refreshed = await fetch(`/api/group-orders/${groupOrderId}`).then((r) => r.json());
    setGroupData(refreshed);
    setGroupGuestName('');
    showToast('Added item to group order', 'success');
  }

  async function importGroupToCart() {
    if (!groupOrderId || !token) return;
    const res = await fetch(`/api/group-orders/${groupOrderId}/import-to-cart`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const data = await res.json();
      setCart(data.cart);
      if (data.skipped_warnings?.length) {
        showToast(`Imported with ${data.skipped_warnings.length} guardrail warning(s)`, 'info');
      } else {
        showToast('All group items imported to your cart!', 'success');
      }
      setActiveTab('chat');
    }
  }

  const activeOrdersCount = useMemo(
    () => orders.filter((o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED').length,
    [orders]
  );

  const freeDeliveryRemaining = Math.max(0, 399 - (cart?.subtotal || 0));

  const mcpUrl = `${window.location.origin}/mcp`;
  const claudeConfig = JSON.stringify(
    {
      mcpServers: {
        twiggy_genie: {
          url: mcpUrl,
          headers: { Authorization: `Bearer ${token || '<YOUR_TOKEN>'}` },
        },
      },
    },
    null,
    2
  );
  const evalCurl = `curl -X POST ${window.location.origin}/api/eval/token \\\n  -H "Content-Type: application/json" \\\n  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'`;

  const navItems: Array<{ id: NavTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'chat', label: 'Genie AI', icon: <Sparkles className="w-4 h-4" /> },
    { id: 'explore', label: 'Explore', icon: <Store className="w-4 h-4" /> },
    { id: 'orders', label: 'Orders', icon: <PackageCheck className="w-4 h-4" />, badge: activeOrdersCount || undefined },
    { id: 'group', label: 'Group', icon: <Users className="w-4 h-4" /> },
    { id: 'mcp', label: 'MCP Hub', icon: <Terminal className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Toast */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-[60] px-4 py-3 rounded-xl shadow-lg text-sm font-medium flex items-center gap-2 border transition-all ${
            toast.type === 'error'
              ? 'bg-red-600 text-white border-red-700'
              : toast.type === 'success'
              ? 'bg-emerald-600 text-white border-emerald-700'
              : 'bg-slate-900 text-white border-slate-800'
          }`}
        >
          {toast.type === 'error' ? <AlertTriangle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
          {toast.message}
        </div>
      )}

      {/* Left Enterprise Sidebar Rail */}
      <aside className="hidden md:flex w-60 flex-col bg-slate-950 text-slate-200 border-r border-slate-800 shrink-0 sticky top-0 h-screen">
        <div className="p-5 flex items-center gap-3 border-b border-slate-800/80">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 text-white flex items-center justify-center shadow-md shadow-orange-500/20">
            <UtensilsCrossed className="w-5 h-5" />
          </div>
          <div>
            <div className="font-bold text-white tracking-tight leading-none">Twiggy Genie</div>
            <div className="text-[11px] text-slate-400 mt-1">MCP Commerce Suite</div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition ${
                  active
                    ? 'bg-orange-500/15 text-orange-400 border border-orange-500/30'
                    : 'text-slate-400 hover:bg-slate-900 hover:text-slate-100 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  {item.icon}
                  {item.label}
                </span>
                {item.badge ? (
                  <span className="px-2 py-0.5 text-[11px] font-bold rounded-full bg-orange-500 text-white">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        {/* Active Safety Guardrails Card */}
        <div className="p-3 m-3 rounded-xl bg-slate-900 border border-slate-800 text-xs space-y-2">
          <div className="flex items-center gap-1.5 text-emerald-400 font-semibold">
            <ShieldCheck className="w-4 h-4" />
            Code Guardrails Active
          </div>
          <div className="text-slate-400 space-y-1">
            <div>
              Diet: <span className="text-slate-200 uppercase font-semibold">{user?.diet || 'veg'}</span>
            </div>
            <div>
              Blocked:{' '}
              <span className="text-red-300 font-medium">
                {user?.allergens?.length ? user.allergens.join(', ') : 'None'}
              </span>
            </div>
            <div>
              Budget: <span className="text-slate-200 font-semibold">₹{user?.budget || 500}</span>
            </div>
          </div>
          <button
            onClick={() => setShowProfileModal(true)}
            className="w-full py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium transition"
          >
            Edit Profile & Limits
          </button>
        </div>

        {/* User Footer */}
        <div className="p-3 border-t border-slate-800/80 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center text-orange-400 font-bold text-xs shrink-0">
              {(user?.name || 'D')[0].toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white truncate">{user?.name || 'Demo User'}</div>
              <div className="text-[11px] text-slate-400 truncate flex items-center gap-1">
                <span className={`w-1.5 h-1.5 rounded-full ${sseConnected ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                {sseConnected ? 'Live SSE' : 'Connecting'}
              </div>
            </div>
          </div>
          <button
            onClick={() => setShowAuthModal(true)}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
            title="Sign in / Switch Account"
          >
            <KeyRound className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <div className="md:hidden w-8 h-8 rounded-lg bg-orange-500 text-white flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h1 className="font-bold text-slate-900 text-base truncate">
                {activeTab === 'chat' && 'Genie AI Assistant'}
                {activeTab === 'explore' && 'Explore Restaurants & Menus'}
                {activeTab === 'orders' && 'Live Orders & History'}
                {activeTab === 'group' && 'Group Order Workspace'}
                {activeTab === 'mcp' && 'MCP Developer Hub'}
              </h1>
              <p className="text-xs text-slate-500 flex items-center gap-1 truncate">
                <MapPin className="w-3 h-3 text-orange-500 shrink-0" />
                {user?.address || 'MG Road, Bengaluru'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Mobile tab switcher */}
            <div className="flex md:hidden items-center gap-1 mr-1">
              {navItems.map((n) => (
                <button
                  key={n.id}
                  onClick={() => setActiveTab(n.id)}
                  className={`p-2 rounded-lg ${activeTab === n.id ? 'bg-orange-100 text-orange-600' : 'text-slate-500'}`}
                  title={n.label}
                >
                  {n.icon}
                </button>
              ))}
            </div>

            <button
              onClick={() => setTtsEnabled((v) => !v)}
              className={`p-2 rounded-lg border text-xs flex items-center gap-1 transition ${
                ttsEnabled
                  ? 'bg-orange-50 border-orange-300 text-orange-600'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
              title="Toggle Voice Reply (TTS)"
            >
              {ttsEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>

            <button
              onClick={() => setShowProfileModal(true)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 hidden sm:flex items-center gap-1.5"
            >
              <User className="w-3.5 h-3.5" />
              {user?.city || 'Bengaluru'}
              <span className="px-1.5 py-0.5 rounded bg-orange-100 text-orange-700 font-bold uppercase text-[10px]">
                {user?.diet || 'veg'}
              </span>
            </button>

            <button
              onClick={() => setShowAuthModal(true)}
              className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition"
            >
              {user?.email ? 'Account' : 'Sign In'}
            </button>
          </div>
        </header>

        {/* Body Grid */}
        <div className="flex-1 max-w-[1440px] w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 p-4 lg:p-6">
          {/* Primary Workspace */}
          <section className={activeTab === 'chat' || activeTab === 'explore' ? 'lg:col-span-8 min-w-0' : 'lg:col-span-12 min-w-0'}>
            {/* ================= TAB 1: GENIE AI CHAT ================= */}
            {activeTab === 'chat' && (
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col h-[calc(100vh-7.5rem)] overflow-hidden">
                {/* Weather & Time-of-Day + Usual Order Banner */}
                {suggestions && (
                  <div className="px-4 py-3 bg-gradient-to-r from-orange-50 via-amber-50 to-white border-b border-orange-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 text-slate-700">
                      <CloudSun className="w-4 h-4 text-orange-500 shrink-0" />
                      <span>
                        <strong className="text-slate-900">{suggestions.period} in {user?.city}</strong> •{' '}
                        {suggestions.weather.tempC}°C {suggestions.weather.condition} — {suggestions.weather.tip}
                      </span>
                    </div>
                    {suggestions.usual && (
                      <button
                        onClick={() => handleSend('order my usual')}
                        className="px-2.5 py-1 rounded-full bg-white border border-orange-200 text-orange-700 hover:bg-orange-50 font-semibold flex items-center gap-1 shadow-xs"
                      >
                        <History className="w-3 h-3" />
                        Order usual: {suggestions.usual.restaurant_name}
                      </button>
                    )}
                  </div>
                )}

                {/* Messages */}
                <div className="flex-1 overflow-y-auto p-5 space-y-4">
                  {messages.map((m) => (
                    <div
                      key={m.id}
                      className={`flex ${
                        m.role === 'user' ? 'justify-end' : m.role === 'system' ? 'justify-center' : 'justify-start'
                      }`}
                    >
                      {m.role === 'system' ? (
                        <div className="text-xs bg-amber-50 border border-amber-200 text-amber-900 px-3.5 py-1.5 rounded-full flex items-center gap-1.5 shadow-xs">
                          <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                          {m.text}
                        </div>
                      ) : (
                        <div className={`max-w-[85%] flex gap-2.5 ${m.role === 'user' ? 'flex-row-reverse' : 'flex-row'}`}>
                          <div
                            className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-1 ${
                              m.role === 'user'
                                ? 'bg-slate-900 text-white'
                                : 'bg-gradient-to-br from-orange-500 to-amber-500 text-white'
                            }`}
                          >
                            {m.role === 'user' ? <User className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
                          </div>

                          <div
                            className={`rounded-2xl px-4 py-3 text-sm shadow-xs ${
                              m.role === 'user'
                                ? 'bg-slate-900 text-white rounded-tr-sm'
                                : 'bg-slate-50 border border-slate-200/80 text-slate-800 rounded-tl-sm'
                            }`}
                          >
                            <RichText text={m.text} invert={m.role === 'user'} />

                            {/* Tool Call Trace (G1) */}
                            {m.tool_calls && m.tool_calls.length > 0 && (
                              <div className="mt-3 pt-2.5 border-t border-slate-200/80">
                                <button
                                  onClick={() => setExpandedTools((prev) => ({ ...prev, [m.id]: !prev[m.id] }))}
                                  className="text-xs text-slate-500 hover:text-slate-900 flex items-center gap-1.5 font-medium"
                                >
                                  {expandedTools[m.id] ? (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  )}
                                  <Wrench className="w-3 h-3 text-orange-500" />
                                  {m.tool_calls.length} MCP tool call{m.tool_calls.length > 1 ? 's' : ''}
                                </button>
                                {expandedTools[m.id] && (
                                  <div className="mt-2 space-y-1.5">
                                    {m.tool_calls.map((tc, i) => (
                                      <div
                                        key={i}
                                        className="text-xs bg-white border border-slate-200 rounded-lg p-2.5 font-mono"
                                      >
                                        <div className="flex items-center justify-between font-semibold">
                                          <span className="text-slate-800">{tc.name}</span>
                                          <span className={tc.is_error ? 'text-red-600' : 'text-emerald-600'}>
                                            {tc.is_error ? 'BLOCKED / ERR' : 'OK'} • {tc.duration_ms}ms
                                          </span>
                                        </div>
                                        <div className="text-slate-500 mt-0.5 break-all">
                                          args: {JSON.stringify(tc.args)}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Inline Confirm Button */}
                            {m.pending_confirmation_id && (
                              <div className="mt-3 flex flex-wrap gap-2">
                                <button
                                  onClick={() => handleSend('yes')}
                                  className={`px-3.5 py-1.5 rounded-lg text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs ${
                                    m.requires_high_value_ack
                                      ? 'bg-amber-600 hover:bg-amber-700'
                                      : 'bg-emerald-600 hover:bg-emerald-700'
                                  }`}
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  {m.requires_high_value_ack
                                    ? `Acknowledge > ₹2,000 (${m.pending_confirmation_id})`
                                    : `Confirm & Place Order (${m.pending_confirmation_id})`}
                                </button>
                                <button
                                  onClick={() => handleSend('make it two')}
                                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-medium"
                                >
                                  Make it two
                                </button>
                                <button
                                  onClick={() => handleSend('swap for something less spicy')}
                                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-medium"
                                >
                                  Less spicy
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}

                  {activeTool && (
                    <div className="flex items-center gap-2 text-xs text-slate-500 pl-9">
                      <Bot className="w-4 h-4 text-orange-500 animate-pulse" />
                      Executing MCP tool <code className="bg-slate-100 px-1.5 py-0.5 rounded font-semibold">{activeTool}</code>...
                    </div>
                  )}
                  <div ref={chatEndRef} />
                </div>

                {/* Prompt Chips */}
                <div className="px-4 py-2 border-t border-slate-100 flex gap-2 overflow-x-auto bg-slate-50/50">
                  {(suggestions?.prompts || [
                    'Order something spicy under 300 in 30 mins',
                    'Kuch teekha aur sasta mangao under 250',
                    'Get me a light jain lunch',
                    'Something nice',
                  ]).map((s) => (
                    <button
                      key={s}
                      onClick={() => handleSend(s)}
                      className="text-xs whitespace-nowrap px-3 py-1.5 rounded-full bg-white border border-slate-200 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700 text-slate-600 transition shadow-xs"
                    >
                      {s}
                    </button>
                  ))}
                </div>

                {/* Input Bar */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSend();
                  }}
                  className="p-3.5 border-t border-slate-200 bg-white flex items-center gap-2"
                >
                  <button
                    type="button"
                    onClick={startVoiceInput}
                    className={`p-2.5 rounded-xl border transition ${
                      listening
                        ? 'bg-red-50 border-red-300 text-red-600 animate-pulse'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                    title="Voice Ordering (en-IN)"
                  >
                    {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  </button>
                  <input
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder="Ask Genie in English or Hinglish... (e.g., spicy veg under ₹300, no peanuts)"
                    className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 bg-slate-50/50"
                  />
                  <button
                    type="submit"
                    disabled={sending || !input.trim()}
                    className="px-4 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-semibold text-sm flex items-center gap-1.5 shadow-sm"
                  >
                    <Send className="w-4 h-4" />
                    Send
                  </button>
                </form>
              </div>
            )}

            {/* ================= TAB 2: EXPLORE RESTAURANTS ================= */}
            {activeTab === 'explore' && (
              <div className="space-y-4">
                {/* Filter Bar */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
                  <div className="flex flex-wrap gap-2">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        value={exploreQuery}
                        onChange={(e) => setExploreQuery(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && loadRestaurants()}
                        placeholder={`Search restaurants or cuisine in ${user?.city || 'Bengaluru'}...`}
                        className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                      />
                    </div>
                    <button
                      onClick={() => loadRestaurants()}
                      className="px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800"
                    >
                      Search
                    </button>
                  </div>

                  <div className="flex gap-1.5 overflow-x-auto pb-1">
                    {CUISINES.map((c) => (
                      <button
                        key={c}
                        onClick={() => setExploreCuisine(c)}
                        className={`text-xs whitespace-nowrap px-3 py-1.5 rounded-full border font-medium transition ${
                          exploreCuisine === c
                            ? 'bg-orange-500 text-white border-orange-500'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-orange-300'
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-5 text-xs text-slate-600 pt-1">
                    <label className="flex items-center gap-2">
                      Max Price: <strong className="text-slate-900">₹{exploreMaxPrice}</strong>
                      <input
                        type="range"
                        min={150}
                        max={800}
                        step={50}
                        value={exploreMaxPrice}
                        onChange={(e) => setExploreMaxPrice(Number(e.target.value))}
                        className="accent-orange-500"
                      />
                    </label>
                    <label className="flex items-center gap-2">
                      Max ETA: <strong className="text-slate-900">{exploreMaxEta}m</strong>
                      <input
                        type="range"
                        min={15}
                        max={60}
                        step={5}
                        value={exploreMaxEta}
                        onChange={(e) => setExploreMaxEta(Number(e.target.value))}
                        className="accent-orange-500"
                      />
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={exploreIncludeClosed}
                        onChange={(e) => setExploreIncludeClosed(e.target.checked)}
                        className="accent-orange-500"
                      />
                      Show closed restaurants
                    </label>
                  </div>
                </div>

                {/* Selected Restaurant Menu View */}
                {selectedMenu ? (
                  <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
                    <div className="flex items-start justify-between gap-4 pb-3 border-b border-slate-100">
                      <div>
                        <button
                          onClick={() => setSelectedMenu(null)}
                          className="text-xs text-orange-600 hover:underline font-medium mb-1"
                        >
                          ← Back to restaurants
                        </button>
                        <div className="flex items-center gap-2">
                          <h2 className="font-bold text-xl text-slate-900">{selectedMenu.restaurant.name}</h2>
                          <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-mono">
                            {selectedMenu.restaurant.id}
                          </span>
                          {!selectedMenu.restaurant.is_open && (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-red-100 text-red-700 font-semibold">
                              CLOSED
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {selectedMenu.restaurant.cuisine} • {selectedMenu.restaurant.open_hours} • ⭐ {selectedMenu.restaurant.rating}
                        </p>
                      </div>
                    </div>

                    {loadingMenu ? (
                      <div className="py-12 text-center text-sm text-slate-400">Loading menu...</div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {selectedMenu.dishes.map((dish) => (
                          <div
                            key={dish.id}
                            className={`rounded-xl border p-3.5 flex flex-col justify-between gap-2.5 ${
                              dish.safe_for_user
                                ? 'border-slate-200 bg-white'
                                : 'border-red-200 bg-red-50/40'
                            }`}
                          >
                            <div>
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className={`w-2.5 h-2.5 rounded-sm border flex items-center justify-center ${
                                        dish.veg_type === 'veg'
                                          ? 'border-emerald-600'
                                          : dish.veg_type === 'egg'
                                          ? 'border-amber-500'
                                          : 'border-red-600'
                                      }`}
                                    >
                                      <span
                                        className={`w-1.5 h-1.5 rounded-full ${
                                          dish.veg_type === 'veg'
                                            ? 'bg-emerald-600'
                                            : dish.veg_type === 'egg'
                                            ? 'bg-amber-500'
                                            : 'bg-red-600'
                                        }`}
                                      />
                                    </span>
                                    <span className="font-semibold text-sm text-slate-900">{dish.name}</span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-slate-500">
                                    <span className="font-mono">{dish.id}</span>
                                    <span>•</span>
                                    <span className="flex items-center gap-0.5 text-orange-600 font-medium">
                                      <Flame className="w-3 h-3" /> {dish.spice_level}/5
                                    </span>
                                    <span>•</span>
                                    <span>{dish.eta_minutes}m</span>
                                    {dish.jain_friendly && (
                                      <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 font-semibold">
                                        Jain
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <span className="font-bold text-slate-900 text-sm">₹{dish.price}</span>
                              </div>

                              {!dish.safe_for_user && (
                                <div className="mt-2 text-[11px] text-red-700 bg-red-100/80 px-2.5 py-1.5 rounded-lg flex items-start gap-1.5">
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                  <span>{dish.safety_warnings.join(' ')}</span>
                                </div>
                              )}
                            </div>

                            <div className="flex items-center justify-between pt-1">
                              <span className="text-[11px] text-slate-400">
                                Allergens: {dish.allergens.length ? dish.allergens.join(', ') : 'None'}
                              </span>
                              <button
                                onClick={() => handleAddToCart(dish.id, 1)}
                                className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                                  dish.safe_for_user && selectedMenu.restaurant.is_open
                                    ? 'bg-orange-500 hover:bg-orange-600 text-white'
                                    : 'bg-slate-200 hover:bg-slate-300 text-slate-600'
                                }`}
                                title={
                                  !dish.safe_for_user
                                    ? 'Blocked by guardrail — click to test backend rejection'
                                    : 'Add to cart'
                                }
                              >
                                {dish.safe_for_user && selectedMenu.restaurant.is_open ? '+ Add' : 'Test Guardrail'}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  /* Restaurant Grid */
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {loadingRestaurants ? (
                      <div className="col-span-full py-12 text-center text-sm text-slate-400">
                        Finding safe restaurants in {user?.city}...
                      </div>
                    ) : restaurants.length === 0 ? (
                      <div className="col-span-full bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
                        No restaurants match your current filters & safety profile. Try relaxing price or ETA.
                      </div>
                    ) : (
                      restaurants.map((r) => (
                        <button
                          key={r.id}
                          onClick={() => openRestaurantMenu(r.id)}
                          className="text-left bg-white rounded-2xl border border-slate-200 hover:border-orange-300 hover:shadow-md transition p-4 space-y-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-2">
                                <h3 className="font-bold text-slate-900">{r.name}</h3>
                                {!r.is_open && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-100 text-red-700 font-bold">
                                    CLOSED
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-500 mt-0.5">
                                {r.cuisine} • {r.matching_dishes_count} safe dishes
                              </p>
                            </div>
                            <span className="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 font-bold text-xs flex items-center gap-1">
                              <Star className="w-3 h-3 fill-emerald-600" /> {r.rating}
                            </span>
                          </div>

                          <div className="flex items-center justify-between text-xs text-slate-600 pt-2 border-t border-slate-100">
                            <span className="flex items-center gap-1 font-medium">
                              <Clock className="w-3.5 h-3.5 text-orange-500" /> {r.estimated_eta_minutes} mins
                            </span>
                            <span>
                              From <strong className="text-slate-900">₹{r.starting_price}</strong>
                            </span>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}

            {/* ================= TAB 3: LIVE ORDERS ================= */}
            {activeTab === 'orders' && (
              <div className="space-y-4">
                {orders.length === 0 ? (
                  <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3">
                    <PackageCheck className="w-10 h-10 text-slate-300 mx-auto" />
                    <div className="font-semibold text-slate-700">No orders yet</div>
                    <p className="text-sm text-slate-500">Order via Genie AI or Browse Explore to see live lifecycle tracking.</p>
                    <button
                      onClick={() => setActiveTab('chat')}
                      className="px-4 py-2 rounded-xl bg-orange-500 text-white text-sm font-semibold"
                    >
                      Start Ordering
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {orders.map((o) => {
                      const stepIdx = ORDER_STEPS.indexOf(o.status as (typeof ORDER_STEPS)[number]);
                      return (
                        <div key={o.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
                          <div className="flex items-start justify-between">
                            <div>
                              <div className="font-bold text-slate-900 flex items-center gap-2">
                                {o.id}
                                <span
                                  className={`text-[11px] px-2.5 py-0.5 rounded-full font-bold ${
                                    o.status === 'DELIVERED'
                                      ? 'bg-emerald-100 text-emerald-700'
                                      : o.status === 'CANCELLED'
                                      ? 'bg-red-100 text-red-700'
                                      : 'bg-orange-100 text-orange-700'
                                  }`}
                                >
                                  {o.status.replace(/_/g, ' ')}
                                </span>
                              </div>
                              <div className="text-xs text-slate-500 mt-1">
                                {o.restaurant_name} • ETA {o.eta_minutes} mins • ₹{o.total}
                              </div>
                            </div>
                          </div>

                          {o.status !== 'CANCELLED' && (
                            <div className="space-y-2">
                              <div className="grid grid-cols-5 gap-1.5">
                                {ORDER_STEPS.map((st, idx) => (
                                  <div
                                    key={st}
                                    className={`h-2 rounded-full transition-all ${
                                      idx <= stepIdx ? 'bg-orange-500' : 'bg-slate-200'
                                    }`}
                                  />
                                ))}
                              </div>
                              <div className="grid grid-cols-5 text-[9px] text-slate-400 font-semibold text-center">
                                <span>PLACED</span>
                                <span>ACCEPT</span>
                                <span>PREP</span>
                                <span>OUT</span>
                                <span>DONE</span>
                              </div>
                            </div>
                          )}

                          <div className="text-xs text-slate-600 bg-slate-50 rounded-xl p-3 space-y-1">
                            {o.items.map((it) => (
                              <div key={it.dish_id} className="flex justify-between">
                                <span>
                                  {it.quantity}× {it.name}
                                </span>
                                <span className="font-medium">₹{it.line_total}</span>
                              </div>
                            ))}
                          </div>

                          <div className="flex items-center gap-2 pt-1">
                            {(o.status === 'PLACED' || o.status === 'ACCEPTED') && (
                              <button
                                onClick={async () => {
                                  if (!token) return;
                                  const r = await fetch(`/api/orders/${o.id}/cancel`, {
                                    method: 'POST',
                                    headers: { Authorization: `Bearer ${token}` },
                                  });
                                  const d = await r.json();
                                  if (!r.ok) showToast(d.error, 'error');
                                  else showToast(`Order ${o.id} cancelled`, 'info');
                                }}
                                className="px-3 py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 text-xs font-semibold"
                              >
                                Cancel Order
                              </button>
                            )}
                            {o.status !== 'DELIVERED' && o.status !== 'CANCELLED' && (
                              <button
                                onClick={async () => {
                                  if (!token) return;
                                  await fetch(`/api/orders/${o.id}/advance`, {
                                    method: 'POST',
                                    headers: { Authorization: `Bearer ${token}` },
                                  });
                                }}
                                className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-semibold flex items-center gap-1"
                              >
                                <RefreshCw className="w-3 h-3" /> Advance Stage (Demo)
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ================= TAB 4: GROUP ORDERS ================= */}
            {activeTab === 'group' && (
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 max-w-2xl mx-auto space-y-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="font-bold text-lg text-slate-900">Shared Group Orders</h2>
                    <p className="text-sm text-slate-500">
                      Create a shared link so friends can add dishes directly to one order. Guardrails run automatically on import.
                    </p>
                  </div>
                  <button
                    onClick={createGroupOrder}
                    className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold shrink-0"
                  >
                    + New Group Link
                  </button>
                </div>

                {groupOrderId && (
                  <div className="space-y-4 pt-2 border-t border-slate-100">
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-2">
                      <code className="text-xs text-slate-700 truncate">
                        {window.location.origin}/?group={groupOrderId}
                      </code>
                      <button
                        onClick={() => copyText('grp', `${window.location.origin}/?group=${groupOrderId}`)}
                        className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold flex items-center gap-1"
                      >
                        <Copy className="w-3.5 h-3.5" /> {copiedKey === 'grp' ? 'Copied' : 'Copy Link'}
                      </button>
                    </div>

                    <form onSubmit={addGroupItem} className="space-y-3 text-sm bg-slate-50 border border-slate-200 rounded-xl p-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Your Name</label>
                          <input
                            required
                            placeholder="Friend name (e.g. Priya)"
                            value={groupGuestName}
                            onChange={(e) => setGroupGuestName(e.target.value)}
                            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Restaurant</label>
                          <select
                            value={groupSelectedRestId}
                            onChange={(e) => setGroupSelectedRestId(e.target.value)}
                            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl"
                          >
                            {groupRestaurants.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name} ({r.city} • {r.cuisine})
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                        <div className="sm:col-span-8">
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Dish</label>
                          <select
                            value={groupDishId}
                            onChange={(e) => setGroupDishId(e.target.value)}
                            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl"
                          >
                            {groupDishes.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name} — ₹{d.price} ({d.veg_type}
                                {d.jain_friendly ? ', Jain' : ''}, spice {d.spice_level}/5)
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Qty</label>
                          <input
                            type="number"
                            min={1}
                            max={20}
                            value={groupQty}
                            onChange={(e) => setGroupQty(Number(e.target.value))}
                            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <button
                            type="submit"
                            className="w-full px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold"
                          >
                            Add
                          </button>
                        </div>
                      </div>
                    </form>

                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-slate-500 uppercase">Items in {groupOrderId}</div>
                      {!groupData?.items?.length ? (
                        <p className="text-sm text-slate-400 py-4 text-center border border-dashed rounded-xl">
                          No items added yet.
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl px-3">
                          {groupData.items.map((it) => (
                            <div key={it.id} className="py-2.5 flex items-center justify-between text-sm">
                              <span>
                                <strong>{it.participant_name}</strong> — {it.quantity}× {it.dish_name}{' '}
                                <span className="text-xs text-slate-400">({it.restaurant_name})</span>
                              </span>
                              <span className="font-semibold">₹{it.price * it.quantity}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <button
                      onClick={importGroupToCart}
                      className="w-full py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-semibold text-sm"
                    >
                      Import Group Items to My Cart
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* ================= TAB 5: MCP DEVELOPER HUB ================= */}
            {activeTab === 'mcp' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-7 space-y-4">
                  <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
                    <h2 className="font-bold text-lg text-slate-900">Remote Streamable HTTP MCP Endpoint</h2>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 text-xs bg-slate-900 text-emerald-300 px-3 py-2.5 rounded-xl font-mono truncate">
                        {mcpUrl}
                      </code>
                      <button
                        onClick={() => copyText('url', mcpUrl)}
                        className="px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1"
                      >
                        <Copy className="w-3.5 h-3.5" /> Copy
                      </button>
                    </div>
                    <div className="text-xs font-semibold text-slate-700 pt-2">Active Bearer Token</div>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 text-xs bg-slate-100 text-slate-800 px-3 py-2.5 rounded-xl font-mono truncate">
                        {token}
                      </code>
                      <button
                        onClick={() => token && copyText('tok', token)}
                        className="px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1"
                      >
                        <Copy className="w-3.5 h-3.5" /> {copiedKey === 'tok' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>

                  <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="font-bold text-slate-900">Claude Desktop / Cursor Config</h3>
                      <button
                        onClick={() => copyText('cfg', claudeConfig)}
                        className="text-xs text-orange-600 font-semibold hover:underline"
                      >
                        Copy JSON
                      </button>
                    </div>
                    <pre className="bg-slate-950 text-slate-100 text-xs p-4 rounded-xl overflow-x-auto font-mono">
                      {claudeConfig}
                    </pre>
                  </div>

                  <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="font-bold text-slate-900">Generate Eval Token (`POST /api/eval/token`)</h3>
                      <button
                        onClick={() => copyText('curl', evalCurl)}
                        className="text-xs text-orange-600 font-semibold hover:underline"
                      >
                        Copy cURL
                      </button>
                    </div>
                    <pre className="bg-slate-950 text-amber-200 text-xs p-4 rounded-xl overflow-x-auto font-mono">
                      {evalCurl}
                    </pre>
                  </div>
                </div>

                <div className="lg:col-span-5">
                  <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
                    <h3 className="font-bold text-slate-900">Exposed MCP Tools ({MCP_TOOLS.length})</h3>
                    <div className="space-y-2.5">
                      {MCP_TOOLS.map((t) => (
                        <div key={t.name} className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                          <code className="text-xs font-bold text-orange-600">{t.name}</code>
                          <p className="text-xs text-slate-600 mt-1">{t.desc}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Persistent Right Cart Panel (Chat & Explore views) */}
          {(activeTab === 'chat' || activeTab === 'explore') && (
            <aside className="lg:col-span-4 space-y-4">
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 sticky top-20 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-bold text-slate-900 flex items-center gap-2">
                    <ShoppingBag className="w-4 h-4 text-orange-500" />
                    Live Cart
                  </h2>
                  {cart && cart.items.length > 0 && (
                    <button
                      onClick={handleClearCart}
                      className="text-xs text-red-500 hover:text-red-700 flex items-center gap-1 font-medium"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Clear
                    </button>
                  )}
                </div>

                {!cart || cart.items.length === 0 ? (
                  <div className="py-8 text-center space-y-2">
                    <ShoppingBag className="w-8 h-8 text-slate-200 mx-auto" />
                    <p className="text-sm text-slate-400">Your cart is empty.</p>
                    <p className="text-xs text-slate-400">Ask Genie or browse Explore to add safe dishes.</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between text-xs bg-orange-50 border border-orange-100 px-3 py-2 rounded-xl">
                      <span className="font-bold text-orange-700 truncate">{cart.restaurant_name}</span>
                      <span className="text-orange-600 font-semibold shrink-0">~{cart.estimated_eta_minutes}m ETA</span>
                    </div>

                    {/* Free delivery progress */}
                    <div className="text-[11px] text-slate-600 space-y-1">
                      <div className="flex justify-between">
                        <span>
                          {freeDeliveryRemaining === 0
                            ? 'FREE delivery unlocked!'
                            : `Add ₹${freeDeliveryRemaining} more for FREE delivery`}
                        </span>
                      </div>
                      <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 transition-all"
                          style={{ width: `${Math.min(100, (cart.subtotal / 399) * 100)}%` }}
                        />
                      </div>
                    </div>

                    <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto pr-1">
                      {cart.items.map((item) => (
                        <div key={item.dish_id} className="py-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-800 truncate">{item.name}</div>
                            <div className="text-xs text-slate-500">₹{item.price} each</div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => updateCartQty(item.dish_id, item.quantity - 1)}
                              className="p-1 rounded-lg bg-slate-100 hover:bg-slate-200"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="text-xs font-bold w-5 text-center">{item.quantity}</span>
                            <button
                              onClick={() => updateCartQty(item.dish_id, item.quantity + 1)}
                              className="p-1 rounded-lg bg-slate-100 hover:bg-slate-200"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="pt-3 border-t border-slate-200 text-sm space-y-1.5">
                      <div className="flex justify-between text-slate-600">
                        <span>Subtotal</span>
                        <span>₹{cart.subtotal}</span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>Delivery fee</span>
                        <span className={cart.delivery_fee === 0 ? 'text-emerald-600 font-semibold' : ''}>
                          {cart.delivery_fee === 0 ? 'FREE' : `₹${cart.delivery_fee}`}
                        </span>
                      </div>
                      <div className="flex justify-between font-bold text-slate-900 text-base pt-1">
                        <span>Total</span>
                        <span>₹{cart.total}</span>
                      </div>
                    </div>

                    {cart.total > 2000 && (
                      <div className="text-xs bg-amber-50 border border-amber-200 text-amber-900 p-2.5 rounded-xl flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <span>High-value order (&gt; ₹2,000): explicit re-confirmation required at checkout.</span>
                      </div>
                    )}

                    <button
                      onClick={handleOpenCheckout}
                      className="w-full py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-semibold text-sm shadow-sm transition"
                    >
                      Preview & Checkout →
                    </button>
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>
      </div>

      {/* ================= ORDER PREVIEW CONFIRMATION MODAL ================= */}
      {orderPreview && (
        <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg text-slate-900">Confirm Your Order</h3>
              <button onClick={() => setOrderPreview(null)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="text-xs bg-slate-100 rounded-xl p-3 space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">Confirmation ID</span>
                <code className="font-bold text-slate-900">{orderPreview.confirmation_id}</code>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Delivery To</span>
                <span className="font-medium text-slate-800 truncate max-w-[200px]">{orderPreview.delivery_address}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">ETA</span>
                <span className="font-medium text-slate-800">{orderPreview.cart.estimated_eta_minutes} mins</span>
              </div>
            </div>

            <div className="divide-y divide-slate-100 text-sm max-h-40 overflow-y-auto">
              {orderPreview.cart.items.map((it) => (
                <div key={it.dish_id} className="py-2 flex justify-between">
                  <span>
                    {it.quantity}× {it.name}
                  </span>
                  <span className="font-semibold">₹{it.line_total}</span>
                </div>
              ))}
            </div>

            <div className="flex justify-between font-bold text-base border-t pt-3">
              <span>Total Payable</span>
              <span>₹{orderPreview.cart.total}</span>
            </div>

            {orderPreview.budget_warning && (
              <div className="text-xs bg-amber-50 border border-amber-200 text-amber-800 p-2.5 rounded-xl">
                {orderPreview.budget_warning}
              </div>
            )}

            {orderPreview.requires_high_value_confirmation && (
              <label className="flex items-start gap-2.5 text-xs bg-red-50 border border-red-200 text-red-900 p-3 rounded-xl cursor-pointer">
                <input
                  type="checkbox"
                  checked={highValChecked}
                  onChange={(e) => setHighValChecked(e.target.checked)}
                  className="mt-0.5 accent-red-600"
                />
                <span>
                  <strong>High-Value Order (&gt; ₹2,000):</strong> I explicitly confirm placing this ₹
                  {orderPreview.cart.total} order.
                </span>
              </label>
            )}

            <div className="flex gap-2 pt-1">
              <button
                onClick={() => setOrderPreview(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-700 font-semibold text-sm hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmOrderModal}
                disabled={placingOrder || (orderPreview.requires_high_value_confirmation && !highValChecked)}
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold text-sm"
              >
                {placingOrder ? 'Placing...' : 'Place Order'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= PROFILE & GUARDRAILS MODAL ================= */}
      {showProfileModal && user && (
        <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg">Profile & Safety Guardrails</h3>
              <button onClick={() => setShowProfileModal(false)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveProfile} className="space-y-3 text-sm">
              <div>
                <label className="block font-medium mb-1">Full Name</label>
                <input
                  value={user.name}
                  onChange={(e) => setUser({ ...user, name: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">City</label>
                  <select
                    value={user.city}
                    onChange={(e) => setUser({ ...user, city: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                  >
                    {CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Diet</label>
                  <select
                    value={user.diet}
                    onChange={(e) => setUser({ ...user, diet: e.target.value as Diet })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                  >
                    <option value="veg">Veg</option>
                    <option value="jain">Jain</option>
                    <option value="eggetarian">Eggetarian</option>
                    <option value="nonveg">Non-Veg</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">Delivery Address</label>
                <input
                  value={user.address}
                  onChange={(e) => setUser({ ...user, address: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Default Budget (₹)</label>
                <input
                  type="number"
                  value={user.budget}
                  onChange={(e) => setUser({ ...user, budget: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Allergens (Blocked in Code)</label>
                <div className="flex flex-wrap gap-2">
                  {ALLERGENS.map((al) => {
                    const active = user.allergens.includes(al);
                    return (
                      <button
                        type="button"
                        key={al}
                        onClick={() =>
                          setUser({
                            ...user,
                            allergens: active ? user.allergens.filter((x) => x !== al) : [...user.allergens, al],
                          })
                        }
                        className={`px-3 py-1 rounded-full text-xs border font-medium ${
                          active
                            ? 'bg-red-50 border-red-300 text-red-700 font-semibold'
                            : 'bg-slate-50 border-slate-200 text-slate-600'
                        }`}
                      >
                        {al}
                      </button>
                    );
                  })}
                </div>
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-semibold"
              >
                Save Profile
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ================= AUTH MODAL ================= */}
      {showAuthModal && (
        <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg">{authMode === 'login' ? 'Sign In to Twiggy' : 'Create Account'}</h3>
              <button onClick={() => setShowAuthModal(false)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            {authError && <div className="text-xs text-red-600 bg-red-50 p-2.5 rounded-xl">{authError}</div>}
            <form onSubmit={handleAuthSubmit} className="space-y-3 text-sm">
              {authMode === 'signup' && (
                <>
                  <input
                    placeholder="Full Name"
                    value={authForm.name}
                    onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-xl"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={authForm.city}
                      onChange={(e) => setAuthForm({ ...authForm, city: e.target.value })}
                      className="px-3 py-2 border border-slate-200 rounded-xl"
                    >
                      {CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <select
                      value={authForm.diet}
                      onChange={(e) => setAuthForm({ ...authForm, diet: e.target.value as Diet })}
                      className="px-3 py-2 border border-slate-200 rounded-xl"
                    >
                      <option value="veg">Veg</option>
                      <option value="jain">Jain</option>
                      <option value="eggetarian">Eggetarian</option>
                      <option value="nonveg">Non-Veg</option>
                    </select>
                  </div>
                </>
              )}
              <input
                type="email"
                required
                placeholder="Email"
                value={authForm.email}
                onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
                className="w-full px-3 py-2.5 border border-slate-200 rounded-xl"
              />
              <input
                type="password"
                required
                placeholder="Password (min 6 chars)"
                value={authForm.password}
                onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                className="w-full px-3 py-2.5 border border-slate-200 rounded-xl"
              />
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-semibold"
              >
                {authMode === 'login' ? 'Log In' : 'Sign Up'}
              </button>
            </form>
            <button
              onClick={() => setAuthMode(authMode === 'login' ? 'signup' : 'login')}
              className="text-xs text-orange-600 hover:underline w-full text-center font-medium"
            >
              {authMode === 'login' ? 'Need an account? Sign up' : 'Already have an account? Log in'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
