/* Views: Expense Planner, Quantity & Consumption Planner, Budget Management */
(function (root) {
  "use strict";

  const { esc, fmtMoney, fmtDate, fmtMonth, localDateStr, localMonthStr, fmtQty, unitLabel, icon } = root.LedgerUtils;
  const C = root.LedgerCalcs;
  const { statCard } = root.LedgerViewsCore;

  const PLAN_TEMPLATES = [
    { name: "PG Rent",          catName: "PG Rent",              amount: 3000, frequency: "monthly", costType: "fixed",    recurring: true, dueDay: 1 },
    { name: "Gym",              catName: "Gym & Fitness",        amount: 500,  frequency: "monthly", costType: "fixed",    recurring: true, dueDay: 5 },
    { name: "Electricity",      catName: "Electricity",          amount: 600,  frequency: "monthly", costType: "variable", recurring: true, dueDay: 10 },
    { name: "Mobile recharge",  catName: "Mobile & Internet",    amount: 299,  frequency: "monthly", costType: "fixed",    recurring: true, dueDay: 15 },
    { name: "Internet",         catName: "Mobile & Internet",    amount: 599,  frequency: "monthly", costType: "fixed",    recurring: true, dueDay: 1 },
    { name: "Groceries",        catName: "Groceries",            amount: 1500, frequency: "monthly", costType: "variable", recurring: true, dueDay: 1 },
    { name: "Chicken",          catName: "Meat, Eggs & Protein", amount: 1000, frequency: "weekly",  costType: "variable", recurring: true },
    { name: "Eggs",             catName: "Meat, Eggs & Protein", amount: 250,  frequency: "weekly",  costType: "variable", recurring: true },
    { name: "Soya chunks",      catName: "Meat, Eggs & Protein", amount: 450,  frequency: "monthly", costType: "variable", recurring: true },
    { name: "Rice",             catName: "Groceries",            amount: 350,  frequency: "monthly", costType: "variable", recurring: true },
    { name: "Dal",              catName: "Groceries",            amount: 250,  frequency: "monthly", costType: "variable", recurring: true },
    { name: "Vegetables",       catName: "Vegetables & Dairy",   amount: 700,  frequency: "weekly",  costType: "variable", recurring: true },
    { name: "Supplements",      catName: "Supplements",          amount: 1200, frequency: "monthly", costType: "variable", recurring: true },
    { name: "Transportation",   catName: "Transportation",       amount: 800,  frequency: "monthly", costType: "variable", recurring: true },
    { name: "Personal care",    catName: "Personal Care",        amount: 400,  frequency: "monthly", costType: "variable", recurring: true },
    { name: "Miscellaneous",    catName: "Miscellaneous",        amount: 500,  frequency: "monthly", costType: "variable", recurring: true }
  ];

  const QTY_TEMPLATES = [
    { name: "Chicken",     catName: "Meat, Eggs & Protein", plannedQty: 3,   unit: "kg",  plannedBudget: 1000, frequency: "weekly",  trackingMode: "both" },
    { name: "Eggs",        catName: "Meat, Eggs & Protein", plannedQty: 21,  unit: "pcs", plannedBudget: 250,  frequency: "weekly",  trackingMode: "both" },
    { name: "Rice",        catName: "Groceries",            plannedQty: 5,   unit: "kg",  plannedBudget: 350,  frequency: "monthly", trackingMode: "both" },
    { name: "Soya chunks", catName: "Meat, Eggs & Protein", plannedQty: 3,   unit: "kg",  plannedBudget: 450,  frequency: "monthly", trackingMode: "both" },
    { name: "Milk",        catName: "Vegetables & Dairy",   plannedQty: 500, unit: "ml",  plannedBudget: 35,   frequency: "daily",   trackingMode: "both" },
    { name: "Vegetables",  catName: "Vegetables & Dairy",   plannedQty: 1,   unit: "kg",  plannedBudget: 100,  frequency: "daily",   trackingMode: "purchase" }
  ];

  // ---------- EXPENSE PLANNER ----------
  function renderPlanner(state, ui) {
    const cur = state.settings.currency || "INR";
    const m = ui.planMonth || localMonthStr();
    const ps = C.plannerSummary(state, m);
    const filterType = ui.planCostFilter || "";
    const filterFreq = ui.planFreqFilter || "";

    const rows = ps.rows.filter(r => {
      if (filterType && r.plan.costType !== filterType) return false;
      if (filterFreq && r.plan.frequency !== filterFreq) return false;
      return true;
    }).sort((a, b) => Number(b.active) - Number(a.active) || b.monthlyPlanned - a.monthlyPlanned);

    const kpis = `
      <div class="grid stats-grid-6 mb-16">
        ${statCard("Planned daily", fmtMoney(ps.totalDaily, cur, { exact: true }), "Normalized daily commitment", "calendar", "blue")}
        ${statCard("Planned weekly", fmtMoney(ps.totalWeekly, cur), "Equivalent 7-day plan", "budget", "")}
        ${statCard("Planned monthly", fmtMoney(ps.totalMonthly, cur), `Fixed: ${esc(fmtMoney(ps.fixedMonthly, cur))} · Var: ${esc(fmtMoney(ps.variableMonthly, cur))}`, "planner", "")}
        ${statCard("Actual spent", fmtMoney(ps.totalActual, cur), `All expenses in ${esc(fmtMonth(m, { month: "short" }))}`, "down", ps.overspent > 0 ? "red" : "green")}
        ${statCard("Remaining planned", fmtMoney(ps.remaining, cur), ps.totalMonthly > 0 ? `${Math.min(100, (ps.totalActual / ps.totalMonthly) * 100).toFixed(0)}% of monthly plan` : "No plans yet", "goal", "green")}
        ${statCard("Overspending", fmtMoney(ps.overspent, cur), ps.overspent > 0 ? `<span class="badge over">Over plan</span>` : `<span class="badge ok">Within plan</span>`, "alert", ps.overspent > 0 ? "red" : "green")}
      </div>`;

    const tableRows = rows.map(r => {
      const p = r.plan;
      const cat = state.categories.find(c => c.id === p.categoryId);
      const freqText = p.frequency === "custom" ? `Every ${p.customDays || 30}d` : p.frequency;
      return `
        <tr style="${r.active ? "" : "opacity:0.58"}">
          <td>
            <div class="fw-600">${esc(p.name)}</div>
            <div class="text-xs muted">${p.notes ? esc(p.notes) : (p.endDate ? `Ends ${esc(fmtDate(p.endDate))}` : `Starts ${esc(fmtDate(p.startDate))}`)}</div>
          </td>
          <td><span class="flex" style="gap:6px"><i class="dot" style="background:${esc(cat?.color || "#64748b")}"></i>${esc(cat?.name || "Uncategorized")}</span></td>
          <td><span class="badge ${p.costType === "fixed" ? "blue" : "neutral"}">${esc(p.costType)}</span></td>
          <td style="text-transform:capitalize">${esc(freqText)}${p.recurring ? "" : ' <span class="badge neutral">Once</span>'}</td>
          <td class="right mono fw-600">${esc(fmtMoney(p.amount, cur))}</td>
          <td class="right mono">${esc(fmtMoney(r.monthlyPlanned, cur))}<div class="text-xs muted">${r.occurrences}× this mo</div></td>
          <td class="right mono ${r.actualDirect > r.monthlyPlanned && r.monthlyPlanned > 0 ? "neg" : ""}">${esc(fmtMoney(r.actualDirect, cur))}<div class="text-xs muted">${r.directCount} logged</div></td>
          <td>${r.nextDue ? esc(fmtDate(r.nextDue, { day: "numeric", month: "short" })) : '<span class="muted">—</span>'}</td>
          <td>
            <div class="row-actions">
              <button class="btn btn-secondary btn-sm" title="Record as actual transaction" data-act="log-plan" data-id="${esc(p.id)}">Log</button>
              <button class="btn btn-icon btn-sm" title="Edit" data-act="edit-plan" data-id="${esc(p.id)}">${icon("edit", 13)}</button>
              <button class="btn btn-icon btn-sm" title="Delete" data-act="del-plan" data-id="${esc(p.id)}">${icon("trash", 13)}</button>
            </div>
          </td>
        </tr>`;
    }).join("");

    const catCompHtml = ps.catComparison.length
      ? ps.catComparison.map(c => {
          const base = Math.max(c.planned, c.actual, 1);
          return `
            <div class="budget-item">
              <div class="budget-head">
                <div><b>${esc(c.name)}</b> ${c.over && c.planned > 0 ? '<span class="badge over">Over</span>' : ""}</div>
                <div class="mono text-sm">Planned: <b>${esc(fmtMoney(c.planned, cur))}</b> · Actual: <b class="${c.over && c.planned > 0 ? "neg" : ""}">${esc(fmtMoney(c.actual, cur))}</b></div>
              </div>
              <div class="progress" style="margin-bottom:4px"><i style="width:${(c.planned / base) * 100}%;background:var(--blue)"></i></div>
              <div class="progress"><i class="${c.over && c.planned > 0 ? "red" : "green"}" style="width:${(c.actual / base) * 100}%"></i></div>
            </div>`;
        }).join("")
      : `<div class="empty"><p>Add planned expenses or transactions to compare planned vs actual spending.</p></div>`;

    return `
      <div class="flex-between flex-wrap mb-16">
        <div class="flex">
          <button class="btn btn-icon" data-act="plan-month-shift" data-delta="-1">${icon("chevLeft", 16)}</button>
          <span class="fw-700" style="min-width:130px;text-align:center">${esc(fmtMonth(m))}</span>
          <button class="btn btn-icon" data-act="plan-month-shift" data-delta="1">${icon("chevRight", 16)}</button>
        </div>
        <div class="flex flex-wrap">
          <button class="btn btn-ghost btn-sm" data-act="export-plans-csv">${icon("download", 14)} Export CSV</button>
          <button class="btn btn-sm" data-act="add-plan">${icon("plus", 14)} Add planned expense</button>
        </div>
      </div>

      ${kpis}

      <div class="callout info mb-16">
        <strong>Planned expenses never auto-record as transactions.</strong> Click <b>Log</b> on any plan when you actually spend the money — you'll confirm the exact amount, date, and account first.
      </div>

      <div class="card mb-16">
        <div class="card-head">
          <h2>Quick-add common commitments</h2>
          <span class="sub">Click any template to pre-fill and customize</span>
        </div>
        <div class="chip-row">
          ${PLAN_TEMPLATES.map((tpl, i) => `<button class="chip" data-act="plan-template" data-idx="${i}">+ ${esc(tpl.name)}</button>`).join("")}
        </div>
      </div>

      <div class="card mb-16">
        <div class="card-head">
          <h2>Your expense plans (${rows.length})</h2>
          <div class="flex flex-wrap">
            <select id="planCostFilter" style="width:auto">
              <option value="">Fixed & Variable</option>
              <option value="fixed" ${filterType === "fixed" ? "selected" : ""}>Fixed only</option>
              <option value="variable" ${filterType === "variable" ? "selected" : ""}>Variable only</option>
            </select>
            <select id="planFreqFilter" style="width:auto">
              <option value="">All frequencies</option>
              <option value="daily" ${filterFreq === "daily" ? "selected" : ""}>Daily</option>
              <option value="weekly" ${filterFreq === "weekly" ? "selected" : ""}>Weekly</option>
              <option value="monthly" ${filterFreq === "monthly" ? "selected" : ""}>Monthly</option>
              <option value="custom" ${filterFreq === "custom" ? "selected" : ""}>Custom</option>
            </select>
          </div>
        </div>
        ${rows.length ? `
          <div class="table-wrap">
            <table>
              <thead><tr>
                <th>Plan</th><th>Category</th><th>Type</th><th>Frequency</th>
                <th class="right">Per Cycle</th><th class="right">Month Plan</th>
                <th class="right">Logged Actual</th><th>Next Due</th><th></th>
              </tr></thead>
              <tbody>${tableRows}</tbody>
            </table>
          </div>` : `<div class="empty">${icon("planner", 32)}<p>No planned expenses yet. Use a quick-add template above or add a custom commitment.</p><button class="btn btn-secondary btn-sm" data-act="add-plan">${icon("plus", 14)} Add planned expense</button></div>`}
      </div>

      <div class="card">
        <div class="card-head">
          <h2>Planned vs Actual by category</h2>
          <div class="chart-legend" style="margin:0">
            <span><i class="dot" style="background:var(--blue)"></i>Planned</span>
            <span><i class="dot" style="background:var(--green)"></i>Actual</span>
            <span><i class="dot" style="background:var(--red)"></i>Over plan</span>
          </div>
        </div>
        ${catCompHtml}
      </div>`;
  }

  // ---------- QUANTITY & CONSUMPTION PLANNER ----------
  function renderQtyPlanner(state, ui) {
    const cur = state.settings.currency || "INR";
    const refDate = ui.qtyRefDate || localDateStr();
    const weekStart = state.settings.weekStart ?? 1;

    const evals = state.qtyPlans.map(p => C.evaluateQtyPlan(p, state.qtyLogs, refDate, weekStart));
    const totalBudget = evals.reduce((s, e) => s + e.effectiveBudget, 0);
    const totalSpent = evals.reduce((s, e) => s + e.actualCost, 0);
    const overruns = evals.filter(e => e.isOverQty || e.isOverBudget).length;

    const cardsHtml = evals.map(ev => {
      const p = ev.plan;
      const u = unitLabel(p.unit, p.customUnit);
      const qPct = Math.min(100, ev.qtyProgressPct);
      const cPct = Math.min(100, ev.consProgressPct);
      const bPct = Math.min(100, ev.budgetProgressPct);
      const modeBadge = p.trackingMode === "purchase" ? "Purchase tracking" : (p.trackingMode === "consumption" ? "Consumption tracking" : "Purchase + Consumption");
      const freqLabel = p.frequency === "custom" ? `Every ${p.customDays || 7} days` : p.frequency;

      return `
        <div class="qty-card ${(ev.isOverQty || ev.isOverBudget) ? "overrun" : ""}">
          <div class="flex-between" style="align-items:flex-start">
            <div>
              <div class="flex" style="gap:6px;flex-wrap:wrap">
                <b style="font-size:16px">${esc(p.name)}</b>
                <span class="badge blue" style="text-transform:capitalize">${esc(freqLabel)}</span>
                ${ev.isOverQty ? '<span class="badge over">Qty Overrun</span>' : ""}
                ${ev.isOverBudget ? '<span class="badge over">Budget Overrun</span>' : ""}
              </div>
              <div class="text-xs muted" style="margin-top:3px">Period: ${esc(ev.bounds.label)} · ${esc(modeBadge)}${p.carryForward ? " · Rollover ON" : ""}</div>
            </div>
            <div class="row-actions">
              <button class="btn btn-icon btn-sm" title="Edit plan" data-act="edit-qty-plan" data-id="${esc(p.id)}">${icon("edit", 13)}</button>
              <button class="btn btn-icon btn-sm" title="Delete plan" data-act="del-qty-plan" data-id="${esc(p.id)}">${icon("trash", 13)}</button>
            </div>
          </div>

          <div class="qty-metrics">
            <div class="qty-metric">
              <span class="k">Planned qty${ev.carryQty > 0 ? ` (+${esc(fmtQty(ev.carryQty, p.unit, p.customUnit))} carry)` : ""}</span>
              <span class="v">${esc(fmtQty(ev.effectiveQty, p.unit, p.customUnit))}</span>
            </div>
            <div class="qty-metric">
              <span class="k">Planned budget${ev.carryBudget > 0 ? ` (+${esc(fmtMoney(ev.carryBudget, cur, { exact: true }))})` : ""}</span>
              <span class="v">${esc(fmtMoney(ev.effectiveBudget, cur, { exact: true }))}</span>
            </div>
            ${ev.mode !== "consumption" ? `
              <div class="qty-metric">
                <span class="k">Purchased</span>
                <span class="v ${ev.isOverQty ? "neg" : ""}">${esc(fmtQty(ev.purchasedQty, p.unit, p.customUnit))}</span>
              </div>` : ""}
            ${ev.mode !== "purchase" ? `
              <div class="qty-metric">
                <span class="k">Consumed</span>
                <span class="v">${esc(fmtQty(ev.consumedQty, p.unit, p.customUnit))}</span>
              </div>` : ""}
            <div class="qty-metric">
              <span class="k">Remaining qty (${ev.mode === "consumption" ? "left to consume" : "left to buy"})</span>
              <span class="v ${ev.isOverQty ? "neg" : "pos"}">${esc(fmtQty(ev.qtyRemaining, p.unit, p.customUnit))}</span>
            </div>
            ${ev.mode === "both" ? `
              <div class="qty-metric">
                <span class="k">Available stock on hand</span>
                <span class="v ${ev.availableStock < 0 ? "neg" : ""}">${esc(fmtQty(ev.availableStock, p.unit, p.customUnit))}</span>
              </div>` : ""}
            <div class="qty-metric">
              <span class="k">Actual spend</span>
              <span class="v ${ev.isOverBudget ? "neg" : ""}">${esc(fmtMoney(ev.actualCost, cur, { exact: true }))}</span>
            </div>
            <div class="qty-metric">
              <span class="k">Money remaining</span>
              <span class="v ${ev.budgetRemaining < 0 ? "neg" : "pos"}">${esc(fmtMoney(ev.budgetRemaining, cur, { exact: true }))}</span>
            </div>
            <div class="qty-metric" style="grid-column:1 / -1">
              <span class="k">Cost per ${esc(u)}</span>
              <span class="v">Est: ${esc(fmtMoney(ev.estUnitPrice, cur, { exact: true }))}/${esc(u)} ${ev.actualUnitPrice > 0 ? `<span class="text-xs muted fw-600" style="margin-left:8px">Actual avg: <b class="${ev.actualUnitPrice > ev.estUnitPrice ? "neg" : "pos"}">${esc(fmtMoney(ev.actualUnitPrice, cur, { exact: true }))}/${esc(u)}</b></span>` : ""}</span>
            </div>
          </div>

          <div>
            <div class="flex-between text-xs" style="margin-bottom:4px">
              <span>${ev.mode === "consumption" ? "Consumption" : "Purchase"} progress</span>
              <b class="mono">${ev.qtyProgressPct.toFixed(1)}%</b>
            </div>
            <div class="progress"><i class="${ev.isOverQty ? "red" : "green"}" style="width:${qPct}%"></i></div>
          </div>

          ${ev.mode === "both" ? `
            <div>
              <div class="flex-between text-xs" style="margin-bottom:4px">
                <span>Consumption progress</span>
                <b class="mono">${ev.consProgressPct.toFixed(1)}%</b>
              </div>
              <div class="progress"><i style="width:${cPct}%;background:var(--blue)"></i></div>
            </div>` : ""}

          <div>
            <div class="flex-between text-xs" style="margin-bottom:4px">
              <span>Budget progress</span>
              <b class="mono">${ev.budgetProgressPct.toFixed(1)}%</b>
            </div>
            <div class="progress"><i class="${ev.isOverBudget ? "red" : (bPct >= 75 ? "amber" : "")}" style="width:${bPct}%"></i></div>
          </div>

          <div class="flex flex-wrap" style="gap:6px;margin-top:2px">
            ${ev.mode !== "consumption" ? `<button class="btn btn-sm" data-act="log-qty" data-kind="purchase" data-id="${esc(p.id)}">${icon("plus", 13)} Purchase</button>` : ""}
            ${ev.mode !== "purchase" ? `<button class="btn btn-green btn-sm" data-act="log-qty" data-kind="consumption" data-id="${esc(p.id)}">${icon("check", 13)} Consumption</button>` : ""}
            <button class="btn btn-ghost btn-sm" data-act="qty-history" data-id="${esc(p.id)}">History (${ev.allLogs.length})</button>
          </div>
        </div>`;
    }).join("");

    return `
      <div class="flex-between flex-wrap mb-16">
        <div class="flex flex-wrap">
          <button class="btn btn-icon" data-act="qty-date-shift" data-delta="-7" title="Previous week">${icon("chevLeft", 16)}</button>
          <span class="fw-700" style="min-width:140px;text-align:center">Ref: ${esc(fmtDate(refDate))}</span>
          <button class="btn btn-icon" data-act="qty-date-shift" data-delta="7" title="Next week">${icon("chevRight", 16)}</button>
          <input type="date" id="qtyRefDateInput" value="${esc(refDate)}" style="width:auto">
          ${refDate !== localDateStr() ? `<button class="btn btn-ghost btn-sm" data-act="qty-date-today">Today</button>` : ""}
        </div>
        <div class="flex flex-wrap">
          <button class="btn btn-ghost btn-sm" data-act="export-qty-csv">${icon("download", 14)} Export Logs CSV</button>
          <button class="btn btn-sm" data-act="add-qty-plan">${icon("plus", 14)} New quantity plan</button>
        </div>
      </div>

      <div class="grid stats-grid mb-16">
        ${statCard("Tracked items", String(state.qtyPlans.length), "Food & consumable plans", "scale", "blue")}
        ${statCard("Active period budget", fmtMoney(totalBudget, cur, { exact: true }), "Sum across current item periods", "budget", "")}
        ${statCard("Actual spent", fmtMoney(totalSpent, cur, { exact: true }), "Purchase entries only (no double-count)", "down", totalSpent > totalBudget && totalBudget > 0 ? "red" : "green")}
        ${statCard("Overrun alerts", String(overruns), overruns > 0 ? `<span class="badge over">${overruns} item${overruns === 1 ? "" : "s"} over plan</span>` : `<span class="badge ok">All within plan</span>`, "alert", overruns > 0 ? "red" : "green")}
      </div>

      <div class="callout info mb-16">
        <strong>Purchase and Consumption are tracked separately.</strong> Buying 3 kg of chicken adds <b>3 kg</b> to stock and records spending once. Logging consumption of <b>500 g</b> automatically converts to <b>0.5 kg</b> and reduces stock without adding extra spending.
      </div>

      <div class="card mb-16">
        <div class="card-head">
          <h2>Quick-add food templates</h2>
          <span class="sub">Automatically converts g ↔ kg, ml ↔ L, pcs ↔ dozen</span>
        </div>
        <div class="chip-row">
          ${QTY_TEMPLATES.map((tpl, i) => `<button class="chip" data-act="qty-template" data-idx="${i}">+ ${esc(tpl.name)} (${tpl.plannedQty} ${unitLabel(tpl.unit)}/${tpl.frequency === "daily" ? "day" : (tpl.frequency === "weekly" ? "wk" : "mo")})</button>`).join("")}
        </div>
      </div>

      ${cardsHtml
        ? `<div class="qty-grid">${cardsHtml}</div>`
        : `<div class="card"><div class="empty">${icon("scale", 36)}<p>No quantity plans yet. Try clicking <b>+ Chicken (3 kg/wk)</b> above to see live unit-price and stock tracking.</p><button class="btn btn-secondary btn-sm" data-act="add-qty-plan">${icon("plus", 14)} Create first plan</button></div></div>`}`;
  }

  // ---------- BUDGET MANAGEMENT ----------
  function renderBudgets(state) {
    const cur = state.settings.currency || "INR";
    const bud = C.evaluateBudgets(state, localDateStr());
    const overCount = bud.items.filter(x => x.status === "over").length;
    const warnCount = bud.items.filter(x => x.status === "warn").length;

    const tableRows = bud.items.map(it => {
      const b = it.budget;
      const statusBadge = it.status === "over"
        ? `<span class="badge over">Exceeded (${it.pct.toFixed(0)}%)</span>`
        : (it.status === "warn" ? `<span class="badge warn">Approaching (${it.pct.toFixed(0)}%)</span>` : `<span class="badge ok">On track (${it.pct.toFixed(0)}%)</span>`);
      return `
        <tr>
          <td>
            <div class="fw-600">${esc(it.categoryName)}</div>
            ${b.notes ? `<div class="text-xs muted">${esc(b.notes)}</div>` : ""}
          </td>
          <td style="text-transform:capitalize">${esc(b.period)}<div class="text-xs muted">${esc(it.bounds.start)} – ${esc(it.bounds.end)}</div></td>
          <td class="right mono">${esc(fmtMoney(it.baseBudget, cur))}${it.rolloverAmt > 0 ? `<div class="text-xs pos">+${esc(fmtMoney(it.rolloverAmt, cur))} rollover</div>` : (b.rollover ? `<div class="text-xs muted">rollover on</div>` : "")}</td>
          <td class="right mono muted">${it.planned > 0 ? esc(fmtMoney(it.planned, cur)) : "—"}</td>
          <td class="right mono fw-600 ${it.status === "over" ? "neg" : ""}">${esc(fmtMoney(it.spent, cur))}</td>
          <td class="right mono fw-700 ${it.remaining < 0 ? "neg" : "pos"}">${esc(fmtMoney(it.remaining, cur))}</td>
          <td style="min-width:130px">
            <div class="progress" style="margin-bottom:4px"><i class="${it.status === "over" ? "red" : (it.status === "warn" ? "amber" : "green")}" style="width:${Math.min(100, it.pct)}%"></i></div>
            ${statusBadge}
          </td>
          <td>
            <div class="row-actions">
              <button class="btn btn-icon btn-sm" data-act="edit-budget" data-id="${esc(b.id)}">${icon("edit", 13)}</button>
              <button class="btn btn-icon btn-sm" data-act="del-budget" data-id="${esc(b.id)}">${icon("trash", 13)}</button>
            </div>
          </td>
        </tr>`;
    }).join("");

    return `
      <div class="grid stats-grid mb-16">
        ${statCard("Overall monthly budget", bud.overallBudget > 0 ? fmtMoney(bud.overallBudget, cur) : "Not set", bud.overallBudgetConfigured ? "Custom monthly cap" : "Sum of monthly category budgets", "budget", "blue")}
        ${statCard("Spent this month", fmtMoney(bud.overallSpent, cur), bud.overallBudget > 0 ? `${bud.overallPct.toFixed(1)}% utilized` : "Track against limits", "down", bud.overallStatus === "over" ? "red" : "")}
        ${statCard("Remaining", bud.overallBudget > 0 ? fmtMoney(bud.overallRemaining, cur) : "—", bud.overallRemaining < 0 ? `<span class="badge over">Over budget</span>` : "Available to spend", "goal", bud.overallRemaining < 0 ? "red" : "green")}
        ${statCard("Alerts", `${overCount} over · ${warnCount} near`, "Categories ≥75% or ≥100%", "alert", overCount > 0 ? "red" : (warnCount > 0 ? "amber" : "green"))}
      </div>

      <div class="card mb-16">
        <div class="card-head">
          <h2>Global spending limits</h2>
          <button class="btn btn-secondary btn-sm" data-act="edit-global-limits">Edit limits</button>
        </div>
        <div class="grid two-col-eq">
          <div class="card-subtle">
            <div class="text-xs muted fw-600">OVERALL MONTHLY BUDGET CAP</div>
            <div class="fw-700 mono" style="font-size:20px;margin:4px 0">${state.settings.overallMonthlyBudget > 0 ? esc(fmtMoney(state.settings.overallMonthlyBudget, cur)) : "Auto (sum of category budgets)"}</div>
            <div class="text-xs muted">Overrides total monthly budget shown on Dashboard.</div>
          </div>
          <div class="card-subtle">
            <div class="text-xs muted fw-600">DAILY SPENDING LIMIT</div>
            <div class="fw-700 mono" style="font-size:20px;margin:4px 0">${state.settings.dailySpendLimit > 0 ? esc(fmtMoney(state.settings.dailySpendLimit, cur)) : "Not set"}</div>
            <div class="text-xs muted">Used to color high-spending days in Calendar.</div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h2>Category & custom budgets</h2>
          <button class="btn btn-sm" data-act="add-budget">${icon("plus", 14)} Add budget</button>
        </div>
        ${bud.items.length ? `
          <div class="table-wrap">
            <table>
              <thead><tr>
                <th>Category</th><th>Period</th><th class="right">Budget</th>
                <th class="right">Planned</th><th class="right">Spent</th>
                <th class="right">Remaining</th><th>Status</th><th></th>
              </tr></thead>
              <tbody>${tableRows}</tbody>
            </table>
          </div>` : `<div class="empty">${icon("budget", 32)}<p>No category budgets configured yet. Set daily, weekly, monthly, or custom limits.</p><button class="btn btn-secondary btn-sm" data-act="add-budget">${icon("plus", 14)} Set first budget</button></div>`}
      </div>`;
  }

  root.LedgerViewsPlan = {
    PLAN_TEMPLATES, QTY_TEMPLATES,
    renderPlanner, renderQtyPlanner, renderBudgets
  };
})(typeof window !== "undefined" ? window : globalThis);
