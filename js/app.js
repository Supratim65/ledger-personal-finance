/* Main application controller: routing, modals, forms, IndexedDB sync, theme, SW */
(function () {
  "use strict";

  const U = window.LedgerUtils;
  const DB = window.LedgerDB;
  const C = window.LedgerCalcs;
  const VC = window.LedgerViewsCore;
  const VP = window.LedgerViewsPlan;
  const VI = window.LedgerViewsInsights;

  const PAGES = [
    { id: "dashboard",    label: "Overview",          group: "Overview", icon: "dashboard", title: "Overview" },
    { id: "transactions", label: "Transactions",      group: "Overview", icon: "tx",        title: "Transactions" },
    { id: "calendar",     label: "Calendar",          group: "Overview", icon: "calendar",  title: "Calendar & daily explorer" },
    { id: "planner",      label: "Expense Planner",   group: "Planning", icon: "planner",   title: "Expense Planner" },
    { id: "qty",          label: "Quantity Planner",  group: "Planning", icon: "scale",     title: "Quantity & consumption" },
    { id: "budgets",      label: "Budgets",           group: "Planning", icon: "budget",    title: "Budget management" },
    { id: "accounts",     label: "Accounts",          group: "Money",    icon: "wallet",    title: "Accounts" },
    { id: "goals",        label: "Savings Goals",     group: "Money",    icon: "goal",      title: "Savings goals" },
    { id: "networth",     label: "Assets & Debt",     group: "Money",    icon: "networth",  title: "Assets, liabilities & net worth" },
    { id: "analytics",    label: "Analytics",         group: "Insights", icon: "analytics", title: "Analytics & reports" },
    { id: "settings",     label: "Settings & Backup", group: "Insights", icon: "settings",  title: "Settings & backup" }
  ];

  let state = null;
  let storageInfo = null;
  let savingLock = false;

  const ui = {
    page: "dashboard",
    dashMonth: U.localMonthStr(),
    dashMonths: 6,
    txFilter: { search: "", type: "", categoryId: "", accountId: "", periodMode: "month", month: U.localMonthStr(), year: String(new Date().getFullYear()), from: "", to: "", sort: "newest" },
    calMonth: U.localMonthStr(),
    calView: "grid",
    calSelected: U.localDateStr(),
    calOnlyActive: true,
    calExpanded: new Set([U.localDateStr()]),
    planMonth: U.localMonthStr(),
    planCostFilter: "",
    planFreqFilter: "",
    qtyRefDate: U.localDateStr(),
    analyticsFilter: { preset: "this_month", from: U.monthBounds(U.localMonthStr()).start, to: U.localDateStr() }
  };

  // ---------- Toasts & Modals ----------
  function toast(msg, kind = "ok") {
    const box = document.getElementById("toasts");
    const el = document.createElement("div");
    el.className = `toast ${kind}`;
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => { el.style.opacity = "0"; el.style.transition = "opacity 0.2s"; setTimeout(() => el.remove(), 220); }, 2800);
  }

  function openModal(title, html, opts = {}) {
    const back = document.getElementById("modalBackdrop");
    const box = document.getElementById("modalBox");
    box.classList.toggle("wide", !!opts.wide);
    document.getElementById("modalTitle").textContent = title;
    document.getElementById("modalBody").innerHTML = html;
    back.classList.add("open");
    const firstInput = box.querySelector("input:not([type=hidden]):not([type=checkbox]), select");
    if (firstInput) setTimeout(() => firstInput.focus(), 40);
  }

  function closeModal() {
    document.getElementById("modalBackdrop").classList.remove("open");
    document.getElementById("modalBody").innerHTML = "";
  }

  function showFormError(form, msg) {
    let err = form.querySelector(".form-error");
    if (!err) {
      err = document.createElement("div");
      err.className = "form-error";
      form.prepend(err);
    }
    err.textContent = msg;
  }

  // ---------- Theme ----------
  function resolveTheme(pref) {
    if (pref === "dark" || pref === "light") return pref;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }

  function applyTheme(pref) {
    const eff = resolveTheme(pref);
    document.documentElement.setAttribute("data-theme", eff);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", eff === "dark" ? "#0b0f0d" : "#eef4f0");
    try { localStorage.setItem("ledgerTheme", pref); } catch {}
    const btn = document.getElementById("themeToggle");
    if (btn) {
      btn.innerHTML = U.icon(eff === "dark" ? "sun" : "moon", 17);
      btn.setAttribute("data-tooltip", eff === "dark" ? "Switch to light theme" : "Switch to dark theme");
    }
  }

  async function toggleThemeQuick() {
    const curEff = document.documentElement.getAttribute("data-theme") || "light";
    const next = curEff === "dark" ? "light" : "dark";
    state.settings.theme = next;
    await DB.saveSetting("theme", next);
    applyTheme(next);
    if (ui.page === "settings") render();
  }

  // ---------- Navigation & Render ----------
  function buildNav() {
    const groups = [...new Set(PAGES.map(p => p.group))];
    const navEl = document.getElementById("sideNav");
    navEl.innerHTML = groups.map(g => `
      <div class="nav-group">${U.esc(g)}</div>
      ${PAGES.filter(p => p.group === g).map(p => `
        <button class="nav-item ${ui.page === p.id ? "active" : ""}" data-goto="${p.id}" data-tooltip="${U.esc(p.label)}" aria-label="${U.esc(p.label)}">
          ${U.icon(p.icon, 19)}<span class="nav-label">${U.esc(p.label)}</span>
          <span class="nav-badge" id="nav-badge-${p.id}" style="display:none"></span>
        </button>`).join("")}
    `).join("");

    const mob = document.getElementById("mobileNav");
    const mobItems = [
      { id: "dashboard", label: "Home", icon: "dashboard" },
      { id: "transactions", label: "Activity", icon: "tx" },
      { id: "calendar", label: "Calendar", icon: "calendar" },
      { id: "qty", label: "Quantity", icon: "scale" },
      { id: "__menu", label: "More", icon: "menu" }
    ];
    mob.innerHTML = mobItems.map(it => `
      <button class="${ui.page === it.id ? "active" : ""}" ${it.id === "__menu" ? 'data-act="toggle-sidebar"' : `data-goto="${it.id}"`}>
        ${U.icon(it.icon, 19)}<span>${it.label}</span>
      </button>`).join("");
  }

  function updateNavBadges() {
    const bud = C.evaluateBudgets(state, U.localDateStr());
    const overB = bud.items.filter(x => x.status === "over").length;
    const bEl = document.getElementById("nav-badge-budgets");
    if (bEl) { bEl.style.display = overB > 0 ? "" : "none"; bEl.textContent = String(overB); }

    const overQ = state.qtyPlans.filter(p => {
      const ev = C.evaluateQtyPlan(p, state.qtyLogs, U.localDateStr(), state.settings.weekStart ?? 1);
      return ev.isOverQty || ev.isOverBudget;
    }).length;
    const qEl = document.getElementById("nav-badge-qty");
    if (qEl) { qEl.style.display = overQ > 0 ? "" : "none"; qEl.textContent = String(overQ); }
  }

  function updateOnlineBadge() {
    const dot = document.getElementById("statusDot");
    const txt = document.getElementById("statusText");
    const box = document.getElementById("sidebarStatus");
    const online = navigator.onLine !== false;
    if (dot) dot.classList.toggle("offline", !online);
    if (txt) txt.innerHTML = online
      ? `<b>Offline-ready</b><br>Saved in IndexedDB`
      : `<b>Offline mode</b><br>Still saving locally`;
    if (box) box.setAttribute("data-tooltip", online
      ? "Offline-ready · Saved in IndexedDB"
      : "Offline mode · Still saving locally");
    if (window.LedgerSync) updateProfilePill(window.LedgerSync.getStatus());
  }

  function setupTooltips() {
    const tip = document.getElementById("navTooltip");
    if (!tip) return;
    let activeEl = null;

    const hideTip = () => {
      activeEl = null;
      tip.classList.remove("show");
      tip.setAttribute("aria-hidden", "true");
    };

    const showTip = (el) => {
      if (!el) return hideTip();
      // In the mobile slide-out drawer, full labels are already visible
      if (window.innerWidth <= 860 && el.closest(".sidebar")) return hideTip();
      const label = el.getAttribute("data-tooltip");
      if (!label) return hideTip();

      activeEl = el;
      const badge = el.querySelector(".nav-badge");
      const badgeText = badge && badge.style.display !== "none" ? badge.textContent.trim() : "";
      tip.innerHTML = badgeText
        ? `<span>${U.esc(label)}</span><span class="tip-badge">${U.esc(badgeText)} over</span>`
        : `<span>${U.esc(label)}</span>`;

      const pos = el.getAttribute("data-tooltip-pos") || "right";
      tip.classList.toggle("pos-bottom", pos === "bottom");

      const rect = el.getBoundingClientRect();
      if (pos === "bottom") {
        const centerX = rect.left + rect.width / 2;
        tip.style.top = `${Math.round(rect.bottom + 10)}px`;
        tip.style.left = `${Math.round(centerX)}px`;
        tip.style.setProperty("--arrow-left", "50%");
        // Clamp horizontally if near the right/left viewport edge
        const halfW = (tip.offsetWidth || 100) / 2;
        const pad = 10;
        const clampedX = Math.max(pad + halfW, Math.min(window.innerWidth - pad - halfW, centerX));
        if (clampedX !== centerX) {
          tip.style.left = `${Math.round(clampedX)}px`;
          tip.style.setProperty("--arrow-left", `${Math.round(halfW + (centerX - clampedX))}px`);
        }
      } else {
        tip.style.left = `${Math.round(rect.right + 12)}px`;
        tip.style.top = `${Math.round(rect.top + rect.height / 2)}px`;
      }

      tip.setAttribute("aria-hidden", "false");
      tip.classList.add("show");
    };

    document.addEventListener("pointerover", (e) => {
      if (e.pointerType === "touch") return;
      const el = e.target.closest("[data-tooltip]");
      if (el && el !== activeEl) showTip(el);
    });
    document.addEventListener("pointerout", (e) => {
      if (!activeEl) return;
      const to = e.relatedTarget;
      if (to && activeEl.contains(to)) return;
      const nextEl = to && to.closest ? to.closest("[data-tooltip]") : null;
      if (!nextEl) hideTip();
    });
    document.addEventListener("focusin", (e) => {
      const el = e.target.closest("[data-tooltip]");
      if (el && el.matches(":focus-visible")) showTip(el);
    });
    document.addEventListener("focusout", hideTip);
    document.addEventListener("click", hideTip);
    window.addEventListener("scroll", hideTip, true);
    window.addEventListener("resize", hideTip);
  }

  function navigate(page) {
    if (!PAGES.some(p => p.id === page)) page = "dashboard";
    ui.page = page;
    closeSidebar();
    location.hash = "#" + page;
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function toggleSidebar() {
    document.getElementById("sidebar").classList.toggle("open");
    document.getElementById("sidebarBackdrop").classList.toggle("open");
  }
  function closeSidebar() {
    document.getElementById("sidebar").classList.remove("open");
    document.getElementById("sidebarBackdrop").classList.remove("open");
  }

  async function render() {
    if (!state) return;
    buildNav();
    updateNavBadges();
    const meta = PAGES.find(p => p.id === ui.page) || PAGES[0];
    document.getElementById("pageTitle").textContent = meta.title;
    document.getElementById("pageEyebrow").textContent = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

    const view = document.getElementById("view");
    let html = "";
    try {
      if (ui.page === "dashboard") html = VC.renderDashboard(state, ui);
      else if (ui.page === "transactions") html = VC.renderTransactions(state, ui);
      else if (ui.page === "calendar") html = VC.renderCalendar(state, ui);
      else if (ui.page === "planner") html = VP.renderPlanner(state, ui);
      else if (ui.page === "qty") html = VP.renderQtyPlanner(state, ui);
      else if (ui.page === "budgets") html = VP.renderBudgets(state);
      else if (ui.page === "accounts") html = VC.renderAccounts(state);
      else if (ui.page === "goals") html = VI.renderGoals(state);
      else if (ui.page === "networth") html = VC.renderNetWorth(state);
      else if (ui.page === "analytics") html = VI.renderAnalytics(state, ui);
      else if (ui.page === "settings") {
        storageInfo = await DB.getStorageInfo();
        html = VI.renderSettings(state, storageInfo);
      }
    } catch (err) {
      console.error("Render error on page:", ui.page, err);
      html = `<div class="card"><div class="callout warn"><b>Could not render this page:</b> ${U.esc(err?.message || String(err))}</div></div>`;
    }

    view.innerHTML = `<div class="page active">${html}</div>`;
    bindDynamicInputs();
  }

  function bindDynamicInputs() {
    const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };

    on("dashMonthsSel", "change", e => { ui.dashMonths = Number(e.target.value) || 6; render(); });

    // Transaction filters
    on("txSearch", "input", e => {
      ui.txFilter.search = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const inp = document.getElementById("txSearch");
      if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch {} }
    });
    on("txTypeF", "change", e => { ui.txFilter.type = e.target.value; render(); });
    on("txCatF", "change", e => { ui.txFilter.categoryId = e.target.value; render(); });
    on("txAccF", "change", e => { ui.txFilter.accountId = e.target.value; render(); });
    on("txPeriodMode", "change", e => { ui.txFilter.periodMode = e.target.value; render(); });
    on("txMonthF", "change", e => { ui.txFilter.month = e.target.value; render(); });
    on("txYearF", "change", e => { ui.txFilter.year = e.target.value; render(); });
    on("txFromF", "change", e => { ui.txFilter.from = e.target.value; render(); });
    on("txToF", "change", e => { ui.txFilter.to = e.target.value; render(); });
    on("txSortF", "change", e => { ui.txFilter.sort = e.target.value; render(); });

    // Calendar controls
    on("calMonthSel", "change", e => {
      const y = ui.calMonth.slice(0, 4);
      ui.calMonth = `${y}-${String(e.target.value).padStart(2, "0")}`;
      render();
    });
    on("calYearSel", "change", e => {
      const m = ui.calMonth.slice(5, 7);
      ui.calMonth = `${e.target.value}-${m}`;
      render();
    });
    on("calOnlyActiveChk", "change", e => { ui.calOnlyActive = e.target.checked; render(); });

    // Planner filters
    on("planCostFilter", "change", e => { ui.planCostFilter = e.target.value; render(); });
    on("planFreqFilter", "change", e => { ui.planFreqFilter = e.target.value; render(); });

    // Quantity ref date
    on("qtyRefDateInput", "change", e => { if (U.isValidDateStr(e.target.value)) { ui.qtyRefDate = e.target.value; render(); } });

    // Analytics
    on("anaPreset", "change", e => { ui.analyticsFilter.preset = e.target.value; render(); });
    on("anaFrom", "change", e => { ui.analyticsFilter.from = e.target.value; render(); });
    on("anaTo", "change", e => { ui.analyticsFilter.to = e.target.value; render(); });

    // Settings
    on("setTheme", "change", async e => {
      state.settings.theme = e.target.value;
      await DB.saveSetting("theme", e.target.value);
      applyTheme(e.target.value);
      toast("Theme saved");
    });
    on("setCurrency", "change", async e => {
      state.settings.currency = e.target.value;
      await DB.saveSetting("currency", e.target.value);
      toast("Currency updated");
      render();
    });
    on("setWeekStart", "change", async e => {
      state.settings.weekStart = Number(e.target.value);
      await DB.saveSetting("weekStart", state.settings.weekStart);
      toast("Week start updated");
      render();
    });
    on("restoreInput", "change", handleRestoreFile);
  }

  // ---------- FORMS & MODALS ----------
  function openTxModal(existing = null, defaults = {}) {
    if (!state.accounts.length) {
      toast("Create an account first", "warn");
      return openAccountModal();
    }
    const t = existing || {
      type: defaults.type || "Expense",
      amount: defaults.amount || "",
      date: defaults.date || U.localDateStr(),
      accountId: defaults.accountId || state.accounts[0]?.id || "",
      fromAccountId: defaults.fromAccountId || state.accounts[0]?.id || "",
      toAccountId: defaults.toAccountId || state.accounts[1]?.id || state.accounts[0]?.id || "",
      categoryId: defaults.categoryId || "",
      description: defaults.description || "",
      merchant: defaults.merchant || "",
      tags: defaults.tags || [],
      notes: defaults.notes || "",
      planId: defaults.planId || ""
    };
    const sym = U.currencySymbol(state.settings.currency);
    const accOpts = (selId) => state.accounts.map(a => `<option value="${U.esc(a.id)}" ${a.id === selId ? "selected" : ""}>${U.esc(a.name)} (${U.esc(a.type)})</option>`).join("");

    openModal(existing ? "Edit transaction" : "Add transaction", `
      <form id="txForm">
        ${t.planId ? `<input type="hidden" name="planId" value="${U.esc(t.planId)}">` : ""}
        <div class="form-grid">
          <div class="field">
            <label>Type</label>
            <select name="type" id="txTypeSel">
              <option value="Expense" ${t.type === "Expense" ? "selected" : ""}>Expense</option>
              <option value="Income" ${t.type === "Income" ? "selected" : ""}>Income</option>
              <option value="Transfer" ${t.type === "Transfer" ? "selected" : ""}>Transfer</option>
            </select>
          </div>
          <div class="field">
            <label>Amount (${U.esc(sym)})</label>
            <input name="amount" type="number" min="0.01" step="0.01" required value="${U.esc(t.amount)}" placeholder="0.00">
          </div>
          <div class="field">
            <label>Date</label>
            <input name="date" type="date" required value="${U.esc(t.date)}">
          </div>
          <div class="field" id="txCatWrap">
            <label>Category</label>
            <select name="categoryId" id="txCatSel"></select>
          </div>
          <div class="field" id="txAccWrap">
            <label>Account</label>
            <select name="accountId">${accOpts(t.accountId)}</select>
          </div>
          <div class="field" id="txFromWrap" style="display:none">
            <label>From account</label>
            <select name="fromAccountId">${accOpts(t.fromAccountId || t.accountId)}</select>
          </div>
          <div class="field" id="txToWrap" style="display:none">
            <label>To account</label>
            <select name="toAccountId">${accOpts(t.toAccountId)}</select>
          </div>
          <div class="field">
            <label>Merchant / Place (optional)</label>
            <input name="merchant" value="${U.esc(t.merchant || "")}" placeholder="e.g. Local market, Swiggy">
          </div>
          <div class="field full">
            <label>Description</label>
            <input name="description" value="${U.esc(t.description || "")}" placeholder="What was this for?">
          </div>
          <div class="field full">
            <label>Tags (comma-separated, optional)</label>
            <input name="tags" value="${U.esc(Array.isArray(t.tags) ? t.tags.join(", ") : (t.tags || ""))}" placeholder="e.g. essential, protein, monthly">
          </div>
          <div class="field full">
            <label>Notes (optional)</label>
            <textarea name="notes" rows="2" placeholder="Additional details">${U.esc(t.notes || "")}</textarea>
          </div>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-ghost" data-act="close-modal">Cancel</button>
          <button type="submit" class="btn">${existing ? "Save changes" : "Add transaction"}</button>
        </div>
      </form>`);

    const form = document.getElementById("txForm");
    const typeSel = document.getElementById("txTypeSel");
    const catSel = document.getElementById("txCatSel");

    const syncType = () => {
      const tr = typeSel.value === "Transfer";
      document.getElementById("txCatWrap").style.display = tr ? "none" : "";
      document.getElementById("txAccWrap").style.display = tr ? "none" : "";
      document.getElementById("txFromWrap").style.display = tr ? "" : "none";
      document.getElementById("txToWrap").style.display = tr ? "" : "none";
      if (!tr) {
        const cats = state.categories.filter(c => c.type === typeSel.value);
        const keep = t.categoryId;
        catSel.innerHTML = cats.map(c => `<option value="${U.esc(c.id)}" ${c.id === keep ? "selected" : ""}>${U.esc(c.name)}</option>`).join("");
        if (!cats.length) catSel.innerHTML = `<option value="">Uncategorized</option>`;
      }
    };
    typeSel.addEventListener("change", syncType);
    syncType();

    form.onsubmit = async (e) => {
      e.preventDefault();
      if (savingLock) return;
      const fd = new FormData(form);
      const type = fd.get("type");
      const amount = U.round2(fd.get("amount"));
      const date = String(fd.get("date") || "");

      if (!Number.isFinite(amount) || amount <= 0) return showFormError(form, "Enter an amount greater than 0.");
      if (!U.isValidDateStr(date)) return showFormError(form, "Enter a valid date.");

      let rec = {
        id: existing ? existing.id : U.uid(),
        type, amount, date,
        description: String(fd.get("description") || "").trim(),
        merchant: String(fd.get("merchant") || "").trim(),
        tags: DB.parseTags(fd.get("tags")),
        notes: String(fd.get("notes") || "").trim(),
        planId: String(fd.get("planId") || existing?.planId || ""),
        qtyLogId: existing?.qtyLogId || "",
        createdAt: existing?.createdAt || Date.now()
      };

      if (type === "Transfer") {
        const fromId = String(fd.get("fromAccountId") || "");
        const toId = String(fd.get("toAccountId") || "");
        if (!fromId || !toId) return showFormError(form, "Select both source and destination accounts.");
        if (fromId === toId) return showFormError(form, "Choose two different accounts for a transfer.");
        rec.fromAccountId = fromId;
        rec.toAccountId = toId;
        rec.accountId = fromId;
        rec.categoryId = "";
      } else {
        rec.accountId = String(fd.get("accountId") || "");
        rec.categoryId = String(fd.get("categoryId") || "");
        if (!rec.accountId) return showFormError(form, "Select an account.");
      }

      savingLock = true;
      try {
        await DB.put("transactions", rec);
        state.transactions = state.transactions.filter(x => x.id !== rec.id);
        state.transactions.push(rec);
        ui.calSelected = rec.date;
        ui.calMonth = rec.date.slice(0, 7);
        closeModal();
        toast(existing ? "Transaction updated" : "Transaction saved");
        render();
      } catch (err) {
        showFormError(form, err.message || "Failed to save transaction.");
      } finally {
        savingLock = false;
      }
    };
  }

  function openAccountModal(existing = null) {
    const a = existing || { name: "", type: "Bank", initialBalance: 0, note: "" };
    const sym = U.currencySymbol(state.settings.currency);
    const types = ["Cash", "Bank", "UPI", "Savings", "Current", "Credit Card", "Wallet", "Investment", "Other"];
    openModal(existing ? "Edit account" : "Add account", `
      <form id="accForm">
        <div class="form-grid">
          <div class="field full"><label>Account name</label><input name="name" required value="${U.esc(a.name)}" placeholder="e.g. HDFC Savings, Paytm UPI"></div>
          <div class="field"><label>Account type</label><select name="type">${types.map(x => `<option ${a.type === x ? "selected" : ""}>${x}</option>`).join("")}</select></div>
          <div class="field"><label>Initial balance (${U.esc(sym)})</label><input name="initialBalance" type="number" step="0.01" value="${U.esc(a.initialBalance ?? 0)}"></div>
          <div class="field full"><label>Note (optional)</label><input name="note" value="${U.esc(a.note || "")}" placeholder="e.g. Primary salary account"></div>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-ghost" data-act="close-modal">Cancel</button>
          <button type="submit" class="btn">${existing ? "Save changes" : "Add account"}</button>
        </div>
      </form>`);
    document.getElementById("accForm").onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const name = String(fd.get("name") || "").trim();
      const initBal = U.round2(fd.get("initialBalance") || 0);
      if (!name) return showFormError(e.target, "Account name is required.");
      if (!Number.isFinite(initBal)) return showFormError(e.target, "Enter a valid balance.");
      const rec = { id: existing ? existing.id : U.uid(), name, type: String(fd.get("type")), initialBalance: initBal, note: String(fd.get("note") || "").trim() };
      await DB.put("accounts", rec);
      state.accounts = state.accounts.filter(x => x.id !== rec.id);
      state.accounts.push(rec);
      closeModal();
      toast(existing ? "Account updated" : "Account created");
      render();
    };
  }

  function openAccountHistory(accId) {
    const acc = state.accounts.find(a => a.id === accId);
    if (!acc) return;
    const cur = state.settings.currency;
    const bal = C.computeAccountBalances(state).get(accId) ?? 0;
    const txs = state.transactions
      .filter(t => t.accountId === accId || t.fromAccountId === accId || t.toAccountId === accId)
      .sort((a, b) => b.date.localeCompare(a.date));
    openModal(`${acc.name} — History`, `
      <div class="summary-strip">
        <div class="kv"><span>Current balance</span><b class="${bal < 0 ? "neg" : ""}">${U.esc(U.fmtMoney(bal, cur))}</b></div>
        <div class="kv"><span>Initial balance</span><b>${U.esc(U.fmtMoney(acc.initialBalance || 0, cur))}</b></div>
        <div class="kv"><span>Transactions</span><b>${txs.length}</b></div>
      </div>
      ${VC.renderTxTable(txs, state, cur, true)}
      <div class="form-actions"><button class="btn btn-ghost" data-act="close-modal">Close</button></div>`, { wide: true });
  }

  function openPlanModal(existing = null, tpl = null) {
    const expCats = state.categories.filter(c => c.type === "Expense");
    let catId = existing?.categoryId || "";
    if (!catId && tpl?.catName) {
      const m = expCats.find(c => c.name.toLowerCase() === tpl.catName.toLowerCase());
      if (m) catId = m.id;
    }
    const p = existing || {
      name: tpl?.name || "",
      categoryId: catId || expCats[0]?.id || "",
      amount: tpl?.amount || "",
      frequency: tpl?.frequency || "monthly",
      customDays: 30,
      startDate: U.localDateStr(),
      endDate: "",
      dueDay: tpl?.dueDay || 1,
      costType: tpl?.costType || "variable",
      recurring: tpl?.recurring !== false,
      active: true,
      notes: ""
    };
    const sym = U.currencySymbol(state.settings.currency);
    openModal(existing ? "Edit expense plan" : "Add planned expense", `
      <form id="planForm">
        <div class="form-grid">
          <div class="field"><label>Name</label><input name="name" required value="${U.esc(p.name)}" placeholder="e.g. PG Rent, Chicken"></div>
          <div class="field"><label>Category</label><select name="categoryId">${expCats.map(c => `<option value="${U.esc(c.id)}" ${c.id === p.categoryId ? "selected" : ""}>${U.esc(c.name)}</option>`).join("")}</select></div>
          <div class="field"><label>Planned amount (${U.esc(sym)})</label><input name="amount" type="number" min="0.01" step="0.01" required value="${U.esc(p.amount)}"></div>
          <div class="field"><label>Frequency</label><select name="frequency" id="planFreqSel">
            <option value="daily" ${p.frequency === "daily" ? "selected" : ""}>Daily</option>
            <option value="weekly" ${p.frequency === "weekly" ? "selected" : ""}>Weekly</option>
            <option value="monthly" ${p.frequency === "monthly" ? "selected" : ""}>Monthly</option>
            <option value="custom" ${p.frequency === "custom" ? "selected" : ""}>Custom interval</option>
          </select></div>
          <div class="field" id="planCustomDaysWrap" style="display:${p.frequency === "custom" ? "" : "none"}"><label>Repeat every (days)</label><input name="customDays" type="number" min="1" value="${U.esc(p.customDays || 30)}"></div>
          <div class="field" id="planDueDayWrap" style="display:${p.frequency === "monthly" ? "" : "none"}"><label>Due day of month (1–31)</label><input name="dueDay" type="number" min="1" max="31" value="${U.esc(p.dueDay || 1)}"></div>
          <div class="field"><label>Classification</label><select name="costType"><option value="fixed" ${p.costType === "fixed" ? "selected" : ""}>Fixed commitment</option><option value="variable" ${p.costType === "variable" ? "selected" : ""}>Variable expense</option></select></div>
          <div class="field"><label>Start date</label><input name="startDate" type="date" required value="${U.esc(p.startDate || U.localDateStr())}"></div>
          <div class="field"><label>End date (optional)</label><input name="endDate" type="date" value="${U.esc(p.endDate || "")}"></div>
          <div class="field full flex" style="gap:20px;flex-wrap:wrap">
            <label class="check-row"><input type="checkbox" name="recurring" ${p.recurring !== false ? "checked" : ""}> Repeats automatically (planning only)</label>
            <label class="check-row"><input type="checkbox" name="active" ${p.active !== false ? "checked" : ""}> Active</label>
          </div>
          <div class="field full"><label>Notes (optional)</label><textarea name="notes" rows="2">${U.esc(p.notes || "")}</textarea></div>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-ghost" data-act="close-modal">Cancel</button>
          <button type="submit" class="btn">${existing ? "Save changes" : "Save plan"}</button>
        </div>
      </form>`);
    const freqSel = document.getElementById("planFreqSel");
    freqSel.onchange = () => {
      document.getElementById("planCustomDaysWrap").style.display = freqSel.value === "custom" ? "" : "none";
      document.getElementById("planDueDayWrap").style.display = freqSel.value === "monthly" ? "" : "none";
    };
    document.getElementById("planForm").onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const amount = U.round2(fd.get("amount"));
      const startDate = String(fd.get("startDate") || "");
      const endDate = String(fd.get("endDate") || "");
      if (!Number.isFinite(amount) || amount <= 0) return showFormError(e.target, "Enter a valid planned amount.");
      if (!U.isValidDateStr(startDate)) return showFormError(e.target, "Enter a valid start date.");
      if (endDate && (!U.isValidDateStr(endDate) || endDate < startDate)) return showFormError(e.target, "End date must be on or after start date.");
      const rec = {
        id: existing ? existing.id : U.uid(),
        name: String(fd.get("name") || "").trim(),
        categoryId: String(fd.get("categoryId") || ""),
        amount,
        frequency: String(fd.get("frequency")),
        customDays: Math.max(1, Number(fd.get("customDays")) || 30),
        dueDay: Math.min(31, Math.max(1, Number(fd.get("dueDay")) || 1)),
        startDate,
        endDate,
        costType: String(fd.get("costType")),
        recurring: fd.get("recurring") === "on",
        active: fd.get("active") === "on",
        notes: String(fd.get("notes") || "").trim()
      };
      await DB.put("plans", rec);
      state.plans = state.plans.filter(x => x.id !== rec.id);
      state.plans.push(rec);
      closeModal();
      toast(existing ? "Plan updated" : "Planned expense added");
      render();
    };
  }

  function openQtyPlanModal(existing = null, tpl = null) {
    const expCats = state.categories.filter(c => c.type === "Expense");
    let catId = existing?.categoryId || "";
    if (!catId && tpl?.catName) {
      const m = expCats.find(c => c.name.toLowerCase() === tpl.catName.toLowerCase());
      if (m) catId = m.id;
    }
    const p = existing || {
      name: tpl?.name || "",
      categoryId: catId || expCats[0]?.id || "",
      plannedQty: tpl?.plannedQty || "",
      unit: tpl?.unit || "kg",
      customUnit: "",
      plannedBudget: tpl?.plannedBudget || "",
      frequency: tpl?.frequency || "weekly",
      customDays: 7,
      trackingMode: tpl?.trackingMode || "both",
      startDate: U.localDateStr(),
      carryForward: false,
      notes: ""
    };
    const sym = U.currencySymbol(state.settings.currency);
    openModal(existing ? "Edit quantity plan" : "New quantity plan", `
      <form id="qtyPlanForm">
        <div class="form-grid">
          <div class="field"><label>Item name</label><input name="name" required value="${U.esc(p.name)}" placeholder="e.g. Chicken, Eggs, Milk"></div>
          <div class="field"><label>Category</label><select name="categoryId">${expCats.map(c => `<option value="${U.esc(c.id)}" ${c.id === p.categoryId ? "selected" : ""}>${U.esc(c.name)}</option>`).join("")}</select></div>
          <div class="field"><label>Planned quantity</label><input name="plannedQty" type="number" min="0.001" step="any" required value="${U.esc(p.plannedQty)}" placeholder="e.g. 3"></div>
          <div class="field"><label>Unit</label><select name="unit" id="qpUnitSel">
            <option value="kg" ${p.unit === "kg" ? "selected" : ""}>Kilograms (kg)</option>
            <option value="g" ${p.unit === "g" ? "selected" : ""}>Grams (g)</option>
            <option value="l" ${p.unit === "l" ? "selected" : ""}>Litres (L)</option>
            <option value="ml" ${p.unit === "ml" ? "selected" : ""}>Millilitres (ml)</option>
            <option value="pcs" ${p.unit === "pcs" ? "selected" : ""}>Pieces (pcs)</option>
            <option value="dozen" ${p.unit === "dozen" ? "selected" : ""}>Dozen</option>
            <option value="pack" ${p.unit === "pack" ? "selected" : ""}>Packets</option>
            <option value="custom" ${p.unit === "custom" ? "selected" : ""}>Custom unit</option>
          </select></div>
          <div class="field full" id="qpCustomUnitWrap" style="display:${p.unit === "custom" ? "" : "none"}"><label>Custom unit name</label><input name="customUnit" value="${U.esc(p.customUnit || "")}" placeholder="e.g. scoop, tray, bottle"></div>
          <div class="field"><label>Planned budget (${U.esc(sym)})</label><input name="plannedBudget" type="number" min="0" step="0.01" required value="${U.esc(p.plannedBudget)}" placeholder="e.g. 1000"></div>
          <div class="field"><label>Frequency</label><select name="frequency" id="qpFreqSel">
            <option value="daily" ${p.frequency === "daily" ? "selected" : ""}>Daily</option>
            <option value="weekly" ${p.frequency === "weekly" ? "selected" : ""}>Weekly</option>
            <option value="monthly" ${p.frequency === "monthly" ? "selected" : ""}>Monthly</option>
            <option value="custom" ${p.frequency === "custom" ? "selected" : ""}>Custom days</option>
          </select></div>
          <div class="field" id="qpCustomDaysWrap" style="display:${p.frequency === "custom" ? "" : "none"}"><label>Cycle length (days)</label><input name="customDays" type="number" min="1" value="${U.esc(p.customDays || 7)}"></div>
          <div class="field"><label>Tracking mode</label><select name="trackingMode">
            <option value="both" ${p.trackingMode === "both" ? "selected" : ""}>Purchase & Consumption (stock ledger)</option>
            <option value="purchase" ${p.trackingMode === "purchase" ? "selected" : ""}>Purchases only</option>
            <option value="consumption" ${p.trackingMode === "consumption" ? "selected" : ""}>Consumption only</option>
          </select></div>
          <div class="field"><label>Start date</label><input name="startDate" type="date" required value="${U.esc(p.startDate || U.localDateStr())}"></div>
          <div class="field full">
            <label class="check-row"><input type="checkbox" name="carryForward" ${p.carryForward ? "checked" : ""}> Carry forward unused quantity & remaining budget to next period</label>
          </div>
          <div class="field full muted text-xs" id="qpPreview"></div>
          <div class="field full"><label>Notes (optional)</label><input name="notes" value="${U.esc(p.notes || "")}"></div>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-ghost" data-act="close-modal">Cancel</button>
          <button type="submit" class="btn">${existing ? "Save plan" : "Create plan"}</button>
        </div>
      </form>`);

    const form = document.getElementById("qtyPlanForm");
    const uSel = document.getElementById("qpUnitSel");
    const fSel = document.getElementById("qpFreqSel");
    const updatePreview = () => {
      const q = Number(form.elements.plannedQty.value);
      const b = Number(form.elements.plannedBudget.value);
      const u = U.unitLabel(uSel.value, form.elements.customUnit.value);
      const el = document.getElementById("qpPreview");
      if (q > 0 && b >= 0) {
        el.innerHTML = `<span class="badge blue">Estimated price: ${U.esc(U.fmtMoney(b / q, state.settings.currency, { exact: true }))} / ${U.esc(u)}</span>`;
      } else el.innerHTML = "";
    };
    uSel.onchange = () => { document.getElementById("qpCustomUnitWrap").style.display = uSel.value === "custom" ? "" : "none"; updatePreview(); };
    fSel.onchange = () => { document.getElementById("qpCustomDaysWrap").style.display = fSel.value === "custom" ? "" : "none"; };
    form.elements.plannedQty.addEventListener("input", updatePreview);
    form.elements.plannedBudget.addEventListener("input", updatePreview);
    updatePreview();

    form.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const qty = Number(fd.get("plannedQty"));
      const budget = U.round2(fd.get("plannedBudget"));
      const unit = String(fd.get("unit"));
      const startDate = String(fd.get("startDate") || "");
      if (!Number.isFinite(qty) || qty <= 0) return showFormError(form, "Planned quantity must be greater than 0.");
      if (!Number.isFinite(budget) || budget < 0) return showFormError(form, "Planned budget cannot be negative.");
      if (!U.isValidDateStr(startDate)) return showFormError(form, "Enter a valid start date.");
      if (unit === "custom" && !String(fd.get("customUnit") || "").trim()) return showFormError(form, "Enter a custom unit label.");

      const rec = {
        id: existing ? existing.id : U.uid(),
        name: String(fd.get("name") || "").trim(),
        categoryId: String(fd.get("categoryId") || ""),
        plannedQty: U.round3(qty),
        unit,
        customUnit: String(fd.get("customUnit") || "").trim(),
        plannedBudget: budget,
        frequency: String(fd.get("frequency")),
        customDays: Math.max(1, Number(fd.get("customDays")) || 7),
        trackingMode: String(fd.get("trackingMode")),
        startDate,
        carryForward: fd.get("carryForward") === "on",
        notes: String(fd.get("notes") || "").trim()
      };
      await DB.put("qtyPlans", rec);
      state.qtyPlans = state.qtyPlans.filter(x => x.id !== rec.id);
      state.qtyPlans.push(rec);
      closeModal();
      toast(existing ? "Quantity plan updated" : "Quantity plan created");
      render();
    };
  }

  function openQtyLogModal(planId, kind = "purchase") {
    const plan = state.qtyPlans.find(p => p.id === planId);
    if (!plan) return;
    const isBuy = kind === "purchase";
    const compat = U.compatibleUnits(plan.unit);
    const estPrice = plan.plannedQty > 0 ? plan.plannedBudget / plan.plannedQty : 0;
    const sym = U.currencySymbol(state.settings.currency);
    const accOpts = state.accounts.map(a => `<option value="${U.esc(a.id)}">${U.esc(a.name)}</option>`).join("");

    openModal(`${isBuy ? "Record Purchase" : "Record Consumption"} — ${plan.name}`, `
      <form id="qtyLogForm">
        <div class="callout ${isBuy ? "info" : "warn"} mb-12">
          ${isBuy
            ? `Adds stock and counts toward your <b>${U.esc(plan.name)}</b> budget (${U.esc(U.fmtMoney(estPrice, state.settings.currency, { exact: true }))}/${U.esc(U.unitLabel(plan.unit, plan.customUnit))} est.).`
            : `Reduces available stock only. Does <b>not</b> add to spending (prevents double-counting).`}
        </div>
        <div class="form-grid">
          <div class="field"><label>Quantity</label><input name="qty" type="number" min="0.001" step="any" required placeholder="${plan.unit === "kg" ? "e.g. 1 or 500" : "e.g. 1"}"></div>
          <div class="field"><label>Unit</label><select name="unit">
            ${compat.map(u => `<option value="${u}" ${u === plan.unit ? "selected" : ""}>${U.esc(U.unitLabel(u, plan.customUnit))}</option>`).join("")}
          </select></div>
          <div class="field"><label>Date</label><input name="date" type="date" required value="${U.esc(ui.qtyRefDate || U.localDateStr())}"></div>
          ${isBuy ? `<div class="field"><label>Actual cost (${U.esc(sym)})</label><input name="actualCost" type="number" min="0" step="0.01" required placeholder="Auto-estimated if typing qty"></div>` : ""}
          ${isBuy ? `<div class="field full"><label>Merchant / Place (optional)</label><input name="merchant" placeholder="e.g. Meat shop, Supermarket"></div>` : ""}
          <div class="field full"><label>Notes (optional)</label><input name="notes" placeholder="${isBuy ? "e.g. Fresh breast cut" : "e.g. Lunch meal prep"}"></div>
          ${isBuy && state.accounts.length ? `
            <div class="field full"><label class="check-row"><input type="checkbox" name="recordTx" id="qtyRecordTxChk"> Also record this as an Expense transaction</label></div>
            <div class="field full" id="qtyAccWrap" style="display:none"><label>Pay from account</label><select name="accountId">${accOpts}</select></div>` : ""}
        </div>
        <div class="field-hint mt-12" id="qtyConvHint"></div>
        <div class="form-actions">
          <button type="button" class="btn btn-ghost" data-act="close-modal">Cancel</button>
          <button type="submit" class="btn ${isBuy ? "" : "btn-green"}">${isBuy ? "Save purchase" : "Save consumption"}</button>
        </div>
      </form>`);

    const form = document.getElementById("qtyLogForm");
    const chk = document.getElementById("qtyRecordTxChk");
    if (chk) chk.onchange = () => { document.getElementById("qtyAccWrap").style.display = chk.checked ? "" : "none"; };

    const updateHint = () => {
      const q = Number(form.elements.qty.value);
      const u = form.elements.unit.value;
      const hint = document.getElementById("qtyConvHint");
      if (q > 0) {
        const cv = U.convertUnit(q, u, plan.unit);
        if (cv.ok) {
          const est = U.round2(cv.value * estPrice);
          hint.textContent = `Converts to ${U.fmtQty(cv.value, plan.unit, plan.customUnit)}${isBuy ? ` · Estimated cost: ${U.fmtMoney(est, state.settings.currency, { exact: true })}` : ""}`;
          if (isBuy && !form.elements.actualCost.dataset.touched) {
            form.elements.actualCost.value = est.toFixed(2);
          }
        } else {
          hint.textContent = cv.error;
        }
      } else hint.textContent = "";
    };
    form.elements.qty.addEventListener("input", updateHint);
    form.elements.unit.addEventListener("change", updateHint);
    if (isBuy) form.elements.actualCost.addEventListener("input", () => { form.elements.actualCost.dataset.touched = "1"; });

    form.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const qty = Number(fd.get("qty"));
      const unit = String(fd.get("unit"));
      const date = String(fd.get("date") || "");
      if (!Number.isFinite(qty) || qty <= 0) return showFormError(form, "Enter a quantity greater than 0.");
      if (!U.isValidDateStr(date)) return showFormError(form, "Enter a valid date.");
      const cv = U.convertUnit(qty, unit, plan.unit);
      if (!cv.ok) return showFormError(form, cv.error);

      let actualCost = 0;
      if (isBuy) {
        actualCost = U.round2(fd.get("actualCost"));
        if (!Number.isFinite(actualCost) || actualCost < 0) return showFormError(form, "Enter a valid purchase cost.");
      }

      const logId = U.uid();
      let txId = "";
      if (isBuy && fd.get("recordTx") === "on" && actualCost > 0) {
        const accountId = String(fd.get("accountId") || state.accounts[0]?.id || "");
        if (accountId) {
          txId = U.uid();
          const txRec = {
            id: txId, type: "Expense", amount: actualCost, date,
            accountId, categoryId: plan.categoryId,
            description: `${plan.name} (${U.fmtQty(qty, unit, plan.customUnit)})`,
            merchant: String(fd.get("merchant") || "").trim(),
            tags: ["quantity-planner"],
            notes: String(fd.get("notes") || "").trim(),
            qtyLogId: logId,
            createdAt: Date.now()
          };
          await DB.put("transactions", txRec);
          state.transactions.push(txRec);
        }
      }

      const logRec = {
        id: logId,
        planId: plan.id,
        kind,
        qty: U.round3(qty),
        unit,
        actualCost,
        date,
        merchant: String(fd.get("merchant") || "").trim(),
        notes: String(fd.get("notes") || "").trim(),
        txId,
        createdAt: Date.now()
      };
      await DB.put("qtyLogs", logRec);
      state.qtyLogs.push(logRec);
      closeModal();
      toast(isBuy ? `Purchased ${U.fmtQty(cv.value, plan.unit, plan.customUnit)} of ${plan.name}` : `Logged ${U.fmtQty(cv.value, plan.unit, plan.customUnit)} consumed`);
      render();
    };
  }

  function openQtyHistoryModal(planId) {
    const plan = state.qtyPlans.find(p => p.id === planId);
    if (!plan) return;
    const logs = state.qtyLogs.filter(l => l.planId === planId).sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0));
    const cur = state.settings.currency;
    const rows = logs.map(l => {
      const cv = U.convertUnit(l.qty, l.unit, plan.unit);
      const baseText = l.unit !== plan.unit && cv.ok ? ` <span class="muted text-xs">(= ${U.esc(U.fmtQty(cv.value, plan.unit, plan.customUnit))})</span>` : "";
      const isBuy = l.kind !== "consumption";
      return `
        <tr>
          <td>${U.esc(U.fmtDate(l.date, { day: "numeric", month: "short", year: "numeric" }))}</td>
          <td><span class="badge ${isBuy ? "blue" : "ok"}">${isBuy ? "Purchase" : "Consumption"}</span></td>
          <td class="mono">${U.esc(U.fmtQty(l.qty, l.unit, plan.customUnit))}${baseText}</td>
          <td class="right mono">${isBuy ? U.esc(U.fmtMoney(l.actualCost, cur, { exact: true })) : "—"}</td>
          <td class="text-xs muted">${U.esc([l.merchant, l.notes].filter(Boolean).join(" · ") || "—")}${l.txId ? ' <span class="tag">linked tx</span>' : ""}</td>
          <td class="right"><button class="btn btn-icon btn-sm" data-act="del-qty-log" data-plan="${U.esc(plan.id)}" data-id="${U.esc(l.id)}">${U.icon("trash", 12)}</button></td>
        </tr>`;
    }).join("");

    openModal(`${plan.name} — Historical records`, `
      ${logs.length ? `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Type</th><th>Quantity</th><th class="right">Cost</th><th>Details</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
        : `<div class="empty"><p>No purchase or consumption records logged yet for ${U.esc(plan.name)}.</p></div>`}
      <div class="form-actions"><button class="btn btn-ghost" data-act="close-modal">Close</button></div>`, { wide: true });
  }

  function openBudgetModal(existing = null) {
    const expCats = state.categories.filter(c => c.type === "Expense");
    const b = existing || { categoryId: expCats[0]?.id || "", period: "monthly", amount: "", startDate: U.monthBounds(U.localMonthStr()).start, endDate: U.monthBounds(U.localMonthStr()).end, rollover: false, notes: "" };
    const sym = U.currencySymbol(state.settings.currency);
    openModal(existing ? "Edit budget" : "Set category budget", `
      <form id="budForm">
        <div class="form-grid">
          <div class="field"><label>Category</label><select name="categoryId">${expCats.map(c => `<option value="${U.esc(c.id)}" ${c.id === b.categoryId ? "selected" : ""}>${U.esc(c.name)}</option>`).join("")}</select></div>
          <div class="field"><label>Period</label><select name="period" id="budPeriodSel">
            <option value="monthly" ${b.period === "monthly" ? "selected" : ""}>Monthly</option>
            <option value="weekly" ${b.period === "weekly" ? "selected" : ""}>Weekly</option>
            <option value="daily" ${b.period === "daily" ? "selected" : ""}>Daily</option>
            <option value="custom" ${b.period === "custom" ? "selected" : ""}>Custom range</option>
          </select></div>
          <div class="field full"><label>Budget limit (${U.esc(sym)})</label><input name="amount" type="number" min="1" step="0.01" required value="${U.esc(b.amount)}"></div>
          <div class="field" id="budStartWrap" style="display:${b.period === "custom" ? "" : "none"}"><label>Start date</label><input name="startDate" type="date" value="${U.esc(b.startDate || "")}"></div>
          <div class="field" id="budEndWrap" style="display:${b.period === "custom" ? "" : "none"}"><label>End date</label><input name="endDate" type="date" value="${U.esc(b.endDate || "")}"></div>
          <div class="field full"><label class="check-row"><input type="checkbox" name="rollover" ${b.rollover ? "checked" : ""}> Rollover unused budget from previous period</label></div>
          <div class="field full"><label>Notes (optional)</label><input name="notes" value="${U.esc(b.notes || "")}"></div>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-ghost" data-act="close-modal">Cancel</button>
          <button type="submit" class="btn">Save budget</button>
        </div>
      </form>`);
    const pSel = document.getElementById("budPeriodSel");
    pSel.onchange = () => {
      const cust = pSel.value === "custom";
      document.getElementById("budStartWrap").style.display = cust ? "" : "none";
      document.getElementById("budEndWrap").style.display = cust ? "" : "none";
    };
    document.getElementById("budForm").onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const amount = U.round2(fd.get("amount"));
      const period = String(fd.get("period"));
      const categoryId = String(fd.get("categoryId"));
      if (!Number.isFinite(amount) || amount <= 0) return showFormError(e.target, "Budget amount must be greater than 0.");
      if (period === "custom") {
        const s = String(fd.get("startDate") || ""), en = String(fd.get("endDate") || "");
        if (!U.isValidDateStr(s) || !U.isValidDateStr(en) || en < s) return showFormError(e.target, "Enter a valid custom date range.");
      }
      const dup = state.budgets.find(x => x.categoryId === categoryId && x.period === period && (!existing || x.id !== existing.id));
      if (dup && period !== "custom") return showFormError(e.target, "A budget for this category and period already exists. Edit it instead.");
      const rec = {
        id: existing ? existing.id : U.uid(),
        categoryId, period, amount,
        startDate: String(fd.get("startDate") || ""),
        endDate: String(fd.get("endDate") || ""),
        rollover: fd.get("rollover") === "on",
        notes: String(fd.get("notes") || "").trim()
      };
      await DB.put("budgets", rec);
      state.budgets = state.budgets.filter(x => x.id !== rec.id);
      state.budgets.push(rec);
      closeModal();
      toast("Budget saved");
      render();
    };
  }

  function openGlobalLimitsModal() {
    const sym = U.currencySymbol(state.settings.currency);
    openModal("Global spending limits", `
      <form id="limForm">
        <div class="field mb-12">
          <label>Overall monthly budget (${U.esc(sym)})</label>
          <input name="overallMonthlyBudget" type="number" min="0" step="0.01" value="${U.esc(state.settings.overallMonthlyBudget || 0)}">
          <div class="field-hint">Set to 0 to automatically use the sum of your monthly category budgets.</div>
        </div>
        <div class="field">
          <label>Daily spending limit (${U.esc(sym)})</label>
          <input name="dailySpendLimit" type="number" min="0" step="0.01" value="${U.esc(state.settings.dailySpendLimit || 0)}">
          <div class="field-hint">Highlights days exceeding this limit as High Spend in the Calendar.</div>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-ghost" data-act="close-modal">Cancel</button>
          <button type="submit" class="btn">Save limits</button>
        </div>
      </form>`);
    document.getElementById("limForm").onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const ov = Math.max(0, U.round2(fd.get("overallMonthlyBudget") || 0));
      const dl = Math.max(0, U.round2(fd.get("dailySpendLimit") || 0));
      state.settings.overallMonthlyBudget = ov;
      state.settings.dailySpendLimit = dl;
      await DB.saveSetting("overallMonthlyBudget", ov);
      await DB.saveSetting("dailySpendLimit", dl);
      closeModal();
      toast("Spending limits saved");
      render();
    };
  }

  function openGoalModal(existing = null) {
    const g = existing || { name: "", target: "", saved: 0, targetDate: "", notes: "" };
    const sym = U.currencySymbol(state.settings.currency);
    openModal(existing ? "Edit savings goal" : "New savings goal", `
      <form id="goalForm">
        <div class="form-grid">
          <div class="field full"><label>Goal name</label><input name="name" required value="${U.esc(g.name)}" placeholder="e.g. Emergency fund"></div>
          <div class="field"><label>Target amount (${U.esc(sym)})</label><input name="target" type="number" min="1" step="0.01" required value="${U.esc(g.target)}"></div>
          <div class="field"><label>Saved so far (${U.esc(sym)})</label><input name="saved" type="number" min="0" step="0.01" value="${U.esc(g.saved ?? 0)}"></div>
          <div class="field full"><label>Target date (optional)</label><input name="targetDate" type="date" value="${U.esc(g.targetDate || "")}"></div>
          <div class="field full"><label>Notes (optional)</label><input name="notes" value="${U.esc(g.notes || "")}"></div>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-ghost" data-act="close-modal">Cancel</button>
          <button type="submit" class="btn">Save goal</button>
        </div>
      </form>`);
    document.getElementById("goalForm").onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const target = U.round2(fd.get("target"));
      const saved = U.round2(fd.get("saved") || 0);
      if (!Number.isFinite(target) || target <= 0) return showFormError(e.target, "Target must be greater than 0.");
      const rec = { id: existing ? existing.id : U.uid(), name: String(fd.get("name")).trim(), target, saved: Math.max(0, saved), targetDate: String(fd.get("targetDate") || ""), notes: String(fd.get("notes") || "").trim() };
      await DB.put("goals", rec);
      state.goals = state.goals.filter(x => x.id !== rec.id);
      state.goals.push(rec);
      closeModal();
      toast("Goal saved");
      render();
    };
  }

  function openWorthModal(kind, existing = null) {
    const store = kind === "asset" ? "assets" : "liabilities";
    const x = existing || { name: "", type: kind === "asset" ? "Fixed Deposit" : "Loan", amount: "", note: "" };
    const types = kind === "asset"
      ? ["Fixed Deposit", "Mutual Funds", "Stocks", "Gold", "Property", "PPF / EPF", "Other"]
      : ["Loan", "Credit Card", "EMI", "Borrowed", "Other"];
    const sym = U.currencySymbol(state.settings.currency);
    openModal(existing ? `Edit ${kind}` : `Add ${kind}`, `
      <form id="worthForm">
        <div class="form-grid">
          <div class="field full"><label>Name</label><input name="name" required value="${U.esc(x.name)}" placeholder="${kind === "asset" ? "e.g. SBI Fixed Deposit" : "e.g. Education Loan"}"></div>
          <div class="field"><label>Type</label><select name="type">${types.map(t => `<option ${x.type === t ? "selected" : ""}>${t}</option>`).join("")}</select></div>
          <div class="field"><label>Value (${U.esc(sym)})</label><input name="amount" type="number" min="0" step="0.01" required value="${U.esc(x.amount)}"></div>
          <div class="field full"><label>Note (optional)</label><input name="note" value="${U.esc(x.note || "")}"></div>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-ghost" data-act="close-modal">Cancel</button>
          <button type="submit" class="btn">Save</button>
        </div>
      </form>`);
    document.getElementById("worthForm").onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const amount = U.round2(fd.get("amount"));
      if (!Number.isFinite(amount) || amount < 0) return showFormError(e.target, "Enter a valid non-negative value.");
      const rec = { id: existing ? existing.id : U.uid(), name: String(fd.get("name")).trim(), type: String(fd.get("type")), amount, note: String(fd.get("note") || "").trim() };
      await DB.put(store, rec);
      state[store] = state[store].filter(item => item.id !== rec.id);
      state[store].push(rec);
      closeModal();
      toast(`${kind === "asset" ? "Asset" : "Liability"} saved`);
      render();
    };
  }

  function openCatModal(existing = null) {
    const c = existing || { name: "", type: "Expense", color: U.PALETTE[Math.floor(Math.random() * U.PALETTE.length)] };
    openModal(existing ? "Edit category" : "Add category", `
      <form id="catForm">
        <div class="form-grid">
          <div class="field full"><label>Category name</label><input name="name" required value="${U.esc(c.name)}" placeholder="e.g. Subscriptions"></div>
          <div class="field"><label>Type</label><select name="type" ${existing ? "disabled" : ""}>
            <option value="Expense" ${c.type === "Expense" ? "selected" : ""}>Expense</option>
            <option value="Income" ${c.type === "Income" ? "selected" : ""}>Income</option>
          </select></div>
          <div class="field"><label>Color</label><input name="color" type="color" value="${U.esc(c.color || "#635bff")}"></div>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-ghost" data-act="close-modal">Cancel</button>
          <button type="submit" class="btn">Save category</button>
        </div>
      </form>`);
    document.getElementById("catForm").onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const name = String(fd.get("name") || "").trim();
      if (!name) return showFormError(e.target, "Category name is required.");
      const rec = { id: existing ? existing.id : U.uid(), name, type: existing ? existing.type : String(fd.get("type")), color: String(fd.get("color") || "#635bff") };
      await DB.put("categories", rec);
      state.categories = state.categories.filter(x => x.id !== rec.id);
      state.categories.push(rec);
      closeModal();
      toast("Category saved");
      render();
    };
  }

  // ---------- Exports & Backups ----------
  function exportBackupJson() {
    const obj = DB.buildBackupObject(state);
    U.downloadBlob(new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" }), `ledger-backup-${U.localDateStr()}.json`);
    toast("JSON backup downloaded");
  }

  async function saveBackupFilePicker() {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: `ledger-backup-${U.localDateStr()}.json`,
        types: [{ description: "JSON Backup", accept: { "application/json": [".json"] } }]
      });
      const writable = await handle.createWritable();
      await writable.write(JSON.stringify(DB.buildBackupObject(state), null, 2));
      await writable.close();
      toast("Backup saved to chosen file");
    } catch (err) {
      if (err && err.name === "AbortError") return;
      toast("Could not write file: " + (err?.message || "cancelled"), "err");
    }
  }

  async function handleRestoreFile(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const text = await file.text();
    const res = DB.validateBackup(text);
    if (!res.ok) {
      toast(res.error, "err");
      return;
    }
    const countList = Object.entries(res.counts).map(([k, v]) => `<div class="kv"><span>${U.esc(k)}</span><b>${v}</b></div>`).join("");
    openModal("Confirm backup restore", `
      <div class="callout warn mb-12">
        <strong>This will replace all current data in IndexedDB.</strong> Review the backup summary below before continuing.
      </div>
      <div class="text-xs muted mb-12">Format: <b>${U.esc(res.format)}</b>${res.exportedAt ? ` · Exported: ${U.esc(new Date(res.exportedAt).toLocaleString())}` : ""}</div>
      <div class="summary-strip">${countList}</div>
      <div class="form-actions">
        <button class="btn btn-ghost" data-act="close-modal">Cancel</button>
        <button class="btn btn-secondary" id="restoreSafetyBtn">Download current backup first</button>
        <button class="btn btn-danger" id="restoreConfirmBtn">Replace & Restore</button>
      </div>`);
    document.getElementById("restoreSafetyBtn").onclick = () => exportBackupJson();
    document.getElementById("restoreConfirmBtn").onclick = async () => {
      try {
        state = await DB.restoreBackup(res);
        applyTheme(state.settings.theme);
        closeModal();
        toast("Backup restored successfully");
        render();
      } catch (err) {
        toast("Restore failed: " + (err?.message || "error"), "err");
      }
    };
  }

  function exportTransactionsCsv() {
    const headers = ["date", "type", "amount", "category", "account", "from_account", "to_account", "description", "merchant", "tags", "notes"];
    const rows = state.transactions
      .slice().sort((a, b) => b.date.localeCompare(a.date))
      .map(t => [
        t.date, t.type, t.amount,
        t.type === "Transfer" ? "Transfer" : C.catName(state, t.categoryId),
        t.type === "Transfer" ? "" : C.accName(state, t.accountId),
        t.fromAccountId ? C.accName(state, t.fromAccountId) : "",
        t.toAccountId ? C.accName(state, t.toAccountId) : "",
        t.description || "", t.merchant || "", (t.tags || []).join("; "), t.notes || ""
      ]);
    U.exportCsv(`ledger-transactions-${U.localDateStr()}.csv`, headers, rows);
    toast("Transactions CSV exported");
  }

  function exportQtyCsv() {
    const headers = ["date", "item", "kind", "qty", "unit", "converted_qty", "plan_unit", "actual_cost", "merchant", "notes"];
    const rows = state.qtyLogs
      .slice().sort((a, b) => b.date.localeCompare(a.date))
      .map(l => {
        const p = state.qtyPlans.find(x => x.id === l.planId);
        const cv = p ? U.convertUnit(l.qty, l.unit, p.unit) : { ok: false };
        return [l.date, p?.name || l.planId, l.kind, l.qty, l.unit, cv.ok ? U.round3(cv.value) : "", p?.unit || "", l.actualCost || 0, l.merchant || "", l.notes || ""];
      });
    U.exportCsv(`ledger-quantity-logs-${U.localDateStr()}.csv`, headers, rows);
    toast("Quantity logs CSV exported");
  }

  function exportPlansCsv() {
    const ps = C.plannerSummary(state, ui.planMonth);
    const headers = ["name", "category", "type", "frequency", "amount_per_cycle", "monthly_planned", "occurrences", "actual_logged", "next_due", "active", "notes"];
    const rows = ps.rows.map(r => [
      r.plan.name, C.catName(state, r.plan.categoryId), r.plan.costType, r.plan.frequency,
      r.plan.amount, r.monthlyPlanned, r.occurrences, r.actualDirect, r.nextDue || "", r.active ? "yes" : "no", r.plan.notes || ""
    ]);
    U.exportCsv(`ledger-expense-plans-${ui.planMonth}.csv`, headers, rows);
    toast("Expense plans CSV exported");
  }

  function exportReportCsv() {
    const m = C.monthlySeries(state, U.localMonthStr(), 12);
    const headers = ["month", "income", "expense", "savings", "savings_rate_pct"];
    const rows = m.map(x => [x.month, x.income, x.expense, x.savings, x.savingsRate]);
    U.exportCsv(`ledger-monthly-report-${U.localDateStr()}.csv`, headers, rows);
    toast("Analytics report CSV exported");
  }

  // ---------- Global Click Delegation ----------
  document.addEventListener("click", async (e) => {
    const gotoBtn = e.target.closest("[data-goto]");
    if (gotoBtn) return navigate(gotoBtn.dataset.goto);

    const actBtn = e.target.closest("[data-act]");
    if (!actBtn) return;
    const act = actBtn.dataset.act;
    const id = actBtn.dataset.id;

    switch (act) {
      case "toggle-sidebar": return toggleSidebar();
      case "close-sidebar": return closeSidebar();
      case "close-modal": return closeModal();
      case "toggle-theme": return toggleThemeQuick();

      // Dashboard
      case "dash-month-shift": ui.dashMonth = U.shiftMonth(ui.dashMonth, Number(actBtn.dataset.delta)); return render();
      case "dash-month-today": ui.dashMonth = U.localMonthStr(); return render();
      case "jump-cal-date": {
        const ds = actBtn.dataset.date;
        if (ds) { ui.calSelected = ds; ui.calMonth = ds.slice(0, 7); ui.calView = "grid"; navigate("calendar"); }
        return;
      }

      // Transactions
      case "add-tx": return openTxModal(null, { date: actBtn.dataset.date || U.localDateStr(), type: actBtn.dataset.type || "Expense" });
      case "edit-tx": return openTxModal(state.transactions.find(t => t.id === id));
      case "del-tx": {
        if (!confirm("Delete this transaction? Account balances will recalculate automatically.")) return;
        await DB.del("transactions", id);
        state.transactions = state.transactions.filter(t => t.id !== id);
        toast("Transaction deleted");
        return render();
      }
      case "clear-tx-filters": {
        ui.txFilter = { ...ui.txFilter, search: "", type: "", categoryId: "", accountId: "" };
        return render();
      }
      case "export-csv": return exportTransactionsCsv();

      // Calendar
      case "cal-shift": {
        ui.calMonth = U.shiftMonth(ui.calMonth, Number(actBtn.dataset.delta));
        return render();
      }
      case "cal-today": {
        const td = U.localDateStr();
        ui.calMonth = td.slice(0, 7);
        ui.calSelected = td;
        ui.calExpanded.add(td);
        return render();
      }
      case "cal-view": ui.calView = actBtn.dataset.view; return render();
      case "cal-select": ui.calSelected = actBtn.dataset.date; return render();
      case "cal-toggle-day": {
        const d = actBtn.dataset.date;
        if (ui.calExpanded.has(d)) ui.calExpanded.delete(d); else ui.calExpanded.add(d);
        return render();
      }
      case "cal-expand-all": {
        const dim = U.daysInMonth(ui.calMonth);
        for (let d = 1; d <= dim; d++) ui.calExpanded.add(`${ui.calMonth}-${String(d).padStart(2, "0")}`);
        return render();
      }
      case "cal-collapse-all": ui.calExpanded.clear(); return render();
      case "cal-inspect": {
        ui.calSelected = actBtn.dataset.date;
        ui.calView = "grid";
        return render();
      }

      // Expense Planner
      case "plan-month-shift": ui.planMonth = U.shiftMonth(ui.planMonth, Number(actBtn.dataset.delta)); return render();
      case "add-plan": return openPlanModal();
      case "plan-template": return openPlanModal(null, VP.PLAN_TEMPLATES[Number(actBtn.dataset.idx)]);
      case "edit-plan": return openPlanModal(state.plans.find(p => p.id === id));
      case "del-plan": {
        if (!confirm("Delete this planned expense? Existing logged transactions will remain.")) return;
        await DB.del("plans", id);
        state.plans = state.plans.filter(p => p.id !== id);
        toast("Plan deleted");
        return render();
      }
      case "log-plan": {
        const p = state.plans.find(x => x.id === id);
        if (!p) return;
        return openTxModal(null, {
          type: "Expense",
          amount: p.amount,
          categoryId: p.categoryId,
          description: p.name,
          notes: p.notes || "",
          planId: p.id,
          date: U.localDateStr()
        });
      }
      case "export-plans-csv": return exportPlansCsv();

      // Quantity Planner
      case "qty-date-shift": ui.qtyRefDate = U.addDays(ui.qtyRefDate, Number(actBtn.dataset.delta)); return render();
      case "qty-date-today": ui.qtyRefDate = U.localDateStr(); return render();
      case "add-qty-plan": return openQtyPlanModal();
      case "qty-template": return openQtyPlanModal(null, VP.QTY_TEMPLATES[Number(actBtn.dataset.idx)]);
      case "edit-qty-plan": return openQtyPlanModal(state.qtyPlans.find(p => p.id === id));
      case "del-qty-plan": {
        if (!confirm("Delete this quantity plan and all its purchase/consumption logs?")) return;
        const logs = state.qtyLogs.filter(l => l.planId === id);
        for (const l of logs) await DB.del("qtyLogs", l.id);
        await DB.del("qtyPlans", id);
        state.qtyPlans = state.qtyPlans.filter(p => p.id !== id);
        state.qtyLogs = state.qtyLogs.filter(l => l.planId !== id);
        toast("Quantity plan deleted");
        return render();
      }
      case "log-qty": return openQtyLogModal(id, actBtn.dataset.kind || "purchase");
      case "qty-history": return openQtyHistoryModal(id);
      case "del-qty-log": {
        const log = state.qtyLogs.find(l => l.id === id);
        if (!log || !confirm("Delete this record?")) return;
        await DB.del("qtyLogs", id);
        state.qtyLogs = state.qtyLogs.filter(l => l.id !== id);
        if (log.txId && state.transactions.some(t => t.id === log.txId)) {
          if (confirm("This entry also created a linked Expense transaction. Delete that transaction too?")) {
            await DB.del("transactions", log.txId);
            state.transactions = state.transactions.filter(t => t.id !== log.txId);
          }
        }
        toast("Record deleted");
        openQtyHistoryModal(actBtn.dataset.plan);
        return render();
      }
      case "export-qty-csv": return exportQtyCsv();

      // Budgets
      case "add-budget": return openBudgetModal();
      case "edit-budget": return openBudgetModal(state.budgets.find(b => b.id === id));
      case "del-budget": {
        if (!confirm("Delete this budget?")) return;
        await DB.del("budgets", id);
        state.budgets = state.budgets.filter(b => b.id !== id);
        toast("Budget deleted");
        return render();
      }
      case "edit-global-limits": return openGlobalLimitsModal();

      // Accounts
      case "add-account": return openAccountModal();
      case "edit-account": return openAccountModal(state.accounts.find(a => a.id === id));
      case "del-account": {
        const used = state.transactions.some(t => t.accountId === id || t.fromAccountId === id || t.toAccountId === id);
        if (used) return toast("Cannot delete account with existing transactions. Delete or reassign them first.", "err");
        if (state.accounts.length <= 1) return toast("At least one account is required.", "err");
        if (!confirm("Delete this account?")) return;
        await DB.del("accounts", id);
        state.accounts = state.accounts.filter(a => a.id !== id);
        toast("Account deleted");
        return render();
      }
      case "account-history": return openAccountHistory(id);
      case "quick-transfer": {
        const other = state.accounts.find(a => a.id !== id)?.id || state.accounts[0]?.id;
        return openTxModal(null, { type: "Transfer", fromAccountId: id || state.accounts[0]?.id, toAccountId: other });
      }

      // Goals
      case "add-goal": return openGoalModal();
      case "edit-goal": return openGoalModal(state.goals.find(g => g.id === id));
      case "del-goal": {
        if (!confirm("Delete this savings goal?")) return;
        await DB.del("goals", id);
        state.goals = state.goals.filter(g => g.id !== id);
        toast("Goal deleted");
        return render();
      }
      case "contrib-goal": {
        const g = state.goals.find(x => x.id === id);
        if (!g) return;
        const val = prompt(`Add funds to "${g.name}" (${U.currencySymbol(state.settings.currency)}):`, "500");
        if (val == null) return;
        const add = U.round2(val);
        if (!Number.isFinite(add) || add <= 0) return toast("Enter a valid positive amount", "err");
        g.saved = U.round2((Number(g.saved) || 0) + add);
        await DB.put("goals", g);
        toast(`Added ${U.fmtMoney(add, state.settings.currency)} to ${g.name}`);
        return render();
      }

      // Net Worth
      case "add-worth": return openWorthModal(actBtn.dataset.kind);
      case "edit-worth": {
        const store = actBtn.dataset.kind === "asset" ? "assets" : "liabilities";
        return openWorthModal(actBtn.dataset.kind, state[store].find(x => x.id === id));
      }
      case "del-worth": {
        const store = actBtn.dataset.kind === "asset" ? "assets" : "liabilities";
        if (!confirm(`Delete this ${actBtn.dataset.kind}?`)) return;
        await DB.del(store, id);
        state[store] = state[store].filter(x => x.id !== id);
        toast("Deleted");
        return render();
      }

      // Categories
      case "add-cat": return openCatModal();
      case "edit-cat": return openCatModal(state.categories.find(c => c.id === id));
      case "del-cat": {
        const used = state.transactions.some(t => t.categoryId === id) || state.budgets.some(b => b.categoryId === id);
        if (used && !confirm("This category is used by existing records. Delete anyway? (Records will show 'Uncategorized')")) return;
        if (!used && !confirm("Delete this category?")) return;
        await DB.del("categories", id);
        state.categories = state.categories.filter(c => c.id !== id);
        toast("Category deleted");
        return render();
      }

      // Reports & Backups & Cloud Sync
      case "open-auth": return openAuthModal();
      case "cloud-sync-now": {
        if (!window.LedgerSync) return;
        const res = await window.LedgerSync.syncNow({ reason: "manual" });
        if (res.ok) {
          state = await DB.loadAllState();
          applyTheme(state.settings.theme || "dark");
          toast(`Synced (${res.pushed} sent, ${res.pulled} received)`, "ok");
          return render();
        }
        return toast(res.error || "Sync unavailable", "err");
      }
      case "cloud-push-all": {
        if (!window.LedgerSync) return;
        if (!confirm("Upload all current local records to Supabase? Existing matching records in the cloud will be updated.")) return;
        try {
          const n = await window.LedgerSync.pushAllLocal(state);
          toast(`Uploaded ${n} records to Supabase`, "ok");
          return render();
        } catch (err) {
          return toast(err.message || "Upload failed", "err");
        }
      }
      case "cloud-sign-out": {
        if (!window.LedgerSync) return;
        if (!confirm("Sign out of cloud sync? Your local IndexedDB data will stay safely on this device.")) return;
        await window.LedgerSync.signOut();
        try { localStorage.removeItem("ledgerGuestOffline"); } catch {}
        closeModal();
        toast("Signed out");
        showAuthGate();
        return;
      }
      case "export-report-csv": return exportReportCsv();
      case "backup-json": return exportBackupJson();
      case "backup-file-picker": return saveBackupFilePicker();
      case "req-persist": {
        const granted = await DB.requestPersistentStorage();
        toast(granted ? "Browser granted persistent storage" : "Browser denied or already uses best-effort persistence", granted ? "ok" : "warn");
        return render();
      }
      case "reset-all": {
        if (!confirm("This permanently deletes ALL local Ledger data (transactions, budgets, plans, quantity logs, goals). Continue?")) return;
        if (!confirm("Are you absolutely sure? Consider downloading a JSON backup first.")) return;
        await DB.clearAllData(true);
        state = await DB.loadAllState();
        applyTheme(state.settings.theme);
        toast("All data cleared and reset");
        return render();
      }
    }
  });

  // Modal backdrop close & Escape key
  document.getElementById("modalBackdrop").addEventListener("click", (e) => {
    if (e.target.id === "modalBackdrop") closeModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeModal();
  });

  const globalSearch = document.getElementById("globalSearchInput");
  if (globalSearch) {
    globalSearch.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        ui.txFilter.search = globalSearch.value.trim();
        ui.txFilter.periodMode = "all";
        navigate("transactions");
      }
    });
  }

  window.addEventListener("online", updateOnlineBadge);
  window.addEventListener("offline", updateOnlineBadge);
  window.addEventListener("hashchange", () => {
    const h = location.hash.replace(/^#/, "");
    if (h && PAGES.some(p => p.id === h) && h !== ui.page) { ui.page = h; render(); }
  });
  if (window.matchMedia) {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      if (state?.settings?.theme === "system") applyTheme("system");
    });
  }

  function updateProfilePill(st) {
    const pill = document.getElementById("profilePill");
    const avatar = document.getElementById("profileAvatar");
    const nameEl = document.getElementById("profileName");
    const subEl = document.getElementById("profileSub");
    if (!pill || !avatar || !nameEl || !subEl) return;
    if (st && st.signedIn) {
      const handle = (st.userEmail || "user").split("@")[0];
      avatar.textContent = handle.charAt(0).toUpperCase() || "U";
      nameEl.textContent = handle.length > 14 ? handle.slice(0, 14) + "…" : handle;
      const tag = st.syncing ? "Syncing" : (!st.online ? "Offline" : (st.lastError ? "Error" : "Synced"));
      subEl.innerHTML = `${U.esc(st.pendingCount > 0 ? st.pendingCount + " queued" : "Supabase")} <em class="pro-tag">${U.esc(tag)}</em>`;
      pill.setAttribute("data-tooltip", `${st.userEmail} · ${tag}${st.pendingCount > 0 ? ` (${st.pendingCount} queued)` : ""}`);
    } else {
      const online = navigator.onLine !== false;
      avatar.textContent = "L";
      nameEl.textContent = "Ledger";
      subEl.innerHTML = `@local <em class="pro-tag">${online ? "Local" : "Offline"}</em>`;
      pill.setAttribute("data-tooltip", online ? "Local mode · Sign in to sync" : "Offline mode · Local IndexedDB");
    }
  }

  function openAuthModal() {
    const sync = window.LedgerSync;
    const st = sync ? sync.getStatus() : null;
    if (st && st.signedIn) {
      const lastText = st.lastSyncAt ? new Date(st.lastSyncAt).toLocaleString() : "Never";
      openModal("Cloud Account (Supabase)", `
        <div class="callout info mb-12">
          Signed in as <b>${U.esc(st.userEmail)}</b><br>
          Last synced: ${U.esc(lastText)}${st.pendingCount > 0 ? ` · ${st.pendingCount} pending change(s)` : ""}
          ${st.lastError ? `<br><span style="color:var(--red)">Last error: ${U.esc(st.lastError)}</span>` : ""}
        </div>
        <div class="flex flex-wrap" style="justify-content:space-between;gap:8px;margin-top:16px">
          <div class="flex" style="gap:8px">
            <button type="button" class="btn btn-sm" data-act="cloud-sync-now"${st.syncing ? " disabled" : ""}>${st.syncing ? "Syncing…" : "Sync now"}</button>
            <button type="button" class="btn btn-ghost btn-sm" data-act="cloud-push-all"${st.syncing ? " disabled" : ""}>Push local</button>
          </div>
          <button type="button" class="btn btn-danger btn-sm" data-act="cloud-sign-out">Sign out</button>
        </div>
      `);
      return;
    }

    let mode = "signin";
    const renderAuthForm = () => {
      const isUp = mode === "signup";
      openModal(isUp ? "Create Supabase Account" : "Sign In to Cloud Sync", `
        <form id="authForm">
          <div class="callout info mb-12">
            ${isUp
              ? "Create an account to back up and sync all 11 Ledger stores across devices. Your data stays private with Postgres Row Level Security."
              : "Sign in to sync your local IndexedDB data with your private Supabase cloud storage."}
          </div>
          <div class="form-grid">
            <div class="field full">
              <label for="authEmail">Email</label>
              <input id="authEmail" name="email" type="email" required autocomplete="email" placeholder="you@example.com">
            </div>
            <div class="field full">
              <label for="authPass">Password</label>
              <input id="authPass" name="password" type="password" required minlength="6" autocomplete="${isUp ? "new-password" : "current-password"}" placeholder="At least 6 characters">
            </div>
          </div>
          <div class="form-error" style="display:none;color:var(--red);font-size:12.5px;margin-top:8px"></div>
          <div class="flex flex-wrap" style="justify-content:space-between;align-items:center;margin-top:16px;gap:8px">
            <button type="button" class="btn btn-ghost btn-sm" id="authSwitchBtn">${isUp ? "Already have an account? Sign in" : "Need an account? Sign up"}</button>
            <button type="submit" class="btn" id="authSubmitBtn">${isUp ? "Create account" : "Sign in"}</button>
          </div>
        </form>
      `);
      document.getElementById("authSwitchBtn").onclick = () => {
        mode = isUp ? "signin" : "signup";
        renderAuthForm();
      };
      document.getElementById("authForm").onsubmit = async (e) => {
        e.preventDefault();
        const errBox = e.target.querySelector(".form-error");
        const submitBtn = document.getElementById("authSubmitBtn");
        errBox.style.display = "none";
        const fd = new FormData(e.target);
        const email = String(fd.get("email") || "").trim();
        const password = String(fd.get("password") || "");
        submitBtn.disabled = true;
        submitBtn.textContent = isUp ? "Creating…" : "Signing in…";
        try {
          if (isUp) {
            const res = await window.LedgerSync.signUp(email, password);
            if (res.needsConfirm) {
              closeModal();
              toast("Account created! Check your email to confirm, then sign in.", "ok");
              return;
            }
            try { localStorage.removeItem("ledgerGuestOffline"); } catch {}
            state = await DB.loadAllState();
            applyTheme(state.settings.theme || "dark");
            closeModal();
            toast("Account created & local data synced!", "ok");
            render();
          } else {
            await window.LedgerSync.signIn(email, password);
            try { localStorage.removeItem("ledgerGuestOffline"); } catch {}
            state = await DB.loadAllState();
            applyTheme(state.settings.theme || "dark");
            closeModal();
            toast("Signed in & synced with Supabase!", "ok");
            render();
          }
        } catch (err) {
          errBox.textContent = err?.message || "Authentication failed.";
          errBox.style.display = "block";
        } finally {
          submitBtn.disabled = false;
          submitBtn.textContent = isUp ? "Create account" : "Sign in";
        }
      };
    };
    renderAuthForm();
  }

  // ---------- Full-Screen Auth Gate ----------
  let authGateMode = "signin";
  let authGateWired = false;

  function showAuthGate() {
    const gate = document.getElementById("authGate");
    if (!gate) return;
    wireAuthGate();
    document.documentElement.classList.add("auth-locked");
    gate.hidden = false;
    const emailInput = document.getElementById("gateEmail");
    if (emailInput) setTimeout(() => { try { emailInput.focus(); } catch {} }, 40);
  }

  function hideAuthGate() {
    const gate = document.getElementById("authGate");
    document.documentElement.classList.remove("auth-locked");
    if (gate) gate.hidden = true;
  }

  function setAuthGateMode(nextMode) {
    authGateMode = nextMode === "signup" ? "signup" : "signin";
    const isUp = authGateMode === "signup";
    const tabIn = document.getElementById("gateTabSignIn");
    const tabUp = document.getElementById("gateTabSignUp");
    const pass = document.getElementById("gatePass");
    const submit = document.getElementById("gateSubmit");
    const errEl = document.getElementById("gateError");
    const okEl = document.getElementById("gateSuccess");
    if (tabIn) { tabIn.classList.toggle("active", !isUp); tabIn.setAttribute("aria-selected", String(!isUp)); }
    if (tabUp) { tabUp.classList.toggle("active", isUp); tabUp.setAttribute("aria-selected", String(isUp)); }
    if (pass) pass.setAttribute("autocomplete", isUp ? "new-password" : "current-password");
    if (submit) submit.textContent = isUp ? "Create account" : "Sign in to Ledger";
    if (errEl) errEl.hidden = true;
    if (okEl) okEl.hidden = true;
  }

  function wireAuthGate() {
    if (authGateWired) return;
    authGateWired = true;
    const tabIn = document.getElementById("gateTabSignIn");
    const tabUp = document.getElementById("gateTabSignUp");
    const form = document.getElementById("gateAuthForm");
    const skip = document.getElementById("gateSkipOffline");
    if (tabIn) tabIn.onclick = () => setAuthGateMode("signin");
    if (tabUp) tabUp.onclick = () => setAuthGateMode("signup");
    if (skip) skip.onclick = async () => {
      try { localStorage.setItem("ledgerGuestOffline", "1"); } catch {}
      hideAuthGate();
      await render();
    };
    if (form) form.onsubmit = async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("gateError");
      const okEl = document.getElementById("gateSuccess");
      const submit = document.getElementById("gateSubmit");
      errEl.hidden = true;
      okEl.hidden = true;
      const fd = new FormData(form);
      const email = String(fd.get("email") || "").trim();
      const password = String(fd.get("password") || "");
      const isUp = authGateMode === "signup";
      submit.disabled = true;
      submit.textContent = isUp ? "Creating account…" : "Signing in…";
      try {
        if (!window.LedgerSync) throw new Error("Cloud sync is unavailable. You can continue offline below.");
        if (isUp) {
          const res = await window.LedgerSync.signUp(email, password);
          if (res.needsConfirm) {
            setAuthGateMode("signin");
            okEl.textContent = "Account created! Check your email to confirm your address, then sign in.";
            okEl.hidden = false;
            return;
          }
          try { localStorage.removeItem("ledgerGuestOffline"); } catch {}
          state = await DB.loadAllState();
          applyTheme(state.settings.theme || "dark");
          hideAuthGate();
          await render();
          toast("Account created & synced with Supabase!", "ok");
        } else {
          await window.LedgerSync.signIn(email, password);
          try { localStorage.removeItem("ledgerGuestOffline"); } catch {}
          state = await DB.loadAllState();
          applyTheme(state.settings.theme || "dark");
          hideAuthGate();
          await render();
          toast("Signed in & synced with Supabase!", "ok");
        }
      } catch (err) {
        errEl.textContent = err?.message || "Authentication failed.";
        errEl.hidden = false;
      } finally {
        submit.disabled = false;
        submit.textContent = authGateMode === "signup" ? "Create account" : "Sign in to Ledger";
      }
    };
  }

  // ---------- Bootstrap ----------
  async function init() {
    try {
      state = await DB.loadAllState();
    } catch (err) {
      document.getElementById("view").innerHTML = `<div class="card"><div class="callout warn"><b>IndexedDB unavailable:</b> ${U.esc(err.message)}</div></div>`;
      return;
    }

    applyTheme(state.settings.theme || "dark");
    const hash = location.hash.replace(/^#/, "");
    if (hash && PAGES.some(p => p.id === hash)) ui.page = hash;

    setupTooltips();
    updateOnlineBadge();

    let syncStatus = null;
    if (window.LedgerSync) {
      syncStatus = await window.LedgerSync.init({
        getState: () => state,
        onStatus: async (st, info) => {
          updateProfilePill(st);
          if (info && info.reason === "SIGNED_IN") {
            hideAuthGate();
          }
          if (info && info.dataChanged) {
            state = await DB.loadAllState();
            applyTheme(state.settings.theme || "dark");
            render();
          } else if (ui.page === "settings" && !document.documentElement.classList.contains("auth-locked")) {
            render();
          }
        }
      });
    }

    const guestOffline = (() => {
      try { return localStorage.getItem("ledgerGuestOffline") === "1"; } catch { return false; }
    })();

    if (syncStatus && !syncStatus.signedIn && !guestOffline) {
      showAuthGate();
    } else {
      hideAuthGate();
      await render();
    }

    // Register Service Worker for offline PWA support (only on web http/https, not inside Capacitor APK)
    const isNativeCap = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform());
    if (!isNativeCap && "serviceWorker" in navigator && /^https?:/.test(location.protocol)) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }

    if (state.settings.migratedFromLocalStorage && !state.settings.migrationNoticeShown) {
      toast("Existing Ledger data migrated to IndexedDB!", "ok");
      state.settings.migrationNoticeShown = true;
      await DB.saveSetting("migrationNoticeShown", true);
    }
  }

  init();
})();
