/* SNUZO – konto klienta (logowanie, rejestracja, reset hasła, zamówienia, dane, adresy, hasło). Wymaga js/snuzo-store.js. */
(function () {
  "use strict";
  const S = window.SnuzoStore, $ = id => document.getElementById(id), esc = S.esc;
  const root = () => $("acc");
  const back = new URLSearchParams(location.search).get("wroc") === "kasa" ? "kasa.html" : null;
  let resetToken = null, sessionNote = "";
  const ADDR = [["first_name", "Imię", 1], ["last_name", "Nazwisko", 1], ["company", "Firma", 0], ["address_1", "Ulica", 1], ["address_2", "Nr domu / lokalu", 1], ["postcode", "Kod pocztowy", 1], ["city", "Miejscowość", 1], ["phone", "Telefon", 0]];
  const money = (v, cur) => { const n = Number(v); return isFinite(n) ? new Intl.NumberFormat("pl-PL", { style: "currency", currency: cur || "PLN" }).format(n) : "—" };
  const date = d => d ? new Date(d).toLocaleDateString("pl-PL") : "—";
  const go = h => { if (location.hash === h) route(); else location.hash = h };
  function out(html) { root().innerHTML = html; scrollTo(0, 0) }
  function note(text, kind = "err") { const m = root().querySelector(".fmsg"); if (m) { m.hidden = !text; m.className = "msg fmsg " + kind; m.textContent = text || "" } else if (text) alert(text) }
  async function busy(btn, fn) { if (btn.getAttribute("aria-busy") === "true") return; const t = btn.innerHTML; btn.setAttribute("aria-busy", "true"); btn.innerHTML = '<span class="spin"></span>'; try { await fn() } catch (e) { note(e.message || "Coś poszło nie tak.") } finally { btn.removeAttribute("aria-busy"); if (btn.isConnected) btn.innerHTML = t } }
  const field = (id, label, type = "text", ac = "", extra = "") => `<div class="field"><label for="${id}">${label}</label><input id="${id}" type="${type}"${ac ? ` autocomplete="${ac}"` : ""} ${extra}></div>`;

  /* ---------- gość ---------- */
  function guestTabs(active) {
    return `<div class="tabs" role="tablist"><button type="button" role="tab" aria-selected="${active === "login"}" data-go="#logowanie">Logowanie</button>${S.state.boot?.registration_enabled !== false ? `<button type="button" role="tab" aria-selected="${active === "register"}" data-go="#rejestracja">Załóż konto</button>` : ""}</div>`;
  }
  function viewLogin() {
    out(`<section class="card" style="max-width:560px;margin:0 auto">${guestTabs("login")}<p class="msg fmsg" hidden></p>
      <form id="f" class="cf" novalidate>${field("u", "E-mail lub login", "text", "username", "required")}${field("p", "Hasło", "password", "current-password", "required")}
      <p><button class="btn wide" type="submit">Zaloguj się</button></p><p><button type="button" class="linkbtn" data-go="#reset">Nie pamiętasz hasła?</button></p></form></section>`);
    $("f").onsubmit = e => { e.preventDefault(); busy(e.submitter || $("f").querySelector("button[type=submit]"), async () => {
      if (!$("u").value.trim() || !$("p").value) throw new S.StoreError("Podaj login i hasło.");
      const st = await S.login($("u").value.trim(), $("p").value); $("p").value = "";
      if (st === "customer") { if (back) location.href = back; else go("#konto") } else note("Nieprawidłowy login lub hasło.");
    }) };
  }
  async function viewRegister() {
    const info = await S.registerInfo();
    out(`<section class="card" style="max-width:560px;margin:0 auto">${guestTabs("register")}<p class="msg fmsg" hidden></p>
      <form id="f" class="cf" novalidate>${field("e", "E-mail", "email", "email", "required")}${info.password ? field("p", "Hasło <small>(min. 12 znaków)</small>", "password", "new-password", 'required minlength="12"') : '<p class="muted">Link do ustawienia hasła wyślemy na podany e-mail.</p>'}
      <label class="chk"><input type="checkbox" id="t" required> <span>Mam ukończone 18 lat i akceptuję <a href="regulamin.html" target="_blank">Regulamin</a>. Zapoznałem/am się z <a href="polityka-prywatnosci.html" target="_blank">Polityką prywatności</a>.</span></label>
      <p><button class="btn wide" type="submit">Załóż konto</button></p></form></section>`);
    $("f").onsubmit = e => { e.preventDefault(); busy($("f").querySelector("button[type=submit]"), async () => {
      const em = $("e").value.trim(), pw = info.password ? $("p").value : "";
      if (!$("e").checkValidity() || !em) throw new S.StoreError("Podaj poprawny e-mail.");
      if (info.password && new TextEncoder().encode(pw).length < 12) throw new S.StoreError("Hasło musi mieć minimum 12 znaków.");
      if (!$("t").checked) throw new S.StoreError("Potwierdź pełnoletność i akceptację regulaminu.");
      const st = await S.register(em, pw); if (info.password) $("p").value = "";
      if (st === "customer") { sessionNote = info.password ? "" : "Konto założone. Na Twój e-mail wysłaliśmy link do ustawienia hasła."; if (back) location.href = back; else go("#konto") }
      else note("Nie udało się założyć konta. Jeśli ten e-mail jest już zarejestrowany, zaloguj się lub zresetuj hasło.", "info");
    }) };
  }
  function viewResetRequest() {
    out(`<section class="card" style="max-width:560px;margin:0 auto"><h2 class="cond">Reset hasła</h2><p class="msg fmsg" hidden></p>
      <form id="f" class="cf" novalidate><p>Podaj e-mail lub login. Wyślemy link do ustawienia nowego hasła.</p>${field("l", "E-mail lub login", "text", "username", "required")}
      <p><button class="btn wide" type="submit">Wyślij link</button></p><p><button type="button" class="linkbtn" data-go="#logowanie">Wróć do logowania</button></p></form></section>`);
    $("f").onsubmit = e => { e.preventDefault(); busy($("f").querySelector("button[type=submit]"), async () => {
      const l = $("l").value.trim(); if (!l) throw new S.StoreError("Podaj e-mail lub login.");
      await S.resetRequest(l); note("Jeżeli konto istnieje, wysłaliśmy na nie link do zmiany hasła. Sprawdź też folder spam.", "ok");
    }) };
  }
  function viewResetConfirm() {
    out(`<section class="card" style="max-width:560px;margin:0 auto"><h2 class="cond">Ustaw nowe hasło</h2><p class="msg fmsg" hidden></p>
      <form id="f" class="cf" novalidate>${field("p1", "Nowe hasło <small>(min. 12 znaków)</small>", "password", "new-password", 'required minlength="12"')}${field("p2", "Powtórz hasło", "password", "new-password", "required")}
      <p><button class="btn wide" type="submit">Zmień hasło</button></p><p><button type="button" class="linkbtn" data-go="#reset">Wyślij nowy link</button></p></form></section>`);
    $("f").onsubmit = e => { e.preventDefault(); busy($("f").querySelector("button[type=submit]"), async () => {
      if ($("p1").value !== $("p2").value) throw new S.StoreError("Hasła nie są takie same.");
      if (!resetToken) throw new S.StoreError("Link wygasł. Wyślij nowy.");
      await S.resetConfirm(resetToken.login, resetToken.key, $("p1").value);
      resetToken = null; $("p1").value = $("p2").value = "";
      viewLogin(); history.replaceState(null, "", location.pathname + location.search + "#logowanie"); note("Hasło zmienione. Zaloguj się nowym hasłem.", "ok");
    }) };
  }

  /* ---------- klient ---------- */
  const NAV = [["#konto", "Pulpit"], ["#zamowienia", "Zamówienia"], ["#adresy", "Adresy"], ["#dane", "Dane konta"], ["#haslo", "Hasło"]];
  function shell(active, title, body) {
    out(`<nav class="anav" aria-label="Konto">${NAV.map(([h, l]) => `<a href="${h}"${h === active ? ' aria-current="page"' : ""}>${l}</a>`).join("")}<a href="#wyloguj">Wyloguj</a></nav><section class="card"><h2 class="cond">${title}</h2><p class="msg fmsg" hidden></p><div id="ab">${body}</div></section>`);
  }
  async function viewDashboard() {
    const d = await S.account.dashboard(); const n = S.cleanText(d.first_name || d.display_name || "");
    const sn = sessionNote; sessionNote = "";
    shell("#konto", "Cześć" + (n ? ", " + esc(n) : "") + "!", `${sn ? `<p class="msg ok">${esc(sn)}</p>` : ""}<p>Tu sprawdzisz zamówienia, zmienisz adresy i dane konta.</p><p style="margin-top:14px"><a class="btn" href="index.html#smaki">Kup ponownie</a> <a class="btn ghost" href="#zamowienia">Moje zamówienia</a></p>`);
  }
  /* Link „Opłać zamówienie”: tylko gdy sklep zgłasza needs_payment i actions.pay.url. Preferujemy widok kasa.html#platnosc/ID?key=… */
  function payHref(o) {
    const raw = o?.actions?.pay?.url; if (!o?.needs_payment || typeof raw !== "string" || !S.validOrderId(o.id)) return "";
    const u = S.strictUrl(raw);
    if (u && u.origin === S.CFG.publicOrigin && u.pathname === "/kasa.html" && u.hash.startsWith("#platnosc/" + o.id)) return u.href;
    const key = S.validKey(o.order_key) ? o.order_key : (u ? u.searchParams.get("key") || new URLSearchParams(u.hash.split("?")[1] || "").get("key") || "" : "");
    if (S.validKey(key)) return "kasa.html#platnosc/" + o.id + "?key=" + encodeURIComponent(key);
    return u && u.origin === S.CFG.storeOrigin ? u.href : "";
  }
  async function viewOrders(page = 1) {
    const d = await S.account.orders(page), list = d.orders || d.items || (Array.isArray(d) ? d : []), pg = d.pagination || {};
    shell("#zamowienia", "Zamówienia", list.length ? `<table class="otbl"><thead><tr><th>Nr</th><th>Data</th><th>Status</th><th>Kwota</th></tr></thead><tbody>${list.map(o => `<tr><td><a href="#zamowienie/${esc(o.id)}">#${esc(o.number || o.id)}</a></td><td>${date(o.date_created)}</td><td>${esc(o.status_label || o.status)}${payHref(o) ? ` <a class="btn sm" href="${esc(payHref(o))}">Opłać</a>` : ""}</td><td>${money(o.total, o.currency)}</td></tr>`).join("")}</tbody></table>
      <div class="pager">${page > 1 ? `<a class="btn ghost sm" href="#zamowienia/${page - 1}">← Nowsze</a>` : ""}${pg.total_pages > page ? `<a class="btn ghost sm" href="#zamowienia/${page + 1}">Starsze →</a>` : ""}</div>` : `<p>Nie masz jeszcze zamówień.</p><p style="margin-top:12px"><a class="btn" href="index.html#smaki">Wybierz smak</a></p>`);
  }
  async function viewOrder(id) {
    const o = await S.account.order(id);
    const addr = a => a ? ["first_name", "last_name", "company", "address_1", "address_2", "postcode", "city", "phone", "email"].map(k => a[k]).filter(Boolean).map(esc).join("<br>") : "—";
    shell("#zamowienia", "Zamówienie #" + esc(o.number || o.id), `<dl class="kv"><dt>Status</dt><dd>${esc(o.status_label || o.status)}</dd><dt>Data</dt><dd>${date(o.date_created)}</dd><dt>Płatność</dt><dd>${esc(o.payment_title || o.payment_method || "—")}</dd>${(o.shipping_methods || []).map(s => `<dt>Dostawa</dt><dd>${esc(s.name)} – ${money(Number(s.total) + Number(s.tax || 0), o.currency)}</dd>`).join("")}<dt>Razem</dt><dd>${money(o.total, o.currency)}</dd></dl>
      <table class="otbl" style="margin-top:16px"><thead><tr><th>Produkt</th><th>Ilość</th><th>Wartość</th></tr></thead><tbody>${(o.items || []).map(i => `<tr><td>${esc(i.name)}</td><td>${esc(i.quantity)}</td><td>${money(Number(i.total) + Number(i.tax || 0), o.currency)}</td></tr>`).join("")}</tbody></table>
      <div class="cgrid" style="margin-top:16px"><div class="box"><span class="lbl">Dane do faktury</span><p>${addr(o.billing)}</p></div><div class="box"><span class="lbl">Dostawa</span><p>${addr(o.shipping)}</p></div></div>
      ${o.customer_note ? `<p class="muted" style="margin-top:12px">Uwagi: ${esc(o.customer_note)}</p>` : ""}
      ${o.needs_payment ? (payHref(o) ? `<p class="msg info" style="margin-top:12px">Zamówienie czeka na płatność.</p><p style="margin-top:10px"><a class="btn" href="${esc(payHref(o))}">Opłać zamówienie</a></p>` : '<p class="msg info" style="margin-top:12px">Zamówienie czeka na płatność. Link do płatności znajdziesz w e-mailu z potwierdzeniem.</p>') : ""}
      <p style="margin-top:16px"><a class="btn ghost sm" href="#zamowienia">← Wszystkie zamówienia</a> ${o.actions?.cancel && S.state.boot?.modules?.cancel ? '<button class="btn ghost sm" type="button" id="cx">Anuluj zamówienie</button>' : ""}</p>`);
    const cx = $("cx"); if (cx) cx.onclick = () => busy(cx, async () => { if (!confirm("Anulować to zamówienie?")) return; await S.account.cancel(o.id); await viewOrder(o.id); note("Zamówienie anulowane.", "ok") });
  }
  async function viewAddresses() {
    const d = await S.account.addresses();
    const form = (t, a, title) => {
      const sch = d.schema?.[t] || {}, keys = ADDR.map(x => x[0]).concat(t === "billing" ? ["email"] : []).filter(k => !Object.keys(sch).length || sch[k]).concat(Object.keys(sch).filter(k => !ADDR.some(x => x[0] === k) && !["email", "country", "state"].includes(k))); /* dodatkowe pola z API, np. NIP */
      return `<form class="cf" data-t="${t}" novalidate style="max-width:none"><h3>${title}</h3><div class="f2">${keys.map(k => { const def = sch[k] || {}, l = S.cleanText(def.label || (ADDR.find(x => x[0] === k) || [, k])[1]), r = def.required ?? (ADDR.find(x => x[0] === k) || [, , 0])[2]; return `<div class="field${["address_1", "company", "email"].includes(k) ? " full" : ""}"><label for="${t}-${k}">${esc(l)}${r ? "" : " <small>(opcjonalnie)</small>"}</label><input id="${t}-${k}" name="${k}" type="${k === "email" ? "email" : k === "phone" ? "tel" : "text"}" value="${esc(a?.[k] || "")}"${r ? " required" : ""}></div>` }).join("")}</div><p style="margin-top:12px"><button class="btn sm" type="submit">Zapisz</button></p></form>`;
    };
    shell("#adresy", "Adresy", form("billing", d.billing, "Dane do zamówień i faktury") + '<hr style="border:0;border-top:1px solid var(--line2);margin:22px 0">' + form("shipping", d.shipping, "Adres dostawy"));
    root().querySelectorAll("form[data-t]").forEach(f => f.onsubmit = e => { e.preventDefault(); busy(f.querySelector("button"), async () => {
      const b = { country: "PL" }; for (const i of f.querySelectorAll("input[name]")) { i.setAttribute("aria-invalid", "false"); if (i.required && !i.value.trim()) { i.setAttribute("aria-invalid", "true"); i.focus(); throw new S.StoreError("Uzupełnij wymagane pola.") } b[i.name] = i.value.trim() }
      await S.account.saveAddress(f.dataset.t, b); note("Adres zapisany.", "ok");
    }) });
  }
  async function viewProfile() {
    const d = await S.account.profile();
    shell("#dane", "Dane konta", `<form id="f" class="cf" novalidate>${field("fn", "Imię", "text", "given-name", `value="${esc(d.first_name || "")}"`)}${field("ln", "Nazwisko", "text", "family-name", `value="${esc(d.last_name || "")}"`)}${field("dn", "Nazwa wyświetlana", "text", "nickname", `value="${esc(d.display_name || "")}"`)}${field("em", "E-mail", "email", "email", `value="${esc(d.email || "")}" required`)}
      <div class="field" id="cpw" hidden><label for="cp">Obecne hasło <small>(wymagane przy zmianie e-maila)</small></label><input id="cp" type="password" autocomplete="current-password"></div><p><button class="btn" type="submit">Zapisz</button></p></form>`);
    const em0 = d.email || ""; $("em").oninput = () => { $("cpw").hidden = $("em").value.trim() === em0 };
    $("f").onsubmit = e => { e.preventDefault(); busy($("f").querySelector("button"), async () => {
      const b = { first_name: $("fn").value.trim(), last_name: $("ln").value.trim(), display_name: $("dn").value.trim() };
      if ($("em").value.trim() !== em0) { b.email = $("em").value.trim(); b.current_password = $("cp").value; if (!b.current_password) throw new S.StoreError("Podaj obecne hasło, aby zmienić e-mail.") }
      await S.account.saveProfile(b); $("cp").value = ""; note("Zapisano.", "ok");
    }) };
  }
  function viewPassword() {
    shell("#haslo", "Zmiana hasła", `<form id="f" class="cf" novalidate>${field("c", "Obecne hasło", "password", "current-password", "required")}${field("n1", "Nowe hasło <small>(min. 12 znaków)</small>", "password", "new-password", 'required minlength="12"')}${field("n2", "Powtórz nowe hasło", "password", "new-password", "required")}<p><button class="btn" type="submit">Zmień hasło</button></p></form>`);
    $("f").onsubmit = e => { e.preventDefault(); busy($("f").querySelector("button"), async () => {
      if ($("n1").value !== $("n2").value) throw new S.StoreError("Nowe hasła nie są takie same.");
      if (new TextEncoder().encode($("n1").value).length < 12) throw new S.StoreError("Hasło musi mieć minimum 12 znaków.");
      await S.account.password($("c").value, $("n1").value); for (const i of ["c", "n1", "n2"]) $(i).value = ""; note("Hasło zmienione.", "ok");
    }) };
  }

  /* ---------- routing ---------- */
  function readResetLink() {
    /* link z e-maila: konto.html#reset?login=…&key=…  (albo ?login=…&key=… w adresie) */
    const h = location.hash.match(/^#(?:reset|lost-password)\?(.*)$/), src = h ? h[1] : (location.search.includes("key=") ? location.search.slice(1) : "");
    if (!src) return null; const p = new URLSearchParams(src), login = p.get("login"), key = p.get("key");
    if (!login || login.length > 254 || !key || !/^[A-Za-z0-9]{1,200}$/.test(key)) return { bad: true };
    return { login, key };
  }
  async function route() {
    const h = location.hash || "#konto";
    try {
      await S.init();
      const tok = readResetLink();
      if (tok) {
        history.replaceState(null, "", location.pathname + "#nowe-haslo"); /* usuń klucz z widocznego adresu */
        if (tok.bad) { viewResetRequest(); note("Link jest nieprawidłowy lub niepełny. Wyślij nowy."); return }
        if (S.isLoggedIn) { try { await S.logout() } catch (e) { } } /* np. świeżo założone konto: najpierw wyloguj, potem formularz hasła */
        resetToken = tok; viewResetConfirm(); return;
      }
      if (h === "#wyloguj") { out('<div class="loading"><span class="spin"></span> Wylogowujemy…</div>'); try { await S.logout() } catch (e) { } location.replace(location.pathname + "#logowanie"); route(); return }
      if (!S.isLoggedIn) {
        if (h === "#rejestracja") return await viewRegister();
        if (h === "#reset") return viewResetRequest();
        if (h === "#nowe-haslo") { if (resetToken) return viewResetConfirm(); viewResetRequest(); note("Link do ustawienia hasła wygasł albo strona została odświeżona. Wyślij nowy link.", "info"); return }
        return viewLogin();
      }
      if (back && ["#konto", "#logowanie"].includes(h)) { location.href = back; return }
      let m;
      if ((m = h.match(/^#zamowienie\/(\d{1,19})$/))) return await viewOrder(m[1]);
      if ((m = h.match(/^#zamowienia(?:\/(\d{1,5}))?$/))) return await viewOrders(Number(m[1] || 1));
      if (h === "#adresy") return await viewAddresses();
      if (h === "#dane") return await viewProfile();
      if (h === "#haslo") return viewPassword();
      return await viewDashboard();
    } catch (e) {
      if (e.status === 401 || e.status === 403) { await S.init(true).catch(() => { }); if (!S.isLoggedIn) return viewLogin() }
      out(`<section class="card"><p class="msg err">${esc(e.message || "Konto jest chwilowo niedostępne.")}</p><p><button class="btn ghost" type="button" onclick="location.reload()">Spróbuj ponownie</button></p></section>`);
    }
  }
  document.addEventListener("click", e => { const b = e.target.closest("[data-go]"); if (b) { e.preventDefault(); go(b.dataset.go) } });
  addEventListener("hashchange", route);
  document.addEventListener("DOMContentLoaded", route);
})();
