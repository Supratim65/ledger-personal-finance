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

  // ---------- DASHBOARD ----------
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

    const deltaHtml = (now, prev, invert = false) => {
      if (prev <= 0) return `<span class="muted">No prior month data</span>`;
      const pct = ((now - prev) / prev) * 100;
      const good = invert ? pct <= 0 : pct >= 0;
      return `<span class="${good ? "pos" : "neg"} fw-600">${pct >= 0 ? "▲" : "▼"} ${Math.abs(pct).toFixed(0)}%</span> <span>vs ${esc(fmtMonth(prevM, { month: "short" }))}</span>`;
    };

    const budgetCardSub = bud.overallBudget > 0
      ? `<span class="badge ${bud.overallStatus}">${bud.overallPct.toFixed(0)}% used</span> <span>of ${esc(fmtMoney(bud.overallBudget, cur))}</span>`
      : `<button class="btn-text btn-sm" style="padding:0" data-goto="budgets">Set a budget →</button>`;

    const kpis = `
      <div class="grid stats-grid-6 mb-16">
        ${statCard("Total balance", fmtMoney(totalBal, cur), `${state.accounts.length} account${state.accounts.length === 1 ? "" : "s"}`, "wallet", "")}
        ${statCard("Income this month", fmtMoney(curSum.income, cur), deltaHtml(curSum.income, prevSum.income), "up", "green")}
        ${statCard("Expenses this month", fmtMoney(curSum.expense, cur), deltaHtml(curSum.expense, prevSum.expense, true), "down", "red")}
        ${statCard("Remaining budget", bud.overallBudget > 0 ? fmtMoney(bud.overallRemaining, cur) : "Not set", budgetCardSub, "budget", bud.overallStatus === "over" ? "red" : (bud.overallStatus === "warn" ? "amber" : "blue"))}
        ${statCard("Monthly savings", fmtMoney(curSum.savings, cur), `Savings rate: <b>${curSum.savingsRate.toFixed(1)}%</b>`, "goal", curSum.savings >= 0 ? "green" : "red")}
        ${statCard("Budget utilisation", bud.overallBudget > 0 ? `${bud.overallPct.toFixed(1)}%` : "—", bud.overallBudget > 0 ? `<div class="progress" style="margin-top:2px"><i class="${bud.overallStatus === "over" ? "red" : (bud.overallStatus === "warn" ? "amber" : "green")}" style="width:${Math.min(100, bud.overallPct)}%"></i></div>` : `<span class="muted">Add category or overall budget</span>`, "analytics", bud.overallStatus === "over" ? "red" : "")}
      </div>`;

    // Cash flow chart (6 or 12 months)
    const monthsCount = Number(ui.dashMonths) || 6;
    const series = C.monthlySeries(state, m, monthsCount);
    const cashChart = CH.groupedBarChart(series, [
      { key: "income", name: "Income", color: "var(--green)" },
      { key: "expense", name: "Expenses", color: "var(--red)" }
    ], cur, { height: 225 });

    // Category spending donut
    const cats = C.categoryTotals(monthTxs, state, "Expense");
    const catChart = CH.donutChart(cats.items, cats.total, cur, "spent");

    // Daily spending overview for selected month
    const daily = C.dailySeriesForRange(state.transactions, start, end).map(d => ({
      ...d,
      label: String(Number(d.date.slice(8, 10))),
      fullLabel: fmtDate(d.date)
    }));
    const dailyChart = CH.singleBarChart(daily, "expense", "var(--accent)", cur, { height: 165, onClickDate: true });

    // Recent transactions
    const recent = state.transactions
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0))
      .slice(0, 7);

    // Budget progress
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

    // Upcoming planned expenses
    const today = localDateStr();
    const upcoming = planSum.rows
      .filter(r => r.active && r.nextDue && r.nextDue >= today)
      .sort((a, b) => a.nextDue.localeCompare(b.nextDue))
      .slice(0, 5);
    const upcomingHtml = upcoming.length
      ? upcoming.map(r => `
          <div class="list-row">
            <div>
              <div class="fw-600">${esc(r.plan.name)}</div>
              <div class="text-xs muted">Due ${esc(fmtDate(r.nextDue, { day: "numeric", month: "short" }))} · ${esc(r.plan.frequency)} · ${esc(r.plan.costType)}</div>
            </div>
            <div class="flex" style="gap:8px">
              <b class="mono">${esc(fmtMoney(r.plan.amount, cur))}</b>
              <button class="btn btn-secondary btn-sm" data-act="log-plan" data-id="${esc(r.plan.id)}">Log</button>
            </div>
          </div>`).join("")
      : `<div class="empty"><p>No upcoming planned expenses.</p><button class="btn btn-secondary btn-sm" data-goto="planner">Open Expense Planner</button></div>`;

    // Quantity plans progress
    const qtyCards = state.qtyPlans.slice(0, 4).map(qp => {
      const ev = C.evaluateQtyPlan(qp, state.qtyLogs, localDateStr(), state.settings.weekStart ?? 1);
      const qPct = Math.min(100, ev.qtyProgressPct);
      return `
        <div class="budget-item">
          <div class="budget-head">
            <div><b>${esc(qp.name)}</b> <span class="badge neutral" style="margin-left:4px">${esc(qp.frequency)}</span></div>
            <div class="mono text-xs"><b>${esc(fmtQty(ev.trackedQty, qp.unit, qp.customUnit))}</b> / ${esc(fmtQty(ev.effectiveQty, qp.unit, qp.customUnit))}</div>
          </div>
          <div class="progress"><i class="${ev.isOverQty || ev.isOverBudget ? "red" : "green"}" style="width:${qPct}%"></i></div>
          <div class="flex-between text-xs muted" style="margin-top:4px">
            <span>Remaining: <b>${esc(fmtQty(ev.qtyRemaining, qp.unit, qp.customUnit))}</b></span>
            <span>Money left: <b>${esc(fmtMoney(ev.budgetRemaining, cur, { exact: true }))}</b></span>
          </div>
        </div>`;
    }).join("");

    return `
      <div class="flex-between flex-wrap mb-16">
        <div class="flex">
          <button class="btn btn-icon" data-act="dash-month-shift" data-delta="-1" title="Previous month">${icon("chevLeft", 16)}</button>
          <span class="fw-700" style="min-width:130px;text-align:center">${esc(fmtMonth(m))}</span>
          <button class="btn btn-icon" data-act="dash-month-shift" data-delta="1" title="Next month">${icon("chevRight", 16)}</button>
          ${m !== localMonthStr() ? `<button class="btn btn-ghost btn-sm" data-act="dash-month-today">Today</button>` : ""}
        </div>
        <div class="text-sm muted">All figures update automatically from IndexedDB records</div>
      </div>

      ${kpis}

      <div class="grid two-col mb-16">
        <div class="card">
          <div class="card-head">
            <h2>Income vs Expenses</h2>
            <select id="dashMonthsSel" style="width:auto">
              <option value="6" ${monthsCount === 6 ? "selected" : ""}>Last 6 months</option>
              <option value="12" ${monthsCount === 12 ? "selected" : ""}>Last 12 months</option>
            </select>
          </div>
          ${cashChart}
        </div>
        <div class="card">
          <div class="card-head">
            <h2>Spending by category</h2>
            <span class="sub">${esc(fmtMonth(m, { month: "short", year: "numeric" }))}</span>
          </div>
          ${catChart}
        </div>
      </div>

      <div class="card mb-16">
        <div class="card-head">
          <h2>Daily spending overview</h2>
          <span class="sub">Click any bar to inspect that day in Calendar</span>
        </div>
        ${dailyChart}
      </div>

      <div class="grid two-col mb-16">
        <div class="card">
          <div class="card-head">
            <h2>Recent transactions</h2>
            <button class="btn btn-text btn-sm" data-goto="transactions">View all →</button>
          </div>
          ${renderTxTable(recent, state, cur, true)}
        </div>
        <div class="card">
          <div class="card-head">
            <h2>Budget progress</h2>
            <button class="btn btn-text btn-sm" data-goto="budgets">Manage →</button>
          </div>
          ${budgetHtml}
        </div>
      </div>

      <div class="grid two-col-eq">
        <div class="card">
          <div class="card-head">
            <h2>Upcoming planned expenses</h2>
            <button class="btn btn-text btn-sm" data-goto="planner">Planner →</button>
          </div>
          ${upcomingHtml}
        </div>
        <div class="card">
          <div class="card-head">
            <h2>Quantity plan progress</h2>
            <button class="btn btn-text btn-sm" data-goto="qty">Quantity Planner →</button>
          </div>
          ${qtyCards || `<div class="empty"><p>Track food items like Chicken (3 kg/week) or Eggs (21 pcs/week).</p><button class="btn btn-secondary btn-sm" data-goto="qty">Open Quantity Planner</button></div>`}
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
