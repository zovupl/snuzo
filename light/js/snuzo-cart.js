/* SNUZO – szuflada koszyka podpięta pod koszyk WooCommerce (SnuzoStore).
   Używa istniejących elementów strony: #items #sum #cartCount #df #dCount #ship #ups #upr #minibar #mbC #mbS #checkout. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  window.SnuzoCart = {
    mount(opt) {
      const S = window.SnuzoStore, F = opt.F, IMG = opt.IMG || "img/", toast = opt.toast || (() => { }), fly = opt.fly || (() => { });
      const by = s => F.find(f => f[0] === s);
      let lastAdd = null, busy = false, priceFail = false;
      if (!$("snzCartCss")) { const st = document.createElement("style"); st.id = "snzCartCss"; st.textContent = '[data-price]:empty::before{content:"…";opacity:.35}.cmsg{margin:0 0 10px;padding:10px 12px;border-radius:10px;background:#fff4e5;color:#7a4200;font-size:13px;line-height:1.4}.cmsg p{margin:0}.it .lw{margin:2px 0 0;font-size:12px;color:#a14a00}'; document.head.appendChild(st) }
      function msgBox() { let m = $("cartMsg"); if (!m) { m = document.createElement("div"); m.id = "cartMsg"; m.className = "cmsg"; m.setAttribute("role", "status"); $("items").before(m) } return m }
      /* Omnibus: najniższa cena z 30 dni przed obniżką (pole dm_omnibus_price z API), tylko przy promocji */
      const omnibus = (el, p) => { let n = el.nextElementSibling; if (!(n && n.classList.contains("snz-omni"))) n = null;
        const pr = p?.prices || {}, mu = pr.currency_minor_unit ?? 2, cur = Number(pr.price) / 10 ** mu, reg = Number(pr.regular_price) / 10 ** mu;
        let raw = String(S.acf(p)?.dm_omnibus_price ?? "").trim().replace(",", "."), low = raw ? Number(raw) : NaN;
        if (low && !/\./.test(raw) && low >= 1000) low = low / 10 ** mu;
        const sale = p && (p.on_sale || reg > cur);
        if (!sale || !(low > 0)) { if (n) n.remove(); return }
        if (!n) { n = document.createElement("small"); n.className = "snz-omni"; n.style.cssText = "display:block;font-size:12px;opacity:.7;margin-top:2px;font-weight:400"; el.after(n) }
        n.textContent = "Najniższa cena z 30 dni przed obniżką: " + low.toFixed(2).replace(".", ",") + " zł";
      };
      const priceOf = s => { const p = S.product(s); return p ? S.price(p) : "" };

      function render() {
        const c = S.state.cart, items = c?.items ?? [];
        let n = 0;
        $("items").innerHTML = items.length ? items.map(it => {
          const s = S.itemSlug(it), f = by(s) || [s, S.cleanText(it.name), "#111", "#eee"], q = it.quantity; n += q;
          const line = S.money(S.gross(it.totals.line_total, it.totals.line_total_tax), it.totals);
          const lim = it.quantity_limits || {}, ed = lim.editable !== false;
          const thumb = `<img src="${IMG}p6-${f[0]}.webp" alt="">`;
          return `<div class="it${s === lastAdd ? " pop" : ""}" style="--c:${f[2]}">${opt.linkThumbs ? `<a class="th" href="smak-${f[0]}.html" style="background:${f[3]}">${thumb}</a>` : `<div class="th" style="background:${f[3]}">${thumb}</div>`}<div><h3>${S.esc(f[1])}</h3><p class="s">20 saszetek · 0 mg nikotyny</p>${it.low_stock_remaining ? `<p class="lw">Zostało tylko ${Number(it.low_stock_remaining)} szt.</p>` : ""}<div class="qty"><button type="button" data-k="${S.esc(it.key)}" data-q="${q - (lim.multiple_of || 1)}" aria-label="Mniej ${S.esc(f[1])}"${!ed || q <= (lim.minimum || 1) ? " disabled" : ""}>−</button><span>${q}</span><button type="button" data-k="${S.esc(it.key)}" data-q="${q + (lim.multiple_of || 1)}" aria-label="Więcej ${S.esc(f[1])}"${!ed || q >= (lim.maximum || 9999) ? " disabled" : ""}>+</button></div></div><div><p class="lp">${line}</p><button class="rm" type="button" data-rm="${S.esc(it.key)}">Usuń</button></div></div>`
        }).join("") : `<div class="empty"><p>Koszyk jest pusty.</p><a class="btn lt" href="index.html#smaki">Wybierz smak</a></div>`;
        lastAdd = null;
        const errs = [...(c?.errors ?? []), ...items.flatMap(it => (it.item_errors ?? []))].map(e => S.cleanText(e.message || "")).filter(Boolean);
        const mb0 = msgBox(); mb0.hidden = !errs.length; mb0.innerHTML = errs.map(m => `<p>${S.esc(m)}</p>`).join("");
        const cc = $("cartCount"); cc.textContent = n; cc.dataset.n = n;
        const total = c ? S.money(S.gross(c.totals.total_items, c.totals.total_items_tax), c.totals) : "0,00 zł";
        $("sum").textContent = total; $("df").hidden = !items.length; $("dCount").textContent = n ? n + " szt." : "";
        const ship = $("ship"); if (ship) ship.hidden = true; /* koszt dostawy liczy sklep w kasie */
        const inCart = new Set(items.map(i => S.itemSlug(i)));
        const rest = F.filter(f => !f[0].endsWith("-light") && !inCart.has(f[0]) && S.product(f[0])?.is_in_stock !== false);
        $("ups").hidden = !items.length || !rest.length;
        $("upr").innerHTML = rest.map(([s, nm]) => `<button type="button" data-up="${s}"><img src="${IMG}p6-${s}.webp" alt="">${S.esc(nm)}<i>+ ${priceOf(s)}</i></button>`).join("");
        const mb = $("minibar"); if (mb) { mb.hidden = !n; mb.classList.toggle("on", !!n); $("mbC").textContent = n; $("mbS").textContent = total }
        if (opt.onRender) opt.onRender(n);
      }
      async function guard(fn) { if (busy) { toast("Chwileczkę, aktualizujemy koszyk…"); return } busy = true; document.body.classList.add("cbusy"); try { await fn() } catch (e) { toast(e.message || "Coś poszło nie tak. Spróbuj ponownie.") } finally { busy = false; document.body.classList.remove("cbusy") } }
      async function add(s, q = 1, from) {
        await guard(async () => { await S.addItem(s, q); lastAdd = s; fly(s, from); toast((by(s)?.[1] || s) + (q > 1 ? " ×" + q : "") + " w koszyku") });
      }
      $("items").addEventListener("click", e => {
        const b = e.target.closest("button"); if (!b) return;
        if (b.dataset.rm) guard(() => S.removeItem(b.dataset.rm));
        else if (b.dataset.k) { const q = +b.dataset.q; guard(() => q > 0 ? S.updateItem(b.dataset.k, q) : S.removeItem(b.dataset.k)) }
      });
      $("upr").addEventListener("click", e => { const b = e.target.closest("[data-up]"); if (b) add(b.dataset.up) });
      $("checkout").onclick = () => {
        if (!S.count()) { toast("Koszyk jest pusty"); return }
        location.href = "kasa.html";
      };
      S.on(render);
      /* ceny i dostępność wyłącznie z WooCommerce – w HTML nie ma cen na sztywno */
      function paint() {
        document.querySelectorAll("[data-price]").forEach(el => { const k = el.dataset.price; if (!k) return; const p = S.product(k); el.textContent = p ? S.price(p) : (priceFail || S.state.products ? "Chwilowo niedostępny" : ""); omnibus(el, p) });
        document.querySelectorAll("button.add[data-s],[data-buy]").forEach(b => { const p = S.product(b.dataset.s || b.dataset.buy); const na = priceFail || (S.state.products && (!p || !p.is_in_stock || !p.is_purchasable)); if (na) { b.disabled = true; b.textContent = "Chwilowo brak" } });
      }
      S.products().then(() => { paint(); if (opt.onProducts) opt.onProducts() })
        .catch(() => { priceFail = true; paint(); toast("Nie udało się pobrać cen. Odśwież stronę.") });
      S.getCart().catch(() => render());
      addEventListener("pageshow", e => { if (e.persisted) S.getCart().catch(() => { }) });
      /* koszyk mógł się zmienić w innej karcie – odśwież po powrocie */
      document.addEventListener("visibilitychange", () => { if (!document.hidden && !busy) S.getCart().catch(() => { }) });
      render();
      return { add, render, paint };
    }
  };
})();
