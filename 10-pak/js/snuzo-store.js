/* SNUZO – klient sklepu (WooCommerce Store API + DM Store API na sklep.snuzo.pl).
   Wzorzec komunikacji: tester snuzo-test-store-api.php (V6.0.2).
   Bez kluczy, haseł i danych klientów w kodzie. Bez localStorage dla danych sesji/zamówień. */
(function () {
  "use strict";
  const STORE = "https://sklep.snuzo.pl";
  const CFG = {
    api: STORE + "/wp-json/wc/store/v1",
    dmApi: STORE + "/wp-json/dm-store/v1",
    bootstrap: STORE + "/wp-admin/admin-ajax.php?action=dm_store_bootstrap",
    me: STORE + "/wp-json/wp/v2/users/me?context=edit&_fields=id,roles",
    storeOrigin: STORE,
    publicOrigin: "https://snuzo.pl",
    category: "saszetki",
    ext: "snuzo-product",
    paymentOrigins: ["https://paywall.paynow.pl"],
    fakturownia: "wpdesk-fakturownia-checkout",
  };
  const S = {
    nonce: "", restNonce: "", boot: null, ready: false, auth: "unknown", customerId: 0,
    blocked: false, cart: null, products: null, bySlug: {}, paynow: null, paynowSig: "", schema: null,
    /* katalog: idle | loading | retry (chwilowy błąd, ponawiamy w tle) | cached (dane z sessionStorage, odświeżamy) | ok | error (błąd trwały) */
    catalog: "idle", catalogError: null,
  };
  /* odporność odczytu katalogu (tylko publiczne GET /products, bez wpływu na koszyk/zamówienie/płatność) */
  const REQ_TIMEOUT = 15000, BACKOFF = [500, 1000, 2000, 4000, 8000], SLOW_RETRY = 30000;
  const CACHE_KEY = "snuzo:catalog:v1", CACHE_TTL = 30 * 60 * 1000;
  const listeners = new Set();
  const emit = () => listeners.forEach(fn => { try { fn(S) } catch (e) { } });

  class StoreError extends Error { constructor(msg, status, code) { super(msg); this.status = status; this.code = code } }

  /* ---------- pomocnicze ---------- */
  function cleanText(s) {
    return String(s ?? "").replace(/&#(x[0-9a-f]+|[0-9]+);/gi, (m, n) => { const v = n[0].toLowerCase() === "x" ? parseInt(n.slice(1), 16) : Number(n); return v >= 0 && v <= 0x10ffff ? String.fromCodePoint(v) : m })
      .replace(/&(nbsp|amp|quot|ndash|mdash|bdquo|rdquo|lt|gt);/g, (m, k) => ({ nbsp: " ", amp: "&", quot: '"', ndash: "–", mdash: "—", bdquo: "„", rdquo: "”", lt: "<", gt: ">" }[k]));
  }
  function money(value, info) {
    if (value === null || value === undefined || value === "") return "—";
    const minor = Number(info?.currency_minor_unit ?? 2), cur = info?.currency_code ?? "PLN";
    return new Intl.NumberFormat("pl-PL", { style: "currency", currency: cur }).format(Number(value) / 10 ** minor);
  }
  const gross = (a, b) => (a === null || a === undefined) ? null : String(BigInt(a) + BigInt(b ?? 0));
  const esc = s => cleanText(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const validOrderId = id => /^[1-9][0-9]{0,18}$/.test(String(id ?? ""));
  const validKey = k => typeof k === "string" && /^wc_order_[A-Za-z0-9]{6,64}$/.test(k);
  function strictUrl(raw, origin) { try { const u = new URL(raw); return u.protocol === "https:" && !u.username && !u.password && (!origin || u.origin === origin) ? u : null } catch (e) { return null } }

  /* ---------- sesja ---------- */
  let bootPromise = null;
  function init(force) { if (!bootPromise || force) bootPromise = bootstrap(); return bootPromise }
  async function bootstrap() {
    S.ready = false; S.boot = null; S.nonce = ""; S.restNonce = ""; S.customerId = 0; S.auth = "unknown"; S.blocked = false; S.paynow = null;
    const r = await fetch(CFG.bootstrap, { method: "POST", headers: { Accept: "application/json", "X-DM-Store": "1" }, credentials: "include", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer" });
    if (!r.ok) throw new StoreError("Sklep jest chwilowo niedostępny (HTTP " + r.status + ").", r.status);
    const d = await r.json();
    if (typeof d.logged_in !== "boolean" || !d.modules) throw new StoreError("Nieprawidłowa odpowiedź sklepu.");
    if (d.unsupported_account) { S.blocked = true; throw new StoreError("To konto nie może robić zakupów w sklepie. Zaloguj się kontem klienta.") }
    if (!d.rest_nonce || !d.store_nonce) throw new StoreError("Brak tokenu sesji sklepu.");
    const api = strictUrl(d.store_api, CFG.storeOrigin), dm = strictUrl(d.account_api, CFG.storeOrigin);
    if (api) CFG.api = api.href.replace(/\/$/, ""); if (dm) CFG.dmApi = dm.href.replace(/\/$/, "");
    S.boot = d; S.restNonce = d.rest_nonce; S.nonce = d.store_nonce;
    if (Array.isArray(d.public_frontend?.payment_origins)) CFG.paymentOrigins = d.public_frontend.payment_origins.filter(o => strictUrl(o));
    if (d.logged_in) {
      S.blocked = true;
      const u = await fetch(CFG.me, { headers: { "X-WP-Nonce": S.restNonce }, credentials: "include", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer" });
      if (!u.ok) throw new StoreError("Nie można potwierdzić zalogowanego klienta.");
      const me = await u.json();
      if (!Number.isInteger(me.id) || me.id < 1 || !Array.isArray(me.roles) || !me.roles.length || me.roles.some(x => !["customer", "subscriber"].includes(x))) throw new StoreError("To konto nie może robić zakupów w sklepie.");
      S.customerId = me.id; S.auth = "customer"; S.blocked = false;
    } else S.auth = "guest";
    S.ready = true; emit(); return S;
  }

  async function api(path, method = "GET", body, meta) {
    const isPublic = method === "GET" && /^\/products(?:[/?]|$)/.test(path);
    if (!isPublic) { await init(); if (S.blocked || S.auth === "unknown") throw new StoreError("Sesja sklepu nie jest potwierdzona. Odśwież stronę.") }
    const headers = { Accept: "application/json" };
    if (!isPublic && S.nonce) headers.Nonce = S.nonce;
    if (!isPublic && S.restNonce) headers["X-WP-Nonce"] = S.restNonce;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let res;
    const ctl = isPublic ? new AbortController() : null, tm = ctl ? setTimeout(() => ctl.abort(), REQ_TIMEOUT) : 0;
    try { res = await fetch(CFG.api + path, { method, headers, credentials: isPublic ? "omit" : "include", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer", ...(ctl ? { signal: ctl.signal } : {}), ...(body === undefined ? {} : { body: JSON.stringify(body) }) }) }
    catch (e) { clearTimeout(tm); if (ctl?.signal.aborted) throw new StoreError("Sklep odpowiada zbyt długo.", 0, "timeout"); throw new StoreError("Brak połączenia ze sklepem. Sprawdź internet i spróbuj ponownie.", 0, "network") }
    const nn = res.headers.get("Nonce"); if (!isPublic && nn && res.ok) S.nonce = nn;
    const rn = res.headers.get("X-WP-Nonce"); if (!isPublic && rn && res.ok) S.restNonce = rn;
    const uid = res.headers.get("User-ID");
    if (res.ok && /^\/cart(?:[/?]|$)/.test(path) && uid !== null && ((S.auth === "customer" && Number(uid) !== S.customerId) || (S.auth === "guest" && Number(uid) !== 0))) { S.blocked = true; throw new StoreError("Sesja klienta się zmieniła. Odśwież stronę.") }
    let data; try { data = await res.json() } catch (e) { clearTimeout(tm); if (ctl?.signal.aborted) throw new StoreError("Sklep odpowiada zbyt długo.", 0, "timeout"); throw new StoreError("Sklep zwrócił nieoczekiwaną odpowiedź (HTTP " + res.status + ").", res.status) }
    clearTimeout(tm);
    if (!res.ok) {
      /* meta.soft: odmowa dostępu do konkretnego zamówienia (zły e-mail/klucz/właściciel) nie unieważnia sesji; błędy nonce tak */
      if (!isPublic && (res.status === 401 || res.status === 403) && (!meta?.soft || /nonce/i.test(String(data?.code ?? "")))) { S.blocked = true; bootPromise = null }
      if (res.status === 429) throw new StoreError("Zbyt wiele prób. Odczekaj chwilę.", 429, "rate");
      throw new StoreError(cleanText(data?.message ?? "Błąd sklepu"), res.status, data?.code);
    }
    if (meta) { meta.totalPages = res.headers.get("X-WP-TotalPages") }
    return data;
  }

  async function dm(path, method = "GET", body, { guestOnly = false, requireLogin = true } = {}) {
    await init();
    if (S.blocked || !S.restNonce || (requireLogin && S.auth !== "customer") || (guestOnly && S.auth !== "guest")) throw new StoreError(requireLogin ? "Zaloguj się, aby kontynuować." : "Sesja sklepu nie jest potwierdzona.");
    const headers = { Accept: "application/json", "X-DM-Store": "1", "X-WP-Nonce": S.restNonce };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let r;
    try { r = await fetch(CFG.dmApi + path, { method, headers, credentials: "include", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer", ...(body === undefined ? {} : { body: JSON.stringify(body) }) }) }
    catch (e) { throw new StoreError("Brak połączenia ze sklepem.", 0, "network") }
    const nn = r.headers.get("X-WP-Nonce"); if (nn && r.ok) S.restNonce = nn;
    let d; try { d = await r.json() } catch (e) { throw new StoreError("Nieoczekiwana odpowiedź konta (HTTP " + r.status + ").", r.status) }
    if (!r.ok) {
      if (r.status === 401 || ["rest_cookie_invalid_nonce", "dm_nonce", "dm_account_type"].includes(d?.code)) { S.blocked = true; bootPromise = null }
      if (r.status === 429) throw new StoreError("Zbyt wiele prób. Odczekaj chwilę.", 429, "rate");
      throw new StoreError(cleanText(d?.message ?? "Operacja nie powiodła się"), r.status, d?.code);
    }
    return d;
  }

  /* ---------- katalog ---------- */
  /* products(): obietnica gotowego katalogu. Chwilowe błędy (sieć, timeout, 5xx, 429) ponawiamy w tle
     co 0,5/1/2/4/8 s, potem co 30 s do skutku; wznawiamy po powrocie internetu i karty. Dane z sessionStorage
     pokazujemy od razu, a aktualne z WooCommerce (źródło nadrzędne) dociągamy w tle. */
  let ready = null, resolveReady = null, rejectReady = null, retryTimer = 0, attempt = 0, inflight = false;
  const transient = e => ["network", "timeout", "rate"].includes(e?.code) || !e?.status || e.status === 408 || e.status >= 500;
  function setCatalog(list, status) {
    S.products = list; S.bySlug = {};
    for (const p of list) { const k = String(p.slug || "").replace(/^snuzo-/, ""); if (k) S.bySlug[k] = p }
    S.catalog = status; S.catalogError = null; emit();
  }
  function readCache() { try { const c = JSON.parse(sessionStorage.getItem(CACHE_KEY) || "null"); if (c && Array.isArray(c.d) && c.d.length && Date.now() - c.t < CACHE_TTL) return c.d } catch (e) { } return null }
  function writeCache(d) { try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), d })) } catch (e) { } }
  function products() {
    if (!ready) {
      ready = new Promise((res, rej) => { resolveReady = res; rejectReady = rej });
      const c = readCache();
      if (c) { setCatalog(c, "cached"); resolveReady(S.products) } else { S.catalog = "loading"; emit() }
      loadNow();
    }
    return ready;
  }
  async function loadNow() {
    if (inflight) return; inflight = true; clearTimeout(retryTimer); retryTimer = 0;
    try { const list = await loadProducts(); writeCache(list); attempt = 0; setCatalog(list, "ok"); resolveReady?.(S.products) }
    catch (e) {
      S.catalogError = e;
      if (transient(e)) { if (S.catalog !== "cached") S.catalog = "retry"; retryTimer = setTimeout(loadNow, attempt < BACKOFF.length ? BACKOFF[attempt] : SLOW_RETRY); attempt++ }
      else if (S.catalog !== "cached") { S.catalog = "error"; const r = rejectReady; ready = null; r?.(e) }
      emit();
    } finally { inflight = false }
  }
  function resume() { if (ready && S.catalog !== "ok" && S.catalog !== "error") { attempt = 0; loadNow() } }
  addEventListener("online", resume);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) resume() });
  async function loadProducts() {
    const map = new Map();
    for (let page = 1; page <= 50; page++) {
      const meta = {}, q = new URLSearchParams({ category: CFG.category, page: String(page), per_page: "100", orderby: "id", order: "asc" });
      let data;
      try { data = await api("/products?" + q, "GET", undefined, meta) }
      catch (e) { if (page > 1 && e.status === 400) break; throw e }
      if (!Array.isArray(data)) throw new StoreError("Nieprawidłowa lista produktów.");
      let added = 0; for (const p of data) { if (Number.isInteger(p?.id) && !map.has(p.id)) { map.set(p.id, p); added++ } }
      const pages = meta.totalPages && /^\d+$/.test(meta.totalPages) ? Number(meta.totalPages) : null;
      if (!data.length || !added || (pages !== null ? page >= pages : data.length < 100)) break;
    }
    return [...map.values()];
  }
  const product = slug => S.bySlug[slug] || null;
  const acf = p => p?.extensions?.[CFG.ext] || {};
  const price = p => p ? money(p.prices?.price, p.prices) : "—";

  /* ---------- koszyk ---------- */
  function setCart(c) { S.cart = c; emit(); return c }
  async function getCart() { return setCart(await api("/cart")) }
  async function addItem(slug, quantity = 1) {
    if (!S.products) await Promise.race([products(), new Promise((_, rej) => setTimeout(() => rej(new StoreError("Wczytujemy ceny – spróbuj za chwilę.", 0, "loading")), REQ_TIMEOUT))]);
    const p = product(slug);
    if (!p) throw new StoreError("Ten smak jest chwilowo niedostępny.");
    if (!p.is_purchasable || !p.is_in_stock) throw new StoreError(cleanText(p.name) + " – chwilowo brak w magazynie.");
    return setCart(await api("/cart/add-item", "POST", { id: p.id, quantity }));
  }
  const updateItem = (key, quantity) => api("/cart/update-item", "POST", { key, quantity }).then(setCart);
  const removeItem = key => api("/cart/remove-item", "POST", { key }).then(setCart);
  const applyCoupon = code => api("/cart/apply-coupon", "POST", { code }).then(setCart);
  const removeCoupon = code => api("/cart/remove-coupon", "POST", { code }).then(setCart);
  const updateCustomer = a => api("/cart/update-customer", "POST", a).then(setCart);
  const selectRate = (package_id, rate_id) => api("/cart/select-shipping-rate", "POST", { package_id, rate_id }).then(setCart);
  function itemSlug(item) { const p = S.products?.find(x => x.id === item.id); return String(p?.slug || item.permalink?.match(/product\/([^/]+)/)?.[1] || "").replace(/^snuzo-/, "") }
  const count = () => S.cart?.items_count ?? 0;

  /* ---------- checkout ---------- */
  async function checkoutSchema() {
    const s = await api("/checkout", "OPTIONS");
    const post = (s.endpoints ?? []).find(e => (e.methods ?? []).includes("POST"));
    const args = post?.args ?? {};
    const inv = args.extensions?.properties?.[CFG.fakturownia]?.properties ?? s.schema?.properties?.extensions?.properties?.[CFG.fakturownia]?.properties ?? {};
    const extra = args.additional_fields?.properties ?? s.schema?.properties?.additional_fields?.properties ?? {};
    S.schema = { args, invoice: inv, additional: extra, createAccount: Object.hasOwn(args, "create_account") };
    return S.schema;
  }
  const paymentSig = () => JSON.stringify([S.cart?.totals?.total_price, S.cart?.payment_methods ?? [], S.cart?.shipping_rates ?? [], S.customerId]);
  async function paynowOptions() {
    if (!S.boot?.modules?.payment_options) return null;
    const sig = paymentSig(); const d = await dm("/payment/options", "POST", {}, { requireLogin: false });
    if (!d.methods || typeof d.methods !== "object") throw new StoreError("Brak opcji płatności Paynow.");
    S.paynow = d.methods; S.paynowSig = sig; return d.methods;
  }
  const paynowFor = method => S.paynowSig === paymentSig() ? S.paynow?.[method] ?? null : null;
  const lockerNeeded = () => (S.cart?.shipping_rates ?? []).some(p => (p.shipping_rates ?? []).some(r => r.selected && String(r.method_id ?? r.rate_id).startsWith("easypack_parcel_machines")));

  let placing = false, uncertain = false;
  async function placeOrder(payload) {
    if (placing) throw new StoreError("Zamówienie jest już wysyłane.");
    if (uncertain) throw new StoreError("Nie mamy pewności, czy poprzednie zamówienie zostało złożone. Sprawdź e-mail lub skontaktuj się z nami, zanim spróbujesz ponownie.");
    placing = true; uncertain = true;
    try {
      const r = await api("/checkout", "POST", payload);
      if (!validOrderId(r.order_id) || !validKey(r.order_key)) throw new StoreError("Sklep nie potwierdził numeru zamówienia. Sprawdź e-mail przed ponowną próbą.");
      uncertain = false; return r;
    } catch (e) {
      if (e.status && e.status >= 400 && e.status < 500 && e.code !== "rate") uncertain = false; // walidacja – zamówienie nie powstało
      throw e;
    } finally { placing = false }
  }
  function classifyRedirect(raw, orderId, orderKey) {
    const u = strictUrl(raw); if (!u || !validOrderId(orderId) || !validKey(orderKey) || u.hash) return null;
    if (u.origin === CFG.storeOrigin) return { url: u.href, kind: "native" };
    if (CFG.paymentOrigins.includes(u.origin)) return { url: u.href, kind: "gateway" };
    if (u.origin === CFG.publicOrigin) return { url: u.href, kind: "public" };
    return null;
  }
  async function guestOrder(order_id, order_key, billing_email) {
    if (!validOrderId(order_id) || !validKey(order_key)) throw new StoreError("Nieprawidłowy link do zamówienia.");
    return dm("/order/guest", "POST", { order_id: String(order_id), order_key, billing_email: String(billing_email || "").trim() }, { guestOnly: true, requireLogin: false });
  }

  /* ---------- opłacenie istniejącego zamówienia (order-pay przez Store API) ---------- */
  async function payableOrder(order_id, order_key, billing_email) {
    if (!validOrderId(order_id) || !validKey(order_key)) throw new StoreError("Nieprawidłowy link do płatności.", 404, "dm_bad_link");
    const q = new URLSearchParams({ key: order_key }), em = String(billing_email || "").trim(); if (em) q.set("billing_email", em);
    return api("/order/" + order_id + "?" + q, "GET", undefined, { soft: true });
  }
  let paying = false;
  async function payOrder(order_id, body) {
    if (!validOrderId(order_id) || !validKey(body?.key)) throw new StoreError("Nieprawidłowy link do płatności.", 404, "dm_bad_link");
    if (paying) throw new StoreError("Płatność jest już rozpoczynana.");
    paying = true;
    try { return await api("/checkout/" + order_id, "POST", body, { soft: true }) } finally { paying = false }
  }

  /* ---------- konto ---------- */
  async function nativeAccount(action, values) {
    await init();
    if (!["login", "register"].includes(action) || S.auth !== "guest") throw new StoreError("Jesteś już zalogowany.");
    const accUrl = strictUrl(S.boot?.native?.account, CFG.storeOrigin); if (!accUrl) throw new StoreError("Logowanie jest chwilowo niedostępne.");
    const res = await fetch(accUrl.href, { credentials: "include", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer" });
    if (!res.ok) throw new StoreError("Logowanie jest chwilowo niedostępne.");
    const doc = new DOMParser().parseFromString(await res.text(), "text/html");
    const token = doc.querySelector('input[name="' + (action === "login" ? "woocommerce-login-nonce" : "woocommerce-register-nonce") + '"]');
    const form = token?.closest("form"); if (!form || !token.value) throw new StoreError(action === "login" ? "Logowanie jest chwilowo niedostępne." : "Rejestracja jest chwilowo niedostępna.");
    const dest = new URL(form.getAttribute("action") || accUrl.href, accUrl.href);
    if (dest.origin !== CFG.storeOrigin || dest.pathname.replace(/\/$/, "") !== accUrl.pathname.replace(/\/$/, "") || dest.search || dest.hash) throw new StoreError("Nieobsługiwany formularz konta.");
    const data = new URLSearchParams(); for (const i of form.querySelectorAll('input[type="hidden"][name]')) if (!i.disabled) data.append(i.name, i.value);
    const need = new Set(action === "login" ? ["username", "password"] : ["email", "username", "password"]);
    for (const i of form.querySelectorAll("input[required][name],select[required][name],textarea[required][name]")) if (!i.disabled && !need.has(i.name)) throw new StoreError("Formularz wymaga dodatkowej weryfikacji – spróbuj później.");
    for (const n of need) { const f = form.querySelector('input[name="' + n + '"]'); if (!f || f.disabled) continue; const v = values[n] ?? ""; if ((f.required || n === "email" || action === "login") && !v) throw new StoreError("Uzupełnij wszystkie pola."); data.set(n, v) }
    data.set(action, action === "login" ? "Log in" : "Register");
    try { await fetch(dest.href, { method: "POST", body: data, credentials: "include", cache: "no-store", redirect: "manual", referrerPolicy: "no-referrer" }) }
    catch (e) { bootPromise = null; throw new StoreError("Nie wiemy, czy operacja się udała. Odśwież stronę i sprawdź, czy jesteś zalogowany.") }
    await init(true); try { await getCart() } catch (e) { }
    return S.auth;
  }
  let formInfo = null;
  async function registerInfo() {
    if (formInfo) return formInfo; await init();
    const accUrl = strictUrl(S.boot?.native?.account, CFG.storeOrigin); if (!accUrl) return { password: false };
    try { const r = await fetch(accUrl.href, { credentials: "include", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer" }); const doc = new DOMParser().parseFromString(await r.text(), "text/html"); const f = doc.querySelector('input[name="woocommerce-register-nonce"]')?.closest("form"); formInfo = { password: !!f?.querySelector('input[name="password"]'), username: !!f?.querySelector('input[name="username"]') } } catch (e) { formInfo = { password: true } }
    return formInfo;
  }
  const login = (username, password) => nativeAccount("login", { username, password });
  const register = (email, password, username) => nativeAccount("register", { email, password, username: username || "" });
  async function logout() { try { await dm("/auth/logout", "POST", {}) } finally { S.cart = null; await init(true); try { await getCart() } catch (e) { } } }
  async function resetRequest(loginOrEmail) {
    await init(); if (S.auth !== "guest") throw new StoreError("Najpierw się wyloguj.");
    const d = await dm("/auth/password-reset", "POST", { login: String(loginOrEmail).trim() }, { guestOnly: true, requireLogin: false });
    if (d.ok !== true) throw new StoreError("Nie udało się wysłać linku. Spróbuj ponownie.");
    return d;
  }
  async function resetConfirm(loginName, key, password) {
    const bytes = new TextEncoder().encode(password).length;
    if (bytes < 12 || bytes > 256 || password.trim() !== password) throw new StoreError("Hasło: 12–256 znaków, bez spacji na początku i końcu.");
    const d = await dm("/auth/password-reset/confirm", "POST", { login: loginName, key, new_password: password }, { guestOnly: true, requireLogin: false });
    if (d.ok !== true) throw new StoreError("Link wygasł lub jest nieprawidłowy. Wygeneruj nowy.");
    await init(true); return d;
  }
  const account = {
    dashboard: () => dm("/account"),
    profile: () => dm("/account/profile"),
    saveProfile: body => dm("/account/profile", "PATCH", body),
    addresses: () => dm("/account/addresses"),
    saveAddress: (type, body) => dm("/account/addresses/" + (type === "shipping" ? "shipping" : "billing"), "PUT", body),
    orders: (page = 1) => dm("/account/orders?page=" + Math.max(1, parseInt(page) || 1) + "&per_page=10"),
    order: id => { if (!validOrderId(id)) throw new StoreError("Nieprawidłowy numer zamówienia."); return dm("/account/orders/" + id) },
    cancel: id => { if (!validOrderId(id)) throw new StoreError("Nieprawidłowy numer zamówienia."); return dm("/account/orders/" + id + "/cancel", "POST", {}) },
    password: (current_password, new_password) => dm("/account/password", "POST", { current_password, new_password }),
    downloads: () => dm("/account/downloads"),
  };

  window.SnuzoStore = {
    CFG, state: S, StoreError, init, on: fn => { listeners.add(fn); return () => listeners.delete(fn) },
    cleanText, esc, money, gross, validOrderId, validKey, strictUrl,
    products, product, acf, price, getCart, addItem, updateItem, removeItem, applyCoupon, removeCoupon, updateCustomer, selectRate, itemSlug, count,
    checkoutSchema, paynowOptions, paynowFor, lockerNeeded, placeOrder, classifyRedirect, guestOrder, payableOrder, payOrder,
    login, register, registerInfo, logout, resetRequest, resetConfirm, account,
    get isLoggedIn() { return S.auth === "customer" },
  };
})();

/* Kod pocztowy: sam wstawia „-” po dwóch cyfrach (00-000) – prośba Piotra 16.12 */
document.addEventListener("input", e => {
  const i = e.target;
  if (!(i instanceof HTMLInputElement) || !/postcode$/.test(i.id || i.name || "")) return;
  const d = i.value.replace(/\D/g, "").slice(0, 5);
  const v = d.length > 2 ? d.slice(0, 2) + "-" + d.slice(2) : d;
  if (v !== i.value) i.value = v;
});
