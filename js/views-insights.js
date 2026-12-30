/* Views: Analytics & Reports, Savings Goals, Settings & Backup (incl. Category Manager) */
(function (root) {
  "use strict";

  const { esc, fmtMoney, fmtDate, fmtMonth, localDateStr, localMonthStr, monthBounds, shiftMonth, fmtQty, icon, daysInMonth } = root.LedgerUtils;
  const C = root.LedgerCalcs;
  const CH = root.LedgerCharts;
  const { statCard } = root.LedgerViewsCore;

  // ---------- ANALYTICS & REPORTS ----------
  function renderAnalytics(state, ui) {
    const cur = state.settings.currency || "INR";
    const af = ui.analyticsFilter;
    const today = localDateStr();
    const curMonth = localMonthStr();

    // Determine range
    let start, end, rangeLabel;
    if (af.preset === "this_month") {
      ({ start, end } = monthBounds(curMonth)); rangeLabel = fmtMonth(curMonth);
    } else if (af.preset === "last_month") {
      const lm = shiftMonth(curMonth, -1);
      ({ start, end } = monthBounds(lm)); rangeLabel = fmtMonth(lm);
    } else if (af.preset === "last_3") {
      start = monthBounds(shiftMonth(curMonth, -2)).start;
      end = monthBounds(curMonth).end;
      rangeLabel = "Last 3 months";
    } else if (af.preset === "this_year") {
      const y = curMonth.slice(0, 4);
      start = `${y}-01-01`; end = `${y}-12-31`; rangeLabel = y;
    } else if (af.preset === "custom" && af.from && af.to) {
      start = af.from; end = af.to; rangeLabel = `${fmtDate(start)} – ${fmtDate(end)}`;
    } else {
      start = "0000-01-01"; end = "9999-12-31"; rangeLabel = "All time";
    }

    const txs = C.txInRange(state.transactions, start, end);
    const sum = C.summarizeTx(txs);
    const cats = C.categoryTotals(txs, state, "Expense");

    // Food spending detection
    const foodCatIds = new Set(
      state.categories
        .filter(c => /food|grocer|meat|egg|protein|veg|dairy|dining|supplement/i.test(c.name))
        .map(c => c.id)
    );
    const foodSpent = txs
      .filter(t => t.type === "Expense" && foodCatIds.has(t.categoryId))
      .reduce((s, t) => s + Number(t.amount || 0), 0);

    // Chart data
    const effectiveStart = start === "0000-01-01" ? (txs.length ? txs.reduce((m, t) => t.date < m ? t.date : m, txs[0].date) : monthBounds(curMonth).start) : start;
    const effectiveEnd = end === "9999-12-31" ? today : end;
    const dailyData = C.dailySeriesForRange(state.transactions, effectiveStart, effectiveEnd).map(d => ({
      ...d, label: d.date.slice(8, 10) + "/" + d.date.slice(5, 7), fullLabel: fmtDate(d.date)
    }));
    const weeklyData = C.weeklySeriesForRange(state.transactions, effectiveStart, effectiveEnd, state.settings.weekStart ?? 1).map(w => ({
      ...w, label: fmtDate(w.start, { day: "numeric", month: "short" }), fullLabel: `${fmtDate(w.start, { day: "numeric", month: "short" })} – ${fmtDate(w.end, { day: "numeric", month: "short" })}`
    }));
    const monthlyData = C.monthlySeries(state, curMonth, 12);
    const yearlyData = C.yearlySeries(state.transactions);

    // Planned vs Actual for current month
    const planMonth = af.preset === "last_month" ? shiftMonth(curMonth, -1) : curMonth;
    const ps = C.plannerSummary(state, planMonth);
    const pvaData = ps.catComparison.slice(0, 8).map(c => ({
      label: c.name.length > 10 ? c.name.slice(0, 9) + "…" : c.name,
      fullLabel: c.name,
      planned: c.planned,
      actual: c.actual
    }));

    // Quantity & Consumption analysis
    const qtyRows = state.qtyPlans.map(p => {
      const ev = C.evaluateQtyPlan(p, state.qtyLogs, effectiveEnd, state.settings.weekStart ?? 1);
      const rangeLogs = state.qtyLogs.filter(l => l.planId === p.id && l.date >= start && l.date <= end);
      let bought = 0, consumed = 0, spent = 0;
      rangeLogs.forEach(l => {
        const cv = root.LedgerUtils.convertUnit(l.qty, l.unit, p.unit);
        const q = cv.ok ? cv.value : 0;
        if (l.kind === "consumption") consumed += q;
        else { bought += q; spent += Number(l.actualCost || 0); }
      });
      const avgPrice = bought > 0 ? spent / bought : 0;
      return { p, bought, consumed, spent, avgPrice, estPrice: ev.estUnitPrice };
    });

    return `
      <div class="card mb-16">
        <div class="flex-between flex-wrap" style="gap:12px">
          <div class="flex flex-wrap">
            <select id="anaPreset" style="width:auto">
              <option value="this_month" ${af.preset === "this_month" ? "selected" : ""}>This month</option>
              <option value="last_month" ${af.preset === "last_month" ? "selected" : ""}>Last month</option>
              <option value="last_3" ${af.preset === "last_3" ? "selected" : ""}>Last 3 months</option>
              <option value="this_year" ${af.preset === "this_year" ? "selected" : ""}>This year</option>
              <option value="all" ${af.preset === "all" ? "selected" : ""}>All time</option>
              <option value="custom" ${af.preset === "custom" ? "selected" : ""}>Custom range</option>
            </select>
            ${af.preset === "custom" ? `
              <input type="date" id="anaFrom" value="${esc(af.from || monthBounds(curMonth).start)}" style="width:auto">
              <span class="muted">to</span>
              <input type="date" id="anaTo" value="${esc(af.to || today)}" style="width:auto">` : ""}
            <span class="badge neutral">${esc(rangeLabel)}</span>
          </div>
          <button class="btn btn-secondary btn-sm" data-act="export-report-csv">${icon("download", 14)} Export Report CSV</button>
        </div>
      </div>

      <div class="grid stats-grid mb-16">
        ${statCard("Total income", fmtMoney(sum.income, cur), `${sum.incomeCount} entries`, "up", "green")}
        ${statCard("Total expenses", fmtMoney(sum.expense, cur), `${sum.expenseCount} entries`, "down", "red")}
        ${statCard("Net savings", fmtMoney(sum.savings, cur), `Savings rate: <b>${sum.savingsRate.toFixed(1)}%</b>`, "goal", sum.savings >= 0 ? "green" : "red")}
        ${statCard("Food & grocery spend", fmtMoney(foodSpent, cur), sum.expense > 0 ? `${((foodSpent / sum.expense) * 100).toFixed(1)}% of total expenses` : "0%", "scale", "amber")}
      </div>

      <div class="grid two-col mb-16">
        <div class="card">
          <div class="card-head"><h2>Daily expenses</h2><span class="sub">${esc(rangeLabel)}</span></div>
          ${dailyData.length <= 62 ? CH.singleBarChart(dailyData, "expense", "var(--accent)", cur, { height: 205 }) : `<div class="muted text-sm">Showing weekly aggregation for long ranges.</div>${CH.singleBarChart(weeklyData, "expense", "var(--accent)", cur, { height: 205 })}`}
        </div>
        <div class="card">
          <div class="card-head"><h2>Category breakdown</h2><span class="sub">${esc(rangeLabel)}</span></div>
          ${CH.donutChart(cats.items, cats.total, cur, "spent")}
        </div>
      </div>

      <div class="grid two-col-eq mb-16">
        <div class="card">
          <div class="card-head"><h2>Income vs Expenses (12 months)</h2></div>
          ${CH.groupedBarChart(monthlyData, [
            { key: "income", name: "Income", color: "var(--green)" },
            { key: "expense", name: "Expenses", color: "var(--red)" }
          ], cur, { height: 215 })}
        </div>
        <div class="card">
          <div class="card-head"><h2>Savings trend (12 months)</h2></div>
          ${CH.areaLineChart(monthlyData, "savings", "var(--accent)", cur, { height: 215 })}
        </div>
      </div>

      <div class="grid two-col-eq mb-16">
        <div class="card">
          <div class="card-head"><h2>Weekly expenses</h2><span class="sub">${weeklyData.length} week(s)</span></div>
          ${CH.singleBarChart(weeklyData, "expense", "var(--blue)", cur, { height: 200 })}
        </div>
        <div class="card">
          <div class="card-head"><h2>Planned vs Actual (${esc(fmtMonth(planMonth, { month: "short", year: "numeric" }))})</h2></div>
          ${pvaData.length ? CH.groupedBarChart(pvaData, [
            { key: "planned", name: "Planned", color: "var(--blue)" },
            { key: "actual", name: "Actual", color: "var(--red)" }
          ], cur, { height: 200 }) : `<div class="empty"><p>Add Expense Planner items to compare planned vs actual.</p></div>`}
        </div>
      </div>

      <div class="card mb-16">
        <div class="card-head"><h2>Food quantity & consumption analysis</h2><span class="sub">${esc(rangeLabel)}</span></div>
        ${qtyRows.length ? `
          <div class="table-wrap">
            <table>
              <thead><tr>
                <th>Item</th><th class="right">Purchased</th><th class="right">Consumed</th>
                <th class="right">Total Cost</th><th class="right">Est. Unit Price</th><th class="right">Actual Avg Price</th>
              </tr></thead>
              <tbody>${qtyRows.map(r => `
                <tr>
                  <td class="fw-600">${esc(r.p.name)}</td>
                  <td class="right mono">${esc(fmtQty(r.bought, r.p.unit, r.p.customUnit))}</td>
                  <td class="right mono">${esc(fmtQty(r.consumed, r.p.unit, r.p.customUnit))}</td>
                  <td class="right mono fw-600">${esc(fmtMoney(r.spent, cur, { exact: true }))}</td>
                  <td class="right mono muted">${esc(fmtMoney(r.estPrice, cur, { exact: true }))}</td>
                  <td class="right mono ${r.avgPrice > r.estPrice && r.avgPrice > 0 ? "neg" : (r.avgPrice > 0 ? "pos" : "muted")}">${r.avgPrice > 0 ? esc(fmtMoney(r.avgPrice, cur, { exact: true })) : "—"}</td>
                </tr>`).join("")}
              </tbody>
            </table>
          </div>` : `<div class="empty"><p>No quantity plans yet. Create items in Quantity Planner to track unit cost trends.</p></div>`}
      </div>

      <div class="card">
        <div class="card-head"><h2>Yearly summary</h2></div>
        ${yearlyData.length ? `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Year</th><th class="right">Transactions</th><th class="right">Income</th><th class="right">Expenses</th><th class="right">Savings</th><th class="right">Savings Rate</th></tr></thead>
              <tbody>${yearlyData.map(y => `
                <tr>
                  <td class="fw-700">${esc(y.year)}</td>
                  <td class="right mono">${y.count}</td>
                  <td class="right mono pos">${esc(fmtMoney(y.income, cur))}</td>
                  <td class="right mono neg">${esc(fmtMoney(y.expense, cur))}</td>
                  <td class="right mono fw-700 ${y.savings >= 0 ? "pos" : "neg"}">${esc(fmtMoney(y.savings, cur))}</td>
                  <td class="right mono">${y.savingsRate.toFixed(1)}%</td>
                </tr>`).join("")}
              </tbody>
            </table>
          </div>` : `<div class="empty"><p>Record transactions to build your yearly history.</p></div>`}
      </div>`;
  }

  // ---------- SAVINGS GOALS ----------
  function renderGoals(state) {
    const cur = state.settings.currency || "INR";
    const totalTarget = state.goals.reduce((s, g) => s + Number(g.target || 0), 0);
    const totalSaved = state.goals.reduce((s, g) => s + Number(g.saved || 0), 0);
    const today = localDateStr();

    const cards = state.goals.map(g => {
      const target = Number(g.target) || 0;
      const saved = Number(g.saved) || 0;
      const pct = target > 0 ? Math.min(100, (saved / target) * 100) : 0;
      const rem = Math.max(0, target - saved);
      let monthlyReq = "";
      if (g.targetDate && g.targetDate > today && rem > 0) {
        const diffDays = Math.max(1, Math.round((root.LedgerUtils.parseDate(g.targetDate) - root.LedgerUtils.parseDate(today)) / 86400000));
        const monthsLeft = Math.max(1, diffDays / 30.44);
        monthlyReq = `Need ~${fmtMoney(rem / monthsLeft, cur)}/month`;
      }
      return `
        <div class="card">
          <div class="flex-between mb-12">
            <div>
              <div class="fw-700" style="font-size:16px">${esc(g.name)}</div>
              <div class="text-xs muted">${g.targetDate ? `Target: ${esc(fmtDate(g.targetDate))}` : "No target date"} ${monthlyReq ? `· ${esc(monthlyReq)}` : ""}</div>
            </div>
            <div class="row-actions">
              <button class="btn btn-icon btn-sm" data-act="edit-goal" data-id="${esc(g.id)}">${icon("edit", 13)}</button>
              <button class="btn btn-icon btn-sm" data-act="del-goal" data-id="${esc(g.id)}">${icon("trash", 13)}</button>
            </div>
          </div>
          <div class="flex-between mono" style="margin-bottom:6px">
            <b style="font-size:18px">${esc(fmtMoney(saved, cur))}</b>
            <span class="muted">of ${esc(fmtMoney(target, cur))}</span>
          </div>
          <div class="progress lg"><i class="green" style="width:${pct}%"></i></div>
          <div class="flex-between mt-12 text-xs">
            <span class="fw-600 ${pct >= 100 ? "pos" : "muted"}">${pct >= 100 ? "Goal reached!" : `${pct.toFixed(1)}% · ${esc(fmtMoney(rem, cur))} remaining`}</span>
            <button class="btn btn-green btn-sm" data-act="contrib-goal" data-id="${esc(g.id)}">${icon("plus", 13)} Add funds</button>
          </div>
          ${g.notes ? `<div class="text-xs muted mt-12">${esc(g.notes)}</div>` : ""}
        </div>`;
    }).join("");

    return `
      <div class="grid stats-grid-3 mb-16">
        ${statCard("Active goals", String(state.goals.length), "Savings targets", "goal", "blue")}
        ${statCard("Total saved", fmtMoney(totalSaved, cur), totalTarget > 0 ? `${((totalSaved / totalTarget) * 100).toFixed(1)}% combined progress` : "—", "up", "green")}
        ${statCard("Total target", fmtMoney(totalTarget, cur), `${esc(fmtMoney(Math.max(0, totalTarget - totalSaved), cur))} remaining`, "wallet", "")}
      </div>
      <div class="flex-between mb-12">
        <h2 style="margin:0;font-size:15px">Your goals</h2>
        <button class="btn btn-sm" data-act="add-goal">${icon("plus", 14)} New goal</button>
      </div>
      ${cards ? `<div class="grid three-col">${cards}</div>` : `<div class="card"><div class="empty">${icon("goal", 34)}<p>Create a savings goal like an Emergency Fund or Laptop.</p><button class="btn btn-secondary btn-sm" data-act="add-goal">${icon("plus", 14)} Create goal</button></div></div>`}`;
  }

  // ---------- SETTINGS, CATEGORIES & BACKUP ----------
  function renderSettings(state, storageInfo) {
    const s = state.settings;
    const estUsed = storageInfo?.estimate?.usage;
    const estQuota = storageInfo?.estimate?.quota;
    const usedText = estUsed != null ? `${(estUsed / 1024).toFixed(1)} KB` : "Available";
    const quotaText = estQuota != null ? ` of ${(estQuota / (1024 * 1024)).toFixed(0)} MB` : "";
    const persistedText = storageInfo?.persisted === true
      ? '<span class="badge ok">Persistent granted</span>'
      : (storageInfo?.persisted === false ? '<span class="badge warn">Standard browser storage</span>' : "");

    const syncSt = root.LedgerSync ? root.LedgerSync.getStatus() : null;
    const syncBadge = !syncSt || !syncSt.signedIn
      ? (navigator.onLine !== false
        ? '<span class="badge warn">Local only</span>'
        : '<span class="badge warn">Offline · Local only</span>')
      : (syncSt.syncing
        ? '<span class="badge blue">Syncing…</span>'
        : (!syncSt.online
          ? `<span class="badge warn">Offline${syncSt.pendingCount > 0 ? ` · ${syncSt.pendingCount} queued` : ""}</span>`
          : (syncSt.lastError
            ? '<span class="badge red">Sync error</span>'
            : '<span class="badge ok">Online · Synced</span>')));
    const lastSyncText = syncSt?.lastSyncAt
      ? new Date(syncSt.lastSyncAt).toLocaleString()
      : "Never";

    const expCats = state.categories.filter(c => c.type === "Expense");
    const incCats = state.categories.filter(c => c.type === "Income");

    const catRow = c => `
      <div class="list-row" style="padding:8px 0">
        <span class="flex" style="gap:8px"><i class="dot" style="background:${esc(c.color)}"></i><b>${esc(c.name)}</b></span>
        <div class="row-actions">
          <button class="btn btn-icon btn-sm" style="width:28px;height:28px" data-act="edit-cat" data-id="${esc(c.id)}">${icon("edit", 12)}</button>
          <button class="btn btn-icon btn-sm" style="width:28px;height:28px" data-act="del-cat" data-id="${esc(c.id)}">${icon("trash", 12)}</button>
        </div>
      </div>`;

    return `
      <div class="card mb-16">
        <div class="card-head">
          <h2>Cloud Sync (Supabase)</h2>
          ${syncBadge}
        </div>
        ${syncSt && syncSt.signedIn ? `
          <div class="settings-row">
            <div class="info">
              <b>${esc(syncSt.userEmail)}</b>
              <span>Last synced: ${esc(lastSyncText)}${syncSt.pendingCount > 0 ? ` · ${syncSt.pendingCount} pending change(s)` : ""}${syncSt.lastError ? ` · Error: ${esc(syncSt.lastError)}` : ""}</span>
            </div>
            <div class="ctrl flex-wrap">
              <button class="btn btn-sm" data-act="cloud-sync-now"${syncSt.syncing ? " disabled" : ""}>${syncSt.syncing ? "Syncing…" : "Sync now"}</button>
              <button class="btn btn-ghost btn-sm" data-act="cloud-push-all"${syncSt.syncing ? " disabled" : ""}>Push local</button>
              <button class="btn btn-danger btn-sm" data-act="cloud-sign-out">Sign out</button>
            </div>
          </div>
        ` : `
          <div class="settings-row">
            <div class="info">
              <b>Sync across devices with Supabase</b>
              <span>${syncSt && !syncSt.sdkReady ? "Supabase SDK unavailable offline. Reconnect to sign in." : "Keep IndexedDB as your fast offline cache and back up all 11 stores securely with Row Level Security."}</span>
            </div>
            <div class="ctrl">
              <button class="btn btn-sm" data-act="open-auth">Sign in / Sign up</button>
            </div>
          </div>
        `}
      </div>

      <div class="grid two-col-eq mb-16">
        <div class="card">
          <div class="card-head"><h2>Preferences</h2></div>
          <div class="settings-row">
            <div class="info"><b>Theme</b><span>Follows system preference on first visit</span></div>
            <div class="ctrl">
              <select id="setTheme" style="width:130px">
                <option value="system" ${s.theme === "system" ? "selected" : ""}>System</option>
                <option value="light" ${s.theme === "light" ? "selected" : ""}>Light</option>
                <option value="dark" ${s.theme === "dark" ? "selected" : ""}>Dark</option>
              </select>
            </div>
          </div>
          <div class="settings-row">
            <div class="info"><b>Currency</b><span>Used across all summaries & charts</span></div>
            <div class="ctrl">
              <select id="setCurrency" style="width:130px">
                ${["INR","USD","EUR","GBP","AUD","CAD","JPY"].map(c => `<option value="${c}" ${s.currency === c ? "selected" : ""}>${c} (${root.LedgerUtils.currencySymbol(c)})</option>`).join("")}
              </select>
            </div>
          </div>
          <div class="settings-row">
            <div class="info"><b>Week starts on</b><span>Applies to Calendar and Weekly plans</span></div>
            <div class="ctrl">
              <select id="setWeekStart" style="width:130px">
                <option value="1" ${(s.weekStart ?? 1) === 1 ? "selected" : ""}>Monday</option>
                <option value="0" ${s.weekStart === 0 ? "selected" : ""}>Sunday</option>
              </select>
            </div>
          </div>
          <div class="settings-row">
            <div class="info"><b>Global spending limits</b><span>Monthly cap & daily Calendar threshold</span></div>
            <div class="ctrl"><button class="btn btn-ghost btn-sm" data-act="edit-global-limits">Configure</button></div>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h2>Backup & Restore</h2></div>
          <div class="settings-row">
            <div class="info"><b>Download JSON backup</b><span>Complete snapshot of all 11 IndexedDB stores</span></div>
            <div class="ctrl"><button class="btn btn-secondary btn-sm" data-act="backup-json">${icon("download", 14)} Backup JSON</button></div>
          </div>
          ${typeof window !== "undefined" && "showSaveFilePicker" in window ? `
          <div class="settings-row">
            <div class="info"><b>Save backup to chosen file</b><span>Manually write JSON to a file you pick (requires permission)</span></div>
            <div class="ctrl"><button class="btn btn-ghost btn-sm" data-act="backup-file-picker">Choose file…</button></div>
          </div>` : ""}
          <div class="settings-row">
            <div class="info"><b>Restore JSON backup</b><span>Validates file & asks confirmation before replacing</span></div>
            <div class="ctrl">
              <label class="btn btn-ghost btn-sm" style="margin:0;cursor:pointer">${icon("upload", 14)} Restore<input id="restoreInput" type="file" accept="application/json,.json" style="display:none"></label>
            </div>
          </div>
          <div class="settings-row">
            <div class="info"><b>Export CSV files</b><span>Portable spreadsheets for transactions & quantity logs</span></div>
            <div class="ctrl">
              <button class="btn btn-ghost btn-sm" data-act="export-csv">Tx CSV</button>
              <button class="btn btn-ghost btn-sm" data-act="export-qty-csv">Qty CSV</button>
            </div>
          </div>
          <div class="settings-row">
            <div class="info"><b>Reset all data</b><span>Permanently clears all local IndexedDB records</span></div>
            <div class="ctrl"><button class="btn btn-danger btn-sm" data-act="reset-all">Reset app</button></div>
          </div>
        </div>
      </div>

      <div class="card mb-16">
        <div class="card-head">
          <h2>Local storage & offline status</h2>
          ${persistedText}
        </div>
        <div class="callout info mb-12">
          <b>Where is your data stored?</b> All financial records are saved automatically inside your browser's <b>IndexedDB</b> database (<code>${esc(root.LedgerDB.DB_NAME)}</code>) on this computer, tied to this exact browser profile and address (<code>${esc(location.origin || "file://")}</code>). Data survives browser refreshes, closing the browser, restarting your computer, and restarting localhost. Clearing site data or using incognito mode removes it — so keep periodic JSON backups.<br><br>
          <b>Note on local files:</b> For security, browsers cannot silently overwrite an arbitrary JSON file on your disk without permission. IndexedDB handles automatic local persistence, and the buttons above create portable JSON backups whenever you choose.
        </div>
        <div class="grid stats-grid mb-12">
          <div class="card-subtle"><div class="text-xs muted">Transactions</div><div class="fw-700 mono" style="font-size:18px">${state.transactions.length}</div></div>
          <div class="card-subtle"><div class="text-xs muted">Plans & Qty Items</div><div class="fw-700 mono" style="font-size:18px">${state.plans.length} / ${state.qtyPlans.length}</div></div>
          <div class="card-subtle"><div class="text-xs muted">Qty Logs</div><div class="fw-700 mono" style="font-size:18px">${state.qtyLogs.length}</div></div>
          <div class="card-subtle"><div class="text-xs muted">Browser quota usage</div><div class="fw-700 mono" style="font-size:15px">${esc(usedText + quotaText)}</div></div>
        </div>
        <div class="flex flex-wrap">
          <button class="btn btn-ghost btn-sm" data-act="req-persist">Request persistent storage</button>
          <span class="text-xs muted">Offline mode: ${"serviceWorker" in navigator ? "Service worker supported (installable via browser when served on localhost/HTTPS)" : "Not supported in this browser"}</span>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h2>Categories</h2>
          <button class="btn btn-sm" data-act="add-cat">${icon("plus", 14)} Add category</button>
        </div>
        <div class="grid two-col-eq">
          <div>
            <div class="text-xs fw-700 muted" style="text-transform:uppercase;margin-bottom:6px">Expense categories (${expCats.length})</div>
            ${expCats.map(catRow).join("")}
          </div>
          <div>
            <div class="text-xs fw-700 muted" style="text-transform:uppercase;margin-bottom:6px">Income categories (${incCats.length})</div>
            ${incCats.map(catRow).join("")}
          </div>
        </div>
      </div>`;
  }

  root.LedgerViewsInsights = { renderAnalytics, renderGoals, renderSettings };
})(typeof window !== "undefined" ? window : globalThis);
