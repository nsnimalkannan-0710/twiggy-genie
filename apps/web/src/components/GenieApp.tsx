'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CartData,
  ChatMessage,
  Diet,
  OrderData,
  PreviewData,
  ToolTrace,
  UserProfile,
} from '@/lib/types';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
const TOKEN_KEY = 'twiggy_genie_token';
const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];
const ALLERGEN_OPTIONS = ['peanut', 'dairy', 'gluten', 'soy', 'tree_nut', 'egg', 'shellfish'];
const LIFECYCLE = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];

const QUICK_PROMPTS = [
  "Order something spicy under 300 in 30 minutes, no peanuts",
  'Get me a light jain lunch',
  'I want prawn curry',
  'Something nice',
  'Order 10 paneer biryanis for the office',
  'Make it two',
  'Order from Spice House 7, whatever they recommend',
];

function parseSseChunk(
  buffer: string,
  onEvent: (event: string, data: unknown) => void,
): string {
  const blocks = buffer.split('\n\n');
  const remainder = blocks.pop() ?? '';
  for (const block of blocks) {
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) eventName = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length > 0) {
      try {
        onEvent(eventName, JSON.parse(dataLines.join('\n')));
      } catch {
        onEvent(eventName, { text: dataLines.join('\n') });
      }
    }
  }
  return remainder;
}

export default function GenieApp() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [agentMode, setAgentMode] = useState<{ provider: string; model: string } | null>(null);
  const [authTab, setAuthTab] = useState<'login' | 'signup'>('signup');
  const [authError, setAuthError] = useState<string | null>(null);
  const [busyAuth, setBusyAuth] = useState(false);

  // Auth form
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [diet, setDiet] = useState<Diet>('veg');
  const [allergens, setAllergens] = useState<string[]>(['peanut']);
  const [defaultBudget, setDefaultBudget] = useState('500');

  // Workspace state
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [cart, setCart] = useState<CartData | null>(null);
  const [orders, setOrders] = useState<OrderData[]>([]);
  const [sideTab, setSideTab] = useState<'cart' | 'orders'>('cart');
  const [pendingPreview, setPendingPreview] = useState<PreviewData | null>(null);
  const [sideError, setSideError] = useState<string | null>(null);
  const [showProfile, setShowProfile] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [editCity, setEditCity] = useState('Bengaluru');
  const [editDiet, setEditDiet] = useState<Diet>('veg');
  const [editAllergens, setEditAllergens] = useState<string[]>([]);
  const [editBudget, setEditBudget] = useState('');

  const chatEndRef = useRef<HTMLDivElement>(null);

  const authHeaders = useCallback(
    (overrideToken?: string) => ({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${overrideToken ?? token}`,
    }),
    [token],
  );

  const fetchCartAndOrders = useCallback(
    async (tok: string) => {
      try {
        const [cartRes, ordersRes] = await Promise.all([
          fetch(`${API_BASE}/api/cart`, { headers: { Authorization: `Bearer ${tok}` } }),
          fetch(`${API_BASE}/api/orders`, { headers: { Authorization: `Bearer ${tok}` } }),
        ]);
        if (cartRes.ok) setCart(await cartRes.json());
        if (ordersRes.ok) {
          const j = await ordersRes.json();
          setOrders(j.orders ?? []);
        }
      } catch {
        // Silent retry on next poll
      }
    },
    [],
  );

  useEffect(() => {
    fetch(`${API_BASE}/api/chat/status`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setAgentMode(d))
      .catch(() => undefined);

    const saved = typeof window !== 'undefined' ? window.localStorage.getItem(TOKEN_KEY) : null;
    if (saved) {
      fetch(`${API_BASE}/api/auth/me`, { headers: { Authorization: `Bearer ${saved}` } })
        .then(async (res) => {
          if (!res.ok) {
            window.localStorage.removeItem(TOKEN_KEY);
            return;
          }
          const data = await res.json();
          setToken(saved);
          setUser(data.user);
          await fetchCartAndOrders(saved);
        })
        .catch(() => undefined);
    }
  }, [fetchCartAndOrders]);

  // Poll orders for live status simulator updates
  useEffect(() => {
    if (!token) return;
    const hasActiveOrder = orders.some(
      (o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED',
    );
    if (!hasActiveOrder && sideTab !== 'orders') return;
    const id = setInterval(() => {
      fetchCartAndOrders(token);
    }, 4000);
    return () => clearInterval(id);
  }, [token, orders, sideTab, fetchCartAndOrders]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming]);

  const toggleAllergen = (item: string) => {
    setAllergens((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item],
    );
  };

  const handleSessionStart = async (tok: string, profile: UserProfile) => {
    window.localStorage.setItem(TOKEN_KEY, tok);
    setToken(tok);
    setUser(profile);
    setPendingPreview(null);
    setMessages([
      {
        id: 'welcome',
        role: 'assistant',
        content: `Hi ${profile.name}! I'm Twiggy Genie. Your guardrails are active (${profile.diet}${
          profile.allergens.length ? `, avoiding ${profile.allergens.join(', ')}` : ''
        }, ${profile.city}). What would you like to eat today?`,
      },
    ]);
    await fetchCartAndOrders(tok);
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setBusyAuth(true);
    try {
      const endpoint = authTab === 'signup' ? '/api/auth/signup' : '/api/auth/login';
      const body =
        authTab === 'signup'
          ? {
              email,
              password,
              name: name || email.split('@')[0] || 'Foodie',
              city,
              diet,
              allergens,
              ...(defaultBudget ? { defaultBudget: Number(defaultBudget) } : {}),
            }
          : { email, password };
      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) {
        setAuthError(json.error?.message || 'Authentication failed.');
        return;
      }
      await handleSessionStart(json.token, json.user);
    } catch {
      setAuthError(`Could not reach API at ${API_BASE}. Make sure the API server is running.`);
    } finally {
      setBusyAuth(false);
    }
  };

  const handleQuickDemo = async () => {
    setAuthError(null);
    setBusyAuth(true);
    try {
      const res = await fetch(`${API_BASE}/api/eval/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          diet,
          allergens,
          city,
          ...(defaultBudget ? { budget: Number(defaultBudget) } : {}),
          name: 'Demo Foodie',
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setAuthError(json.error?.message || 'Failed to create demo user.');
        return;
      }
      await handleSessionStart(json.token, json.user);
    } catch {
      setAuthError(`Could not reach API at ${API_BASE}. Start the API server first.`);
    } finally {
      setBusyAuth(false);
    }
  };

  const handleLogout = async () => {
    if (token) {
      await fetch(`${API_BASE}/api/auth/logout`, {
        method: 'POST',
        headers: authHeaders(),
      }).catch(() => undefined);
    }
    window.localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setUser(null);
    setCart(null);
    setOrders([]);
    setMessages([]);
    setPendingPreview(null);
    setShowProfile(false);
  };

  const openProfileEditor = () => {
    if (!user) return;
    setEditCity(user.city);
    setEditDiet(user.diet);
    setEditAllergens(user.allergens);
    setEditBudget(user.defaultBudget ? String(user.defaultBudget) : '');
    setShowProfile((prev) => !prev);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setProfileSaving(true);
    setSideError(null);
    try {
      const res = await fetch(`${API_BASE}/api/auth/me`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({
          city: editCity,
          diet: editDiet,
          allergens: editAllergens,
          defaultBudget: editBudget.trim() ? Number(editBudget) : null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setSideError(json.error?.message || 'Failed to update profile.');
        return;
      }
      setUser(json.user);
      setShowProfile(false);
      await fetchCartAndOrders(token);
    } finally {
      setProfileSaving(false);
    }
  };

  const sendMessage = async (
    text: string,
    opts?: { confirmHighValue?: boolean; confirmationIdOverride?: string | null },
  ) => {
    const trimmed = text.trim();
    if (!trimmed || !token || streaming) return;

    const userMsg: ChatMessage = { id: `u_${Date.now()}`, role: 'user', content: trimmed };
    const assistantId = `a_${Date.now() + 1}`;
    const historyPayload = [...messages.filter((m) => m.id !== 'welcome'), userMsg].map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [
      ...prev,
      userMsg,
      { id: assistantId, role: 'assistant', content: '', toolTraces: [], preview: null },
    ]);
    setInput('');
    setStreaming(true);
    setSideError(null);

    try {
      const res = await fetch(`${API_BASE}/api/chat`, {
        method: 'POST',
        headers: {
          ...authHeaders(),
          Accept: 'text/event-stream',
        },
        body: JSON.stringify({
          messages: historyPayload,
          pendingConfirmationId:
            opts?.confirmationIdOverride !== undefined
              ? opts.confirmationIdOverride
              : pendingPreview?.confirmationId ?? null,
          confirmHighValue: opts?.confirmHighValue,
        }),
      });

      if (!res.ok || !res.body) {
        const errText = await res.text();
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, content: `Error: ${errText || res.statusText}` } : m,
          ),
        );
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let sawOrderPlaced = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        buf = parseSseChunk(buf, (event, raw) => {
          const data = raw as Record<string, any>;
          if (event === 'mode') {
            setAgentMode({ provider: data.provider, model: data.model });
          } else if (event === 'tool_result') {
            const trace = raw as ToolTrace;
            if (trace.name === 'place_order' && !trace.isError) {
              sawOrderPlaced = true;
              setPendingPreview(null);
            }
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, toolTraces: [...(m.toolTraces ?? []), trace] }
                  : m,
              ),
            );
          } else if (event === 'preview') {
            const pv = raw as PreviewData;
            setPendingPreview(pv);
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, preview: pv } : m)),
            );
          } else if (event === 'token') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: m.content + (data.text ?? '') } : m,
              ),
            );
          } else if (event === 'cart') {
            setCart(raw as CartData);
          } else if (event === 'error') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, content: m.content || `Error: ${data.message ?? 'Agent failed.'}` }
                  : m,
              ),
            );
          }
        });
      }

      if (sawOrderPlaced) {
        setSideTab('orders');
      }
      await fetchCartAndOrders(token);
    } catch {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId ? { ...m, content: 'Network error communicating with Genie API.' } : m,
        ),
      );
    } finally {
      setStreaming(false);
    }
  };

  const handleQtyChange = async (dishId: string, nextQty: number) => {
    if (!token) return;
    setSideError(null);
    const res = await fetch(`${API_BASE}/api/cart/items/${dishId}`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ quantity: Math.max(0, nextQty) }),
    });
    const json = await res.json();
    if (!res.ok) {
      setSideError(json.error?.message || 'Unable to update item.');
      return;
    }
    setCart(json);
    setPendingPreview(null);
  };

  const handlePreviewFromCart = async () => {
    if (!token) return;
    setSideError(null);
    const res = await fetch(`${API_BASE}/api/orders/preview`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({}),
    });
    const json = await res.json();
    if (!res.ok) {
      setSideError(json.error?.message || 'Cannot preview order.');
      return;
    }
    setPendingPreview(json);
    setMessages((prev) => [
      ...prev,
      {
        id: `pv_${Date.now()}`,
        role: 'assistant',
        content: `Order preview ready from **${json.restaurant.name}**: total **₹${json.pricing.total}**, ETA **${json.etaMinutes} min**. Click confirm below or reply **"yes"**.`,
        preview: json,
      },
    ]);
  };

  const handleCancelOrder = async (orderId: string) => {
    if (!token) return;
    setSideError(null);
    const res = await fetch(`${API_BASE}/api/orders/${orderId}/cancel`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ reason: 'Cancelled from Genie web UI' }),
    });
    const json = await res.json();
    if (!res.ok) {
      setSideError(json.error?.message || 'Unable to cancel order.');
      return;
    }
    await fetchCartAndOrders(token);
  };

  if (!token || !user) {
    return (
      <main className="auth-wrap">
        <section className="auth-card">
          <div className="brand" style={{ fontSize: '1.25rem' }}>
            <span className="brand-badge">🍛</span>
            <span>Twiggy Genie</span>
          </div>
          <p className="muted">
            Safe AI food ordering over Streamable HTTP MCP with code-enforced diet, allergen,
            closed-restaurant, and confirmation guardrails.
          </p>

          <div className="tabs">
            <button
              type="button"
              className={`tab ${authTab === 'signup' ? 'active' : ''}`}
              onClick={() => setAuthTab('signup')}
            >
              Sign Up
            </button>
            <button
              type="button"
              className={`tab ${authTab === 'login' ? 'active' : ''}`}
              onClick={() => setAuthTab('login')}
            >
              Log In
            </button>
          </div>

          <form onSubmit={handleAuthSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {authTab === 'signup' && (
              <div className="field">
                <label htmlFor="name">Name</label>
                <input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Aarav" />
              </div>
            )}
            <div className="field">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
              />
            </div>

            {authTab === 'signup' && (
              <>
                <div className="grid-2">
                  <div className="field">
                    <label htmlFor="city">City</label>
                    <select id="city" value={city} onChange={(e) => setCity(e.target.value)}>
                      {CITIES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="diet">Diet</label>
                    <select id="diet" value={diet} onChange={(e) => setDiet(e.target.value as Diet)}>
                      <option value="veg">Veg</option>
                      <option value="jain">Jain</option>
                      <option value="eggetarian">Eggetarian</option>
                      <option value="nonveg">Non-Veg</option>
                    </select>
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="budget">Default Budget (₹)</label>
                  <input
                    id="budget"
                    type="number"
                    min={50}
                    value={defaultBudget}
                    onChange={(e) => setDefaultBudget(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Allergens to Block</label>
                  <div className="badges">
                    {ALLERGEN_OPTIONS.map((a) => (
                      <button
                        key={a}
                        type="button"
                        className={`pill ${allergens.includes(a) ? 'danger' : ''}`}
                        onClick={() => toggleAllergen(a)}
                      >
                        {allergens.includes(a) ? '✕ ' : ''}{a}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {authError && <div className="error-banner">{authError}</div>}

            <button type="submit" className="btn btn-primary" disabled={busyAuth}>
              {busyAuth ? 'Please wait...' : authTab === 'signup' ? 'Create Account' : 'Log In'}
            </button>
          </form>

          <button type="button" className="btn" disabled={busyAuth} onClick={handleQuickDemo}>
            Instant Demo User (via POST /api/eval/token)
          </button>
        </section>
      </main>
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-badge">🍛</span>
          <span>Twiggy Genie</span>
        </div>
        <div className="badges">
          <span className="pill accent">
            {agentMode ? `${agentMode.provider} · ${agentMode.model}` : 'MCP'}
          </span>
          <span className="pill ok">Diet: {user.diet}</span>
          <span className="pill">{user.city}</span>
          {user.allergens.length > 0 && (
            <span className="pill danger">No: {user.allergens.join(', ')}</span>
          )}
          <button type="button" className="btn btn-sm" onClick={openProfileEditor}>
            Edit Profile
          </button>
          <button type="button" className="btn btn-sm" onClick={handleLogout}>
            Sign Out
          </button>
        </div>
      </header>

      {showProfile && (
        <form
          onSubmit={handleSaveProfile}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
            padding: '10px 20px',
            background: 'var(--bg-card)',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <label className="muted">
            City{' '}
            <select
              value={editCity}
              onChange={(e) => setEditCity(e.target.value)}
              style={{ marginLeft: 4, background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 6, padding: '4px 8px' }}
            >
              {CITIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="muted">
            Diet{' '}
            <select
              value={editDiet}
              onChange={(e) => setEditDiet(e.target.value as Diet)}
              style={{ marginLeft: 4, background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 6, padding: '4px 8px' }}
            >
              <option value="veg">Veg</option>
              <option value="jain">Jain</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="nonveg">Non-Veg</option>
            </select>
          </label>
          <label className="muted">
            Budget ₹{' '}
            <input
              type="number"
              min={50}
              value={editBudget}
              onChange={(e) => setEditBudget(e.target.value)}
              style={{ width: 90, marginLeft: 4, background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 6, padding: '4px 8px' }}
            />
          </label>
          <div className="badges">
            {ALLERGEN_OPTIONS.map((a) => (
              <button
                key={a}
                type="button"
                className={`pill ${editAllergens.includes(a) ? 'danger' : ''}`}
                onClick={() =>
                  setEditAllergens((prev) =>
                    prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a],
                  )
                }
              >
                {editAllergens.includes(a) ? '✕ ' : ''}{a}
              </button>
            ))}
          </div>
          <button type="submit" className="btn btn-primary btn-sm" disabled={profileSaving}>
            {profileSaving ? 'Saving...' : 'Save'}
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setShowProfile(false)}>
            Cancel
          </button>
        </form>
      )}

      <div className="workspace">
        <section className="chat-pane">
          <div className="chat-messages">
            {messages.map((m) => (
              <div key={m.id} className={`msg ${m.role}`}>
                {m.toolTraces && m.toolTraces.length > 0 && (
                  <div className="tool-trace-list">
                    {m.toolTraces.map((tc) => (
                      <details key={tc.id} className={`tool-card ${tc.isError ? 'error' : ''}`}>
                        <summary>
                          <span>
                            <strong>{tc.name}</strong>
                          </span>
                          <span className={`pill ${tc.isError ? 'danger' : 'ok'}`}>
                            {tc.isError ? 'blocked' : 'ok'}
                          </span>
                        </summary>
                        <pre>{JSON.stringify({ args: tc.args, result: tc.result }, null, 2)}</pre>
                      </details>
                    ))}
                  </div>
                )}
                <div>{m.content || (streaming && m.role === 'assistant' ? 'Thinking...' : '')}</div>

                {m.preview && pendingPreview?.confirmationId === m.preview.confirmationId && (
                  <div className="preview-card">
                    <h4>
                      Order Preview · {m.preview.restaurant.name} ({m.preview.etaMinutes} min ETA)
                    </h4>
                    <div className="muted">
                      {m.preview.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                    </div>
                    <div className="price-row total">
                      <span>Final Payable Total</span>
                      <span>₹{m.preview.pricing.total}</span>
                    </div>
                    {m.preview.requiresHighValueConfirmation && (
                      <div className="warn-box">
                        High-value order above ₹2,000. Explicit confirmation is required.
                      </div>
                    )}
                    <div className="preview-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={streaming}
                        onClick={() =>
                          sendMessage('yes confirm', {
                            confirmHighValue: m.preview!.requiresHighValueConfirmation,
                            confirmationIdOverride: m.preview!.confirmationId,
                          })
                        }
                      >
                        {m.preview.requiresHighValueConfirmation
                          ? 'Confirm High-Value Order'
                          : 'Confirm & Place Order'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={streaming}
                        onClick={() => setPendingPreview(null)}
                      >
                        Keep Editing
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>

          <div className="quick-prompts">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                className="chip"
                disabled={streaming}
                onClick={() => sendMessage(q)}
              >
                {q}
              </button>
            ))}
          </div>

          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input);
            }}
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder='Ask Genie... e.g. "spicy veg dinner under 300 in 30 min, no peanuts"'
              disabled={streaming}
            />
            <button type="submit" className="btn btn-primary" disabled={streaming || !input.trim()}>
              {streaming ? 'Sending...' : 'Send'}
            </button>
          </form>
        </section>

        <aside className="side-pane">
          <div className="tabs">
            <button
              type="button"
              className={`tab ${sideTab === 'cart' ? 'active' : ''}`}
              onClick={() => setSideTab('cart')}
            >
              Cart ({cart?.items.reduce((s, i) => s + i.quantity, 0) ?? 0})
            </button>
            <button
              type="button"
              className={`tab ${sideTab === 'orders' ? 'active' : ''}`}
              onClick={() => setSideTab('orders')}
            >
              Orders ({orders.length})
            </button>
          </div>

          <div className="side-content">
            {sideError && <div className="error-banner">{sideError}</div>}

            {sideTab === 'cart' ? (
              !cart || cart.isEmpty ? (
                <div className="card">
                  <p className="muted">Your cart is empty. Ask Genie to search safe dishes for you.</p>
                </div>
              ) : (
                <>
                  <div className="card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong>{cart.restaurant?.name}</strong>
                      <span className="pill accent">{cart.etaMinutes} min</span>
                    </div>
                    <div className="muted" style={{ marginTop: 4 }}>{cart.deliveryAddress}</div>
                    <div style={{ marginTop: 10 }}>
                      {cart.items.map((item) => (
                        <div key={item.dishId} className="cart-item">
                          <div>
                            <div style={{ fontSize: '0.88rem', fontWeight: 500 }}>{item.name}</div>
                            <div className="muted">₹{item.unitPrice} each</div>
                          </div>
                          <div className="qty-controls">
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => handleQtyChange(item.dishId, item.quantity - 1)}
                            >
                              −
                            </button>
                            <span style={{ minWidth: 18, textAlign: 'center' }}>{item.quantity}</span>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => handleQtyChange(item.dishId, item.quantity + 1)}
                            >
                              +
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="card">
                    <div className="price-row">
                      <span>Subtotal</span>
                      <span>₹{cart.pricing.subtotal}</span>
                    </div>
                    <div className="price-row">
                      <span>Packaging</span>
                      <span>₹{cart.pricing.packagingFee}</span>
                    </div>
                    <div className="price-row">
                      <span>Delivery</span>
                      <span>₹{cart.pricing.deliveryFee}</span>
                    </div>
                    <div className="price-row">
                      <span>GST (5%)</span>
                      <span>₹{cart.pricing.gst}</span>
                    </div>
                    <div className="price-row total">
                      <span>Total</span>
                      <span>₹{cart.pricing.total}</span>
                    </div>
                    {cart.warnings.map((w) => (
                      <div key={w} className="warn-box">{w}</div>
                    ))}
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ width: '100%', marginTop: 12 }}
                      onClick={handlePreviewFromCart}
                    >
                      Preview Order
                    </button>
                  </div>
                </>
              )
            ) : orders.length === 0 ? (
              <div className="card">
                <p className="muted">No orders yet. Confirmed orders appear here with live status updates.</p>
              </div>
            ) : (
              orders.map((order) => {
                const currentIdx = LIFECYCLE.indexOf(order.status);
                return (
                  <div key={order.orderId} className="card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong>{order.restaurant.name}</strong>
                      <span
                        className={`pill ${
                          order.status === 'CANCELLED'
                            ? 'danger'
                            : order.status === 'DELIVERED'
                              ? 'ok'
                              : 'accent'
                        }`}
                      >
                        {order.status}
                      </span>
                    </div>
                    <div className="muted" style={{ marginTop: 4 }}>
                      ID: {order.orderId.slice(0, 12)}… · ₹{order.pricing.total} · ETA {order.etaMinutes} min
                    </div>
                    <div className="muted" style={{ marginTop: 4 }}>
                      {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                    </div>
                    {order.status !== 'CANCELLED' && (
                      <div className="lifecycle-steps">
                        {LIFECYCLE.map((step, idx) => (
                          <span
                            key={step}
                            className={`step-dot ${
                              idx < currentIdx ? 'done' : idx === currentIdx ? 'active' : ''
                            }`}
                          >
                            {step.replace(/_/g, ' ')}
                          </span>
                        ))}
                      </div>
                    )}
                    {order.cancellable && (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        style={{ marginTop: 10 }}
                        onClick={() => handleCancelOrder(order.orderId)}
                      >
                        Cancel Order
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
