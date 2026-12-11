/* SNUZO – kasa (checkout) i potwierdzenie zamówienia. Wymaga js/snuzo-store.js. */
(function () {
  "use strict";
  const S = window.SnuzoStore, $ = id => document.getElementById(id), esc = S.esc;
  const F = { liczi: "Liczi", cola: "Cola", "jablko-mieta": "Jabłko & Mięta", jagoda: "Jagoda", mango: "Mango", ananas: "Ananas", "liczi-light": "Liczi LIGHT", "cola-light": "Cola LIGHT", "jablko-mieta-light": "Jabłko & Mięta LIGHT", "jagoda-light": "Jagoda LIGHT", "mango-light": "Mango LIGHT", "ananas-light": "Ananas LIGHT" };
  const PAY = {
    pay_by_paynow_pl_blik: ["BLIK", "Kod z aplikacji banku"],
    pay_by_paynow_pl_pbl: ["Szybki przelew", "Wybierz swój bank"],
    pay_by_paynow_pl_card: ["Karta płatnicza", "Na stronie operatora Paynow"],
    pay_by_paynow_pl_paywall: ["Płatność online", "BLIK lub szybki przelew przez Paynow"],
    bacs: ["Przelew tradycyjny", "Dane do przelewu w e-mailu z potwierdzeniem"],
    cod: ["Płatność przy odbiorze", "Płacisz kurierowi"],
  };
  const ADDR = ["first_name", "last_name", "company", "address_1", "address_2", "postcode", "city", "country", "phone"];
  let addrSig = "", calcTimer = null, schema = null, receipt = null;
  const view = v => { for (const id of ["k-load", "k-empty", "k-form", "k-done", "k-pay"]) $(id).hidden = id !== v; scrollTo(0, 0) };
  const msg = (text, kind = "err") => { const m = $("k-msg"); m.hidden = !text; m.className = "msg " + kind; m.textContent = text || ""; if (text && kind === "err") m.scrollIntoView({ block: "center", behavior: "smooth" }) };
  const toast = m => window.snuzoToast ? snuzoToast(m) : alert(m);
  const gross = (a, b, info) => S.money(S.gross(a, b), info);

  /* ---------- adresy ---------- */
  function readAddr(prefix) { const a = {}; for (const k of ADDR) { const i = $(prefix + "-" + k); if (i) a[k] = i.value.trim() } a.country = "PL"; return a }
  function addresses() {
    const billing = readAddr("b"); billing.email = $("b-email").value.trim();
    if (!$("inv").checked) billing.company = "";
    const shipping = $("diff").checked ? readAddr("s") : { ...billing }; delete shipping.email; if (!$("diff").checked) shipping.phone = billing.phone;
    return { billing_address: billing, shipping_address: shipping };
  }
  const sig = () => JSON.stringify(addresses());
  function fill(prefix, a) { if (!a) return; for (const k of ADDR) { const i = $(prefix + "-" + k); if (i && !i.value && a[k]) i.value = a[k] } if (prefix === "b" && a.email && !$("b-email").value) $("b-email").value = a.email }
  const addrReady = () => { const a = addresses().shipping_address; return a.postcode && /^\d{2}-?\d{3}$/.test(a.postcode) && a.city && a.address_1 && a.address_2 };
  function scheduleCalc() { clearTimeout(calcTimer); if (!addrReady()) { renderRates(); return } calcTimer = setTimeout(calc, 500) }
  async function calc() {
    const s = sig(); if (s === addrSig) return;
    $("rates").innerHTML = '<p class="muted"><span class="spin"></span> Liczymy dostawę…</p>';
    try { await S.updateCustomer(addresses()); addrSig = s; msg("") } catch (e) { msg(e.message) }
    render();
  }

  /* ---------- render ---------- */
  function renderLines(c) {
    $("lines").innerHTML = c.items.map(it => {
      const slug = S.itemSlug(it), l = it.quantity_limits || {}, st = l.multiple_of || 1, ed = l.editable !== false;
      return `<div class="line"><img src="img/p6-${esc(slug)}.webp" alt=""><div><h3>${esc(F[slug] ? "SNUZO " + F[slug] : it.name)}</h3><p class="s">20 saszetek · ${gross(it.prices.price, 0, it.prices)}/szt.</p><div class="q"><button type="button" data-k="${esc(it.key)}" data-q="${it.quantity - st}" aria-label="Mniej"${!ed || it.quantity <= (l.minimum || 1) ? " disabled" : ""}>−</button><span>${it.quantity}</span><button type="button" data-k="${esc(it.key)}" data-q="${it.quantity + st}" aria-label="Więcej"${!ed || it.quantity >= (l.maximum || 9999) ? " disabled" : ""}>+</button></div></div><div><b>${gross(it.totals.line_total, it.totals.line_total_tax, it.totals)}</b><button type="button" class="rm" data-rm="${esc(it.key)}">Usuń</button></div></div>`
    }).join("");
    $("chips").innerHTML = (c.coupons || []).map(k => `<button type="button" data-cp="${esc(k.code)}" aria-label="Usuń kod ${esc(k.code)}">${esc(k.code)} ×</button>`).join("");
  }
  function renderTotals(c) {
    const t = c.totals, rows = [["Produkty", gross(t.total_items, t.total_items_tax, t)]];
    if (+t.total_discount) rows.push(["Rabat", "−" + gross(t.total_discount, t.total_discount_tax, t)]);
    if (c.needs_shipping) rows.push(["Dostawa", addrSig && hasRate(c) ? gross(t.total_shipping, t.total_shipping_tax, t) : "po podaniu adresu"]);
    if (+t.total_fees) rows.push(["Opłaty", gross(t.total_fees, t.total_fees_tax, t)]);
    $("tot").innerHTML = rows.map(([a, b]) => `<div><span>${a}</span><span>${b}</span></div>`).join("") + `<div class="grand"><span>Do zapłaty</span><span>${S.money(t.total_price, t)}</span></div><div class="vat"><span>w tym VAT</span><span>${S.money(t.total_tax, t)}</span></div>`;
    $("payBtn").textContent = "Zamawiam i płacę " + S.money(t.total_price, t);
  }
  const isPickup = () => (S.state.cart?.shipping_rates || []).some(p => (p.shipping_rates || []).some(r => r.selected && String(r.method_id ?? r.rate_id).startsWith("local_pickup")));
  const payLabel = m => m === "cod" && isPickup() ? ["Płatność przy odbiorze", "Płacisz przy odbiorze osobistym w siedzibie IUE, w godzinach pracy"] : (PAY[m] || [m, ""]);
  const hasRate = c => (c.shipping_rates || []).length && c.shipping_rates.every(p => (p.shipping_rates || []).some(r => r.selected));
  function renderRates() {
    const c = S.state.cart, box = $("rates");
    if (!c?.needs_shipping) { box.innerHTML = '<p class="muted">Dostawa nie jest wymagana.</p>'; return }
    if (!addrReady() || !addrSig) { box.innerHTML = '<p class="muted">Podaj adres – pokażemy dostępne formy dostawy i ich koszt.</p>'; $("locker").hidden = true; return }
    const out = [];
    for (const p of c.shipping_rates || []) for (const r of p.shipping_rates || []) out.push(`<label class="opt"><input type="radio" name="rate-${esc(p.package_id)}" value="${esc(r.rate_id)}" data-pkg="${esc(p.package_id)}"${r.selected ? " checked" : ""}><span>${esc(r.name)}${r.delivery_time?.value ? `<small>${esc(r.delivery_time.value)}</small>` : ""}</span><b>${+r.price ? gross(r.price, sumTaxes(r.taxes), r) : "0,00 zł"}</b></label>`);
    box.innerHTML = out.length ? `<div class="opts">${out.join("")}</div>` : '<p class="msg err">Brak dostawy pod ten adres. Sprawdź kod pocztowy.</p>';
    $("locker").hidden = !S.lockerNeeded();
  }
  const sumTaxes = t => typeof t === "string" || typeof t === "number" ? t : 0;
  function renderPay() {
    const c = S.state.cart, box = $("pays"), prev = box.querySelector("input:checked")?.value;
    let ms = c.payment_methods || []; if (isPickup() && ms.includes("cod")) ms = ["cod"]; /* odbiór osobisty: płatność tylko na miejscu (ustalenie IUE) */
    box.innerHTML = ms.length ? `<div class="opts">${ms.map((m, i) => { const [n, d] = payLabel(m); return `<label class="opt"><input type="radio" name="pay" value="${esc(m)}"${(prev ? prev === m : i === 0) ? " checked" : ""}><span>${esc(n)}<small>${esc(d)}</small></span></label>` }).join("")}</div>` : '<p class="muted">Brak dostępnych metod płatności.</p>';
    renderPaynow();
  }
  function selPay() { return $("pays").querySelector("input:checked")?.value || "" }
  async function renderPaynow() {
    const m = selPay(); $("pbl").hidden = m !== "pay_by_paynow_pl_pbl"; $("blik").hidden = m !== "pay_by_paynow_pl_blik";
    if (!["pay_by_paynow_pl_pbl", "pay_by_paynow_pl_blik"].includes(m)) return;
    let o = S.paynowFor(m); if (!o) { try { await S.paynowOptions(); o = S.paynowFor(m) } catch (e) { msg(e.message); return } }
    if (m === "pay_by_paynow_pl_pbl") { const sel = $("pbl-bank"), v = sel.value; sel.innerHTML = '<option value="">Wybierz bank</option>' + (o?.banks || []).filter(b => /^[1-9]\d{0,15}$/.test(String(b.id))).map(b => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join(""); sel.value = v }
    $("blik").hidden = m !== "pay_by_paynow_pl_blik" || o?.code_required !== true;
  }
  function render() {
    const c = S.state.cart; if (!c) return;
    if (!c.items?.length) { if (!receipt) view("k-empty"); return }
    renderLines(c); renderRates(); renderPay(); renderTotals(c);
    if (c.errors?.length) msg(c.errors.map(e => S.cleanText(e.message || e.code)).join("\n"));
  }

  /* ---------- zamówienie ---------- */
  function validate() {
    const bad = []; const need = ["b-first_name", "b-last_name", "b-email", "b-phone", "b-address_1", "b-address_2", "b-postcode", "b-city"];
    if ($("diff").checked) need.push("s-first_name", "s-last_name", "s-address_1", "s-address_2", "s-postcode", "s-city");
    if ($("inv").checked) need.push("b-company", "nip");
    for (const id of need) { const i = $(id); const ok = !!i.value.trim() && i.checkValidity(); i.setAttribute("aria-invalid", ok ? "false" : "true"); if (!ok) bad.push(i) }
    if ($("inv").checked && !/^(PL)?\d{10}$/i.test($("nip").value.replace(/[\s-]/g, ""))) { $("nip").setAttribute("aria-invalid", "true"); bad.push($("nip")) }
    for (const id of ["b-postcode", "s-postcode"]) { const i = $(id); if (!i.closest("[hidden]") && i.value && !/^\d{2}-?\d{3}$/.test(i.value.trim())) { i.setAttribute("aria-invalid", "true"); bad.push(i) } }
    if (bad.length) { bad[0].focus(); throw new S.StoreError("Uzupełnij poprawnie zaznaczone pola.") }
    if (!$("terms").checked) { $("terms").focus(); throw new S.StoreError("Zaakceptuj regulamin i potwierdź pełnoletność.") }
  }
  async function place(e) {
    e.preventDefault(); msg("");
    const btn = $("payBtn"); if (btn.getAttribute("aria-busy") === "true") return;
    btn.setAttribute("aria-busy", "true"); /* blokada od pierwszego kliknięcia – także w trakcie przeliczania dostawy */
    try {
      validate();
      if (sig() !== addrSig) { await calc(); if (sig() !== addrSig) throw new S.StoreError("Nie udało się przeliczyć dostawy. Sprawdź adres.") }
      const c = S.state.cart;
      if (!c?.items_count) throw new S.StoreError("Koszyk jest pusty.");
      if (c.needs_shipping && !hasRate(c)) throw new S.StoreError("Wybierz formę dostawy.");
      const pay = selPay(); if (c.needs_payment && !pay) throw new S.StoreError("Wybierz formę płatności.");
      const a = addresses(), payload = { ...a, customer_note: $("note").value.trim(), payment_method: pay, payment_data: [], expected_total: String(c.totals.total_price) };
      if (S.lockerNeeded()) {
        const id = $("locker-id").value.trim().toUpperCase();
        if (!/^[A-Z0-9-]{3,20}$/.test(id)) { $("locker-id").focus(); throw new S.StoreError("Podaj kod Paczkomatu (np. WAW123M).") }
        payload.extensions = { inpost: { "inpost-parcel-locker-id": id, "inpost-parcel-locker-description": $("locker-desc").value.trim() } };
      }
      if (pay === "pay_by_paynow_pl_pbl") { const o = S.paynowFor(pay), id = $("pbl-bank").value; if (!o || !(o.banks || []).some(b => String(b.id) === id)) throw new S.StoreError("Wybierz bank."); payload.payment_data.push({ key: "paymentmethodid", value: id }) }
      if (pay === "pay_by_paynow_pl_blik") { const o = S.paynowFor(pay); if (!o) throw new S.StoreError("Odśwież stronę i spróbuj ponownie."); if (o.code_required) { const code = $("blik-code").value.trim(); if (!/^\d{6}$/.test(code)) { $("blik-code").focus(); throw new S.StoreError("Podaj 6-cyfrowy kod BLIK.") } payload.payment_data.push({ key: "authorizationcode", value: code }) } }
      /* Fakturownia – tylko pola potwierdzone w schemacie */
      const inv = schema?.invoice || {}, put = (o, k, v) => { if (inv[k]) o[k] = v };
      if (Object.keys(inv).length) {
        const d = {}, want = $("inv").checked, nip = want ? $("nip").value.replace(/[\s-]/g, "") : "";
        put(d, "_billing_faktura", want ? "yes" : "no"); put(d, "_billing_nip", nip); put(d, "_billing_company", want ? a.billing_address.company : "");
        put(d, "_shipping_nip", nip); put(d, "_shipping_company", want ? a.shipping_address.company || "" : "");
        payload.extensions = { ...(payload.extensions || {}), "wpdesk-fakturownia-checkout": d };
      } else if ($("inv").checked) throw new S.StoreError("Faktura jest chwilowo niedostępna. Napisz do nas po zakupie.");
      if (!S.isLoggedIn && schema?.createAccount && $("acc").checked) {
        const pw = $("acc-pw").value; if (new TextEncoder().encode(pw).length < 12) { $("acc-pw").focus(); throw new S.StoreError("Hasło do konta: minimum 12 znaków.") }
        payload.create_account = true; payload.customer_password = pw;
      }
      btn.innerHTML = '<span class="spin"></span> Składamy zamówienie…';
      $("blik-code").value = "";
      const r = await S.placeOrder(payload);
      $("acc-pw").value = "";
      const target = S.classifyRedirect(r.payment_result?.redirect_url, r.order_id, r.order_key);
      receipt = { id: r.order_id, number: r.order_number || r.order_id, key: r.order_key, email: a.billing_address.email, status: r.status, pay, pickup: isPickup() };
      if (pay.startsWith("pay_by_paynow") && target && ["gateway", "native"].includes(target.kind) && r.payment_result?.payment_status === "success") {
        showDone(r, "Przekierowujemy do płatności…"); location.assign(target.url); return;
      }
      showDone(r);
      try { await S.init(true); await S.getCart() } catch (e2) { }
    } catch (err) {
      msg(err.message || "Nie udało się złożyć zamówienia.");
    } finally { btn.removeAttribute("aria-busy"); if (S.state.cart) renderTotals(S.state.cart) }
  }
  function showDone(r, note) {
    view("k-done"); history.replaceState(null, "", location.pathname + "#zamowienie/" + r.order_id);
    const pay = receipt?.pay || "";
    $("done-h").textContent = "Dziękujemy! Zamówienie nr " + (r.order_number || r.order_id);
    $("done-body").innerHTML = `<p>Potwierdzenie wysłaliśmy na <b>${esc(receipt?.email || "")}</b>.</p>` +
      (note ? `<p class="msg info"><span class="spin"></span> ${esc(note)}</p>` : "") +
      (pay === "bacs" ? `<p class="msg info">Wybrałeś przelew tradycyjny. Dane do przelewu znajdziesz w e-mailu z potwierdzeniem. Wyślemy paczkę po zaksięgowaniu wpłaty.</p>` : "") +
      (pay === "cod" ? (receipt?.pickup ? `<p class="msg info">Odbiór osobisty: Instytut Urządzeń Ekstrakcyjnych, ul. Zrembowska 7, 06-200 Maków Mazowiecki, w godzinach pracy. Zapłacisz na miejscu przy odbiorze.</p>` : `<p class="msg info">Zapłacisz kurierowi przy odbiorze przesyłki.</p>`) : "") +
      `<p class="muted">Status: ${esc(statusLabel(r.status))}</p>`;
  }
  const statusLabel = s => ({ pending: "oczekuje na płatność", processing: "w realizacji", "on-hold": "wstrzymane – czekamy na wpłatę", completed: "zrealizowane", cancelled: "anulowane", failed: "płatność nieudana", refunded: "zwrócone", "checkout-draft": "szkic" }[s] || s || "—");

  /* ---------- powrót: #zamowienie/ID?key=… (np. z e-maila) ---------- */
  function parseRoute() {
    const m = location.hash.match(/^#(?:zamowienie|order-received)\/(\d{1,19})(?:\?(.*))?$/); if (!m) return null;
    const p = new URLSearchParams(m[2] || ""); return { id: m[1], key: p.get("key") || "" };
  }
  async function showLookup(rt) {
    view("k-done"); $("done-h").textContent = "Zamówienie nr " + rt.id;
    if (S.isLoggedIn) { try { const o = await S.account.order(rt.id); $("done-body").innerHTML = orderHtml(o); lookupPay(rt, o, ""); return } catch (e) { $("done-body").innerHTML = `<p class="msg err">${esc(e.message)}</p>` ; return } }
    if (!S.validKey(rt.key)) { $("done-body").innerHTML = '<p class="msg info">Aby zobaczyć status, otwórz link z e-maila z potwierdzeniem albo zaloguj się na <a href="konto.html">swoje konto</a>.</p>'; return }
    history.replaceState(null, "", location.pathname + "#zamowienie/" + rt.id);
    $("done-body").innerHTML = `<form id="lk" class="cf"><p>Podaj e-mail użyty przy zamówieniu, aby zobaczyć jego status.</p><div class="field"><label for="lk-e">E-mail</label><input id="lk-e" type="email" autocomplete="email" required></div><p><button class="btn" type="submit">Pokaż status</button></p><p id="lk-m" class="msg err" hidden></p></form>`;
    $("lk").onsubmit = async ev => { ev.preventDefault(); try { const em = $("lk-e").value.trim(), o = await S.guestOrder(rt.id, rt.key, em); $("done-body").innerHTML = orderHtml(o); lookupPay(rt, o, em) } catch (e) { const m = $("lk-m"); m.hidden = false; m.textContent = e.status === 403 || e.status === 404 ? "Nie znaleźliśmy zamówienia dla tego e-maila." : e.message } };
  }
  function orderHtml(o) {
    return `<dl class="kv"><dt>Status</dt><dd>${esc(o.status_label || statusLabel(o.status))}</dd><dt>Data</dt><dd>${o.date_created ? esc(new Date(o.date_created).toLocaleString("pl-PL")) : "—"}</dd><dt>Płatność</dt><dd>${esc(o.payment_title || o.payment_method || "—")}</dd><dt>Kwota</dt><dd>${esc(fmtTotal(o.total, o.currency))}</dd></dl>` +
      (o.needs_payment ? '<p class="msg info">Zamówienie czeka na płatność. Link do płatności znajdziesz w e-mailu z potwierdzeniem.</p>' : "");
  }
  /* zamówienie czeka na płatność i znamy klucz: przycisk prowadzi do widoku #platnosc (klucz zostaje w pamięci) */
  function lookupPay(rt, o, email) {
    if (!o?.needs_payment) return;
    const key = S.validKey(rt.key) ? rt.key : S.validKey(o.order_key) ? o.order_key : keyFromUrl(o.actions?.pay?.url);
    if (!key) return;
    const info = $("done-body").querySelector(".msg.info"); if (info) info.textContent = "Zamówienie czeka na płatność.";
    const p = document.createElement("p"); p.style.marginTop = "12px"; p.innerHTML = '<button type="button" class="btn">Opłać zamówienie</button>';
    $("done-body").appendChild(p);
    p.firstChild.onclick = () => { payCtx = { id: String(rt.id), key, email: email || "", order: null, acc: S.isLoggedIn ? o : null }; history.replaceState(null, "", location.pathname + "#platnosc/" + rt.id); showPay(payCtx) };
  }
  const fmtTotal = (v, cur) => { const n = Number(v); return isFinite(n) ? new Intl.NumberFormat("pl-PL", { style: "currency", currency: cur || "PLN" }).format(n) : String(v ?? "—") };

  /* ---------- opłacenie zamówienia: #platnosc/ID?key=… (także #order-pay/ID?key=…) ----------
     Klucz zamówienia trzymamy tylko w pamięci (payCtx). Nie trafia do localStorage/sessionStorage, konsoli ani analityki. */
  let payCtx = null, payBusy = false;
  function takePayRoute() {
    const m = location.hash.match(/^#(?:platnosc|order-pay)\/(\d{1,19})\/?(?:\?(.*))?$/); if (!m) return null;
    const p = new URLSearchParams(m[2] || ""), key = p.get("key") || "";
    if (location.hash !== "#platnosc/" + m[1]) history.replaceState(null, "", location.pathname + "#platnosc/" + m[1]); /* klucz znika z paska adresu */
    if (payCtx && payCtx.id === m[1]) { if (S.validKey(key)) payCtx.key = key; return payCtx }
    payCtx = { id: m[1], key: S.validKey(key) ? key : "", email: "", order: null, acc: null };
    return payCtx;
  }
  takePayRoute();
  const PAY_DATA = ["pay_by_paynow_pl_blik", "pay_by_paynow_pl_pbl"]; /* wymagają kodu/banku – przy dopłacie używamy wtedy bramki Paynow */
  const payMsg = (text, kind = "err") => { const m = $("pay-msg"); m.hidden = !text; m.className = "msg " + kind; m.textContent = text || ""; if (text && kind === "err") m.scrollIntoView({ block: "center", behavior: "smooth" }) };
  const payBody = html => { view("k-pay"); $("pay-body").innerHTML = html };
  const keyFromUrl = raw => { const u = S.strictUrl(raw); if (!u) return ""; const k = u.searchParams.get("key") || new URLSearchParams((u.hash.split("?")[1]) || "").get("key") || ""; return S.validKey(k) ? k : "" };
  function payLinks(ctx) {
    const order = S.isLoggedIn ? `<a class="btn ghost" href="konto.html#zamowienie/${esc(ctx.id)}">Zobacz zamówienie</a>` : (ctx.key ? '<button type="button" class="btn ghost" id="pay-status">Zobacz status zamówienia</button>' : "");
    return `<p style="margin-top:18px">${order} <a class="btn ghost" href="index.html">Wróć do sklepu</a></p>`;
  }
  function bindPayLinks(ctx) {
    const b = $("pay-status"); if (!b) return;
    b.onclick = async () => { await showLookup({ id: ctx.id, key: ctx.key }); const e = $("lk-e"); if (e && ctx.email) e.value = ctx.email };
  }
  function payFinal(ctx, html) { payMsg(""); payBody(html + payLinks(ctx)); bindPayLinks(ctx) }
  const contact = 'Jeśli to pomyłka, <a href="kontakt.html">napisz do nas</a>, a pomożemy.';
  async function showPay(ctx) {
    if (payBusy) return;
    view("k-pay"); payMsg(""); $("pay-h").textContent = "Opłać zamówienie nr " + ctx.id;
    payBody('<p class="muted"><span class="spin"></span> Wczytujemy zamówienie…</p>');
    if (S.isLoggedIn && !ctx.acc) { try { ctx.acc = await S.account.order(ctx.id) } catch (e) { ctx.acc = null } }
    if (!ctx.key && ctx.acc) ctx.key = S.validKey(ctx.acc.order_key) ? ctx.acc.order_key : keyFromUrl(ctx.acc.actions?.pay?.url);
    if (!ctx.key) { payFinal(ctx, `<p class="msg info">Nie możemy otworzyć płatności, bo link jest niepełny albo strona została odświeżona. Otwórz ponownie link do płatności z e-maila z potwierdzeniem${S.isLoggedIn ? "" : ' albo <a href="konto.html#logowanie">zaloguj się</a> i opłać zamówienie z poziomu konta'}.</p>`); return }
    await loadPayOrder(ctx, ctx.email);
  }
  async function loadPayOrder(ctx, email) {
    try { const o = await S.payableOrder(ctx.id, ctx.key, email); if (email) ctx.email = email; ctx.order = o; renderPayOrder(ctx) }
    catch (e) { payError(ctx, e, email) }
  }
  function payError(ctx, e, triedEmail) {
    const c = String(e.code || "");
    if (!e.status || e.status >= 500 || c === "rate") {
      payFinal(ctx, `<p class="msg err">${esc(e.message || "Sklep jest chwilowo niedostępny.")}</p><p><button type="button" class="btn" id="pay-retry">Spróbuj ponownie</button></p>`);
      $("pay-retry").onclick = () => showPay(ctx); return;
    }
    if (/paid/i.test(c)) return payFinal(ctx, '<p class="msg ok">To zamówienie jest już opłacone. Dziękujemy!</p>');
    if (/invalid_user|login|logged/i.test(c) || (!S.isLoggedIn && e.status === 403)) {
      return payFinal(ctx, `<p class="msg info">To zamówienie jest przypisane do konta klienta. <a href="konto.html#logowanie">Zaloguj się</a>, a potem otwórz je w zakładce Zamówienia i kliknij „Opłać zamówienie”.</p>`);
    }
    if (/email/i.test(c) || (!S.isLoggedIn && e.status === 401 && !/key|invalid_order$/i.test(c))) return payEmailForm(ctx, triedEmail ? "Nie znaleźliśmy zamówienia dla tego adresu e-mail. Sprawdź, czy wpisujesz ten sam e-mail co przy zakupie." : "");
    payFinal(ctx, `<p class="msg err">Nie znaleźliśmy zamówienia dla tego linku. Sprawdź, czy otwierasz pełny link z e-maila. ${contact}</p>`);
  }
  function payEmailForm(ctx, err) {
    payMsg("");
    payBody(`<form id="pay-em" class="cf" novalidate><p>Podaj e-mail użyty przy zamówieniu. Dzięki temu wiemy, że to Twoje zamówienie.</p><div class="field"><label for="pay-e">E-mail</label><input id="pay-e" type="email" autocomplete="email" required></div><p class="msg err" id="pay-em-m"${err ? "" : " hidden"}>${esc(err)}</p><p><button class="btn" type="submit">Dalej</button></p><p class="muted">Masz konto? <a href="konto.html#logowanie">Zaloguj się</a>.</p></form>`);
    const f = $("pay-em"), i = $("pay-e"); if (ctx.email) i.value = ctx.email; i.focus();
    f.onsubmit = async ev => {
      ev.preventDefault(); const v = i.value.trim();
      if (!v || !i.checkValidity()) { const m = $("pay-em-m"); m.hidden = false; m.textContent = "Wpisz poprawny adres e-mail."; i.focus(); return }
      const b = f.querySelector("button[type=submit]"); if (b.disabled) return; b.disabled = true; b.innerHTML = '<span class="spin"></span> Sprawdzamy…';
      await loadPayOrder(ctx, v);
    };
  }
  function payMethod(ctx) {
    const o = ctx.order || {}, list = [o.payment_method, ...(Array.isArray(o.payment_methods) ? o.payment_methods : []), ctx.acc?.payment_method];
    const ok = list.filter(m => typeof m === "string" && /^pay_by_paynow_pl_[a-z_]+$/.test(m) && !PAY_DATA.includes(m));
    return ok[0] || "pay_by_paynow_pl_paywall";
  }
  function renderPayOrder(ctx) {
    const o = ctx.order, st = String(o.status || ""), t = o.totals || {};
    if (["cancelled", "refunded", "trash"].includes(st)) return payFinal(ctx, `<p class="msg err">To zamówienie zostało ${st === "refunded" ? "zwrócone" : "anulowane"} i nie można go już opłacić. Jeśli nadal chcesz te produkty, złóż nowe zamówienie albo <a href="kontakt.html">napisz do nas</a>.</p>`);
    if (["processing", "completed"].includes(st)) return payFinal(ctx, '<p class="msg ok">To zamówienie jest już opłacone. Dziękujemy!</p>');
    if (o.needs_payment !== true) {
      if (st === "on-hold") return payFinal(ctx, `<p class="msg info">Zamówienie czeka na zaksięgowanie wpłaty albo na nasze sprawdzenie. Nie musisz teraz nic płacić. ${contact}</p>`);
      if (st === "failed") return payFinal(ctx, `<p class="msg err">Tego zamówienia nie można już opłacić online. <a href="kontakt.html">Napisz do nas</a>, a pomożemy dokończyć zakup.</p>`);
      return payFinal(ctx, `<p class="msg info">To zamówienie nie wymaga teraz płatności. ${contact}</p>`);
    }
    const m = payMethod(ctx), [pn, pd] = PAY[m] || ["Płatność online", "Przez Paynow"];
    const lines = (o.items || []).map(it => { const tt = it.totals || {}; return `<tr><td>${esc(it.name)}</td><td>${esc(it.quantity)}</td><td>${tt.line_total != null ? gross(tt.line_total, tt.line_total_tax, tt.currency_minor_unit != null ? tt : t) : S.money(it.prices?.price, it.prices)}</td></tr>` }).join("");
    const rows = [["Produkty", gross(t.total_items, t.total_items_tax, t)]];
    if (+t.total_discount) rows.push(["Rabat", "−" + gross(t.total_discount, t.total_discount_tax, t)]);
    if (o.needs_shipping || t.total_shipping != null) rows.push(["Dostawa", t.total_shipping != null ? gross(t.total_shipping, t.total_shipping_tax, t) : "—"]);
    if (+t.total_fees) rows.push(["Opłaty", gross(t.total_fees, t.total_fees_tax, t)]);
    const sa = o.shipping_address || {}, addr = ["first_name", "last_name", "company", "address_1", "address_2", "postcode", "city", "phone"].map(k => sa[k]).filter(Boolean).map(esc);
    const ship = (ctx.acc?.shipping_methods || []).map(s => esc(s.name)).filter(Boolean);
    const total = S.money(t.total_price, t);
    payMsg("");
    payBody(`<p>Zamówienie czeka na płatność. Sprawdź podsumowanie i przejdź do Paynow.</p>
      <table class="otbl" style="margin-top:14px"><thead><tr><th>Produkt</th><th>Ilość</th><th>Wartość</th></tr></thead><tbody>${lines}</tbody></table>
      <div class="tot">${rows.map(([a, b]) => `<div><span>${a}</span><span>${b}</span></div>`).join("")}<div class="grand"><span>Do zapłaty</span><span>${total}</span></div><div class="vat"><span>w tym VAT</span><span>${S.money(t.total_tax, t)}</span></div></div>
      ${o.needs_shipping !== false && (addr.length || ship.length) ? `<div class="box" style="margin-top:16px"><span class="lbl">Dostawa</span><p>${ship.length ? ship.join(", ") + "<br>" : ""}${addr.join("<br>")}</p></div>` : ""}
      <div class="opts" style="margin-top:16px"><label class="opt"><input type="radio" name="pay-m" value="${esc(m)}" checked><span>${esc(pn)}<small>${esc(pd)}</small></span></label></div>
      <p style="margin-top:16px"><button class="btn wide" type="button" id="pay-go">Zapłać ${total}</button></p>
      <p class="muted" style="text-align:center">Przekierujemy Cię na bezpieczną stronę Paynow (mBank).</p>`);
    $("pay-go").onclick = () => payNow(ctx, $("pay-go"));
  }
  async function payNow(ctx, btn) {
    if (payBusy || btn.disabled) return;
    payBusy = true; btn.disabled = true; btn.setAttribute("aria-busy", "true"); btn.innerHTML = '<span class="spin"></span> Łączymy z Paynow…'; payMsg("");
    let leaving = false;
    try {
      const o = ctx.order, billing = { ...(o.billing_address || {}) }, shipping = { ...(o.shipping_address || {}) };
      const email = String(billing.email || ctx.email || "").trim();
      const body = { key: ctx.key, billing_address: billing, shipping_address: shipping, payment_method: payMethod(ctx), payment_data: [] };
      if (email) body.billing_email = email;
      const r = await S.payOrder(ctx.id, body);
      const pr = r.payment_result || {}, target = S.classifyRedirect(pr.redirect_url, ctx.id, ctx.key);
      if (pr.payment_status === "success" && target && ["gateway", "native"].includes(target.kind)) {
        leaving = true; payMsg("Przekierowujemy do płatności…", "info"); location.assign(target.url); return;
      }
      if (pr.payment_status === "failure" || pr.payment_status === "error") throw new S.StoreError("Nie udało się rozpocząć płatności. Spróbuj ponownie za chwilę.");
      payBusy = false; await loadPayOrder(ctx, ctx.email); /* brak przekierowania – pokaż aktualny stan z WooCommerce */
    } catch (e) {
      const c = String(e.code || "");
      if (/paid/i.test(c)) { payBusy = false; return payFinal(ctx, '<p class="msg ok">To zamówienie jest już opłacone. Dziękujemy!</p>') }
      if (e.status === 401 || e.status === 403 || e.status === 404) { payBusy = false; return payError(ctx, e, ctx.email) }
      payMsg(e.message || "Nie udało się rozpocząć płatności.");
    } finally {
      if (!leaving) { payBusy = false; if (btn.isConnected) { btn.disabled = false; btn.removeAttribute("aria-busy"); btn.textContent = "Zapłać " + S.money(ctx.order?.totals?.total_price, ctx.order?.totals) } }
    }
  }

  /* ---------- start ---------- */
  async function start() {
    try {
      if (payCtx && /^#platnosc\/\d/.test(location.hash)) { view("k-pay"); $("pay-body").innerHTML = '<p class="muted"><span class="spin"></span> Wczytujemy zamówienie…</p>' }
      await S.init(); const rt = parseRoute(); if (rt) { await showLookup(rt); return }
      const pr = takePayRoute(); if (pr) { await showPay(pr); return }
      const c = await S.getCart(); S.products().catch(() => { });
      if (!c.items?.length) { view("k-empty"); return }
      try { schema = await S.checkoutSchema() } catch (e) { schema = null }
      $("acc-box").hidden = S.isLoggedIn || !schema?.createAccount;
      $("login-hint").hidden = S.isLoggedIn;
      if (S.isLoggedIn) { try { const ad = await S.account.addresses(); fill("b", ad.billing); fill("s", ad.shipping) } catch (e) { } }
      fill("b", c.billing_address); fill("s", c.shipping_address);
      if (c.billing_address?.company) $("inv").checked = true;
      $("invbox").hidden = !$("inv").checked; $("sbox").hidden = !$("diff").checked;
      view("k-form"); addrSig = ""; render(); scheduleCalc();
    } catch (e) { if (payCtx && /^#platnosc\/\d/.test(location.hash)) { view("k-pay"); $("pay-body").innerHTML = ""; payMsg(e.message || "Sklep jest chwilowo niedostępny."); return } view("k-form"); msg(e.message || "Sklep jest chwilowo niedostępny.") }
  }
  S.on(() => { if (!$("k-form").hidden) render() });
  document.addEventListener("DOMContentLoaded", () => {
    $("k-form").addEventListener("submit", place);
    $("k-form").addEventListener("input", e => { if (e.target.closest("[data-addr]")) { e.target.removeAttribute("aria-invalid"); scheduleCalc() } });
    $("k-form").addEventListener("change", async e => {
      const t = e.target;
      if (t.name?.startsWith("rate-")) { try { await S.selectRate(t.dataset.pkg, t.value); msg("") } catch (er) { msg(er.message); render() } }
      if (t.name === "pay") renderPaynow();
      if (t.id === "inv") { $("invbox").hidden = !t.checked; scheduleCalc() }
      if (t.id === "diff") { $("sbox").hidden = !t.checked; scheduleCalc() }
      if (t.id === "acc") $("acc-pwbox").hidden = !t.checked;
    });
    $("lines").addEventListener("click", async e => {
      const b = e.target.closest("button"); if (!b) return;
      try { if (b.dataset.rm) await S.removeItem(b.dataset.rm); else if (b.dataset.k) { const q = +b.dataset.q; q > 0 ? await S.updateItem(b.dataset.k, q) : await S.removeItem(b.dataset.k) } addrSig = ""; scheduleCalc() } catch (er) { msg(er.message) }
    });
    $("cp-add").onclick = async () => { const v = $("cp").value.trim(); if (!v) return; try { await S.applyCoupon(v); $("cp").value = ""; msg("Kod rabatowy dodany.", "ok") } catch (er) { msg(er.message) } };
    $("chips").addEventListener("click", async e => { const b = e.target.closest("[data-cp]"); if (b) try { await S.removeCoupon(b.dataset.cp) } catch (er) { msg(er.message) } });
    addEventListener("hashchange", () => { const rt = parseRoute(); if (rt) { showLookup(rt); return } const pr = takePayRoute(); if (pr) S.init().then(() => showPay(pr)).catch(e => { view("k-pay"); payMsg(e.message || "Sklep jest chwilowo niedostępny.") }) });
    geoInit();
    start();
  });

  /* InPost Geowidget v5 – tokeny od IUE, ograniczone do domen snuzo.pl i *.snuzo.pl (publiczne z założenia). */
  const GEO_TOKEN = { root: "eyJhbGciOiJSUzI1NiIsInR5cCIgOiAiSldUIiwia2lkIiA6ICJzQlpXVzFNZzVlQnpDYU1XU3JvTlBjRWFveFpXcW9Ua2FuZVB3X291LWxvIn0.eyJleHAiOjIxMTE1MDU3MzUsImlhdCI6MTc5NjE0NTczNSwianRpIjoiNzI1YmVlZGYtN2ExZS00YjcwLTliODQtYzU4ODI5MTA0MzUxIiwiaXNzIjoiaHR0cHM6Ly9sb2dpbi5pbnBvc3QucGwvYXV0aC9yZWFsbXMvZXh0ZXJuYWwiLCJzdWIiOiJmOjEyNDc1MDUxLTFjMDMtNGU1OS1iYTBjLTJiNDU2OTVlZjUzNTo0Mk1NQTdSZU5GMHI2QU9ZTVVaMEtiejlvSWdmSk9tOE9VYS1RRXVWYl9BIiwidHlwIjoiQmVhcmVyIiwiYXpwIjoic2hpcHgiLCJzZXNzaW9uX3N0YXRlIjoiNGRmOWI2MDEtNjg4My00NjZkLThjZDYtNWEyZjM1ZjNhOGY4Iiwic2NvcGUiOiJvcGVuaWQgYXBpOmFwaXBvaW50cyIsInNpZCI6IjRkZjliNjAxLTY4ODMtNDY2ZC04Y2Q2LTVhMmYzNWYzYThmOCIsImFsbG93ZWRfcmVmZXJyZXJzIjoic251em8ucGwiLCJ1dWlkIjoiNWE0NmEwYTAtZWU3ZS00ODQzLThlNTYtOTlkMWM2MDg4NWNjIn0.GjSNfTvkF9TtuC5jcw0xGHmHxd8SZYsoH83pkZ4rtOz2-c8_WJtUnReoGgL1dRrbiwJB8HRbrzgDgbZHbWSTX6048t1wFAB2qfu0hQgFFsrPMYB6NTQLQ57jyV2HZTomN96DAAbpF-lOtNuvrmmKwoIoxVYZ57QVcKvHIT48sZr6YORt8udns9PzSrrPr-CG7bu9FzypgcySWr-50S85gSLopySKAzZkPrtIgnGO1gvH44AvqXKrmNPo2lPYliYp6JFI3c49O7SeXPn6c4CykHGh0ReCwMLnj6iqp7j3FSXPHCb7RjNjKS2EBJFl6kulAyCdLUSSYtKSwcNmTBh8QA", sub: "eyJhbGciOiJSUzI1NiIsInR5cCIgOiAiSldUIiwia2lkIiA6ICJzQlpXVzFNZzVlQnpDYU1XU3JvTlBjRWFveFpXcW9Ua2FuZVB3X291LWxvIn0.eyJleHAiOjIxMTE1MDU3NDYsImlhdCI6MTc5NjE0NTc0NiwianRpIjoiNjliZjMyOGQtMWI3ZC00NGM2LWI0YmItZmQ0NTViOGZkMzUzIiwiaXNzIjoiaHR0cHM6Ly9sb2dpbi5pbnBvc3QucGwvYXV0aC9yZWFsbXMvZXh0ZXJuYWwiLCJzdWIiOiJmOjEyNDc1MDUxLTFjMDMtNGU1OS1iYTBjLTJiNDU2OTVlZjUzNTo0Mk1NQTdSZU5GMHI2QU9ZTVVaMEtiejlvSWdmSk9tOE9VYS1RRXVWYl9BIiwidHlwIjoiQmVhcmVyIiwiYXpwIjoic2hpcHgiLCJzZXNzaW9uX3N0YXRlIjoiYTQzNmY0NmUtNTE1NS00MDAwLTk0MzctNDdlYjZiYTBhYzlkIiwic2NvcGUiOiJvcGVuaWQgYXBpOmFwaXBvaW50cyIsInNpZCI6ImE0MzZmNDZlLTUxNTUtNDAwMC05NDM3LTQ3ZWI2YmEwYWM5ZCIsImFsbG93ZWRfcmVmZXJyZXJzIjoiKi5zbnV6by5wbCIsInV1aWQiOiI1YTQ2YTBhMC1lZTdlLTQ4NDMtOGU1Ni05OWQxYzYwODg1Y2MifQ.CmxaB7vzINlQsiIR0Krje04zI5KQcCN9izjdA9PsDLg_oaOZWCxizL8kil2wRzDSq9OspaOxpNP27Zd6OCm_P2NyPbRhIMCYSOeK3PIkvZF5QC8JNZ-LqG6AreWjs83zu_GxVKvmdZIP3GfHINxENUw9yywZedZW6Qx3d1-T2JgMfHlhoHMxlvFm7j5vWFtKrKZ3EW4V338296LEuPmQ9B3Vht3DW6CZ1mLgyvj5_NFbbHEDBE9k8FmIJ2U11jnkeQJIqV_3NhC5gcX5ZjGu2fIfmy9DrYayEOHZZBPMVFhy-vCwZ0e8LF_Q0jqCqpYI_iwBaeaWLQUi39cRCWeLLw" };
  function geoInit() {
    const dlg = $("geo"), open = $("geo-open");
    if (!dlg || !open) return;
    const host = location.hostname;
    const token = host === "snuzo.pl" ? GEO_TOKEN.root : host.endsWith(".snuzo.pl") ? GEO_TOKEN.sub : "";
    if (!token || typeof dlg.showModal !== "function") { open.hidden = true; return }
    document.body.appendChild(dlg);
    let loaded = false;
    window.snuzoPointSelected = p => {
      const a = p.address || {}, desc = [a.line1, a.line2].filter(Boolean).join(", ");
      $("locker-id").value = String(p.name || "").toUpperCase();
      $("locker-desc").value = desc;
      $("locker-id").removeAttribute("aria-invalid");
      open.textContent = "Zmień Paczkomat (" + (p.name || "") + ")";
      dlg.close(); open.focus();
    };
    open.onclick = () => {
      if (!loaded) {
        loaded = true;
        const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "https://geowidget.inpost.pl/inpost-geowidget.css"; document.head.appendChild(css);
        const s = document.createElement("script"); s.src = "https://geowidget.inpost.pl/inpost-geowidget.js"; s.defer = true;
        s.onerror = () => { dlg.close(); loaded = false; $("geo-box").textContent = ""; msg("Nie udało się wczytać mapy InPost. Wpisz kod Paczkomatu ręcznie.") };
        document.head.appendChild(s);
        const w = document.createElement("inpost-geowidget");
        w.setAttribute("onpoint", "snuzoPointSelected"); w.setAttribute("token", token); w.setAttribute("language", "pl"); w.setAttribute("config", "parcelcollect");
        w.style.cssText = "display:block;width:100%;height:100%";
        $("geo-box").appendChild(w);
      }
      dlg.showModal();
    };
    $("geo-close").onclick = () => dlg.close();
    dlg.addEventListener("click", e => { if (e.target === dlg) dlg.close() });
  }
})();
