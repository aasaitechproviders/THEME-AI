/**
 * Stylora — Frontend (single file)
 * Public site  : /            theme gallery
 *                /t/:slug     theme page → upload photo → generate
 *                /my          my photos
 *                /request     create a theme (full details) → admin approves
 * Admin panel  : /admin, /admin/themes, /admin/customers, /admin/generations,
 *                /admin/requests, /admin/costs, /admin/settings
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import './App.css';

// ════════════════════════════════════════════════════════════════════════════
// CONFIG + API
// ════════════════════════════════════════════════════════════════════════════
// API URL: set in public/config.js (editable after build) or REACT_APP_API_URL at build time
const RUNTIME_API = (typeof window !== 'undefined' && window.THEME_AI_CONFIG && window.THEME_AI_CONFIG.API_URL) || '';
export const API = (RUNTIME_API && !RUNTIME_API.includes('YOUR-LAMBDA') ? RUNTIME_API : (process.env.REACT_APP_API_URL || '')).replace(/\/+$/, '');
const API_MISSING = !API;
const USER_TOKEN_KEY  = 'tai_token';
const ADMIN_TOKEN_KEY = 'tai_admin_token';

async function api(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  let res, json;
  try {
    res  = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    json = await res.json();
  } catch {
    const e = new Error('Network error — please check your connection and try again.');
    e.status = 0;
    throw e;
  }
  if (!res.ok || !json?.success) {
    const e = new Error(json?.error || `Request failed (${res.status})`);
    e.status = res.status;
    throw e;
  }
  return json.data;
}

// ════════════════════════════════════════════════════════════════════════════
// UTILS
// ════════════════════════════════════════════════════════════════════════════
function readImageFile(file, { maxPx = 1600, quality = 0.9, png = false } = {}) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) return reject(new Error('Please choose a photo (JPG or PNG).'));
    if (file.size > 30 * 1024 * 1024) return reject(new Error('That file is too large (max 30 MB).'));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const w0 = img.naturalWidth, h0 = img.naturalHeight;
      const s  = Math.min(1, maxPx / Math.max(w0, h0));
      const w  = Math.round(w0 * s), h = Math.round(h0 * s);
      const c  = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      if (!png) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); }
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve({ dataUrl: png ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', quality), width: w, height: h, origW: w0, origH: h0 });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read this photo. Please try a JPG or PNG.')); };
    img.src = url;
  });
}
function b64ToBlob(b64, type = 'image/jpeg') {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type });
}
function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
const fmtNum = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(n || 0));
const fmtDate = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
function timeAgo(d) {
  if (!d) return '—';
  const s = Math.floor((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  if (s < 86400 * 30) return Math.floor(s / 86400) + 'd ago';
  return new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}
function useDebounced(value, ms = 350) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

// ════════════════════════════════════════════════════════════════════════════
// ROUTER (tiny pushState router)
// ════════════════════════════════════════════════════════════════════════════
const RouterCtx = createContext(null);
const useRouter = () => useContext(RouterCtx);

function RouterProvider({ children }) {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const on = () => setPath(window.location.pathname);
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  const navigate = useCallback((to, { replace = false } = {}) => {
    if (to !== window.location.pathname) window.history[replace ? 'replaceState' : 'pushState']({}, '', to);
    setPath(to);
    window.scrollTo(0, 0);
  }, []);
  return <RouterCtx.Provider value={{ path, navigate }}>{children}</RouterCtx.Provider>;
}

function Link({ to, children, ...rest }) {
  const { navigate } = useRouter();
  return (
    <a href={to} {...rest} onClick={(e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      rest.onClick?.(e);
      navigate(to);
    }}>{children}</a>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// SHARED UI
// ════════════════════════════════════════════════════════════════════════════
function Toast({ toast, onDone }) {
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(onDone, toast.type === 'error' ? 5000 : 3000);
    return () => clearTimeout(t);
  }, [toast, onDone]);
  if (!toast) return null;
  return <div key={toast.id} className={`toast toast-${toast.type}`} onClick={onDone}>{toast.msg}</div>;
}
function Spinner({ size = 22 }) { return <span className="spinner" style={{ width: size, height: size }} />; }
function Modal({ onClose, children, wide }) {
  useEffect(() => {
    const on = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', on);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', on); document.body.style.overflow = ''; };
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`}>
        <button className="modal-x" onClick={onClose} aria-label="Close">×</button>
        {children}
      </div>
    </div>
  );
}
function Avatar({ src, name, size = 32 }) {
  const [bad, setBad] = useState(false);
  if (src && !bad) return <img className="avatar" src={src} alt="" width={size} height={size} style={{ width: size, height: size }} referrerPolicy="no-referrer" onError={() => setBad(true)} />;
  return <span className="avatar avatar-ph" style={{ width: size, height: size, fontSize: size * 0.42 }}>{(name || '?').trim().charAt(0).toUpperCase()}</span>;
}

// ════════════════════════════════════════════════════════════════════════════
// ROOT
// ════════════════════════════════════════════════════════════════════════════
export default function App() {
  return <RouterProvider><Root /></RouterProvider>;
}
function Root() {
  const { path } = useRouter();
  return path.startsWith('/admin') ? <AdminApp /> : <PublicApp />;
}

// ════════════════════════════════════════════════════════════════════════════
// PUBLIC APP
// ════════════════════════════════════════════════════════════════════════════
const AppCtx = createContext(null);
const useApp = () => useContext(AppCtx);

function useGoogleIdentity(clientId, onCredential) {
  const cbRef = useRef(onCredential);
  cbRef.current = onCredential;
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!clientId) return;
    let cancelled = false;
    const init = () => {
      if (cancelled || !window.google?.accounts?.id) return;
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: (r) => cbRef.current(r),
        auto_select: true,
        cancel_on_tap_outside: true,
        use_fedcm_for_prompt: true,
        itp_support: true,
      });
      setReady(true);
    };
    if (window.google?.accounts?.id) init();
    else {
      let s = document.getElementById('gsi-client');
      if (!s) {
        s = document.createElement('script');
        s.src = 'https://accounts.google.com/gsi/client';
        s.async = true; s.defer = true; s.id = 'gsi-client';
        document.head.appendChild(s);
      }
      s.addEventListener('load', init);
    }
    return () => { cancelled = true; };
  }, [clientId]);
  return ready;
}

function PublicApp() {
  const { path } = useRouter();
  const [config, setConfig]     = useState(null);
  const [configErr, setConfigErr] = useState('');
  const [token, setToken]       = useState(() => localStorage.getItem(USER_TOKEN_KEY) || '');
  const [user, setUser]         = useState(null);
  const [usage, setUsage]       = useState(null);
  const [toast, setToast]       = useState(null);

  const notify = useCallback((msg, type = 'info') => setToast({ msg, type, id: Date.now() }), []);
  const clearToast = useCallback(() => setToast(null), []);

  const loadConfig = useCallback(() => {
    setConfigErr('');
    api('/public/config').then(setConfig).catch((e) => setConfigErr(e.message));
  }, []);
  useEffect(() => { loadConfig(); }, [loadConfig]);
  useEffect(() => { if (config?.app_name) document.title = `${config.app_name} — AI Photo Editions`; }, [config]);

  const signOut = useCallback(() => {
    localStorage.removeItem(USER_TOKEN_KEY);
    setToken(''); setUser(null); setUsage(null);
    try { window.google?.accounts?.id?.disableAutoSelect(); } catch { /* ignore */ }
  }, []);

  const refreshMe = useCallback(async () => {
    if (!token) return;
    try {
      const d = await api('/me', { token });
      setUser(d.user); setUsage(d.usage);
    } catch (e) {
      if (e.status === 401 || e.status === 403) { signOut(); if (e.status === 403) notify(e.message, 'error'); }
    }
  }, [token, signOut, notify]);
  useEffect(() => { refreshMe(); }, [refreshMe]);

  const onCredential = useCallback(async (resp) => {
    try {
      const d = await api('/auth/google', { method: 'POST', body: { credential: resp.credential } });
      localStorage.setItem(USER_TOKEN_KEY, d.token);
      setToken(d.token); setUser(d.user); setUsage(d.usage);
      notify(`Welcome, ${(d.user.name || '').split(' ')[0] || 'there'}! 👋`, 'success');
    } catch (e) { notify(e.message, 'error'); }
  }, [notify]);

  const gReady = useGoogleIdentity(config?.google_client_id, onCredential);
  useEffect(() => {
    if (gReady && !token) { try { window.google.accounts.id.prompt(); } catch { /* ignore */ } }
  }, [gReady, token]);

  const downloadGen = useCallback(async (gen) => {
    try {
      const d = await api(`/me/generations/${gen.id}/download`, { token });
      saveBlob(b64ToBlob(d.image_b64, d.content_type), d.filename);
    } catch (e) { notify(e.message, 'error'); }
  }, [token, notify]);

  const shareGen = useCallback(async (gen) => {
    const shareUrl = `${window.location.origin}/t/${gen.theme_slug || ''}`;
    try {
      const d = await api(`/me/generations/${gen.id}/download`, { token });
      const file = new File([b64ToBlob(d.image_b64, d.content_type)], d.filename, { type: d.content_type });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: `${gen.theme_name} — ${config?.app_name || ''}`, text: `My ${gen.theme_name} photo ✨ Make yours: ${shareUrl}` });
        return;
      }
      if (navigator.share) { await navigator.share({ title: gen.theme_name, url: shareUrl }); return; }
      await navigator.clipboard.writeText(shareUrl);
      notify('Theme link copied — share it with friends!', 'success');
    } catch (e) { if (e.name !== 'AbortError') notify('Sharing is not available on this device. Use Download instead.', 'info'); }
  }, [token, notify, config]);

  if (API_MISSING) return (
    <div className="pub center-screen">
      <div className="empty"><h2>API URL not set</h2><p>Open <b>config.js</b> in the site root and set <code>API_URL</code> to your Lambda Function URL.</p></div>
    </div>
  );
  if (configErr) return (
    <div className="pub center-screen">
      <div className="empty"><h2>Can't reach the server</h2><p>{configErr}</p><button className="btn btn-primary" onClick={loadConfig}>Retry</button></div>
    </div>
  );
  if (!config) return <div className="pub center-screen"><Spinner size={34} /></div>;

  const ctx = { config, token, user, usage, setUsage, refreshMe, signOut, notify, gReady, downloadGen, shareGen };
  let page;
  if (path === '/' || path === '') page = <HomePage />;
  else if (path.startsWith('/t/')) page = <ThemePage slug={decodeURIComponent(path.slice(3).replace(/\/+$/, ''))} />;
  else if (path.startsWith('/my')) page = <MyPhotosPage />;
  else if (path.startsWith('/request')) page = <RequestPage />;
  else page = <div className="wrap empty"><h2>Page not found</h2><Link className="btn btn-primary" to="/">Browse themes</Link></div>;

  return (
    <AppCtx.Provider value={ctx}>
      <div className="pub">
        <Header />
        <main className="pub-main">{page}</main>
        <Footer />
        <BottomNav />
        <Toast toast={toast} onDone={clearToast} />
      </div>
    </AppCtx.Provider>
  );
}

function GoogleButton({ text = 'continue_with', size = 'large', width = 260, compact = false }) {
  const { gReady } = useApp();
  const ref = useRef(null);
  useEffect(() => {
    if (!gReady || !ref.current) return;
    ref.current.innerHTML = '';
    const opts = { theme: 'filled_black', size, shape: 'pill', text, logo_alignment: 'left' };
    if (width) opts.width = width;
    window.google.accounts.id.renderButton(ref.current, opts);
  }, [gReady, text, size, width]);
  if (!gReady) return compact
    ? <span className="gbtn-ph"><Spinner size={14} /></span>
    : <button className="btn btn-ghost" disabled><Spinner size={16} /> Loading sign-in…</button>;
  return <div ref={ref} className={`gbtn ${compact ? 'gbtn-compact' : ''}`} />;
}

function UsagePill() {
  const { usage } = useApp();
  if (!usage) return null;
  return <span className={`usage-pill ${usage.remaining === 0 ? 'empty' : ''}`} title="Free photos left today">✦ {usage.remaining}/{usage.limit} left today</span>;
}

function Header() {
  const { user, signOut } = useApp();
  const { path } = useRouter();
  const [menu, setMenu] = useState(false);
  const menuRef = useRef(null);
  useEffect(() => {
    if (!menu) return;
    const on = (e) => { if (!menuRef.current?.contains(e.target)) setMenu(false); };
    document.addEventListener('mousedown', on);
    return () => document.removeEventListener('mousedown', on);
  }, [menu]);
  const nav = [['/', 'Themes'], ['/my', 'My Photos'], ['/request', 'Create a theme']];
  return (
    <header className="hdr">
      <div className="wrap hdr-in">
        <Link to="/" className="brand"><img className="brand-logo" src="/logo.png" alt="Stylora" /></Link>
        <nav className="hdr-nav">
          {nav.map(([to, label]) => (
            <Link key={to} to={to} className={(to === '/' ? path === '/' || path.startsWith('/t/') : path.startsWith(to)) ? 'active' : ''}>{label}</Link>
          ))}
        </nav>
        <div className="hdr-right">
          {user ? (
            <>
              <UsagePill />
              <div className="menu-wrap" ref={menuRef}>
                <button className="avatar-btn" onClick={() => setMenu((m) => !m)} aria-label="Account"><Avatar src={user.picture} name={user.name} size={34} /></button>
                {menu && (
                  <div className="menu">
                    <div className="menu-head"><b>{user.name}</b><small>{user.email}</small></div>
                    <Link to="/my" onClick={() => setMenu(false)}>My Photos</Link>
                    <Link to="/request" onClick={() => setMenu(false)}>My themes</Link>
                    <button onClick={() => { setMenu(false); signOut(); }}>Sign out</button>
                  </div>
                )}
              </div>
            </>
          ) : <GoogleButton text="signin" size="medium" width={0} compact />}
        </div>
      </div>
    </header>
  );
}

function BottomNav() {
  const { path } = useRouter();
  const items = [['/', '◈', 'Themes'], ['/my', '▣', 'My Photos'], ['/request', '✚', 'Create']];
  return (
    <nav className="bnav">
      {items.map(([to, icon, label]) => {
        const active = to === '/' ? path === '/' || path.startsWith('/t/') : path.startsWith(to);
        return <Link key={to} to={to} className={active ? 'active' : ''}><span>{icon}</span>{label}</Link>;
      })}
    </nav>
  );
}

function Footer() {
  const { config } = useApp();
  return (
    <footer className="ftr">
      <div className="wrap ftr-in">
        <div><b>{config.app_name}</b> · AI photo editions</div>
        <div className="ftr-small">Your photos are private to you — delete them anytime from My Photos. Upload only photos you have permission to use.</div>
        <div className="ftr-small">© {new Date().getFullYear()} Aasai Tech Providers Pvt. Ltd.</div>
      </div>
    </footer>
  );
}

function SignInCard({ title = 'Sign in to continue', text }) {
  return (
    <div className="signin-card">
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      <GoogleButton />
    </div>
  );
}

// ─── HOME ──────────────────────────────────────────────────────────────────
function HomePage() {
  const { config, user } = useApp();
  const [themes, setThemes] = useState(null);
  const [err, setErr]       = useState('');
  const [q, setQ]           = useState('');
  const [sort, setSort]     = useState('featured');

  useEffect(() => { api('/public/themes').then((d) => setThemes(d.themes)).catch((e) => setErr(e.message)); }, []);

  const list = useMemo(() => {
    if (!themes) return [];
    const s = q.trim().toLowerCase();
    let l = s ? themes.filter((t) => `${t.name} ${t.description} ${t.creator?.name} ${t.creator?.handle}`.toLowerCase().includes(s)) : [...themes];
    if (sort === 'popular') l.sort((a, b) => b.usage_count - a.usage_count);
    if (sort === 'new') l.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    return l;
  }, [themes, q, sort]);

  const fan = (themes || []).filter((t) => t.cover_url).slice(0, 3);

  return (
    <>
      <section className="hero">
        <div className="wrap hero-in">
          <div className="hero-copy">
            <span className="eyebrow">✦ AI photo editions</span>
            <h1>Be the star of <span className="grad">every trend</span></h1>
            <p className="hero-sub">{config.tagline}</p>
            <div className="hero-meta">
              <span>📸 Single or family photo</span>
              <span>🎁 {config.daily_limit} free photos daily</span>
              <span>⚡ Ready in about 30s</span>
            </div>
            <div className="hero-cta">
              <a href="#themes" className="btn btn-primary btn-lg">Pick a theme</a>
              {!user && <GoogleButton />}
            </div>
          </div>
          <div className="hero-fan" aria-hidden="true">
            {fan.map((t, i) => <div key={t.id} className={`fan-card fan-${i}`}><img src={t.cover_url} alt="" /><span>{t.name}</span></div>)}
            {fan.length === 0 && <div className="fan-card fan-1 fan-empty">✦</div>}
          </div>
        </div>
      </section>

      <section className="wrap section" id="themes">
        <div className="section-head">
          <h2>Pick your edition</h2>
          <div className="filters">
            <input className="input search" placeholder="Search themes…" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="chips">
              {[['featured', 'For you'], ['popular', 'Popular'], ['new', 'New']].map(([k, l]) => (
                <button key={k} className={`chip ${sort === k ? 'on' : ''}`} onClick={() => setSort(k)}>{l}</button>
              ))}
            </div>
          </div>
        </div>
        {err && <div className="empty"><p>{err}</p></div>}
        {!themes && !err && <div className="grid">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="tcard skel" />)}</div>}
        {themes && list.length === 0 && <div className="empty"><p>No themes found{q ? ` for “${q}”` : ' yet'}.</p><Link to="/request" className="btn btn-ghost">Create a theme</Link></div>}
        {themes && list.length > 0 && <div className="grid">{list.map((t) => <ThemeCard key={t.id} t={t} />)}</div>}
      </section>

      <section className="wrap section how">
        <h2>How it works</h2>
        <div className="how-grid">
          <div className="how-step"><span>1</span><h4>Pick a theme</h4><p>Vice City, 1960s, Beach, Chinese, Thailand and more — new trends added often.</p></div>
          <div className="how-step"><span>2</span><h4>Upload your photo</h4><p>A clear photo of yourself or your whole family. Faces visible works best.</p></div>
          <div className="how-step"><span>3</span><h4>Get your edition</h4><p>In about 30 seconds you get a themed photo of the same people. Download and share!</p></div>
        </div>
      </section>

      <section className="wrap section">
        <div className="cta-band">
          <div><h3>Don't see the trend you want?</h3><p>Build it yourself — we review it and publish it with your name on it.</p></div>
          <Link to="/request" className="btn btn-primary">Create a theme</Link>
        </div>
      </section>
    </>
  );
}

function DivWrap({ to, children, ...p }) { return <div {...p}>{children}</div>; }
function ThemeCard({ t, preview }) {
  const Wrap = preview ? DivWrap : Link;
  return (
    <Wrap to={`/t/${t.slug}`} className="tcard">
      {t.cover_url ? <img src={t.cover_url} alt={t.name} loading="lazy" /> : <div className="tcard-ph">{t.name.charAt(0)}</div>}
      <div className="tcard-shade" />
      <div className="tcard-badges">
        {t.featured && <span className="badge hot">🔥 Trending</span>}
        {t.is_new && <span className="badge new">NEW</span>}
      </div>
      <div className="tcard-body">
        <h3>{t.name}</h3>
        <div className="tcard-meta">
          {t.creator?.name ? <span className="by"><Avatar src={t.creator.avatar_url} name={t.creator.name} size={18} />by {t.creator.handle ? '@' + t.creator.handle : t.creator.name}</span> : <span />}
          {t.usage_count > 0 && <span className="uses">{fmtNum(t.usage_count)} made</span>}
        </div>
      </div>
    </Wrap>
  );
}

function CreatorCard({ c }) {
  if (!c?.name) return null;
  const inner = (
    <>
      <Avatar src={c.avatar_url} name={c.name} size={42} />
      <div className="creator-txt">
        <small>Theme created by</small>
        <b>{c.name}</b>
        {c.handle && <span>@{c.handle}</span>}
      </div>
      {c.link && <span className="creator-go">↗</span>}
    </>
  );
  return c.link
    ? <a className="creator" href={c.link} target="_blank" rel="noopener noreferrer">{inner}</a>
    : <div className="creator">{inner}</div>;
}

// ─── THEME PAGE (upload + generate) ────────────────────────────────────────
const GEN_MESSAGES = ['Studying the faces…', 'Picking the outfits…', 'Building the scene…', 'Setting up the lights…', 'Colour grading…', 'Adding final touches…'];

function ThemePage({ slug }) {
  const { user, usage, setUsage, token, notify, refreshMe, signOut, downloadGen, shareGen, config } = useApp();
  const [theme, setTheme]   = useState(null);
  const [err, setErr]       = useState('');
  const [photo, setPhoto]   = useState(null);
  const [consent, setConsent] = useState(false);
  const [phase, setPhase]   = useState('pick');   // pick | generating | result
  const [result, setResult] = useState(null);
  const [genErr, setGenErr] = useState('');
  const [drag, setDrag]     = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const fileRef = useRef(null);
  const mainRef = useRef(null);

  const scrollToMain = useCallback((behavior = 'smooth') => {
    if (!mainRef.current) return;
    const hdr = document.querySelector('.hdr');
    const offset = (hdr && getComputedStyle(hdr).position === 'sticky' ? hdr.offsetHeight : 0) + 12;
    const top = mainRef.current.getBoundingClientRect().top + window.scrollY - offset;
    if (Math.abs(window.scrollY - top) > 40) window.scrollTo({ top: Math.max(0, top), behavior });
  }, []);
  useEffect(() => {
    if (phase !== 'pick') scrollToMain(phase === 'result' ? 'auto' : 'smooth');
  }, [phase, scrollToMain]);

  useEffect(() => {
    setTheme(null); setErr(''); setPhase('pick'); setResult(null); setGenErr('');
    api(`/public/themes/${encodeURIComponent(slug)}`).then((d) => setTheme(d.theme)).catch((e) => setErr(e.message));
  }, [slug]);

  useEffect(() => {
    if (phase !== 'generating') return;
    setElapsed(0);
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [phase]);

  const pickFile = async (file) => {
    setGenErr('');
    try {
      const img = await readImageFile(file, { maxPx: 1600, quality: 0.9 });
      if (Math.min(img.origW, img.origH) < 300) throw new Error('This photo is too small. Please use a clearer, bigger photo.');
      setPhoto(img);
    } catch (e) { setGenErr(e.message); }
  };

  const generate = async () => {
    if (!photo || !theme) return;
    if (!consent) { setGenErr('Please confirm you have permission to use this photo.'); return; }
    setGenErr(''); setPhase('generating');
    try {
      const d = await api('/generate', { method: 'POST', token, body: { theme_id: theme.id, image_base64: photo.dataUrl } });
      setResult(d.generation); setUsage(d.usage); setPhase('result');
      notify('Your photo is ready! ✨', 'success');
    } catch (e) {
      setPhase('pick');
      setGenErr(e.message);
      if (e.status === 401) signOut();
      refreshMe();
    }
  };

  if (err) return <div className="wrap empty"><h2>Theme not found</h2><p>{err}</p><Link className="btn btn-primary" to="/">Browse themes</Link></div>;
  if (!theme) return <div className="wrap center-pad"><Spinner size={30} /></div>;

  const remaining = usage?.remaining ?? config.daily_limit;
  const outOfCredits = user && usage && usage.remaining === 0;
  const paused = config.generation_enabled === false;

  return (
    <div className="wrap theme-page">
      <Link to="/" className="back">← All themes</Link>
      <div className="theme-layout">
        <aside className="theme-side">
          <div className="theme-cover">
            {theme.cover_url ? <img src={theme.cover_url} alt={theme.name} /> : <div className="tcard-ph">{theme.name.charAt(0)}</div>}
            <div className="tcard-badges">
              {theme.featured && <span className="badge hot">🔥 Trending</span>}
              {theme.is_new && <span className="badge new">NEW</span>}
            </div>
          </div>
          <h1 className="theme-title">{theme.name}</h1>
          {theme.description && <p className="theme-desc">{theme.description}</p>}
          <CreatorCard c={theme.creator} />
          {theme.usage_count > 0 && <p className="muted small">{fmtNum(theme.usage_count)} photo{theme.usage_count === 1 ? '' : 's'} made with this theme</p>}
        </aside>

        <section className="theme-main" ref={mainRef}>
          {phase === 'result' && result ? (
            <div className="result">
              <div className="result-img"><img src={result.result_url} alt={`${theme.name} result`} onLoad={() => scrollToMain('auto')} /></div>
              <div className="result-actions">
                <button className="btn btn-primary btn-lg" onClick={() => downloadGen(result)}>⬇ Download</button>
                <button className="btn btn-ghost btn-lg" onClick={() => shareGen(result)}>↗ Share</button>
              </div>
              <div className="result-more">
                {remaining > 0
                  ? <button className="btn btn-link" onClick={() => { setPhase('pick'); setResult(null); }}>Make another ({remaining} left today)</button>
                  : <span className="muted">That's all for today — {config.daily_limit} new free photos tomorrow!</span>}
                <Link to="/" className="btn btn-link">Try another theme →</Link>
                <Link to="/my" className="btn btn-link">My Photos</Link>
              </div>
            </div>
          ) : phase === 'generating' ? (
            <div className="generating">
              <div className="gen-photo">
                <img src={photo.dataUrl} alt="" />
                <div className="gen-scan" />
              </div>
              <h3>Creating your {theme.name} photo</h3>
              <p className="gen-msg" key={Math.floor(elapsed / 5)}>{GEN_MESSAGES[Math.floor(elapsed / 5) % GEN_MESSAGES.length]}</p>
              <div className="gen-bar"><div style={{ width: `${Math.min(95, elapsed * 2.6)}%` }} /></div>
              <p className="muted small">{elapsed}s · usually 20–40 seconds. Please keep this page open.</p>
            </div>
          ) : (
            <div className="upload-card">
              <h2>Upload your photo</h2>
              <p className="muted">A clear photo of yourself or your family — faces visible, good light. Up to about 6 people works best.</p>

              <div
                className={`drop ${drag ? 'drag' : ''} ${photo ? 'has' : ''}`}
                onClick={() => fileRef.current?.click()}
                onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files?.[0]) pickFile(e.dataTransfer.files[0]); }}
              >
                {photo ? (
                  <>
                    <img src={photo.dataUrl} alt="Your upload" />
                    <span className="drop-change">Change photo</span>
                  </>
                ) : (
                  <div className="drop-empty">
                    <span className="drop-icon">＋</span>
                    <b>Tap to upload a photo</b>
                    <small>or drag & drop · JPG / PNG</small>
                  </div>
                )}
                <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { if (e.target.files?.[0]) pickFile(e.target.files[0]); e.target.value = ''; }} />
              </div>

              <div className="tips">
                <span>✓ Faces clearly visible</span><span>✓ Good lighting</span><span>✗ No sunglasses / heavy filters</span>
              </div>

              <label className="consent">
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                <span>This is my photo, and everyone in it has agreed to me using it.</span>
              </label>

              {genErr && <div className="alert">{genErr}</div>}

              {paused ? (
                <div className="alert">Generation is paused for a short while. Please check back soon.</div>
              ) : !user ? (
                <SignInCard title="Sign in to generate" text={`One tap with Google — ${config.daily_limit} free photos every day.`} />
              ) : outOfCredits ? (
                <div className="alert alert-soft">You've used today's {usage.limit} free photos. Come back tomorrow for more! ✨</div>
              ) : (
                <>
                  <button className="btn btn-primary btn-lg btn-block" disabled={!photo} onClick={generate}>
                    ✦ Generate my {theme.name} photo
                  </button>
                  <p className="muted small center">{remaining} of {usage?.limit ?? config.daily_limit} free photos left today</p>
                </>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

// ─── MY PHOTOS ─────────────────────────────────────────────────────────────
function MyPhotosPage() {
  const { user, token, notify, downloadGen, shareGen } = useApp();
  const [items, setItems]   = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [view, setView]     = useState(null);

  const load = useCallback(async (skip = 0) => {
    setLoading(true);
    try {
      const d = await api(`/me/generations?skip=${skip}&limit=40`, { token });
      setItems((prev) => (skip ? [...(prev || []), ...d.generations] : d.generations));
      setHasMore(d.has_more);
    } catch (e) { notify(e.message, 'error'); setItems((p) => p || []); }
    setLoading(false);
  }, [token, notify]);

  useEffect(() => { if (user) load(0); }, [user, load]);

  const remove = async (g) => {
    if (!window.confirm('Delete this photo permanently?')) return;
    try {
      await api(`/me/generations/${g.id}`, { method: 'DELETE', token });
      setItems((l) => l.filter((x) => x.id !== g.id)); setView(null);
      notify('Photo deleted', 'success');
    } catch (e) { notify(e.message, 'error'); }
  };

  if (!user) return <div className="wrap section"><SignInCard title="Your photos live here" text="Sign in with Google to see the photos you've created." /></div>;

  return (
    <div className="wrap section">
      <div className="section-head"><h2>My Photos</h2><UsagePill /></div>
      {!items && <div className="grid">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="tcard skel" />)}</div>}
      {items && items.length === 0 && <div className="empty"><p>No photos yet — pick a theme and make your first one!</p><Link to="/" className="btn btn-primary">Browse themes</Link></div>}
      {items && items.length > 0 && (
        <div className="grid">
          {items.map((g) => (
            <button key={g.id} className="tcard photo" onClick={() => setView(g)}>
              <img src={g.result_url} alt={g.theme_name} loading="lazy" />
              <div className="tcard-shade" />
              <div className="tcard-body"><h3>{g.theme_name}</h3><div className="tcard-meta"><span className="uses">{timeAgo(g.created_at)}</span></div></div>
            </button>
          ))}
        </div>
      )}
      {hasMore && <div className="center-pad"><button className="btn btn-ghost" disabled={loading} onClick={() => load(items.length)}>{loading ? 'Loading…' : 'Load more'}</button></div>}

      {view && (
        <Modal onClose={() => setView(null)}>
          <div className="viewer">
            <img src={view.result_url} alt={view.theme_name} />
            <div className="viewer-bar">
              <div><b>{view.theme_name}</b><small>{fmtDate(view.created_at)}</small></div>
              <div className="row gap">
                <button className="btn btn-primary" onClick={() => downloadGen(view)}>⬇ Download</button>
                <button className="btn btn-ghost" onClick={() => shareGen(view)}>↗ Share</button>
                <button className="btn btn-danger-ghost" onClick={() => remove(view)}>Delete</button>
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ─── REQUEST A THEME (customer builds a full theme, admin approves) ────────
const REQ_LABEL = { pending: 'Under review', planned: 'Planned', done: 'Live', rejected: 'Not planned' };
const OUTPUT_SHAPES = [['auto', 'Same as my photo'], ['3:4', 'Portrait 3:4'], ['4:5', 'Portrait 4:5'], ['2:3', 'Portrait 2:3'], ['9:16', 'Story 9:16'], ['1:1', 'Square 1:1'], ['4:3', 'Landscape 4:3'], ['3:2', 'Landscape 3:2'], ['16:9', 'Wide 16:9']];
const LOOK_HINTS = ['Era', 'Outfits', 'Hair & makeup', 'Location', 'Props', 'Lighting', 'Colours', 'Mood'];
const EMPTY_REQUEST = { theme_name: '', description: '', prompt: '', aspect_ratio: 'auto', cover: null, references: [], creator: { name: '', handle: '', link: '', avatar: null }, reference_link: '' };

function PubAssetInput({ value, onChange, kind, label, round, hint }) {
  const { token, notify } = useApp();
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  const pick = async (file) => {
    setBusy(true);
    try {
      const img = await readImageFile(file, { maxPx: kind === 'avatar' ? 400 : 1600, quality: 0.9 });
      const d = await api('/me/upload', { method: 'POST', token, body: { image_base64: img.dataUrl, kind } });
      onChange(d);
    } catch (e) { notify(e.message, 'error'); }
    setBusy(false);
  };
  return (
    <div className="passet">
      {label && <span className="passet-label">{label}</span>}
      <button type="button" className={`passet-box ${round ? 'round' : ''} ${value?.url ? 'has' : ''}`} onClick={() => !busy && ref.current?.click()}>
        {busy ? <Spinner /> : value?.url ? <img src={value.url} alt="" /> : <span className="passet-add">＋{hint && <small>{hint}</small>}</span>}
      </button>
      {value?.url && !busy && <button type="button" className="passet-rm" onClick={() => onChange(null)}>Remove</button>}
      <input ref={ref} type="file" accept="image/*" hidden onChange={(e) => { if (e.target.files?.[0]) pick(e.target.files[0]); e.target.value = ''; }} />
    </div>
  );
}

function RequestPage() {
  const { user, token, notify } = useApp();
  const [form, setForm] = useState(EMPTY_REQUEST);
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [mine, setMine] = useState(null);
  const listRef = useRef(null);
  const promptRef = useRef(null);

  const loadMine = useCallback(() => {
    api('/me/theme-requests', { token }).then((d) => setMine(d.requests)).catch(() => setMine([]));
  }, [token]);
  useEffect(() => { if (user) loadMine(); }, [user, loadMine]);
  useEffect(() => { if (user) setForm((f) => (f.creator.name ? f : { ...f, creator: { ...f.creator, name: user.name || '' } })); }, [user]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const setC = (k, v) => setForm((f) => ({ ...f, creator: { ...f.creator, [k]: v } }));
  const refs = form.references;
  const addHint = (h) => {
    const cur = form.prompt.trimEnd();
    set('prompt', `${cur}${cur ? '\n' : ''}${h}: `);
    setTimeout(() => { const el = promptRef.current; if (el) { el.focus(); el.selectionStart = el.selectionEnd = el.value.length; } }, 0);
  };

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    if (form.theme_name.trim().length < 3) return setErr('Please give your theme a name.');
    if (form.prompt.trim().length < 20) return setErr('Please describe the look in a bit more detail — outfits, place, lighting, mood.');
    if ((form.cover || refs.length) && !rights) return setErr('Please confirm you have the right to share these images.');
    setBusy(true);
    try {
      await api('/theme-requests', { method: 'POST', token, body: form });
      setForm({ ...EMPTY_REQUEST, creator: { ...EMPTY_REQUEST.creator, name: user?.name || '' } });
      setRights(false);
      notify('Theme submitted! We’ll review it and let you know 🙌', 'success');
      loadMine();
      setTimeout(() => listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
    } catch (er) { setErr(er.message); }
    setBusy(false);
  };

  const withdraw = async (r) => {
    if (!window.confirm(`Withdraw "${r.theme_name}"? Its images will be deleted.`)) return;
    try { await api(`/me/theme-requests/${r.id}`, { method: 'DELETE', token }); setMine((l) => l.filter((x) => x.id !== r.id)); notify('Request withdrawn', 'success'); }
    catch (er) { notify(er.message, 'error'); }
  };

  if (!user) return (
    <div className="wrap section narrow">
      <h2>Create a theme</h2>
      <p className="muted">Saw a trend on Instagram or YouTube? Build it here — our team reviews it and publishes it with your name on it.</p>
      <SignInCard title="Sign in to create a theme" />
    </div>
  );

  const preview = { name: form.theme_name || 'Your theme name', cover_url: form.cover?.url || refs[0]?.url || null, creator: { name: form.creator.name, handle: form.creator.handle, avatar_url: form.creator.avatar?.url } };

  return (
    <div className="wrap section">
      <div className="rq-head">
        <span className="eyebrow">✦ Create a theme</span>
        <h1>Build your own edition</h1>
        <p className="muted">Give it a name, describe the look and add a few reference pictures. We check it, test it, and publish it with your name as the creator.</p>
      </div>

      <form className="rq-layout" onSubmit={submit}>
        <div className="rq-col">
          <div className="form-card">
            <h3>Theme details</h3>
            <label>Theme name *<input className="input" maxLength={80} placeholder="e.g. Bollywood 90s, Korean drama, Wild West" value={form.theme_name} onChange={(e) => set('theme_name', e.target.value)} /></label>
            <label>Short description <small className="rq-sub">Shown on the theme card · {form.description.length}/300</small>
              <input className="input" maxLength={300} placeholder="Neon 80s Miami — palm trees, pastel suits, sunset glow" value={form.description} onChange={(e) => set('description', e.target.value)} />
            </label>
            <label>Describe the look * <small className="rq-sub">This guides the AI · {form.prompt.length}/4000</small>
              <div className="rq-hints">{LOOK_HINTS.map((h) => <button type="button" key={h} className="chip" onClick={() => addHint(h)}>＋ {h}</button>)}</div>
              <textarea ref={promptRef} className="input" rows={9} maxLength={4000} value={form.prompt} onChange={(e) => set('prompt', e.target.value)}
                placeholder={'Era, outfits, hair, location, props, lighting, colours and mood.\n\nExample: 1980s Vice City poster style. Neon pink and teal sunset over a Miami beach boulevard with palm trees. Men in pastel linen suits with rolled sleeves and aviators, women in bold 80s dresses with big hair. Retro sports car behind, warm film grain, dramatic rim lighting.'} />
            </label>
            <div className="rq-row">
              <label>Photo shape
                <select className="input" value={form.aspect_ratio} onChange={(e) => set('aspect_ratio', e.target.value)}>
                  {OUTPUT_SHAPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
              <label>Trend link <small className="rq-sub">optional</small>
                <input className="input" type="url" maxLength={400} placeholder="https://instagram.com/reel/…" value={form.reference_link} onChange={(e) => set('reference_link', e.target.value)} />
              </label>
            </div>
          </div>

          <div className="form-card">
            <h3>Creator <small className="rq-sub">shown publicly on the theme</small></h3>
            <div className="rq-creator">
              <PubAssetInput kind="avatar" round value={form.creator.avatar} onChange={(v) => setC('avatar', v)} label="Photo" />
              <div className="rq-creator-fields">
                <label>Name<input className="input" maxLength={80} value={form.creator.name} onChange={(e) => setC('name', e.target.value)} /></label>
                <div className="rq-row">
                  <label>Handle<input className="input" maxLength={60} placeholder="@yourhandle" value={form.creator.handle} onChange={(e) => setC('handle', e.target.value)} /></label>
                  <label>Link<input className="input" type="url" maxLength={400} placeholder="https://instagram.com/…" value={form.creator.link} onChange={(e) => setC('link', e.target.value)} /></label>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="rq-col rq-side">
          <div className="form-card">
            <h3>Images</h3>
            <div className="rq-images">
              <PubAssetInput kind="cover" value={form.cover} onChange={(v) => set('cover', v)} label="Cover" hint="theme card" />
              <div className="rq-refs">
                <span className="passet-label">Style references <small className="rq-sub">up to 4</small></span>
                <div className="rq-refs-grid">
                  {refs.map((r, i) => (
                    <PubAssetInput key={r.key} kind="reference" value={r} onChange={(v) => set('references', v ? refs.map((x, j) => (j === i ? v : x)) : refs.filter((_, j) => j !== i))} />
                  ))}
                  {Array.from({ length: 4 - refs.length }, (_, i) => (
                    <PubAssetInput key={`new-${refs.length + i}`} kind="reference" value={null} hint={i === 0 ? 'add' : ''} onChange={(v) => v && setForm((f) => ({ ...f, references: [...f.references, v].slice(0, 4) }))} />
                  ))}
                </div>
              </div>
            </div>
            <p className="muted small">References show the AI the outfits, scene and colours. Faces in them are never copied — customers' own faces are kept.</p>
          </div>

          <div className="form-card rq-submit">
            <h3>Preview &amp; submit</h3>
            <div className="rq-submit-in">
              <div className="rq-preview"><ThemeCard t={{ ...preview, id: 'preview', slug: '', usage_count: 0, is_new: true }} preview /></div>
              <ul className="rq-check">
                {[
                  [form.theme_name.trim().length >= 3, 'Theme name'],
                  [form.prompt.trim().length >= 20, 'Look described'],
                  [!!form.cover, 'Cover image', true],
                  [refs.length > 0, `Style references (${refs.length}/4)`, true],
                  [!!form.creator.name.trim(), 'Creator name', true],
                ].map(([ok, label, optional]) => (
                  <li key={label} className={ok ? 'ok' : optional ? 'opt' : ''}><span>{ok ? '✓' : optional ? '○' : '•'}</span>{label}{!ok && optional && <small> optional</small>}</li>
                ))}
              </ul>
            </div>
            {(form.cover || refs.length > 0) && (
              <label className="consent">
                <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} />
                <span>I have the right to share these images, and they can be used as style references.</span>
              </label>
            )}
            {err && <div className="alert">{err}</div>}
            <button className="btn btn-primary btn-lg btn-block" disabled={busy}>{busy ? 'Submitting…' : 'Submit theme for review'}</button>
            <p className="muted small center">Our team reviews and tests every theme before it goes live. You'll see the status below.</p>
          </div>
        </div>
      </form>

      <div ref={listRef} className="rq-mine">
        <h2>My themes</h2>
        {!mine && <Spinner />}
        {mine && mine.length === 0 && <p className="muted">Nothing submitted yet.</p>}
        {mine && mine.length > 0 && (
          <div className="req-list">
            {mine.map((r) => (
              <div key={r.id} className="req-item rq-item">
                {r.cover?.url || r.references?.[0]?.url ? <img className="rq-thumb" src={r.cover?.url || r.references[0].url} alt="" /> : <span className="rq-thumb ph">{r.theme_name.charAt(0)}</span>}
                <div className="rq-item-body">
                  <b>{r.theme_name}</b>
                  <small>{timeAgo(r.created_at)} · {r.references?.length || 0} reference{r.references?.length === 1 ? '' : 's'}</small>
                  {r.admin_note && <p className="req-note">💬 {r.admin_note}</p>}
                  <div className="rq-item-actions">
                    {r.theme_slug && <Link to={`/t/${r.theme_slug}`} className="btn btn-link">Try it now →</Link>}
                    {r.status === 'pending' && <button className="btn btn-link" onClick={() => withdraw(r)}>Withdraw</button>}
                  </div>
                </div>
                <span className={`status st-${r.status}`}>{REQ_LABEL[r.status] || r.status}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// ADMIN APP
// ════════════════════════════════════════════════════════════════════════════
const AdminCtx = createContext(null);
const useAdmin = () => useContext(AdminCtx);

const ADMIN_TABS = [
  ['/admin', 'Dashboard', '◧'],
  ['/admin/themes', 'Themes', '◈'],
  ['/admin/customers', 'Customers', '☺'],
  ['/admin/generations', 'Generations', '▣'],
  ['/admin/requests', 'Theme requests', '✚'],
  ['/admin/costs', 'AI costs', '$'],
  ['/admin/settings', 'Settings', '⚙'],
];

function AdminApp() {
  const { path, navigate } = useRouter();
  const [token, setToken] = useState(() => localStorage.getItem(ADMIN_TOKEN_KEY) || '');
  const [toast, setToast] = useState(null);
  const [themeDraft, setThemeDraft] = useState(null);
  const [side, setSide] = useState(false);

  const notify = useCallback((msg, type = 'info') => setToast({ msg, type, id: Date.now() }), []);
  const clearToast = useCallback(() => setToast(null), []);
  const logout = useCallback(() => { localStorage.removeItem(ADMIN_TOKEN_KEY); setToken(''); }, []);
  const call = useCallback(async (p, opts = {}) => {
    try { return await api(p, { ...opts, token }); }
    catch (e) { if (e.status === 401) logout(); throw e; }
  }, [token, logout]);

  useEffect(() => { document.title = 'Admin — Stylora'; }, []);

  if (API_MISSING) return <div className="adm"><div className="adm-login"><div className="card"><h3>API URL not set</h3><p className="amuted">Set API_URL in config.js (site root).</p></div></div></div>;
  if (!token) return (
    <div className="adm">
      <AdminLogin onToken={(t) => { localStorage.setItem(ADMIN_TOKEN_KEY, t); setToken(t); }} notify={notify} />
      <Toast toast={toast} onDone={clearToast} />
    </div>
  );

  const clean = path.replace(/\/+$/, '') || '/admin';
  let page;
  if (clean === '/admin') page = <AdminDashboard />;
  else if (clean.startsWith('/admin/themes')) page = <AdminThemes />;
  else if (clean.startsWith('/admin/customers')) page = <AdminCustomers />;
  else if (clean.startsWith('/admin/generations')) page = <AdminGenerations />;
  else if (clean.startsWith('/admin/requests')) page = <AdminRequests />;
  else if (clean.startsWith('/admin/settings')) page = <AdminSettings />;
  else if (clean.startsWith('/admin/costs')) page = <AdminCosts />;
  else page = <AdminDashboard />;

  return (
    <AdminCtx.Provider value={{ call, notify, themeDraft, setThemeDraft, navigate }}>
      <div className="adm">
        <aside className={`adm-side ${side ? 'open' : ''}`}>
          <div className="adm-brand"><img src="/logo-icon.png" alt="" />Stylora <small>Admin</small></div>
          <nav>
            {ADMIN_TABS.map(([to, label, icon]) => (
              <Link key={to} to={to} onClick={() => setSide(false)} className={(to === '/admin' ? clean === '/admin' : clean.startsWith(to)) ? 'active' : ''}><span>{icon}</span>{label}</Link>
            ))}
          </nav>
          <div className="adm-side-foot">
            <a href="/" target="_blank" rel="noreferrer">View public site ↗</a>
            <button onClick={logout}>Log out</button>
          </div>
        </aside>
        {side && <div className="adm-side-back" onClick={() => setSide(false)} />}
        <div className="adm-main">
          <div className="adm-top"><button className="adm-burger" onClick={() => setSide(true)}>☰</button><b>Stylora Admin</b></div>
          {page}
        </div>
        <Toast toast={toast} onDone={clearToast} />
      </div>
    </AdminCtx.Provider>
  );
}

function AdminLogin({ onToken, notify }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try { const d = await api('/admin/login', { method: 'POST', body: { email, password } }); onToken(d.token); }
    catch (err) { notify(err.message, 'error'); }
    setBusy(false);
  };
  return (
    <div className="adm-login">
      <form className="card" onSubmit={submit}>
        <div className="adm-brand dark"><img src="/logo-icon.png" alt="" />Stylora <small>Admin</small></div>
        <label>Email<input className="ainput" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus /></label>
        <label>Password<input className="ainput" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <button className="abtn abtn-primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </div>
  );
}

function PageHead({ title, sub, children }) {
  return <div className="adm-head"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div><div className="row gap">{children}</div></div>;
}

// ─── Dashboard ─────────────────────────────────────────────────────────────
function AdminDashboard() {
  const { call, notify } = useAdmin();
  const [s, setS] = useState(null);
  useEffect(() => { call('/admin/stats').then(setS).catch((e) => notify(e.message, 'error')); }, [call, notify]);
  if (!s) return <div className="center-pad"><Spinner /></div>;
  const max = Math.max(1, ...s.daily.map((d) => d.done + d.failed));
  const cards = [
    ['Customers', fmtNum(s.users), `+${s.users_today} today`],
    ['Photos generated', fmtNum(s.generations), `${s.generations_today} today`],
    ['Failed today', s.failed_today, 'not counted to users'],
    ['Pending requests', s.pending_requests, 'theme requests'],
    ['Active themes', s.active_themes, 'visible to public'],
    ['AI cost (all calls)', fmtUsd(s.cost_usd_total), `${fmtUsd(s.cost_usd_today)} today · tests ${fmtUsd(s.test_cost_usd_total)}`, '/admin/costs'],
  ];
  return (
    <>
      <PageHead title="Dashboard" sub={`Model: ${s.model}`} />
      <div className="stat-grid">
        {cards.map(([l, v, sub, to]) => to
          ? <Link key={l} to={to} className="card stat stat-link"><small>{l} →</small><b>{v}</b><span>{sub}</span></Link>
          : <div key={l} className="card stat"><small>{l}</small><b>{v}</b><span>{sub}</span></div>)}
      </div>
      <div className="adm-cols">
        <div className="card">
          <h3>Last 14 days</h3>
          <div className="bars">
            {s.daily.map((d) => (
              <div key={d.day} className="bar-col" title={`${d.day}: ${d.done} done, ${d.failed} failed`}>
                <div className="bar-stack">
                  <div className="bar-fail" style={{ height: `${(d.failed / max) * 100}%` }} />
                  <div className="bar-done" style={{ height: `${(d.done / max) * 100}%` }} />
                </div>
                <small>{d.day.slice(8)}</small>
              </div>
            ))}
          </div>
          <div className="legend"><span><i className="lg-done" />Done</span><span><i className="lg-fail" />Failed</span></div>
        </div>
        <div className="card">
          <h3>Top themes</h3>
          {s.top_themes.length === 0 && <p className="amuted">No themes yet.</p>}
          {s.top_themes.map((t) => (
            <div key={t.id} className="top-row">
              {t.cover_url ? <img src={t.cover_url} alt="" /> : <span className="thumb-ph">{t.name.charAt(0)}</span>}
              <b>{t.name}</b>{!t.active && <span className="tag">hidden</span>}
              <span className="amuted">{fmtNum(t.usage_count)}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

// ─── Image upload field (admin) ────────────────────────────────────────────
function AssetInput({ value, onChange, folder, label, round, png }) {
  const { call, notify } = useAdmin();
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  const pick = async (file) => {
    setBusy(true);
    try {
      const img = await readImageFile(file, { maxPx: folder === 'creators' ? 400 : 1600, quality: 0.9, png });
      const d = await call('/admin/upload', { method: 'POST', body: { image_base64: img.dataUrl, folder } });
      onChange(d);
    } catch (e) { notify(e.message, 'error'); }
    setBusy(false);
  };
  return (
    <div className="asset">
      {label && <span className="asset-label">{label}</span>}
      <div className={`asset-box ${round ? 'round' : ''} ${png ? 'checker' : ''}`} onClick={() => !busy && ref.current?.click()}>
        {busy ? <Spinner /> : value?.url ? <img src={value.url} alt="" /> : <span className="asset-add">＋</span>}
      </div>
      {value?.url && !busy && <button type="button" className="abtn-link danger" onClick={() => onChange(null)}>Remove</button>}
      <input ref={ref} type="file" accept="image/*" hidden onChange={(e) => { if (e.target.files?.[0]) pick(e.target.files[0]); e.target.value = ''; }} />
    </div>
  );
}

// ─── Themes ────────────────────────────────────────────────────────────────
const EMPTY_THEME = {
  name: '', slug: '', description: '', prompt: '', aspect_ratio: 'auto', active: false, featured: false, sort_order: 0,
  cover: null, references: [], creator: { name: '', handle: '', link: '', avatar: null },
};
const ASPECTS = ['auto', '3:4', '4:5', '1:1', '2:3', '9:16', '4:3', '5:4', '3:2', '16:9'];

function AdminThemes() {
  const { call, notify, themeDraft, setThemeDraft } = useAdmin();
  const [themes, setThemes] = useState(null);
  const [editing, setEditing] = useState(null);

  const load = useCallback(() => call('/admin/themes').then((d) => setThemes(d.themes)).catch((e) => notify(e.message, 'error')), [call, notify]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (themeDraft) { setEditing({ ...EMPTY_THEME, ...themeDraft, creator: { ...EMPTY_THEME.creator, ...(themeDraft.creator || {}) } }); setThemeDraft(null); }
  }, [themeDraft, setThemeDraft]);

  const toggle = async (t, field) => {
    try {
      const body = { ...t, creator: t.creator_full, [field]: !t[field] };
      const d = await call(`/admin/themes/${t.id}`, { method: 'PUT', body });
      setThemes((l) => l.map((x) => (x.id === t.id ? d.theme : x)));
    } catch (e) { notify(e.message, 'error'); }
  };
  const remove = async (t) => {
    if (!window.confirm(`Delete theme "${t.name}"? Its reference images will be deleted. (Tip: you can just hide it instead.)`)) return;
    try { await call(`/admin/themes/${t.id}`, { method: 'DELETE' }); setThemes((l) => l.filter((x) => x.id !== t.id)); notify('Theme deleted', 'success'); }
    catch (e) { notify(e.message, 'error'); }
  };

  if (editing) return <ThemeEditor initial={editing} onClose={() => { setEditing(null); load(); }} />;

  return (
    <>
      <PageHead title="Themes" sub="Only active themes are visible on the public site.">
        <button className="abtn abtn-primary" onClick={() => setEditing({ ...EMPTY_THEME })}>＋ New theme</button>
      </PageHead>
      {!themes && <div className="center-pad"><Spinner /></div>}
      {themes && themes.length === 0 && <div className="card center-pad"><p>No themes yet. Create your first one — e.g. “Vice City Edition”.</p></div>}
      {themes && themes.length > 0 && (
        <div className="card table-card">
          <table className="atable">
            <thead><tr><th></th><th>Theme</th><th className="hide-sm">Creator</th><th className="hide-sm">Refs</th><th className="hide-sm">Made</th><th>Active</th><th className="hide-sm">Trending</th><th></th></tr></thead>
            <tbody>
              {themes.map((t) => (
                <tr key={t.id}>
                  <td>{t.cover_url ? <img className="thumb" src={t.cover_url} alt="" /> : <span className="thumb-ph">{t.name.charAt(0)}</span>}</td>
                  <td><b>{t.name}</b><small className="block amuted">/t/{t.slug}</small></td>
                  <td className="hide-sm">{t.creator.name || <span className="amuted">—</span>}{t.creator.handle && <small className="block amuted">@{t.creator.handle}</small>}</td>
                  <td className="hide-sm">{t.references.length}</td>
                  <td className="hide-sm">{fmtNum(t.usage_count)}</td>
                  <td><Switch on={t.active} onChange={() => toggle(t, 'active')} /></td>
                  <td className="hide-sm"><Switch on={t.featured} onChange={() => toggle(t, 'featured')} /></td>
                  <td className="nowrap">
                    <button className="abtn abtn-sm" onClick={() => setEditing({ ...t, creator: t.creator_full })}>Edit</button>
                    <button className="abtn-link danger" onClick={() => remove(t)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Switch({ on, onChange, label }) {
  return (
    <label className="switch-wrap">
      <button type="button" className={`switch ${on ? 'on' : ''}`} onClick={onChange} aria-pressed={on}><span /></button>
      {label && <span>{label}</span>}
    </label>
  );
}

function ThemeEditor({ initial, onClose }) {
  const { call, notify } = useAdmin();
  const [t, setT] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [testImg, setTestImg] = useState(null);
  const [testOut, setTestOut] = useState(null);
  const [testing, setTesting] = useState(false);
  const testRef = useRef(null);

  const set = (k, v) => setT((p) => ({ ...p, [k]: v }));
  const setC = (k, v) => setT((p) => ({ ...p, creator: { ...p.creator, [k]: v } }));

  const save = async () => {
    setSaving(true);
    try {
      const body = { ...t, from_request_id: t.from_request_id };
      const d = t.id
        ? await call(`/admin/themes/${t.id}`, { method: 'PUT', body })
        : await call('/admin/themes', { method: 'POST', body });
      setT({ ...d.theme, creator: d.theme.creator_full });
      notify(t.id ? 'Theme saved' : 'Theme created — test it below, then switch it Active', 'success');
    } catch (e) { notify(e.message, 'error'); }
    setSaving(false);
  };

  const runTest = async () => {
    if (!t.id || !testImg) return;
    setTesting(true); setTestOut(null);
    try {
      const d = await call(`/admin/themes/${t.id}/test`, { method: 'POST', body: { image_base64: testImg } });
      setTestOut({ src: `data:image/jpeg;base64,${d.image_b64}`, secs: (d.duration_ms / 1000).toFixed(1), cost: d.cost_usd, attempts: d.attempts });
    } catch (e) { notify(e.message, 'error'); }
    setTesting(false);
  };

  const refs = t.references || [];

  return (
    <>
      <PageHead title={t.id ? `Edit: ${t.name || 'theme'}` : 'New theme'} sub={t.id ? `/t/${t.slug}` : 'Fill details, add references, save, then test.'}>
        <button className="abtn" onClick={onClose}>← Back</button>
        <button className="abtn abtn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : t.id ? 'Save changes' : 'Create theme'}</button>
      </PageHead>

      <div className="adm-cols editor">
        <div className="card form">
          <h3>Theme details</h3>
          <label>Name *<input className="ainput" value={t.name} maxLength={80} placeholder="Vice City Edition" onChange={(e) => set('name', e.target.value)} /></label>
          <label>URL slug<input className="ainput" value={t.slug || ''} maxLength={50} placeholder="auto from name" onChange={(e) => set('slug', e.target.value)} /></label>
          <label>Short description (public)<input className="ainput" value={t.description} maxLength={300} placeholder="Neon 80s Miami — palm trees, pastel suits, sunset glow" onChange={(e) => set('description', e.target.value)} /></label>
          <label>AI prompt — style direction * <small className="amuted">(not shown to public)</small>
            <textarea className="ainput" rows={8} maxLength={4000} value={t.prompt} onChange={(e) => set('prompt', e.target.value)}
              placeholder={'Describe era, outfits, hair, location, props, lighting, colour grade & mood.\n\nExample: 1980s Vice City poster style. Neon pink and teal sunset over a Miami beach boulevard with palm trees. Men in pastel linen suits with rolled sleeves and aviators, women in bold 80s dresses with big hair. Retro sports car in the background, warm film grain, dramatic rim lighting, GTA loading-screen illustration feel.'} />
          </label>
          <div className="row gap wrap-row">
            <label className="grow">Output shape
              <select className="ainput" value={t.aspect_ratio} onChange={(e) => set('aspect_ratio', e.target.value)}>
                {ASPECTS.map((a) => <option key={a} value={a}>{a === 'auto' ? 'Auto (like input)' : a}</option>)}
              </select>
            </label>
            <label className="grow">Sort order<input className="ainput" type="number" value={t.sort_order} onChange={(e) => set('sort_order', e.target.value)} /></label>
          </div>
          <div className="row gap">
            <Switch on={t.active} onChange={() => set('active', !t.active)} label="Active (public)" />
            <Switch on={t.featured} onChange={() => set('featured', !t.featured)} label="Trending" />
          </div>

          <h3 className="mt">Creator (shown publicly)</h3>
          <div className="row gap creator-row">
            <AssetInput folder="creators" round value={t.creator?.avatar} onChange={(v) => setC('avatar', v)} label="Photo" />
            <div className="grow">
              <label>Creator name<input className="ainput" value={t.creator?.name || ''} maxLength={80} placeholder="Aasai Studio" onChange={(e) => setC('name', e.target.value)} /></label>
              <div className="row gap wrap-row">
                <label className="grow">Handle<input className="ainput" value={t.creator?.handle || ''} maxLength={60} placeholder="@aasai.studio" onChange={(e) => setC('handle', e.target.value)} /></label>
                <label className="grow">Link<input className="ainput" value={t.creator?.link || ''} maxLength={400} placeholder="https://instagram.com/…" onChange={(e) => setC('link', e.target.value)} /></label>
              </div>
            </div>
          </div>
        </div>

        <div className="col">
          <div className="card form">
            <h3>Images</h3>
            <div className="row gap wrap-row">
              <AssetInput folder="themes" value={t.cover} onChange={(v) => set('cover', v)} label="Cover (public card)" />
            </div>
            <p className="amuted small">Reference images guide the AI style (outfits, scene, colours). Faces in references are never copied. Up to 4.</p>
            <div className="refs">
              {refs.map((r, i) => (
                <AssetInput key={r.key} folder="themes" value={r} label={`Reference ${i + 1}`}
                  onChange={(v) => set('references', v ? refs.map((x, j) => (j === i ? v : x)) : refs.filter((_, j) => j !== i))} />
              ))}
              {refs.length < 4 && <AssetInput key={`new-${refs.length}`} folder="themes" value={null} label="Add reference" onChange={(v) => v && set('references', [...refs, v])} />}
            </div>
          </div>

          <div className="card form">
            <h3>Test this theme</h3>
            {!t.id ? <p className="amuted">Save the theme first, then test it here (works even when inactive). Tests don't count to any limit.</p> : (
              <>
                <div className="row gap wrap-row">
                  <div className="asset">
                    <span className="asset-label">Test photo</span>
                    <div className="asset-box" onClick={() => testRef.current?.click()}>{testImg ? <img src={testImg} alt="" /> : <span className="asset-add">＋</span>}</div>
                    <input ref={testRef} type="file" accept="image/*" hidden onChange={async (e) => {
                      const f = e.target.files?.[0]; e.target.value = '';
                      if (f) { try { setTestImg((await readImageFile(f, { maxPx: 1600 })).dataUrl); } catch (er) { notify(er.message, 'error'); } }
                    }} />
                  </div>
                  <div className="asset grow">
                    <span className="asset-label">Result {testOut && <small className="amuted">· {testOut.secs}s · {fmtUsd(testOut.cost)}{testOut.attempts > 1 ? ` · ${testOut.attempts} attempts` : ''} · logged in AI costs</small>}</span>
                    <div className="asset-box big">{testing ? <div className="center-col"><Spinner /><small>20–40s…</small></div> : testOut ? <a href={testOut.src} target="_blank" rel="noreferrer"><img src={testOut.src} alt="" /></a> : <span className="amuted small">—</span>}</div>
                  </div>
                </div>
                <button className="abtn abtn-primary" disabled={!testImg || testing} onClick={runTest}>{testing ? 'Generating…' : 'Run test (uses saved version)'}</button>
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

// ─── Customers ─────────────────────────────────────────────────────────────
function AdminCustomers() {
  const { call, notify } = useAdmin();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('new');
  const q = useDebounced(search);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [openId, setOpenId] = useState(null);

  const load = useCallback(async (skip = 0) => {
    setLoading(true);
    try {
      const d = await call(`/admin/users?search=${encodeURIComponent(q)}&sort=${sort}&skip=${skip}&limit=50`);
      setData((p) => (skip && p ? { ...d, users: [...p.users, ...d.users] } : d));
    } catch (e) { notify(e.message, 'error'); }
    setLoading(false);
  }, [call, notify, q, sort]);
  useEffect(() => { load(0); }, [load]);

  return (
    <>
      <PageHead title="Customers" sub={data ? `${data.total} total` : ''}>
        <input className="ainput search-in" placeholder="Search name or email…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="ainput" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="new">Newest</option><option value="recent">Recently active</option><option value="top">Most photos</option>
        </select>
      </PageHead>
      {!data && <div className="center-pad"><Spinner /></div>}
      {data && (
        <div className="card table-card">
          <table className="atable clickable">
            <thead><tr><th>Customer</th><th className="hide-sm">Joined</th><th className="hide-sm">Last login</th><th>Photos</th><th>Today</th><th className="hide-sm">Status</th></tr></thead>
            <tbody>
              {data.users.map((u) => (
                <tr key={u.id} onClick={() => setOpenId(u.id)}>
                  <td><div className="user-cell"><Avatar src={u.picture} name={u.name} size={30} /><div><b>{u.name}</b><small className="block amuted">{u.email}</small></div></div></td>
                  <td className="hide-sm">{timeAgo(u.created_at)}</td>
                  <td className="hide-sm">{timeAgo(u.last_login_at)}</td>
                  <td>{u.total_generations}</td>
                  <td>{u.used_today}{u.daily_limit !== null && <small className="amuted"> / {u.daily_limit}</small>}</td>
                  <td className="hide-sm">{u.blocked ? <span className="tag red">Blocked</span> : <span className="tag green">Active</span>}</td>
                </tr>
              ))}
              {data.users.length === 0 && <tr><td colSpan={6} className="amuted" style={{ textAlign: 'center', padding: 32 }}>No customers found.</td></tr>}
            </tbody>
          </table>
          {data.has_more && <div className="center-pad"><button className="abtn" disabled={loading} onClick={() => load(data.users.length)}>{loading ? 'Loading…' : 'Load more'}</button></div>}
        </div>
      )}
      {openId && <CustomerDrawer id={openId} onClose={() => setOpenId(null)} onChanged={() => load(0)} />}
    </>
  );
}

function CustomerDrawer({ id, onClose, onChanged }) {
  const { call, notify } = useAdmin();
  const [d, setD] = useState(null);
  const [limit, setLimit] = useState('');
  const [view, setView] = useState(null);

  const load = useCallback(() => call(`/admin/users/${id}`).then((x) => { setD(x); setLimit(x.user.daily_limit ?? ''); }).catch((e) => notify(e.message, 'error')), [call, id, notify]);
  useEffect(() => { load(); }, [load]);

  const patch = async (body, msg) => {
    try { await call(`/admin/users/${id}`, { method: 'PATCH', body }); notify(msg, 'success'); load(); onChanged(); }
    catch (e) { notify(e.message, 'error'); }
  };
  const del = async () => {
    if (!window.confirm(`Delete ${d.user.email} and ALL their photos permanently?`)) return;
    try { await call(`/admin/users/${id}`, { method: 'DELETE' }); notify('Customer deleted', 'success'); onChanged(); onClose(); }
    catch (e) { notify(e.message, 'error'); }
  };

  return (
    <div className="drawer-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="drawer">
        <button className="modal-x dark" onClick={onClose}>×</button>
        {!d ? <div className="center-pad"><Spinner /></div> : (
          <>
            <div className="drawer-head">
              <Avatar src={d.user.picture} name={d.user.name} size={56} />
              <div className="drawer-id"><h2>{d.user.name}</h2><p className="amuted">{d.user.email}</p></div>
            </div>
            <div className="kv">
              <div><small>Joined</small><b>{fmtDate(d.user.created_at)}</b></div>
              <div><small>Last login</small><b>{fmtDate(d.user.last_login_at)}</b></div>
              <div><small>Total photos</small><b>{d.user.total_generations}</b></div>
              <div><small>Today</small><b>{d.user.used_today} / {d.user.effective_limit}</b></div>
            </div>
            <div className="card form inset">
              <div className="row gap wrap-row align-end">
                <label className="grow">Daily limit override <small className="amuted">(blank = default)</small>
                  <input className="ainput" type="number" min={0} value={limit} onChange={(e) => setLimit(e.target.value)} />
                </label>
                <button className="abtn" onClick={() => patch({ daily_limit: limit === '' ? null : Number(limit) }, 'Limit updated')}>Save limit</button>
              </div>
              <div className="row gap">
                <button className={`abtn ${d.user.blocked ? '' : 'abtn-warn'}`} onClick={() => patch({ blocked: !d.user.blocked }, d.user.blocked ? 'Unblocked' : 'Blocked')}>{d.user.blocked ? 'Unblock customer' : 'Block customer'}</button>
                <button className="abtn abtn-danger" onClick={del}>Delete customer & photos</button>
              </div>
            </div>
            <h3>Generations ({d.generations.length})</h3>
            <div className="gen-grid sm">
              {d.generations.map((g) => (
                <button key={g.id} className={`gen-card st-${g.status}`} onClick={() => setView(g)}>
                  {g.result_url ? <img src={g.result_url} alt="" /> : g.input_url ? <img src={g.input_url} alt="" className="dim" /> : <span />}
                  <div className="gen-cap"><b>{g.theme_name}</b><small>{g.status === 'done' ? timeAgo(g.created_at) : g.status}</small></div>
                </button>
              ))}
            </div>
            {d.generations.length === 0 && <p className="amuted">No generations yet.</p>}
            {d.requests.length > 0 && (<><h3 className="mt">Theme requests</h3>{d.requests.map((r) => <div key={r.id} className="top-row"><b>{r.theme_name}</b><span className={`tag st-${r.status}`}>{r.status}</span><span className="amuted">{timeAgo(r.created_at)}</span></div>)}</>)}
          </>
        )}
        {view && <GenModal g={view} onClose={() => setView(null)} />}
      </div>
    </div>
  );
}

function GenModal({ g, onClose, onDelete }) {
  return (
    <Modal onClose={onClose} wide>
      <div className="gen-modal">
        <div className="gen-pair">
          <figure><figcaption>Input</figcaption>{g.input_url ? <img src={g.input_url} alt="" /> : <div className="thumb-ph big">—</div>}</figure>
          <figure><figcaption>Result</figcaption>{g.result_url ? <img src={g.result_url} alt="" /> : <div className="thumb-ph big">{g.status}</div>}</figure>
        </div>
        <div className="gen-info">
          <div><b>{g.theme_name}</b> · <span className={`tag st-${g.status}`}>{g.status}</span></div>
          {g.user && <div className="amuted">{g.user.name ? `${g.user.name} · ` : ''}{g.user.email}</div>}
          <div className="amuted">{fmtDate(g.created_at)}{g.duration_ms ? ` · ${(g.duration_ms / 1000).toFixed(1)}s` : ''}{g.attempts > 1 ? ` · ${g.attempts} AI attempts` : ''}</div>
          {g.cost && (
            <div className="gen-cost">
              <b>AI cost {fmtUsd(g.cost_usd)}</b>
              <span>input {fmtUsd((g.cost.input_text || 0) + (g.cost.input_image || 0))} · image {fmtUsd(g.cost.output_image)} · thinking/text {fmtUsd((g.cost.thinking || 0) + (g.cost.output_text || 0))}</span>
              {g.tokens && <span className="amuted">{fmtInt(g.tokens.total)} tokens</span>}
            </div>
          )}
          {g.error && <div className="alert-a">{g.error}</div>}
          {onDelete && <button className="abtn abtn-danger" onClick={() => onDelete(g)}>Delete</button>}
        </div>
      </div>
    </Modal>
  );
}

// ─── Generations ───────────────────────────────────────────────────────────
function AdminGenerations() {
  const { call, notify } = useAdmin();
  const [status, setStatus] = useState('');
  const [themeId, setThemeId] = useState('');
  const [themes, setThemes] = useState([]);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState(null);

  useEffect(() => { call('/admin/themes').then((d) => setThemes(d.themes)).catch(() => {}); }, [call]);
  const load = useCallback(async (skip = 0) => {
    setLoading(true);
    try {
      const d = await call(`/admin/generations?status=${status}&theme_id=${themeId}&skip=${skip}&limit=40`);
      setData((p) => (skip && p ? { ...d, generations: [...p.generations, ...d.generations] } : d));
    } catch (e) { notify(e.message, 'error'); }
    setLoading(false);
  }, [call, notify, status, themeId]);
  useEffect(() => { load(0); }, [load]);

  const del = async (g) => {
    if (!window.confirm('Delete this generation and its images?')) return;
    try {
      await call(`/admin/generations/${g.id}`, { method: 'DELETE' });
      setData((p) => ({ ...p, generations: p.generations.filter((x) => x.id !== g.id), total: p.total - 1 }));
      setView(null); notify('Deleted', 'success');
    } catch (e) { notify(e.message, 'error'); }
  };

  return (
    <>
      <PageHead title="Generations" sub={data ? `${data.total} matching` : ''}>
        <select className="ainput" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option><option value="done">Done</option><option value="failed">Failed</option><option value="processing">Processing</option>
        </select>
        <select className="ainput" value={themeId} onChange={(e) => setThemeId(e.target.value)}>
          <option value="">All themes</option>{themes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </PageHead>
      {!data && <div className="center-pad"><Spinner /></div>}
      {data && (
        <>
          <div className="gen-grid">
            {data.generations.map((g) => (
              <button key={g.id} className={`gen-card st-${g.status}`} onClick={() => setView(g)}>
                {g.result_url ? <img src={g.result_url} alt="" loading="lazy" /> : g.input_url ? <img src={g.input_url} alt="" className="dim" loading="lazy" /> : <span />}
                {g.input_url && g.result_url && <img className="gen-in" src={g.input_url} alt="" loading="lazy" />}
                {g.status !== 'done' && <span className={`tag st-${g.status} gen-tag`}>{g.status}</span>}
                <div className="gen-cap"><b>{g.theme_name}</b><small>{g.user?.email} · {timeAgo(g.created_at)}</small></div>
              </button>
            ))}
          </div>
          {data.generations.length === 0 && <div className="card center-pad amuted">Nothing here yet.</div>}
          {data.has_more && <div className="center-pad"><button className="abtn" disabled={loading} onClick={() => load(data.generations.length)}>{loading ? 'Loading…' : 'Load more'}</button></div>}
        </>
      )}
      {view && <GenModal g={view} onClose={() => setView(null)} onDelete={del} />}
    </>
  );
}

// ─── Theme requests ────────────────────────────────────────────────────────
function AdminRequests() {
  const { call, notify, setThemeDraft, navigate } = useAdmin();
  const [status, setStatus] = useState('pending');
  const [data, setData] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [zoom, setZoom] = useState(null);

  const load = useCallback(() => call(`/admin/theme-requests?status=${status}&limit=200`).then(setData).catch((e) => notify(e.message, 'error')), [call, notify, status]);
  useEffect(() => { load(); }, [load]);

  const patch = async (r, body, msg) => {
    try { await call(`/admin/theme-requests/${r.id}`, { method: 'PATCH', body }); if (msg) notify(msg, 'success'); load(); }
    catch (e) { notify(e.message, 'error'); }
  };
  const openTheme = (theme) => { setThemeDraft({ ...theme, creator: theme.creator_full }); navigate('/admin/themes'); };
  const approve = async (r, active) => {
    setBusyId(r.id);
    try {
      const d = await call(`/admin/theme-requests/${r.id}/approve`, { method: 'POST', body: { active } });
      if (active) { notify(`“${d.theme.name}” is live at /t/${d.theme.slug}`, 'success'); load(); }
      else { notify('Theme created (hidden) — run a test, then switch it Active', 'success'); openTheme(d.theme); }
    } catch (e) { notify(e.message, 'error'); }
    setBusyId(null);
  };
  const editFirst = (r) => {
    setThemeDraft({
      name: r.theme_name, description: (r.description || '').slice(0, 300), prompt: r.prompt || r.description || '',
      aspect_ratio: r.aspect_ratio || 'auto', cover: r.cover, references: r.references || [],
      creator: { name: r.creator?.name || r.user.name || '', handle: r.creator?.handle || '', link: r.creator?.link || '', avatar: r.creator?.avatar || null },
      from_request_id: r.id,
    });
    navigate('/admin/themes');
  };
  const goToTheme = async (r) => {
    try { const d = await call('/admin/themes'); const t = d.themes.find((x) => x.id === r.theme_id); if (t) openTheme(t); else notify('Theme not found — it may have been deleted', 'error'); }
    catch (e) { notify(e.message, 'error'); }
  };
  const del = async (r) => {
    if (!window.confirm(`Delete the request "${r.theme_name}"?${r.theme ? ' The theme stays.' : ' Its uploaded images are deleted too.'}`)) return;
    try { await call(`/admin/theme-requests/${r.id}`, { method: 'DELETE' }); notify('Request deleted', 'success'); load(); }
    catch (e) { notify(e.message, 'error'); }
  };

  const tabs = ['pending', 'planned', 'done', 'rejected', ''];
  return (
    <>
      <PageHead title="Theme requests" sub="Customers submit complete themes. Review, then approve in one click." />
      <div className="atabs">
        {tabs.map((s) => <button key={s || 'all'} className={status === s ? 'on' : ''} onClick={() => setStatus(s)}>{s || 'all'}{s && data?.counts?.[s] ? ` (${data.counts[s]})` : ''}</button>)}
      </div>
      {!data && <div className="center-pad"><Spinner /></div>}
      {data && data.requests.length === 0 && <div className="card center-pad amuted">No requests here.</div>}
      {data && data.requests.map((r) => {
        const imgs = [r.cover && { ...r.cover, tag: 'Cover' }, ...(r.references || []).map((x, i) => ({ ...x, tag: `Ref ${i + 1}` }))].filter(Boolean);
        const busy = busyId === r.id;
        return (
          <div key={r.id} className="card req-card">
            <div className="req-top">
              <div>
                <h3>{r.theme_name}</h3>
                <div className="user-cell sm"><Avatar src={r.user.picture} name={r.user.name} size={20} /><span className="amuted">{r.user.name} · {r.user.email} · {timeAgo(r.created_at)}</span></div>
              </div>
              <select className="ainput" value={r.status} onChange={(e) => patch(r, { status: e.target.value }, 'Status updated')}>
                {['pending', 'planned', 'done', 'rejected'].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>

            <div className="rqa-body">
              {imgs.length > 0 ? (
                <div className="rqa-imgs">
                  {imgs.map((im) => <button key={im.key} className="rqa-img" onClick={() => setZoom(im.url)}><img src={im.url} alt="" loading="lazy" /><span>{im.tag}</span></button>)}
                </div>
              ) : <div className="rqa-noimg amuted small">No images — the AI will work from the prompt only.</div>}
              <div className="rqa-info">
                {r.description && <div><small className="rqa-k">Public description</small><p className="req-desc">{r.description}</p></div>}
                <div><small className="rqa-k">AI prompt</small><p className="req-desc rqa-prompt">{r.prompt || <span className="amuted">— (older request: no prompt)</span>}</p></div>
                <div className="rqa-meta">
                  <span><small className="rqa-k">Output shape</small><b>{r.aspect_ratio === 'auto' ? 'Auto' : r.aspect_ratio}</b></span>
                  <span><small className="rqa-k">Creator</small>
                    <span className="user-cell sm"><Avatar src={r.creator?.avatar?.url} name={r.creator?.name || r.user.name} size={22} /><b>{r.creator?.name || r.user.name}</b>{r.creator?.handle && <span className="amuted">@{r.creator.handle}</span>}</span>
                  </span>
                  {r.creator?.link && <span><small className="rqa-k">Creator link</small><a className="req-link" href={r.creator.link} target="_blank" rel="noopener noreferrer">{r.creator.link}</a></span>}
                  {r.reference_link && <span><small className="rqa-k">Trend link</small><a className="req-link" href={r.reference_link} target="_blank" rel="noopener noreferrer">{r.reference_link}</a></span>}
                </div>
              </div>
            </div>

            <input className="ainput" placeholder="Note to customer (shown to them)…" defaultValue={r.admin_note} onBlur={(e) => e.target.value !== r.admin_note && patch(r, { admin_note: e.target.value }, 'Note saved')} />
            <div className="row gap wrap-row">
              {r.theme ? (
                <>
                  <span className={`tag ${r.theme.active ? 'green' : ''}`}>{r.theme.active ? 'Theme live' : 'Theme hidden'}</span>
                  <button className="abtn abtn-sm" onClick={() => goToTheme(r)}>Open theme</button>
                  {r.theme.active && <a className="abtn-link" href={`/t/${r.theme.slug}`} target="_blank" rel="noreferrer">/t/{r.theme.slug} ↗</a>}
                </>
              ) : (
                <>
                  <button className="abtn abtn-primary" disabled={busy} onClick={() => approve(r, true)}>{busy ? 'Working…' : '✓ Approve & publish'}</button>
                  <button className="abtn" disabled={busy} onClick={() => approve(r, false)}>Approve as hidden → test first</button>
                  <button className="abtn" disabled={busy} onClick={() => editFirst(r)}>Edit before approving</button>
                  {r.status !== 'rejected' && <button className="abtn abtn-warn" disabled={busy} onClick={() => patch(r, { status: 'rejected' }, 'Rejected')}>Reject</button>}
                </>
              )}
              <button className="abtn-link danger" onClick={() => del(r)}>Delete</button>
            </div>
          </div>
        );
      })}
      {zoom && <Modal onClose={() => setZoom(null)}><img className="rqa-zoom" src={zoom} alt="" /></Modal>}
    </>
  );
}

// ─── AI costs ──────────────────────────────────────────────────────────────
const fmtUsd = (n) => { const v = n || 0; return '$' + (v === 0 ? '0.00' : v < 1 ? v.toFixed(4) : v.toFixed(2)); };
const fmtInr = (n, rate) => '₹' + ((n || 0) * (rate || 0)).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtInt = (n) => (n || 0).toLocaleString('en-IN');
const COST_PARTS = [
  ['input_text', 'Input · text prompt', 'input_per_m', 'c-in-t'],
  ['input_image', 'Input · photos & references', 'input_per_m', 'c-in-i'],
  ['output_image', 'Output · generated image', 'output_image_per_m', 'c-out-i'],
  ['output_text', 'Output · text', 'output_text_per_m', 'c-out-t'],
  ['thinking', 'Output · thinking', 'output_text_per_m', 'c-think'],
];
const CALL_STATUS = { ok: 'OK', blocked: 'Safety block', no_image: 'No image', http_error: 'API error', timeout: 'Timeout', network: 'Network', failed: 'Failed' };
const RANGES = [[1, 'Today'], [7, '7 days'], [30, '30 days'], [90, '90 days'], [0, 'All time']];

function AdminCosts() {
  const { call, notify } = useAdmin();
  const [days, setDays] = useState(30);
  const [sum, setSum] = useState(null);
  const [kind, setKind] = useState('');
  const [st, setSt] = useState('');
  const [themeId, setThemeId] = useState('');
  const [rows, setRows] = useState(null);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState(null);

  useEffect(() => { setSum(null); call(`/admin/costs/summary?days=${days}`).then(setSum).catch((e) => notify(e.message, 'error')); }, [call, notify, days]);
  const qs = `days=${days}&kind=${kind}&status=${st}&theme_id=${themeId}`;
  const load = useCallback(async (skip = 0) => {
    setLoading(true);
    try {
      const d = await call(`/admin/costs/calls?${qs}&skip=${skip}&limit=50`);
      setRows((p) => (skip && p ? { ...d, calls: [...p.calls, ...d.calls] } : d));
    } catch (e) { notify(e.message, 'error'); }
    setLoading(false);
  }, [call, notify, qs]);
  useEffect(() => { load(0); }, [load]);

  const exportCsv = async () => {
    try { const d = await call(`/admin/costs/export?${qs}`); saveBlob(new Blob([d.csv], { type: 'text/csv' }), d.filename); notify(`Exported ${d.rows} rows`, 'success'); }
    catch (e) { notify(e.message, 'error'); }
  };

  const rate = sum?.rates?.usd_inr;
  const max = sum ? Math.max(0.000001, ...sum.daily.map((d) => d.generation + d.test + d.failed)) : 1;
  const parts = sum ? COST_PARTS.map(([k, label, rk, cls]) => ({ k, label, cls, usd: sum.totals.cost[k] || 0, tokens: sum.totals.tokens[k] || 0, rate: sum.rates[rk] })) : [];
  const partsTotal = parts.reduce((s, p) => s + p.usd, 0) || 1;

  return (
    <>
      <PageHead title="AI costs" sub={sum ? `${sum.model} · $${sum.rates.input_per_m} input · $${sum.rates.output_text_per_m} text/thinking · $${sum.rates.output_image_per_m} image per 1M tokens` : 'Every Gemini call — customer photos and admin tests'}>
        <div className="atabs inline">{RANGES.map(([d, l]) => <button key={d} className={days === d ? 'on' : ''} onClick={() => setDays(d)}>{l}</button>)}</div>
        <button className="abtn" onClick={exportCsv}>⬇ Export CSV</button>
      </PageHead>

      {!sum && <div className="center-pad"><Spinner /></div>}
      {sum && (
        <>
          <div className="stat-grid costs">
            <div className="card stat"><small>Today</small><b>{fmtUsd(sum.quick.today)}</b><span>{fmtInr(sum.quick.today, rate)}</span></div>
            <div className="card stat"><small>This month</small><b>{fmtUsd(sum.quick.month)}</b><span>{fmtInr(sum.quick.month, rate)}</span></div>
            <div className="card stat"><small>All time</small><b>{fmtUsd(sum.quick.all)}</b><span>{fmtInr(sum.quick.all, rate)}</span></div>
            <div className="card stat accent"><small>Selected range</small><b>{fmtUsd(sum.totals.cost.total)}</b><span>{fmtInr(sum.totals.cost.total, rate)} · {fmtInt(sum.totals.calls)} AI calls</span></div>
          </div>
          <div className="stat-grid costs">
            <div className="card stat"><small>Customer photos</small><b>{fmtUsd(sum.generation.cost)}</b><span>{sum.generation.images} images · {sum.generation.calls} calls</span></div>
            <div className="card stat"><small>Cost per customer photo</small><b>{fmtUsd(sum.avg_per_image)}</b><span>{fmtInr(sum.avg_per_image, rate)} · incl. retries</span></div>
            <div className="card stat"><small>Admin theme tests</small><b>{fmtUsd(sum.test.cost)}</b><span>{sum.test.calls} test calls</span></div>
            <div className="card stat"><small>Spent on failures</small><b>{fmtUsd(sum.wasted)}</b><span>{sum.totals.calls - sum.totals.ok} failed calls</span></div>
            <div className="card stat"><small>Tokens</small><b>{fmtNum(sum.totals.tokens.total)}</b><span>{fmtNum(sum.totals.tokens.input_total)} in · {fmtNum(sum.totals.tokens.output_image)} img out</span></div>
            <div className="card stat"><small>Avg AI time</small><b>{(sum.totals.avg_latency_ms / 1000).toFixed(1)}s</b><span>per call</span></div>
          </div>
          {sum.totals.estimated_calls > 0 && <div className="note-a">{sum.totals.estimated_calls} call(s) had no token data from Google and were estimated (1,120 tokens per image). Older photos made before this ledger were costed from their saved token data; earlier admin tests were never recorded.</div>}

          <div className="adm-cols">
            <div className="card">
              <h3>Daily cost {sum.range_days && sum.range_days <= 90 ? '' : '(last 30 days)'}</h3>
              <div className={`bars ${sum.daily.length > 14 ? 'dense' : ''}`}>
                {sum.daily.map((d) => (
                  <div key={d.day} className="bar-col" title={`${d.day}: ${fmtUsd(d.generation)} customers · ${fmtUsd(d.test)} tests · ${fmtUsd(d.failed)} failures · ${d.calls} calls`}>
                    <div className="bar-stack">
                      <div className="bar-fail" style={{ height: `${(d.failed / max) * 100}%` }} />
                      <div className="bar-test" style={{ height: `${(d.test / max) * 100}%` }} />
                      <div className="bar-done" style={{ height: `${(d.generation / max) * 100}%` }} />
                    </div>
                    {sum.daily.length <= 31 && <small>{d.day.slice(8)}</small>}
                  </div>
                ))}
              </div>
              <div className="legend"><span><i className="lg-done" />Customer photos</span><span><i className="lg-test" />Admin tests</span><span><i className="lg-fail" />Failures</span></div>
            </div>
            <div className="card">
              <h3>Where the money goes</h3>
              <div className="cbar">{parts.filter((p) => p.usd > 0).map((p) => <i key={p.k} className={p.cls} style={{ width: `${(p.usd / partsTotal) * 100}%` }} />)}</div>
              <table className="atable mini">
                <thead><tr><th>Part</th><th className="r">Tokens</th><th className="r hide-sm">Rate /1M</th><th className="r">Cost</th></tr></thead>
                <tbody>
                  {parts.map((p) => (
                    <tr key={p.k}><td><i className={`dot ${p.cls}`} />{p.label}</td><td className="r">{fmtInt(p.tokens)}</td><td className="r hide-sm">${p.rate}</td><td className="r"><b>{fmtUsd(p.usd)}</b><small className="block amuted">{Math.round((p.usd / partsTotal) * 100)}%</small></td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card table-card">
            <h3 className="tc-title">By theme</h3>
            <table className="atable">
              <thead><tr><th>Theme</th><th className="r">Photos</th><th className="r hide-sm">Tests</th><th className="r hide-sm">Customer $</th><th className="r hide-sm">Tests $</th><th className="r hide-sm">Failures $</th><th className="r">Total</th><th className="r">Per photo</th></tr></thead>
              <tbody>
                {sum.by_theme.map((t) => (
                  <tr key={t.id || t.name}>
                    <td><b>{t.name || '—'}</b></td><td className="r">{t.images}</td><td className="r hide-sm">{t.tests}</td>
                    <td className="r hide-sm">{fmtUsd(t.gen_cost)}</td><td className="r hide-sm">{fmtUsd(t.test_cost)}</td><td className="r hide-sm">{fmtUsd(t.wasted)}</td>
                    <td className="r"><b>{fmtUsd(t.cost)}</b><small className="block amuted">{fmtInr(t.cost, rate)}</small></td><td className="r">{t.images ? fmtUsd(t.per_image) : '—'}</td>
                  </tr>
                ))}
                {sum.by_theme.length === 0 && <tr><td colSpan={8} className="amuted center-txt">No AI calls in this range.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div className="card table-card">
        <div className="tc-head">
          <h3>Every AI call {rows ? <small className="amuted">· {fmtInt(rows.total)}</small> : null}</h3>
          <div className="row gap wrap-row">
            <select className="ainput" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">Customers + tests</option><option value="generation">Customer photos</option><option value="test">Admin tests</option></select>
            <select className="ainput" value={st} onChange={(e) => setSt(e.target.value)}><option value="">All results</option><option value="ok">Successful</option><option value="failed">Failed</option></select>
            <select className="ainput" value={themeId} onChange={(e) => setThemeId(e.target.value)}><option value="">All themes</option>{(sum?.by_theme || []).filter((t) => t.id).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
          </div>
        </div>
        {!rows && <div className="center-pad"><Spinner /></div>}
        {rows && (
          <table className="atable clickable">
            <thead><tr><th>When</th><th>Type</th><th>Theme</th><th className="hide-sm">By</th><th>Result</th><th className="r hide-sm">Tokens in / out</th><th className="r hide-sm">Time</th><th className="r">Cost</th></tr></thead>
            <tbody>
              {rows.calls.map((c) => (
                <tr key={c.id} onClick={() => setView(c)}>
                  <td className="nowrap">{timeAgo(c.created_at)}<small className="block amuted">{c.attempt > 1 ? `attempt ${c.attempt}` : fmtDate(c.created_at).split(',').slice(0, 1)}</small></td>
                  <td><span className={`tag ${c.kind === 'test' ? 'st-planned' : ''}`}>{c.kind === 'test' ? 'Test' : 'Customer'}</span></td>
                  <td>{c.theme.name}</td>
                  <td className="hide-sm"><small>{c.kind === 'test' ? c.admin_email || 'admin' : c.user?.email}</small></td>
                  <td><span className={`tag ${c.status === 'ok' ? 'st-done' : 'st-failed'}`}>{CALL_STATUS[c.status] || c.status}</span>{c.estimated && <small className="block amuted">estimated</small>}</td>
                  <td className="r hide-sm">{fmtInt(c.tokens?.input_total)} / {fmtInt((c.tokens?.output_image || 0) + (c.tokens?.output_text || 0) + (c.tokens?.thinking || 0))}</td>
                  <td className="r hide-sm">{c.latency_ms ? `${(c.latency_ms / 1000).toFixed(1)}s` : '—'}</td>
                  <td className="r"><b>{fmtUsd(c.cost?.total)}</b><small className="block amuted">{fmtInr(c.cost?.total, rate)}</small></td>
                </tr>
              ))}
              {rows.calls.length === 0 && <tr><td colSpan={8} className="amuted center-txt">No AI calls match.</td></tr>}
            </tbody>
          </table>
        )}
        {rows?.has_more && <div className="center-pad"><button className="abtn" disabled={loading} onClick={() => load(rows.calls.length)}>{loading ? 'Loading…' : 'Load more'}</button></div>}
      </div>
      {view && <CallModal c={view} rate={rate} onClose={() => setView(null)} />}
    </>
  );
}

function CallModal({ c, rate, onClose }) {
  const px = (w, h) => (w ? `${w}×${h}` : '—');
  const kb = (b) => (b ? `${(b / 1024).toFixed(0)} KB` : '—');
  const rows = [
    ['Type', c.kind === 'test' ? `Admin test${c.admin_email ? ` · ${c.admin_email}` : ''}` : `Customer photo · ${c.user?.name ? c.user.name + ' · ' : ''}${c.user?.email || ''}`],
    ['Theme', c.theme.name],
    ['When', `${fmtDate(c.created_at)} · day ${c.day}`],
    ['Result', `${CALL_STATUS[c.status] || c.status}${c.attempt ? ` · attempt ${c.attempt}` : ''}`],
    ['Billed', c.billed === true ? 'Yes' : c.billed === false ? 'No (API rejected the call)' : 'Unknown (no response) — costed as $0'],
    ['Model', `${c.model}${c.model_version && c.model_version !== c.model ? ` (${c.model_version})` : ''} · ${c.location || ''}`],
    ['Prompt', `${c.prompt_version || '—'} · ${fmtInt(c.prompt_chars)} characters · ${c.refs ? `${c.refs.count} reference image${c.refs.count === 1 ? '' : 's'}` : '—'}`],
    ['Output shape', c.aspect_ratio || '—'],
    ['Customer photo', c.input ? `${px(c.input.original_width, c.input.original_height)} ${c.input.original_format || ''} ${kb(c.input.original_bytes)} → sent ${px(c.input.sent_width, c.input.sent_height)} ${kb(c.input.sent_bytes)}` : '—'],
    ['Generated image', c.output ? `${px(c.output.width, c.output.height)} · ${kb(c.output.bytes)} · ${c.output.mime || ''}` : '—'],
    ['AI time', c.latency_ms ? `${(c.latency_ms / 1000).toFixed(1)}s` : '—'],
    ['HTTP / finish', `${c.http_status ?? '—'} · ${c.finish_reason || '—'}`],
    ['Response id', c.response_id || '—'],
  ];
  const r = c.rates || {};
  return (
    <Modal onClose={onClose} wide>
      <div className="gen-modal call-modal">
        {(c.input_url || c.result_url) && (
          <div className="gen-pair">
            <figure><figcaption>Input</figcaption>{c.input_url ? <img src={c.input_url} alt="" /> : <div className="thumb-ph big">—</div>}</figure>
            <figure><figcaption>{c.status === 'ok' ? 'Result' : 'Final result of this photo'}</figcaption>{c.result_url ? <img src={c.result_url} alt="" /> : <div className="thumb-ph big">{c.generation_status || 'none'}</div>}</figure>
          </div>
        )}
        <div className="call-total"><b>{fmtUsd(c.cost?.total)}</b><span>{fmtInr(c.cost?.total, rate)}</span>{c.estimated && <span className="tag st-pending">estimated</span>}{c.backfilled && <span className="tag">from older record</span>}</div>
        <table className="atable mini">
          <thead><tr><th>Part</th><th className="r">Tokens</th><th className="r">Rate /1M</th><th className="r">USD</th></tr></thead>
          <tbody>
            {COST_PARTS.map(([k, label, rk, cls]) => (
              <tr key={k}><td><i className={`dot ${cls}`} />{label}</td><td className="r">{fmtInt(c.tokens?.[k])}</td><td className="r">${r[rk] ?? '—'}</td><td className="r">{fmtUsd(c.cost?.[k])}</td></tr>
            ))}
            <tr className="tot"><td>Total</td><td className="r">{fmtInt(c.tokens?.total)}</td><td /><td className="r">{fmtUsd(c.cost?.total)}</td></tr>
          </tbody>
        </table>
        <div className="kv-list">{rows.map(([k, v]) => <div key={k}><small>{k}</small><span>{v}</span></div>)}</div>
        {c.error && <div className="alert-a">{c.error}</div>}
        {c.usage_raw && <details className="raw"><summary>Raw usage from Google</summary><pre>{JSON.stringify(c.usage_raw, null, 2)}</pre></details>}
      </div>
    </Modal>
  );
}

// ─── Settings ──────────────────────────────────────────────────────────────
function AdminSettings() {
  const { call, notify } = useAdmin();
  const [s, setS] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { call('/admin/settings').then((d) => setS(d.settings)).catch((e) => notify(e.message, 'error')); }, [call, notify]);
  const set = (k, v) => setS((p) => ({ ...p, [k]: v }));
  const save = async () => {
    setSaving(true);
    try { const d = await call('/admin/settings', { method: 'PUT', body: s }); setS(d.settings); notify('Settings saved', 'success'); }
    catch (e) { notify(e.message, 'error'); }
    setSaving(false);
  };
  if (!s) return <div className="center-pad"><Spinner /></div>;
  const pr = s.pricing || {};
  const setP = (k, v) => setS((p) => ({ ...p, pricing: { ...(p.pricing || {}), [k]: v } }));
  const pos = s.watermark_position || 'bottom-right';
  const posStyle = {
    top: pos.startsWith('top') ? '3%' : 'auto', bottom: pos.startsWith('bottom') ? '3%' : 'auto',
    left: pos.endsWith('left') ? '3%' : pos.endsWith('center') ? '50%' : 'auto', right: pos.endsWith('right') ? '3%' : 'auto',
    transform: pos.endsWith('center') ? 'translateX(-50%)' : 'none', width: `${s.watermark_size_pct}%`, opacity: s.watermark_opacity,
  };
  return (
    <>
      <PageHead title="Settings"><button className="abtn abtn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save settings'}</button></PageHead>
      <div className="adm-cols">
        <div className="card form">
          <h3>App</h3>
          <label>App name<input className="ainput" value={s.app_name} maxLength={40} onChange={(e) => set('app_name', e.target.value)} /></label>
          <label>Tagline<input className="ainput" value={s.tagline} maxLength={160} onChange={(e) => set('tagline', e.target.value)} /></label>
          <label>Free generations per user per day<input className="ainput" type="number" min={0} value={s.daily_limit} onChange={(e) => set('daily_limit', e.target.value)} /></label>
          <Switch on={s.generation_enabled !== false} onChange={() => set('generation_enabled', s.generation_enabled === false)} label="Generation enabled (turn off to pause all generations)" />
        </div>
        <div className="card form">
          <h3>Watermark</h3>
          <Switch on={s.watermark_enabled !== false} onChange={() => set('watermark_enabled', s.watermark_enabled === false)} label="Add watermark to every photo" />
          <div className="row gap wrap-row">
            <AssetInput folder="watermark" png value={s.watermark} onChange={(v) => set('watermark', v)} label="Company logo (transparent PNG)" />
            <div className="wm-preview">
              <span className="asset-label">Preview</span>
              <div className="wm-canvas">
                {s.watermark?.url ? <img src={s.watermark.url} alt="" style={posStyle} /> : <span className="wm-text" style={{ ...posStyle, width: 'auto' }}>{s.app_name}</span>}
              </div>
            </div>
          </div>
          {!s.watermark?.url && <p className="amuted small">No logo yet — the app name is used as a text watermark.</p>}
          <label>Logo size: {s.watermark_size_pct}% of photo width<input type="range" min={5} max={50} value={s.watermark_size_pct} onChange={(e) => set('watermark_size_pct', Number(e.target.value))} /></label>
          <label>Opacity: {Math.round(s.watermark_opacity * 100)}%<input type="range" min={10} max={100} value={Math.round(s.watermark_opacity * 100)} onChange={(e) => set('watermark_opacity', Number(e.target.value) / 100)} /></label>
          <label>Position
            <select className="ainput" value={pos} onChange={(e) => set('watermark_position', e.target.value)}>
              {['bottom-right', 'bottom-left', 'bottom-center', 'top-right', 'top-left'].map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
          <p className="amuted small">Applies to new photos only.</p>
        </div>
        <div className="card form">
          <h3>AI pricing <small className="amuted">USD per 1M tokens</small></h3>
          <p className="amuted small">Used to cost every AI call in <Link to="/admin/costs">AI costs</Link>. Defaults are Google's list prices for Gemini 3.1 Flash Image. Changes apply to new calls only; old calls keep the rates they were costed with.</p>
          <div className="row gap wrap-row">
            <label className="grow">Input (text + images)<input className="ainput" type="number" step="0.01" min={0} value={pr.input_per_m} onChange={(e) => setP('input_per_m', e.target.value)} /></label>
            <label className="grow">Text & thinking output<input className="ainput" type="number" step="0.01" min={0} value={pr.output_text_per_m} onChange={(e) => setP('output_text_per_m', e.target.value)} /></label>
          </div>
          <div className="row gap wrap-row">
            <label className="grow">Image output<input className="ainput" type="number" step="0.01" min={0} value={pr.output_image_per_m} onChange={(e) => setP('output_image_per_m', e.target.value)} /></label>
            <label className="grow">USD → INR<input className="ainput" type="number" step="0.01" min={1} value={pr.usd_inr} onChange={(e) => setP('usd_inr', e.target.value)} /></label>
          </div>
          <p className="amuted small">A 1K image is 1,120 output tokens → {fmtUsd((Number(pr.output_image_per_m) || 0) * 1120 / 1e6)} each, plus input and thinking.</p>
        </div>
      </div>
    </>
  );
}
