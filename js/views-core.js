/* Views: Dashboard, Transactions, Calendar (Grid + Daily List), Accounts & Net Worth */
(function (root) {
  "use strict";

  const { esc, fmtMoney, fmtCompact, fmtDate, fmtMonth, localDateStr, localMonthStr, shiftMonth, monthBounds, daysInMonth, icon, round2, fmtQty } = root.LedgerUtils;
  const C = root.LedgerCalcs;
  const CH = root.LedgerCharts;

  function statCard(label, value, sub, icoName, tone = "") {
    return `
      <div class="stat">
        <div class="stat-top"><span>${esc(label)}</span><span class="stat-ico ${tone}">${icon(icoName, 16)}</span></div>
        <div class="stat-val">${esc(value)}</div>
        <div class="stat-sub">${sub}</div>
      </div>`;
  }

  function txRowHtml(t, state, currency, compact = false) {
    const isTr = t.type === "Transfer";
    const cat = state.categories.find(c => c.id === t.categoryId);
    const accLabel = isTr
      ? `${esc(C.accName(state, t.fromAccountId))} → ${esc(C.accName(state, t.toAccountId))}`
      : esc(C.accName(state, t.accountId));
    const badgeCls = t.type.toLowerCase();
    const amtColor = t.type === "Income" ? "pos" : (t.type === "Expense" ? "neg" : "warn");
    const sign = t.type === "Income" ? "+" : (t.type === "Expense" ? "−" : "↔");
    const title = t.description || (isTr ? "Account transfer" : (cat ? cat.name : t.type));
    const tagsHtml = Array.isArray(t.tags) && t.tags.length
      ? t.tags.slice(0, 3).map(tg => `<span class="tag">#${esc(tg)}</span>`).join("")
      : "";
    const metaParts = [];
    if (t.merchant) metaParts.push(esc(t.merchant));
    if (t.notes && !compact) metaParts.push(esc(t.notes.slice(0, 60)));

    return `
      <tr>
        <td style="white-space:nowrap">${esc(fmtDate(t.date, { day: "numeric", month: "short" }))}</td>
        <td>
          <div class="tx-desc">${esc(title)}</div>
          ${(metaParts.length || tagsHtml) ? `<div class="tx-meta">${metaParts.join(" · ")} ${tagsHtml}</div>` : ""}
        </td>
        <td>${isTr ? '<span class="badge transfer">Transfer</span>' : `<span class="flex" style="gap:6px"><i class="dot" style="background:${esc(cat?.color || "#64748b")}"></i><span>${esc(cat?.name || "Uncategorized")}</span></span>`}</td>
        <td>${accLabel}</td>
        ${compact ? "" : `<td><span class="badge ${badgeCls}">${esc(t.type)}</span></td>`}
        <td class="right mono fw-700 ${amtColor}" style="white-space:nowrap">${sign} ${esc(fmtMoney(t.amount, currency))}</td>
        <td>
          <div class="row-actions">
            <button class="btn btn-icon btn-sm" title="Edit" data-act="edit-tx" data-id="${esc(t.id)}">${icon("edit", 13)}</button>
            <button class="btn btn-icon btn-sm" title="Delete" data-act="del-tx" data-id="${esc(t.id)}">${icon("trash", 13)}</button>
          </div>
        </td>
      </tr>`;
  }

  function renderTxTable(list, state, currency, compact = false) {
    if (!list.length) {
      return `<div class="empty">${icon("tx", 32)}<p>No transactions match this view.</p><button class="btn btn-secondary btn-sm" data-act="add-tx">${icon("plus", 14)} Add transaction</button></div>`;
    }
    return `
      <div class="table-wrap">
        <table>
          <thead><tr>
            <th>Date</th><th>Description</th><th>Category</th><th>Account</th>
            ${compact ? "" : "<th>Type</th>"}
            <th class="right">Amount</th><th style="width:78px"></th>
          </tr></thead>
          <tbody>${list.map(t => txRowHtml(t, state, currency, compact)).join("")}</tbody>
        </table>
      </div>`;
  }

  // ---------- DASHBOARD (Obsidian-Emerald Bento Layout) ----------
  function renderDashboard(state, ui) {
    const cur = state.settings.currency || "INR";
    const m = ui.dashMonth || localMonthStr();
    const { start, end } = monthBounds(m);
    const prevM = shiftMonth(m, -1);
    const prevBounds = monthBounds(prevM);

    const monthTxs = C.txInRange(state.transactions, start, end);
    const curSum = C.summarizeTx(monthTxs);
    const prevSum = C.summarizeTx(C.txInRange(state.transactions, prevBounds.start, prevBounds.end));
    const totalBal = C.totalBalance(state);
    const bud = C.evaluateBudgets(state, `${m}-${String(Math.min(new Date().getDate(), daysInMonth(m))).padStart(2, "0")}`);
    const planSum = C.plannerSummary(state, m);

    const pctChange = (now, prev) => {
      if (prev <= 0) return now > 0 ? { txt: "New", down: false } : { txt: "0%", down: false };
      const p = ((now - prev) / prev) * 100;
      return { txt: `${p >= 0 ? "↑ +" : "↓ "}${p.toFixed(1)}%`, down: p < 0 };
    };
    const incDelta = pctChange(curSum.income, prevSum.income);

    // 1. White Hero Balance Card
    const heroCard = `
      <section class="hero-balance-card">
        <div class="hero-bal-top">
          <div>
            <div class="hero-bal-label">Total Balance</div>
            <div class="hero-bal-amount">${esc(fmtMoney(totalBal, cur))}<span class="hero-bal-cur">${esc(cur)}</span></div>
            <div class="hero-bal-sub">${state.accounts.length} account${state.accounts.length === 1 ? "" : "s"}${bud.overallBudget > 0 ? ` · ${esc(fmtMoney(bud.overallRemaining, cur))} budget left` : ""}</div>
          </div>
          <button class="hero-plus-btn" data-act="add-tx" title="Quick add transaction" aria-label="Add transaction">${icon("plus", 18)}</button>
        </div>
        <div class="hero-actions">
          <button class="pill-btn-outline" data-act="add-tx" data-type="Income">Deposit</button>
          <button class="pill-btn-emerald" data-act="add-tx" data-type="Expense">Add Expense</button>
        </div>
      </section>`;

    // 2. Smooth Income Spline Area Card
    const monthsCount = Number(ui.dashMonths) || 6;
    const series = C.monthlySeries(state, m, monthsCount);
    const incomeCurveCard = `
      <section class="card" style="display:flex;flex-direction:column;justify-content:space-between;min-height:224px;">
        <div class="card-head" style="margin-bottom:4px;">
          <div>
            <h2 style="margin-bottom:6px;">Income</h2>
            <span class="delta-pill ${incDelta.down ? "down" : ""}">${esc(incDelta.txt)}</span>
          </div>
          <select id="dashMonthsSel" class="bento-pill-select">
            <option value="6" ${monthsCount === 6 ? "selected" : ""}>6 Months</option>
            <option value="12" ${monthsCount === 12 ? "selected" : ""}>12 Months</option>
          </select>
        </div>
        ${CH.splineAreaChart(series, "income", "expense", cur, { height: 152 })}
      </section>`;

    // 3. Layered Accounts / Cards Deck
    const balMap = C.computeAccountBalances(state);
    const accBalances = state.accounts.map(a => ({ ...a, bal: balMap.get(a.id) ?? 0 }));
    const backAcc = accBalances[1] || accBalances[0];
    const frontAcc = accBalances[0];
    const cardsCard = `
      <section class="card cards-bento">
        <div class="card-head" style="margin-bottom:2px;">
          <div>
            <h2 style="margin-bottom:6px;">Your Accounts</h2>
            <span class="badge green">${state.accounts.length} Active</span>
          </div>
          <button class="add-circle-dashed" data-act="add-account" title="Add account" aria-label="Add account">${icon("plus", 16)}</button>
        </div>
        <div class="cards-stack">
          ${backAcc ? `
            <div class="bank-card dark-card" data-goto="accounts" title="Manage accounts">
              <div class="bank-card-top"><span>${esc(backAcc.type || "Account")}</span><span>)))</span></div>
              <div class="bank-card-amt">${esc(fmtCompact(backAcc.bal, cur))}</div>
              <div class="bank-card-foot"><span>${esc(backAcc.name)}</span><span>••••</span></div>
            </div>` : ""}
          ${frontAcc ? `
            <div class="bank-card glass-card" data-goto="accounts" title="Manage accounts">
              <div class="bank-card-top"><span class="card-chip"></span><span>)))</span></div>
              <div class="bank-card-amt">${esc(fmtMoney(frontAcc.bal, cur))}</div>
              <div class="bank-card-foot"><span>${esc(frontAcc.name)}</span><span>${esc(frontAcc.type || "Wallet")}</span></div>
            </div>` : `<div class="empty" style="padding:18px 8px;"><p>Add your first account</p></div>`}
        </div>
      </section>`;

    // 4. Middle Row: Income Ring, Expense Ring, Savings Capsule Bars
    const totalFlow = Math.max(1, curSum.income + curSum.expense);
    const incPct = curSum.income > 0 ? Math.min(100, (curSum.income / totalFlow) * 100) : 0;
    const expPct = bud.overallBudget > 0
      ? Math.min(100, bud.overallPct)
      : (curSum.expense > 0 ? Math.min(100, (curSum.expense / totalFlow) * 100) : 0);

    const incomeRingCard = `
      <section class="ring-kpi">
        <div class="ring-kpi-left">
          <span class="ring-kpi-ico">${icon("up", 17)}</span>
          <span class="ring-kpi-label">Income</span>
          <div class="ring-kpi-val">${esc(fmtMoney(curSum.income, cur))}</div>
        </div>
        ${CH.progressRing(incPct, "#18d166", 78, 10)}
      </section>`;

    const expenseRingCard = `
      <section class="ring-kpi">
        <div class="ring-kpi-left">
          <span class="ring-kpi-ico coral">${icon("down", 17)}</span>
          <span class="ring-kpi-label">Expense</span>
          <div class="ring-kpi-val">${esc(fmtMoney(curSum.expense, cur))}</div>
        </div>
        ${CH.progressRing(expPct, "#ff7f73", 78, 10)}
      </section>`;

    const savingsCard = `
      <section class="card savings-bento">
        <div class="flex-between" style="align-items:flex-start;">
          <div>
            <span class="ring-kpi-label">Savings</span>
            <div class="ring-kpi-val">${esc(fmtMoney(curSum.savings, cur))}</div>
          </div>
          <span class="badge ${curSum.savings >= 0 ? "green" : "red"}">${curSum.savingsRate.toFixed(0)}%</span>
        </div>
        ${CH.capsuleRangeChart(series, cur)}
      </section>`;

    // 5. Bottom Left: Recent Transactions / Monthly Bills Styled Table
    const recent = state.transactions
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0))
      .slice(0, 6);

    const tableRows = recent.length
      ? recent.map(t => {
          const isTr = t.type === "Transfer";
          const cat = state.categories.find(c => c.id === t.categoryId);
          const title = t.description || (isTr ? "Account transfer" : (cat ? cat.name : t.type));
          const initial = (title.trim()[0] || "L").toUpperCase();
          const statusCls = t.type === "Income" ? "paid" : (t.type === "Transfer" ? "pending" : "overdue");
          const statusLbl = t.type === "Income" ? "Income" : (t.type === "Transfer" ? "Transfer" : "Paid");
          const bgCol = isTr ? "#d97706" : (cat?.color || "#18d166");
          return `
            <tr>
              <td>
                <div class="flex" style="gap:11px;">
                  <span class="tx-icon-badge" style="background:${esc(bgCol)}">${esc(initial)}</span>
                  <div>
                    <div class="tx-desc">${esc(title)}</div>
                    <div class="tx-meta">${esc(cat?.name || t.type)}${t.merchant ? " · " + esc(t.merchant) : ""}</div>
                  </div>
                </div>
              </td>
              <td class="mono fw-700">${esc(fmtMoney(t.amount, cur))}</td>
              <td class="muted">${esc(fmtDate(t.date, { day: "numeric", month: "short", year: "numeric" }))}</td>
              <td><span class="pill-status ${statusCls}">${statusLbl}</span></td>
              <td class="right">
                <button class="btn btn-icon btn-sm" title="Edit" data-act="edit-tx" data-id="${esc(t.id)}">${icon("edit", 13)}</button>
              </td>
            </tr>`;
        }).join("")
      : `<tr><td colspan="5"><div class="empty">${icon("tx", 28)}<p>No transactions yet. Add your first expense or income!</p><button class="btn btn-sm" data-act="add-tx">${icon("plus", 14)} Add transaction</button></div></td></tr>`;

    const billsCard = `
      <section class="card">
        <div class="card-head">
          <h2>Recent Activity</h2>
          <div class="flex">
            <button class="btn btn-icon btn-sm" data-goto="transactions" title="Filter & view all">${icon("tx", 14)}</button>
            <button class="btn btn-text btn-sm" data-goto="transactions">View all →</button>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Amount</th><th>Date</th><th>Status</th><th></th></tr></thead>
            <tbody>${tableRows}</tbody>
          </table>
        </div>
      </section>`;

    // 6. Bottom Right: Tall Pill Expenses Bar Card (last 7 days or month slice)
    const dailyAll = C.dailySeriesForRange(state.transactions, start, end).map(d => ({
      ...d,
      label: String(Number(d.date.slice(8, 10))),
      fullLabel: fmtDate(d.date)
    }));
    const last5 = dailyAll.slice(-5);
    const expensesBarCard = `
      <section class="card" style="display:flex;flex-direction:column;justify-content:space-between;">
        <div class="card-head">
          <h2>Expenses</h2>
          <span class="badge green">${esc(fmtMonth(m, { month: "short" }))}</span>
        </div>
        ${CH.pillBarChart(last5, "expense", cur, { height: 196 })}
        <div class="flex-between text-xs muted" style="margin-top:8px;">
          <span>Click any bar to inspect day</span>
          <button class="btn-text btn-sm" style="padding:2px 6px;" data-goto="calendar">Calendar →</button>
        </div>
      </section>`;

    // Existing planning widgets cleanly preserved below the hero bento fold
    const budgetHtml = bud.items.length
      ? bud.items.slice(0, 5).map(it => `
          <div class="budget-item">
            <div class="budget-head">
              <div><b>${esc(it.categoryName)}</b> <span class="badge neutral" style="margin-left:4px">${esc(it.budget.period)}</span></div>
              <div class="mono text-sm"><b>${esc(fmtMoney(it.spent, cur))}</b> <span class="muted">/ ${esc(fmtMoney(it.effectiveBudget, cur))}</span></div>
            </div>
            <div class="progress"><i class="${it.status === "over" ? "red" : (it.status === "warn" ? "amber" : "")}" style="width:${Math.min(100, it.pct)}%"></i></div>
          </div>`).join("")
      : `<div class="empty"><p>No budgets set yet.</p><button class="btn btn-secondary btn-sm" data-goto="budgets">Create budgets</button></div>`;

    const today = localDateStr();
    const upcoming = planSum.rows
      .filter(r => r.active && r.nextDue && r.nextDue >= today)
      .sort((a, b) => a.nextDue.localeCompare(b.nextDue))
      .slice(0, 4);
    const upcomingHtml = upcoming.length
      ? upcoming.map(r => `
          <div class="list-row">
            <div>
              <div class="fw-600">${esc(r.plan.name)}</div>
              <div class="text-xs muted">Due ${esc(fmtDate(r.nextDue, { day: "numeric", month: "short" }))} · ${esc(r.plan.frequency)}</div>
            </div>
            <div class="flex" style="gap:8px">
              <b class="mono">${esc(fmtMoney(r.plan.amount, cur))}</b>
              <button class="btn btn-secondary btn-sm" data-act="log-plan" data-id="${esc(r.plan.id)}">Log</button>
            </div>
          </div>`).join("")
      : `<div class="empty"><p>No upcoming planned expenses.</p><button class="btn btn-secondary btn-sm" data-goto="planner">Open Planner</button></div>`;

    const qtyCards = state.qtyPlans.slice(0, 3).map(qp => {
      const ev = C.evaluateQtyPlan(qp, state.qtyLogs, localDateStr(), state.settings.weekStart ?? 1);
      return `
        <div class="budget-item">
          <div class="budget-head">
            <div><b>${esc(qp.name)}</b> <span class="badge neutral" style="margin-left:4px">${esc(qp.frequency)}</span></div>
            <div class="mono text-xs"><b>${esc(fmtQty(ev.trackedQty, qp.unit, qp.customUnit))}</b> / ${esc(fmtQty(ev.effectiveQty, qp.unit, qp.customUnit))}</div>
          </div>
          <div class="progress"><i class="${ev.isOverQty || ev.isOverBudget ? "red" : "green"}" style="width:${Math.min(100, ev.qtyProgressPct)}%"></i></div>
        </div>`;
    }).join("");

    return `
      <div class="dash-toolbar">
        <div class="dash-month-pill">
          <button data-act="dash-month-shift" data-delta="-1" title="Previous month">${icon("chevLeft", 15)}</button>
          <span>${esc(fmtMonth(m))}</span>
          <button data-act="dash-month-shift" data-delta="1" title="Next month">${icon("chevRight", 15)}</button>
        </div>
        <div class="flex">
          ${m !== localMonthStr() ? `<button class="btn btn-ghost btn-sm" data-act="dash-month-today">Today</button>` : ""}
          <button class="btn btn-ghost btn-sm" data-act="quick-transfer">Transfer</button>
        </div>
      </div>

      <div class="bento-top">
        ${heroCard}
        ${incomeCurveCard}
        ${cardsCard}
      </div>

      <div class="bento-mid">
        ${incomeRingCard}
        ${expenseRingCard}
        ${savingsCard}
      </div>

      <div class="bento-bottom">
        ${billsCard}
        ${expensesBarCard}
      </div>

      <div class="grid three-col">
        <div class="card">
          <div class="card-head">
            <h2>Budget Progress</h2>
            <button class="btn btn-text btn-sm" data-goto="budgets">Manage →</button>
          </div>
          ${budgetHtml}
        </div>
        <div class="card">
          <div class="card-head">
            <h2>Upcoming Bills</h2>
            <button class="btn btn-text btn-sm" data-goto="planner">Planner →</button>
          </div>
          ${upcomingHtml}
        </div>
        <div class="card">
          <div class="card-head">
            <h2>Quantity Tracker</h2>
            <button class="btn btn-text btn-sm" data-goto="qty">Open →</button>
          </div>
          ${qtyCards || `<div class="empty"><p>Track groceries like Chicken or Eggs.</p><button class="btn btn-secondary btn-sm" data-goto="qty">Quantity Planner</button></div>`}
        </div>
      </div>`;
  }

  // ---------- TRANSACTIONS ----------
  function renderTransactions(state, ui) {
    const cur = state.settings.currency || "INR";
    const f = ui.txFilter;
    const q = (f.search || "").trim().toLowerCase();

    let list = state.transactions.filter(t => {
      if (f.type && t.type !== f.type) return false;
      if (f.categoryId && t.categoryId !== f.categoryId) return false;
      if (f.accountId && t.accountId !== f.accountId && t.fromAccountId !== f.accountId && t.toAccountId !== f.accountId) return false;
      if (f.periodMode === "month" && f.month && !t.date.startsWith(f.month)) return false;
      if (f.periodMode === "year" && f.year && !t.date.startsWith(f.year)) return false;
      if (f.periodMode === "range") {
        if (f.from && t.date < f.from) return false;
        if (f.to && t.date > f.to) return false;
      }
      if (q) {
        const hay = [
          t.description, t.merchant, t.notes, (t.tags || []).join(" "),
          C.catName(state, t.categoryId), C.accName(state, t.accountId),
          t.fromAccountId ? C.accName(state, t.fromAccountId) : "",
          t.toAccountId ? C.accName(state, t.toAccountId) : ""
        ].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (f.sort === "oldest") return a.date.localeCompare(b.date);
      if (f.sort === "high") return b.amount - a.amount;
      if (f.sort === "low") return a.amount - b.amount;
      return b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0);
    });

    const sum = C.summarizeTx(list);
    const years = [...new Set([String(new Date().getFullYear()), ...state.transactions.map(t => t.date.slice(0, 4))])].sort().reverse();

    return `
      <div class="card">
        <div class="card-head">
          <h2>All transactions</h2>
          <div class="flex flex-wrap">
            <button class="btn btn-ghost btn-sm" data-act="export-csv">${icon("download", 14)} Export CSV</button>
            <button class="btn btn-sm" data-act="add-tx">${icon("plus", 14)} Add transaction</button>
          </div>
        </div>

        <div class="toolbar">
          <div class="search-box">${icon("search", 15)}<input id="txSearch" placeholder="Search description, merchant, tags, notes…" value="${esc(f.search || "")}"></div>
          <select id="txTypeF">
            <option value="">All types</option>
            <option ${f.type === "Expense" ? "selected" : ""}>Expense</option>
            <option ${f.type === "Income" ? "selected" : ""}>Income</option>
            <option ${f.type === "Transfer" ? "selected" : ""}>Transfer</option>
          </select>
          <select id="txCatF">
            <option value="">All categories</option>
            ${state.categories.map(c => `<option value="${esc(c.id)}" ${f.categoryId === c.id ? "selected" : ""}>${esc(c.name)} (${c.type})</option>`).join("")}
          </select>
          <select id="txAccF">
            <option value="">All accounts</option>
            ${state.accounts.map(a => `<option value="${esc(a.id)}" ${f.accountId === a.id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}
          </select>
          <select id="txPeriodMode">
            <option value="month" ${f.periodMode === "month" ? "selected" : ""}>By Month</option>
            <option value="year" ${f.periodMode === "year" ? "selected" : ""}>By Year</option>
            <option value="range" ${f.periodMode === "range" ? "selected" : ""}>Date Range</option>
            <option value="all" ${f.periodMode === "all" ? "selected" : ""}>All Time</option>
          </select>
          ${f.periodMode === "month" ? `<input type="month" id="txMonthF" value="${esc(f.month)}">` : ""}
          ${f.periodMode === "year" ? `<select id="txYearF">${years.map(y => `<option ${f.year === y ? "selected" : ""}>${y}</option>`).join("")}</select>` : ""}
          ${f.periodMode === "range" ? `<input type="date" id="txFromF" value="${esc(f.from || "")}"><input type="date" id="txToF" value="${esc(f.to || "")}">` : ""}
          <select id="txSortF">
            <option value="newest" ${f.sort === "newest" ? "selected" : ""}>Newest first</option>
            <option value="oldest" ${f.sort === "oldest" ? "selected" : ""}>Oldest first</option>
            <option value="high" ${f.sort === "high" ? "selected" : ""}>Highest amount</option>
            <option value="low" ${f.sort === "low" ? "selected" : ""}>Lowest amount</option>
          </select>
          ${(q || f.type || f.categoryId || f.accountId) ? `<button class="btn btn-text btn-sm" data-act="clear-tx-filters">Reset filters</button>` : ""}
        </div>

        <div class="summary-strip">
          <div class="kv"><span>Showing</span><b>${sum.count}</b></div>
          <div class="kv"><span>Income</span><b class="pos">${esc(fmtMoney(sum.income, cur))}</b></div>
          <div class="kv"><span>Expenses</span><b class="neg">${esc(fmtMoney(sum.expense, cur))}</b></div>
          <div class="kv"><span>Net</span><b class="${sum.savings >= 0 ? "pos" : "neg"}">${esc(fmtMoney(sum.savings, cur))}</b></div>
          <div class="kv"><span>Transfers (excluded)</span><b class="warn">${esc(fmtMoney(sum.transfer, cur))}</b></div>
        </div>

        ${renderTxTable(list, state, cur, false)}
      </div>`;
  }

  // ---------- ADVANCED CALENDAR ----------
  function renderCalendar(state, ui) {
    const cur = state.settings.currency || "INR";
    const m = ui.calMonth || localMonthStr();
    const view = ui.calView || "grid"; // "grid" | "list"
    const selectedDate = ui.calSelected || localDateStr();
    const weekStart = state.settings.weekStart ?? 1;
    const cal = C.calendarMonthData(state, m);
    const today = localDateStr();

    const [yr, mo] = m.split("-").map(Number);
    const years = [];
    for (let y = yr - 3; y <= yr + 2; y++) years.push(y);
    const monthNames = ["January","February","March","April","May","June","July","August","September","October","November","December"];

    const monthTxs = C.txInRange(state.transactions, cal.start, cal.end);
    const mSum = C.summarizeTx(monthTxs);

    const header = `
      <div class="card mb-16">
        <div class="flex-between flex-wrap" style="gap:12px">
          <div class="flex flex-wrap">
            <button class="btn btn-icon" data-act="cal-shift" data-delta="-1" title="Previous month">${icon("chevLeft", 16)}</button>
            <select id="calMonthSel" style="width:auto">${monthNames.map((n, i) => `<option value="${i + 1}" ${mo === i + 1 ? "selected" : ""}>${n}</option>`).join("")}</select>
            <select id="calYearSel" style="width:auto">${years.map(y => `<option value="${y}" ${yr === y ? "selected" : ""}>${y}</option>`).join("")}</select>
            <button class="btn btn-icon" data-act="cal-shift" data-delta="1" title="Next month">${icon("chevRight", 16)}</button>
            <button class="btn btn-ghost btn-sm" data-act="cal-today">Today</button>
          </div>
          <div class="flex flex-wrap">
            <div class="segmented">
              <button class="${view === "grid" ? "active" : ""}" data-act="cal-view" data-view="grid">${icon("calendar", 14)} Calendar View</button>
              <button class="${view === "list" ? "active" : ""}" data-act="cal-view" data-view="list">${icon("list", 14)} Daily Expense List</button>
            </div>
            <button class="btn btn-sm" data-act="add-tx" data-date="${esc(selectedDate)}">${icon("plus", 14)} Add</button>
          </div>
        </div>
        <div class="summary-strip" style="margin:14px 0 0">
          <div class="kv"><span>Monthly expenses</span><b class="neg">${esc(fmtMoney(mSum.expense, cur))}</b></div>
          <div class="kv"><span>Monthly income</span><b class="pos">${esc(fmtMoney(mSum.income, cur))}</b></div>
          <div class="kv"><span>Avg spending day</span><b>${esc(fmtMoney(cal.avgExp, cur))}</b></div>
          <div class="kv"><span>Highest day</span><b>${esc(fmtMoney(cal.maxExp, cur))}</b></div>
          <div class="kv"><span>Active days</span><b>${cal.byDay.size}</b></div>
        </div>
      </div>`;

    if (view === "list") {
      // Chronological expandable daily expense list
      const onlyActive = ui.calOnlyActive !== false;
      const dim = daysInMonth(m);
      const dayEntries = [];
      for (let d = dim; d >= 1; d--) {
        const ds = `${m}-${String(d).padStart(2, "0")}`;
        const info = cal.byDay.get(ds) || { date: ds, income: 0, expense: 0, transfer: 0, txs: [] };
        if (onlyActive && info.txs.length === 0) continue;
        dayEntries.push(info);
      }

      const listHtml = dayEntries.length
        ? dayEntries.map(day => {
            const isOpen = ui.calExpanded.has(day.date);
            const lvl = cal.levelFor(day.expense);
            const levelBadge = lvl === 3 ? '<span class="badge over">High spend</span>' : (lvl === 2 ? '<span class="badge warn">Moderate</span>' : (lvl === 1 ? '<span class="badge ok">Low</span>' : ""));
            return `
              <div class="day-card ${isOpen ? "open" : ""}">
                <button class="day-card-head" data-act="cal-toggle-day" data-date="${esc(day.date)}">
                  <div class="flex" style="gap:10px;min-width:0">
                    <span class="day-chevron">${icon("chevRight", 15)}</span>
                    <div>
                      <div class="fw-700">${esc(fmtDate(day.date, { weekday: "short", day: "numeric", month: "long", year: "numeric" }))} ${day.date === today ? '<span class="badge">Today</span>' : ""} ${levelBadge}</div>
                      <div class="text-xs muted">${day.txs.length} transaction${day.txs.length === 1 ? "" : "s"}</div>
                    </div>
                  </div>
                  <div class="flex" style="gap:14px;flex:none">
                    ${day.income > 0 ? `<span class="mono pos fw-600">+${esc(fmtMoney(day.income, cur))}</span>` : ""}
                    ${day.expense > 0 ? `<span class="mono neg fw-700">−${esc(fmtMoney(day.expense, cur))}</span>` : `<span class="muted text-xs">—</span>`}
                  </div>
                </button>
                <div class="day-card-body">
                  ${day.txs.length ? renderTxTable(day.txs, state, cur, true) : `<div class="muted text-sm" style="padding:8px 0">No transactions on this date.</div>`}
                  <div class="flex-between mt-12">
                    <button class="btn btn-text btn-sm" data-act="add-tx" data-date="${esc(day.date)}">${icon("plus", 13)} Add transaction on ${esc(fmtDate(day.date, { day: "numeric", month: "short" }))}</button>
                    <button class="btn btn-text btn-sm" data-act="cal-inspect" data-date="${esc(day.date)}">Open day summary →</button>
                  </div>
                </div>
              </div>`;
          }).join("")
        : `<div class="card"><div class="empty">${icon("calendar", 32)}<p>No transactions recorded in ${esc(fmtMonth(m))}.</p><button class="btn btn-secondary btn-sm" data-act="add-tx" data-date="${esc(selectedDate)}">${icon("plus", 14)} Add transaction</button></div></div>`;

      return header + `
        <div class="flex-between flex-wrap mb-12">
          <label class="check-row"><input type="checkbox" id="calOnlyActiveChk" ${onlyActive ? "checked" : ""}> Show only days with transactions</label>
          <div class="flex">
            <button class="btn btn-ghost btn-sm" data-act="cal-expand-all">Expand all</button>
            <button class="btn btn-ghost btn-sm" data-act="cal-collapse-all">Collapse all</button>
          </div>
        </div>
        ${listHtml}`;
    }

    // Calendar grid view + right-hand detail panel
    const dayLabels = weekStart === 1 ? ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"] : ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
    const first = new Date(yr, mo - 1, 1);
    const offset = (first.getDay() - weekStart + 7) % 7;
    const dim = daysInMonth(m);

    let cells = dayLabels.map(d => `<div class="cal-head">${d}</div>`).join("");
    for (let i = 0; i < offset; i++) cells += `<div class="cal-empty"></div>`;
    for (let d = 1; d <= dim; d++) {
      const ds = `${m}-${String(d).padStart(2, "0")}`;
      const info = cal.byDay.get(ds);
      const lvl = info ? cal.levelFor(info.expense) : 0;
      const cls = ["cal-day"];
      if (lvl) cls.push(`level-${lvl}`);
      if (ds === today) cls.push("today");
      if (ds === selectedDate) cls.push("selected");
      cells += `
        <button class="${cls.join(" ")}" data-act="cal-select" data-date="${ds}">
          <div class="cal-day-num">
            <span>${d}</span>
            ${info && info.txs.length ? `<span class="text-xs muted">${info.txs.length}</span>` : ""}
          </div>
          <div style="width:100%">
            ${info && info.expense > 0 ? `<div class="cal-amt exp">−${esc(fmtCompact(info.expense, cur))}</div>` : ""}
            ${info && info.income > 0 ? `<div class="cal-amt inc">+${esc(fmtCompact(info.income, cur))}</div>` : ""}
            ${info && info.transfer > 0 && info.expense === 0 && info.income === 0 ? `<div class="cal-dots"><i class="dot" style="background:var(--amber)"></i></div>` : ""}
          </div>
        </button>`;
    }

    // Selected day detail panel
    const selRawTxs = state.transactions.filter(t => t.date === selectedDate);
    const selSum = C.summarizeTx(selRawTxs);
    const selInfo = cal.byDay.get(selectedDate) || {
      date: selectedDate,
      income: selSum.income,
      expense: selSum.expense,
      transfer: selSum.transfer,
      txs: selRawTxs
    };
    const selCats = C.categoryTotals(selInfo.txs, state, "Expense");

    const dayDetail = `
      <div class="card">
        <div class="card-head">
          <div>
            <h2>${esc(fmtDate(selectedDate, { weekday: "long", day: "numeric", month: "long", year: "numeric" }))}</h2>
            <span class="sub">${selInfo.txs.length} transaction${selInfo.txs.length === 1 ? "" : "s"} ${selectedDate === today ? "· Today" : ""}</span>
          </div>
          <button class="btn btn-sm" data-act="add-tx" data-date="${esc(selectedDate)}">${icon("plus", 14)} Add</button>
        </div>

        <div class="grid stats-grid-3 mb-16" style="gap:10px">
          <div class="card-subtle">
            <div class="text-xs muted">Expenses</div>
            <div class="mono fw-700 neg" style="font-size:17px">${esc(fmtMoney(selInfo.expense, cur))}</div>
          </div>
          <div class="card-subtle">
            <div class="text-xs muted">Income</div>
            <div class="mono fw-700 pos" style="font-size:17px">${esc(fmtMoney(selInfo.income, cur))}</div>
          </div>
          <div class="card-subtle">
            <div class="text-xs muted">Transfers</div>
            <div class="mono fw-700 warn" style="font-size:17px">${esc(fmtMoney(selInfo.transfer, cur))}</div>
          </div>
        </div>

        ${selCats.items.length ? `
          <div class="mb-16">
            <div class="text-xs fw-700 muted" style="text-transform:uppercase;letter-spacing:.5px;margin-bottom:8px">Category breakdown</div>
            ${selCats.items.map(c => `
              <div style="margin-bottom:8px">
                <div class="flex-between text-sm">
                  <span class="flex" style="gap:6px"><i class="dot" style="background:${esc(c.color)}"></i>${esc(c.name)}</span>
                  <span class="mono fw-600">${esc(fmtMoney(c.amount, cur))} <span class="muted text-xs">(${c.pct.toFixed(0)}%)</span></span>
                </div>
                <div class="progress" style="margin-top:4px;height:5px"><i style="width:${c.pct}%;background:${esc(c.color)}"></i></div>
              </div>`).join("")}
          </div>` : ""}

        <div class="text-xs fw-700 muted" style="text-transform:uppercase;letter-spacing:.5px;margin-bottom:8px">Transactions on this day</div>
        ${selInfo.txs.length
          ? selInfo.txs.map(t => {
              const isTr = t.type === "Transfer";
              const cat = state.categories.find(c => c.id === t.categoryId);
              const amtCls = t.type === "Income" ? "pos" : (t.type === "Expense" ? "neg" : "warn");
              const sign = t.type === "Income" ? "+" : (t.type === "Expense" ? "−" : "↔");
              return `
                <div class="list-row" style="align-items:flex-start">
                  <div style="min-width:0;flex:1">
                    <div class="fw-600">${esc(t.description || (isTr ? "Transfer" : (cat?.name || t.type)))}</div>
                    <div class="text-xs muted">
                      ${isTr ? `${esc(C.accName(state, t.fromAccountId))} → ${esc(C.accName(state, t.toAccountId))}` : `${esc(cat?.name || "Uncategorized")} · ${esc(C.accName(state, t.accountId))}`}
                      ${t.merchant ? ` · ${esc(t.merchant)}` : ""}
                    </div>
                    ${t.notes ? `<div class="text-xs muted" style="margin-top:2px;font-style:italic">${esc(t.notes)}</div>` : ""}
                  </div>
                  <div style="text-align:right;flex:none">
                    <div class="mono fw-700 ${amtCls}">${sign} ${esc(fmtMoney(t.amount, cur))}</div>
                    <div class="row-actions" style="margin-top:4px">
                      <button class="btn btn-icon btn-sm" style="width:26px;height:26px" data-act="edit-tx" data-id="${esc(t.id)}">${icon("edit", 12)}</button>
                      <button class="btn btn-icon btn-sm" style="width:26px;height:26px" data-act="del-tx" data-id="${esc(t.id)}">${icon("trash", 12)}</button>
                    </div>
                  </div>
                </div>`;
            }).join("")
          : `<div class="empty" style="padding:20px 8px"><p>No transactions recorded on ${esc(fmtDate(selectedDate))}.</p></div>`}
      </div>`;

    return header + `
      <div class="cal-layout">
        <div class="card">
          <div class="cal-grid">${cells}</div>
          <div class="cal-intensity-legend">
            <span><i class="cal-swatch" style="background:var(--panel)"></i>No spend</span>
            <span><i class="cal-swatch" style="background:color-mix(in srgb,var(--green) 15%,var(--panel))"></i>Low</span>
            <span><i class="cal-swatch" style="background:color-mix(in srgb,var(--amber) 22%,var(--panel))"></i>Moderate</span>
            <span><i class="cal-swatch" style="background:color-mix(in srgb,var(--red) 25%,var(--panel))"></i>High${cal.dailyLimit > 0 ? ` (> ${esc(fmtCompact(cal.dailyLimit, cur))})` : ""}</span>
          </div>
        </div>
        ${dayDetail}
      </div>`;
  }

  // ---------- ACCOUNTS ----------
  function renderAccounts(state) {
    const cur = state.settings.currency || "INR";
    const bals = C.computeAccountBalances(state);
    const total = C.totalBalance(state);

    const cards = state.accounts.map(a => {
      const bal = bals.get(a.id) ?? 0;
      const count = state.transactions.filter(t => t.accountId === a.id || t.fromAccountId === a.id || t.toAccountId === a.id).length;
      return `
        <div class="card">
          <div class="flex-between mb-12">
            <span class="badge blue">${esc(a.type)}</span>
            <div class="row-actions">
              <button class="btn btn-icon btn-sm" title="Edit account" data-act="edit-account" data-id="${esc(a.id)}">${icon("edit", 13)}</button>
              <button class="btn btn-icon btn-sm" title="Delete account" data-act="del-account" data-id="${esc(a.id)}">${icon("trash", 13)}</button>
            </div>
          </div>
          <div class="fw-700" style="font-size:16px">${esc(a.name)}</div>
          <div class="stat-val ${bal < 0 ? "neg" : ""}" style="margin:6px 0">${esc(fmtMoney(bal, cur))}</div>
          <div class="text-xs muted">Initial balance: ${esc(fmtMoney(a.initialBalance || 0, cur))} · ${count} txn${count === 1 ? "" : "s"}</div>
          ${a.note ? `<div class="text-xs muted" style="margin-top:4px">${esc(a.note)}</div>` : ""}
          <div class="flex mt-12">
            <button class="btn btn-ghost btn-sm" data-act="account-history" data-id="${esc(a.id)}">History</button>
            <button class="btn btn-secondary btn-sm" data-act="quick-transfer" data-id="${esc(a.id)}">Transfer</button>
          </div>
        </div>`;
    }).join("");

    return `
      <div class="card mb-16">
        <div class="flex-between flex-wrap">
          <div>
            <div class="text-xs muted fw-600">TOTAL ACROSS ALL ACCOUNTS</div>
            <div class="stat-val" style="font-size:30px;margin-top:4px">${esc(fmtMoney(total, cur))}</div>
          </div>
          <div class="flex flex-wrap">
            <button class="btn btn-secondary" data-act="quick-transfer">${icon("tx", 15)} New transfer</button>
            <button class="btn" data-act="add-account">${icon("plus", 15)} Add account</button>
          </div>
        </div>
      </div>
      <div class="grid three-col">${cards || `<div class="card empty"><p>No accounts yet.</p></div>`}</div>`;
  }

  // ---------- NET WORTH (Assets & Liabilities) ----------
  function renderNetWorth(state) {
    const cur = state.settings.currency || "INR";
    const nw = C.netWorthSummary(state);

    const renderList = (arr, kind) => arr.length
      ? arr.map(x => `
          <div class="list-row">
            <div>
              <div class="fw-600">${esc(x.name)} <span class="badge neutral">${esc(x.type || "Other")}</span></div>
              ${x.note ? `<div class="text-xs muted">${esc(x.note)}</div>` : ""}
            </div>
            <div class="flex">
              <b class="mono">${esc(fmtMoney(x.amount, cur))}</b>
              <button class="btn btn-icon btn-sm" data-act="edit-worth" data-kind="${kind}" data-id="${esc(x.id)}">${icon("edit", 13)}</button>
              <button class="btn btn-icon btn-sm" data-act="del-worth" data-kind="${kind}" data-id="${esc(x.id)}">${icon("trash", 13)}</button>
            </div>
          </div>`).join("")
      : `<div class="empty"><p>No ${kind === "asset" ? "assets" : "liabilities"} recorded yet.</p></div>`;

    return `
      <div class="grid stats-grid mb-16">
        ${statCard("Account balances", fmtMoney(nw.accountsTotal, cur), `${state.accounts.length} active accounts`, "wallet", "blue")}
        ${statCard("Other assets", fmtMoney(nw.assetsTotal, cur), `${state.assets.length} items`, "up", "green")}
        ${statCard("Liabilities", fmtMoney(nw.liabilitiesTotal, cur), `${state.liabilities.length} items`, "down", "red")}
        ${statCard("Net worth", fmtMoney(nw.netWorth, cur), "Accounts + Assets − Liabilities", "networth", nw.netWorth >= 0 ? "green" : "red")}
      </div>
      <div class="grid two-col-eq">
        <div class="card">
          <div class="card-head">
            <h2>Assets</h2>
            <button class="btn btn-sm" data-act="add-worth" data-kind="asset">${icon("plus", 14)} Add asset</button>
          </div>
          ${renderList(state.assets, "asset")}
        </div>
        <div class="card">
          <div class="card-head">
            <h2>Liabilities</h2>
            <button class="btn btn-sm btn-danger" data-act="add-worth" data-kind="liability">${icon("plus", 14)} Add liability</button>
          </div>
          ${renderList(state.liabilities, "liability")}
        </div>
      </div>`;
  }

  root.LedgerViewsCore = {
    statCard, renderTxTable, renderDashboard, renderTransactions,
    renderCalendar, renderAccounts, renderNetWorth
  };
})(typeof window !== "undefined" ? window : globalThis);
