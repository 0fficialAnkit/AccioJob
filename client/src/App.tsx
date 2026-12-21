import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Mic,
  MicOff,
  Plus,
  Minus,
  Send,
  ShoppingBag,
  Sparkles,
  Trash2,
  User,
  Users,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import type { CartView, ChatMessage, Diet, OrderRecord, ToolTrace, UserProfile } from './types';

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];
const ALLERGENS = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'];
const ORDER_STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;

const SUGGESTIONS = [
  'Order something spicy under 300 that arrives in 30 minutes',
  'Kuch teekha aur sasta mangao under 250',
  'Get me a light jain lunch',
  'Something nice',
];

export default function App() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('twiggy_token'));
  const [user, setUser] = useState<UserProfile | null>(null);
  const [cart, setCart] = useState<CartView | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: "Hi! I'm **Twiggy Genie** — your AI food assistant powered by MCP. Tell me what you're craving (English or Hinglish!), and I'll respect your diet, allergens, and budget.",
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [activeTool, setActiveTool] = useState<string | null>(null);
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [authForm, setAuthForm] = useState({ email: '', password: '', name: '', city: 'Bengaluru', diet: 'veg' as Diet });
  const [authError, setAuthError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [groupOrderId, setGroupOrderId] = useState<string | null>(() => {
    const p = new URLSearchParams(window.location.search);
    return p.get('group');
  });
  const [groupData, setGroupData] = useState<{
    group: { id: string; title: string };
    items: Array<{ id: string; participant_name: string; dish_name: string; price: number; quantity: number }>;
  } | null>(null);
  const [groupGuestName, setGroupGuestName] = useState('');
  const [groupDishId, setGroupDishId] = useState('D0001');
  const [copiedToken, setCopiedToken] = useState(false);

  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, activeTool]);

  // Bootstrap demo user if no token
  useEffect(() => {
    if (!token) {
      createDemoUser();
    } else {
      fetchProfileAndCart(token);
    }
  }, []);

  // SSE live order tracking
  useEffect(() => {
    if (!token) return;
    const es = new EventSource(`/api/orders/stream?token=${encodeURIComponent(token)}`);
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
          text: `🛵 Order **${updated.id}** (${updated.restaurant_name}) is now **${updated.status.replace(/_/g, ' ')}**`,
        },
      ]);
    });
    return () => es.close();
  }, [token]);

  useEffect(() => {
    if (!groupOrderId) return;
    fetch(`/api/group-orders/${groupOrderId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setGroupData(d))
      .catch(() => {});
  }, [groupOrderId]);

  async function createDemoUser() {
    const res = await fetch('/api/eval/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500, name: 'Demo Foodie' }),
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

  async function handleSend(overrideText?: string) {
    const text = (overrideText ?? input).trim();
    if (!text || !token || sending) return;
    if (!overrideText) setInput('');

    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: 'user', text };
    setMessages((prev) => [...prev, userMsg]);
    setSending(true);

    const streamedTools: ToolTrace[] = [];
    let finalReply = '';
    let pendingConf: string | null = null;
    let highVal = false;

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
          } else if (ev === 'token') {
            finalReply += payload.text;
          } else if (ev === 'cart_update') {
            setCart(payload);
          } else if (ev === 'done') {
            finalReply = payload.reply || finalReply;
            pendingConf = payload.pending_confirmation_id || null;
            highVal = Boolean(payload.requires_high_value_ack);
          }
        }
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: finalReply || 'Done.',
          tool_calls: streamedTools,
          pending_confirmation_id: pendingConf,
          requires_high_value_ack: highVal,
        },
      ]);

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
    const SpeechRec = (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any })
      .SpeechRecognition || (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;
    if (!SpeechRec) {
      alert('Speech recognition is not supported in this browser.');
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

  async function updateCartQty(dishId: string, qty: number) {
    if (!token) return;
    const res = await fetch(`/api/cart/items/${dishId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ quantity: qty }),
    });
    if (res.ok) setCart(await res.json());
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
    fetchCart(data.token);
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
    }
  }

  async function addGroupItem(e: React.FormEvent) {
    e.preventDefault();
    if (!groupOrderId || !groupGuestName.trim()) return;
    await fetch(`/api/group-orders/${groupOrderId}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ participant_name: groupGuestName, dish_id: groupDishId, quantity: 1 }),
    });
    const refreshed = await fetch(`/api/group-orders/${groupOrderId}`).then((r) => r.json());
    setGroupData(refreshed);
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
      setGroupOrderId(null);
      window.history.replaceState({}, '', '/');
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      {/* Header */}
      <header className="bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between sticky top-0 z-20">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-orange-500 text-white flex items-center justify-center font-bold shadow-sm">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-bold text-slate-900 leading-tight">Twiggy Genie</h1>
            <p className="text-xs text-slate-500">MCP-powered AI Food Assistant • {user?.city || 'Bengaluru'}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setTtsEnabled((v) => !v)}
            className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
            title="Toggle Voice Reply"
          >
            {ttsEnabled ? <Volume2 className="w-4 h-4 text-orange-500" /> : <VolumeX className="w-4 h-4" />}
          </button>
          <button
            onClick={createGroupOrder}
            className="px-3 py-1.5 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-100 flex items-center gap-1.5"
          >
            <Users className="w-4 h-4 text-orange-500" />
            Group Order
          </button>
          <button
            onClick={() => setShowProfileModal(true)}
            className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-sm font-medium text-slate-800 flex items-center gap-1.5"
          >
            <User className="w-4 h-4" />
            <span>{user?.name || 'Profile'}</span>
            <span className="text-xs px-1.5 py-0.5 rounded bg-orange-100 text-orange-700 uppercase">
              {user?.diet || 'veg'}
            </span>
          </button>
          <button
            onClick={() => setShowAuthModal(true)}
            className="px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-sm font-medium"
          >
            {user?.email ? 'Switch Account' : 'Sign In'}
          </button>
        </div>
      </header>

      {/* Main Layout */}
      <main className="flex-1 max-w-7xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-4 p-4">
        {/* Left: Chat */}
        <section className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col h-[calc(100vh-6.5rem)]">
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex ${
                  m.role === 'user' ? 'justify-end' : m.role === 'system' ? 'justify-center' : 'justify-start'
                }`}
              >
                {m.role === 'system' ? (
                  <div className="text-xs bg-amber-50 border border-amber-200 text-amber-900 px-3 py-1.5 rounded-full">
                    {m.text}
                  </div>
                ) : (
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${
                      m.role === 'user'
                        ? 'bg-orange-500 text-white rounded-br-sm'
                        : 'bg-slate-100 text-slate-800 rounded-bl-sm'
                    }`}
                  >
                    <div className="whitespace-pre-wrap leading-relaxed">{m.text}</div>

                    {/* Tool Call Trace (G1) */}
                    {m.tool_calls && m.tool_calls.length > 0 && (
                      <div className="mt-2 pt-2 border-t border-slate-200/80">
                        <button
                          onClick={() =>
                            setExpandedTools((prev) => ({ ...prev, [m.id]: !prev[m.id] }))
                          }
                          className="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1 font-medium"
                        >
                          {expandedTools[m.id] ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                          <Wrench className="w-3 h-3" />
                          {m.tool_calls.length} MCP tool call{m.tool_calls.length > 1 ? 's' : ''}
                        </button>
                        {expandedTools[m.id] && (
                          <div className="mt-2 space-y-1.5">
                            {m.tool_calls.map((tc, i) => (
                              <div
                                key={i}
                                className="text-xs bg-white border border-slate-200 rounded-lg p-2 font-mono"
                              >
                                <div className="flex items-center justify-between text-slate-700 font-semibold">
                                  <span>{tc.name}</span>
                                  <span className={tc.is_error ? 'text-red-600' : 'text-emerald-600'}>
                                    {tc.is_error ? 'ERROR' : 'OK'} • {tc.duration_ms}ms
                                  </span>
                                </div>
                                <div className="text-slate-500 truncate">args: {JSON.stringify(tc.args)}</div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Quick Confirm Button */}
                    {m.pending_confirmation_id && (
                      <div className="mt-2.5">
                        <button
                          onClick={() => handleSend('yes')}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Confirm & Place Order ({m.pending_confirmation_id})
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}

            {activeTool && (
              <div className="flex items-center gap-2 text-xs text-slate-500 pl-2">
                <Bot className="w-4 h-4 text-orange-500 animate-pulse" />
                Calling MCP tool <code className="bg-slate-100 px-1.5 py-0.5 rounded">{activeTool}</code>...
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Quick prompts */}
          <div className="px-4 py-2 border-t border-slate-100 flex gap-2 overflow-x-auto">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                onClick={() => handleSend(s)}
                className="text-xs whitespace-nowrap px-2.5 py-1 rounded-full bg-slate-100 hover:bg-orange-50 hover:text-orange-700 text-slate-600 transition"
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
            className="p-3 border-t border-slate-200 flex items-center gap-2"
          >
            <button
              type="button"
              onClick={startVoiceInput}
              className={`p-2.5 rounded-xl border ${
                listening
                  ? 'bg-red-50 border-red-300 text-red-600 animate-pulse'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
              title="Voice Ordering"
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask Genie in English or Hinglish... (e.g. spicy veg under 300 in 30 mins)"
              className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="px-4 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-medium text-sm flex items-center gap-1.5"
            >
              <Send className="w-4 h-4" />
              Send
            </button>
          </form>
        </section>

        {/* Right: Live Cart + Live Order Tracking */}
        <aside className="lg:col-span-4 space-y-4">
          {/* Live Cart */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-bold text-slate-900 flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-orange-500" />
                Live Cart
              </h2>
              {cart && cart.items.length > 0 && (
                <button
                  onClick={async () => {
                    if (!token) return;
                    const res = await fetch('/api/cart', {
                      method: 'DELETE',
                      headers: { Authorization: `Bearer ${token}` },
                    });
                    if (res.ok) setCart(await res.json());
                  }}
                  className="text-xs text-red-500 hover:text-red-700 flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Clear
                </button>
              )}
            </div>

            {!cart || cart.items.length === 0 ? (
              <p className="text-sm text-slate-400 py-4 text-center">Your cart is empty.</p>
            ) : (
              <div className="space-y-3">
                <div className="text-xs font-semibold text-orange-600 uppercase tracking-wide">
                  {cart.restaurant_name} • ETA ~{cart.estimated_eta_minutes} mins
                </div>
                <div className="divide-y divide-slate-100">
                  {cart.items.map((item) => (
                    <div key={item.dish_id} className="py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-800 truncate">{item.name}</div>
                        <div className="text-xs text-slate-500">₹{item.price} each</div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => updateCartQty(item.dish_id, item.quantity - 1)}
                          className="p-1 rounded bg-slate-100 hover:bg-slate-200"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="text-xs font-semibold w-5 text-center">{item.quantity}</span>
                        <button
                          onClick={() => updateCartQty(item.dish_id, item.quantity + 1)}
                          className="p-1 rounded bg-slate-100 hover:bg-slate-200"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="pt-2 border-t border-slate-200 text-sm space-y-1">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal</span>
                    <span>₹{cart.subtotal}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Delivery fee</span>
                    <span>{cart.delivery_fee === 0 ? 'FREE' : `₹${cart.delivery_fee}`}</span>
                  </div>
                  <div className="flex justify-between font-bold text-slate-900 text-base pt-1">
                    <span>Total</span>
                    <span>₹{cart.total}</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Live Order Tracking */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
            <h2 className="font-bold text-slate-900 mb-3">Live Orders</h2>
            {orders.length === 0 ? (
              <p className="text-sm text-slate-400 py-3 text-center">No orders placed yet.</p>
            ) : (
              <div className="space-y-3 max-h-80 overflow-y-auto">
                {orders.map((o) => {
                  const stepIdx = ORDER_STEPS.indexOf(o.status as (typeof ORDER_STEPS)[number]);
                  return (
                    <div key={o.id} className="border border-slate-200 rounded-xl p-3 text-xs space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-800">{o.id}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full font-semibold ${
                            o.status === 'DELIVERED'
                              ? 'bg-emerald-100 text-emerald-700'
                              : o.status === 'CANCELLED'
                              ? 'bg-red-100 text-red-700'
                              : 'bg-orange-100 text-orange-700'
                          }`}
                        >
                          {o.status}
                        </span>
                      </div>
                      <div className="text-slate-600">
                        {o.restaurant_name} • ₹{o.total} • ETA {o.eta_minutes}m
                      </div>
                      {o.status !== 'CANCELLED' && (
                        <div className="grid grid-cols-5 gap-1 pt-1">
                          {ORDER_STEPS.map((st, idx) => (
                            <div
                              key={st}
                              className={`h-1.5 rounded-full ${
                                idx <= stepIdx ? 'bg-orange-500' : 'bg-slate-200'
                              }`}
                              title={st}
                            />
                          ))}
                        </div>
                      )}
                      {(o.status === 'PLACED' || o.status === 'ACCEPTED') && token && (
                        <button
                          onClick={async () => {
                            await fetch(`/api/orders/${o.id}/cancel`, {
                              method: 'POST',
                              headers: { Authorization: `Bearer ${token}` },
                            });
                          }}
                          className="text-red-600 hover:underline font-medium"
                        >
                          Cancel Order
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
      </main>

      {/* Profile & MCP Token Modal */}
      {showProfileModal && user && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg">User Profile & MCP Token</h3>
              <button onClick={() => setShowProfileModal(false)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveProfile} className="space-y-3 text-sm">
              <div>
                <label className="block font-medium mb-1">Name</label>
                <input
                  value={user.name}
                  onChange={(e) => setUser({ ...user, name: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">City</label>
                  <select
                    value={user.city}
                    onChange={(e) => setUser({ ...user, city: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                  >
                    {CITIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Diet</label>
                  <select
                    value={user.diet}
                    onChange={(e) => setUser({ ...user, diet: e.target.value as Diet })}
                    className="w-full px-3 py-2 border rounded-lg"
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
                  className="w-full px-3 py-2 border rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Default Budget (₹)</label>
                <input
                  type="number"
                  value={user.budget}
                  onChange={(e) => setUser({ ...user, budget: Number(e.target.value) })}
                  className="w-full px-3 py-2 border rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Allergens</label>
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
                            allergens: active
                              ? user.allergens.filter((x) => x !== al)
                              : [...user.allergens, al],
                          })
                        }
                        className={`px-2.5 py-1 rounded-full text-xs border ${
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
              <button type="submit" className="w-full py-2 rounded-xl bg-orange-500 text-white font-semibold">
                Save Profile
              </button>
            </form>

            {/* MCP Bearer Token box */}
            <div className="pt-3 border-t border-slate-200 space-y-2">
              <div className="text-xs font-semibold text-slate-700">Your MCP Bearer Token (for Cursor / Claude / Inspector)</div>
              <div className="flex items-center gap-2">
                <code className="flex-1 text-xs bg-slate-100 p-2 rounded-lg truncate">{token}</code>
                <button
                  onClick={() => {
                    if (token) navigator.clipboard.writeText(token);
                    setCopiedToken(true);
                    setTimeout(() => setCopiedToken(false), 1500);
                  }}
                  className="px-2.5 py-2 rounded-lg border text-xs flex items-center gap-1"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copiedToken ? 'Copied!' : 'Copy'}
                </button>
              </div>
              <p className="text-xs text-slate-500">
                MCP Endpoint: <code>{window.location.origin}/mcp</code>
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Auth Modal */}
      {showAuthModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg">{authMode === 'login' ? 'Sign In' : 'Create Account'}</h3>
              <button onClick={() => setShowAuthModal(false)} className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            {authError && <div className="text-xs text-red-600 bg-red-50 p-2 rounded-lg">{authError}</div>}
            <form onSubmit={handleAuthSubmit} className="space-y-3 text-sm">
              {authMode === 'signup' && (
                <input
                  placeholder="Full Name"
                  value={authForm.name}
                  onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg"
                />
              )}
              <input
                type="email"
                required
                placeholder="Email"
                value={authForm.email}
                onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg"
              />
              <input
                type="password"
                required
                placeholder="Password (min 6 chars)"
                value={authForm.password}
                onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg"
              />
              <button type="submit" className="w-full py-2 rounded-xl bg-orange-500 text-white font-semibold">
                {authMode === 'login' ? 'Log In' : 'Sign Up'}
              </button>
            </form>
            <button
              onClick={() => setAuthMode(authMode === 'login' ? 'signup' : 'login')}
              className="text-xs text-orange-600 hover:underline w-full text-center"
            >
              {authMode === 'login' ? 'Need an account? Sign up' : 'Already have an account? Log in'}
            </button>
          </div>
        </div>
      )}

      {/* Group Order Modal */}
      {groupOrderId && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg">Group Order ({groupOrderId})</h3>
              <button
                onClick={() => {
                  setGroupOrderId(null);
                  window.history.replaceState({}, '', '/');
                }}
                className="p-1 text-slate-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="text-xs bg-slate-100 p-2 rounded-lg break-all">
              Share link: <code>{window.location.origin}/?group={groupOrderId}</code>
            </div>
            <form onSubmit={addGroupItem} className="flex gap-2 text-sm">
              <input
                required
                placeholder="Friend name"
                value={groupGuestName}
                onChange={(e) => setGroupGuestName(e.target.value)}
                className="flex-1 px-2.5 py-1.5 border rounded-lg"
              />
              <input
                required
                placeholder="Dish ID (e.g. D0001)"
                value={groupDishId}
                onChange={(e) => setGroupDishId(e.target.value)}
                className="w-28 px-2.5 py-1.5 border rounded-lg"
              />
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-slate-800 text-white">
                Add
              </button>
            </form>
            <div className="space-y-1 max-h-40 overflow-y-auto text-xs">
              {groupData?.items?.map((it) => (
                <div key={it.id} className="flex justify-between py-1 border-b">
                  <span>
                    <strong>{it.participant_name}</strong>: {it.quantity}× {it.dish_name}
                  </span>
                  <span>₹{it.price * it.quantity}</span>
                </div>
              ))}
            </div>
            {token && (
              <button
                onClick={importGroupToCart}
                className="w-full py-2 rounded-xl bg-orange-500 text-white font-semibold text-sm"
              >
                Import Group Items to My Cart
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
