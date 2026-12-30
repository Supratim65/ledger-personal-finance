/* Pure financial calculation engine — zero DOM coupling */
(function (root) {
  "use strict";

  const {
    toCents, fromCents, round2, round3, sumMoney,
    localDateStr, localMonthStr, parseDate, addDays, shiftMonth,
    daysInMonth, monthBounds, weekBounds, convertUnit
  } = root.LedgerUtils;

  // ---------- Account Balances (derived accurately from initialBalance + ledger) ----------
  function computeAccountBalances(state) {
    const map = new Map();
    state.accounts.forEach(a => {
      map.set(a.id, toCents(a.initialBalance || 0));
    });
    state.transactions.forEach(t => {
      const c = toCents(t.amount);
      if (t.type === "Income") {
        if (map.has(t.accountId)) map.set(t.accountId, map.get(t.accountId) + c);
      } else if (t.type === "Expense") {
        if (map.has(t.accountId)) map.set(t.accountId, map.get(t.accountId) - c);
      } else if (t.type === "Transfer") {
        if (map.has(t.fromAccountId)) map.set(t.fromAccountId, map.get(t.fromAccountId) - c);
        if (map.has(t.toAccountId)) map.set(t.toAccountId, map.get(t.toAccountId) + c);
      }
    });
    const out = new Map();
    map.forEach((cents, id) => out.set(id, fromCents(cents)));
    return out;
  }

  function totalBalance(state) {
    const bals = computeAccountBalances(state);
    let total = 0;
    bals.forEach(v => { total += toCents(v); });
    return fromCents(total);
  }

  function netWorthSummary(state) {
    const accountsTotal = totalBalance(state);
    const assetsTotal = sumMoney(state.assets, x => x.amount);
    const liabilitiesTotal = sumMoney(state.liabilities, x => x.amount);
    return {
      accountsTotal,
      assetsTotal,
      liabilitiesTotal,
      netWorth: fromCents(toCents(accountsTotal) + toCents(assetsTotal) - toCents(liabilitiesTotal))
    };
  }

  // ---------- Lookup Helpers ----------
  function catMap(state) {
    return new Map(state.categories.map(c => [c.id, c]));
  }

  function accMap(state) {
    return new Map(state.accounts.map(a => [a.id, a]));
  }

  function catName(state, id) {
    const c = state.categories.find(x => x.id === id);
    return c ? c.name : "Uncategorized";
  }

  function accName(state, id) {
    const a = state.accounts.find(x => x.id === id);
    return a ? a.name : "Deleted Account";
  }

  // ---------- Transaction Filters & Totals ----------
  function txInRange(transactions, startDate, endDate) {
    return transactions.filter(t => (!startDate || t.date >= startDate) && (!endDate || t.date <= endDate));
  }

  function summarizeTx(transactions) {
    let inc = 0, exp = 0, tr = 0;
    let incCount = 0, expCount = 0, trCount = 0;
    for (const t of transactions) {
      const c = toCents(t.amount);
      if (t.type === "Income") { inc += c; incCount++; }
      else if (t.type === "Expense") { exp += c; expCount++; }
      else if (t.type === "Transfer") { tr += c; trCount++; }
    }
    return {
      income: fromCents(inc),
      expense: fromCents(exp),
      transfer: fromCents(tr),
      savings: fromCents(inc - exp),
      savingsRate: inc > 0 ? round2(((inc - exp) / inc) * 100) : 0,
      incomeCount: incCount,
      expenseCount: expCount,
      transferCount: trCount,
      count: transactions.length
    };
  }

  function categoryTotals(transactions, state, type = "Expense") {
    const cmap = catMap(state);
    const acc = new Map();
    let totalCents = 0;
    transactions.forEach(t => {
      if (t.type !== type) return;
      const c = toCents(t.amount);
      totalCents += c;
      const prev = acc.get(t.categoryId) || 0;
      acc.set(t.categoryId, prev + c);
    });
    const list = [];
    acc.forEach((cents, id) => {
      const cat = cmap.get(id);
      list.push({
        categoryId: id,
        name: cat ? cat.name : "Uncategorized",
        color: cat ? cat.color : "#64748b",
        amount: fromCents(cents),
        pct: totalCents > 0 ? round2((cents / totalCents) * 100) : 0
      });
    });
    list.sort((a, b) => b.amount - a.amount);
    return { total: fromCents(totalCents), items: list };
  }

  function monthlySeries(state, endMonth, count = 6) {
    const out = [];
    for (let i = count - 1; i >= 0; i--) {
      const m = shiftMonth(endMonth, -i);
      const { start, end } = monthBounds(m);
      const s = summarizeTx(txInRange(state.transactions, start, end));
      const d = parseDate(m + "-01");
      out.push({
        month: m,
        label: d.toLocaleDateString("en-IN", { month: "short" }),
        fullLabel: d.toLocaleDateString("en-IN", { month: "short", year: "numeric" }),
        income: s.income,
        expense: s.expense,
        savings: s.savings,
        savingsRate: s.savingsRate
      });
    }
    return out;
  }

  function dailySeriesForRange(transactions, startDate, endDate) {
    const byDay = new Map();
    txInRange(transactions, startDate, endDate).forEach(t => {
      const rec = byDay.get(t.date) || { inc: 0, exp: 0, tr: 0, count: 0 };
      const c = toCents(t.amount);
      if (t.type === "Income") rec.inc += c;
      else if (t.type === "Expense") rec.exp += c;
      else rec.tr += c;
      rec.count++;
      byDay.set(t.date, rec);
    });
    const out = [];
    let cur = startDate;
    let guard = 0;
    while (cur <= endDate && guard < 400) {
      const rec = byDay.get(cur) || { inc: 0, exp: 0, tr: 0, count: 0 };
      out.push({
        date: cur,
        income: fromCents(rec.inc),
        expense: fromCents(rec.exp),
        transfer: fromCents(rec.tr),
        count: rec.count
      });
      cur = addDays(cur, 1);
      guard++;
    }
    return out;
  }

  function weeklySeriesForRange(transactions, startDate, endDate, weekStart = 1) {
    const byWeek = new Map();
    txInRange(transactions, startDate, endDate).forEach(t => {
      const wb = weekBounds(t.date, weekStart);
      const rec = byWeek.get(wb.start) || { start: wb.start, end: wb.end, inc: 0, exp: 0 };
      const c = toCents(t.amount);
      if (t.type === "Income") rec.inc += c;
      else if (t.type === "Expense") rec.exp += c;
      byWeek.set(wb.start, rec);
    });
    return [...byWeek.values()]
      .sort((a, b) => a.start.localeCompare(b.start))
      .map(w => ({
        start: w.start,
        end: w.end,
        income: fromCents(w.inc),
        expense: fromCents(w.exp),
        savings: fromCents(w.inc - w.exp)
      }));
  }

  function yearlySeries(transactions) {
    const byYear = new Map();
    transactions.forEach(t => {
      const y = t.date.slice(0, 4);
      const rec = byYear.get(y) || { year: y, inc: 0, exp: 0, count: 0 };
      const c = toCents(t.amount);
      if (t.type === "Income") rec.inc += c;
      else if (t.type === "Expense") rec.exp += c;
      rec.count++;
      byYear.set(y, rec);
    });
    return [...byYear.values()]
      .sort((a, b) => b.year.localeCompare(a.year))
      .map(y => ({
        year: y.year,
        income: fromCents(y.inc),
        expense: fromCents(y.exp),
        savings: fromCents(y.inc - y.exp),
        savingsRate: y.inc > 0 ? round2(((y.inc - y.exp) / y.inc) * 100) : 0,
        count: y.count
      }));
  }

  // ---------- Expense Planner Calculations ----------
  function planActiveOn(plan, startDate, endDate) {
    if (plan.active === false) return false;
    if (plan.startDate && plan.startDate > endDate) return false;
    if (plan.endDate && plan.endDate < startDate) return false;
    return true;
  }

  function planDailyEquivalent(plan) {
    const amt = Number(plan.amount) || 0;
    if (plan.frequency === "daily") return amt;
    if (plan.frequency === "weekly") return amt / 7;
    if (plan.frequency === "monthly") return amt / 30.4375;
    if (plan.frequency === "custom") return amt / Math.max(1, Number(plan.customDays) || 30);
    return amt / 30.4375;
  }

  function planOccurrencesInRange(plan, startDate, endDate) {
    if (!planActiveOn(plan, startDate, endDate)) return 0;
    const effStart = plan.startDate && plan.startDate > startDate ? plan.startDate : startDate;
    const effEnd = plan.endDate && plan.endDate < endDate ? plan.endDate : endDate;
    if (effStart > effEnd) return 0;

    if (!plan.recurring) {
      return (plan.startDate >= startDate && plan.startDate <= endDate) ? 1 : 0;
    }

    const totalDays = Math.round((parseDate(effEnd) - parseDate(effStart)) / 86400000) + 1;
    if (plan.frequency === "daily") return totalDays;
    if (plan.frequency === "weekly") {
      // Count actual interval occurrences from startDate
      let cur = plan.startDate || effStart;
      let count = 0;
      let guard = 0;
      while (cur <= effEnd && guard < 1000) {
        if (cur >= effStart) count++;
        cur = addDays(cur, 7);
        guard++;
      }
      return count || Math.max(1, Math.round(totalDays / 7));
    }
    if (plan.frequency === "monthly") {
      const startD = parseDate(effStart);
      const endD = parseDate(effEnd);
      const dueDay = Number(plan.dueDay) || (plan.startDate ? parseDate(plan.startDate).getDate() : 1);
      let count = 0;
      let curMonth = localMonthStr(startD);
      const endMonth = localMonthStr(endD);
      let guard = 0;
      while (curMonth <= endMonth && guard < 120) {
        const dim = daysInMonth(curMonth);
        const day = Math.min(dueDay, dim);
        const occ = `${curMonth}-${String(day).padStart(2, "0")}`;
        if (occ >= effStart && occ <= effEnd) count++;
        curMonth = shiftMonth(curMonth, 1);
        guard++;
      }
      return count;
    }
    if (plan.frequency === "custom") {
      const step = Math.max(1, Number(plan.customDays) || 30);
      let cur = plan.startDate || effStart;
      let count = 0;
      let guard = 0;
      while (cur <= effEnd && guard < 1000) {
        if (cur >= effStart) count++;
        cur = addDays(cur, step);
        guard++;
      }
      return count;
    }
    return 1;
  }

  function nextDueDateForPlan(plan, refDate = localDateStr()) {
    if (plan.active === false) return null;
    if (plan.endDate && plan.endDate < refDate) return null;
    if (!plan.recurring) {
      return plan.startDate >= refDate ? plan.startDate : null;
    }
    if (plan.frequency === "daily") {
      return plan.startDate > refDate ? plan.startDate : refDate;
    }
    if (plan.frequency === "weekly") {
      let cur = plan.startDate || refDate;
      let guard = 0;
      while (cur < refDate && guard < 1000) {
        cur = addDays(cur, 7);
        guard++;
      }
      return (!plan.endDate || cur <= plan.endDate) ? cur : null;
    }
    if (plan.frequency === "monthly") {
      const dueDay = Number(plan.dueDay) || (plan.startDate ? parseDate(plan.startDate).getDate() : 1);
      let m = localMonthStr(plan.startDate > refDate ? plan.startDate : refDate);
      for (let i = 0; i < 12; i++) {
        const occ = `${m}-${String(Math.min(dueDay, daysInMonth(m))).padStart(2, "0")}`;
        if (occ >= refDate && occ >= (plan.startDate || "0000-01-01") && (!plan.endDate || occ <= plan.endDate)) {
          return occ;
        }
        m = shiftMonth(m, 1);
      }
      return null;
    }
    if (plan.frequency === "custom") {
      const step = Math.max(1, Number(plan.customDays) || 30);
      let cur = plan.startDate || refDate;
      let guard = 0;
      while (cur < refDate && guard < 1000) {
        cur = addDays(cur, step);
        guard++;
      }
      return (!plan.endDate || cur <= plan.endDate) ? cur : null;
    }
    return null;
  }

  function plannerSummary(state, monthStr) {
    const { start, end } = monthBounds(monthStr);
    const activePlans = state.plans.filter(p => planActiveOn(p, start, end));
    const dim = daysInMonth(monthStr);

    let dailyCents = 0, weeklyCents = 0, monthlyCents = 0;
    let fixedCents = 0, variableCents = 0;

    const rows = state.plans.map(p => {
      const occ = planOccurrencesInRange(p, start, end);
      const plannedForMonth = round2(occ * (Number(p.amount) || 0));
      const dailyEq = planDailyEquivalent(p);
      const active = planActiveOn(p, start, end);
      if (active) {
        dailyCents += toCents(dailyEq);
        weeklyCents += toCents(dailyEq * 7);
        monthlyCents += toCents(plannedForMonth);
        if (p.costType === "fixed") fixedCents += toCents(plannedForMonth);
        else variableCents += toCents(plannedForMonth);
      }
      // Actual spent linked directly via planId OR same category when matching explicitly
      const directTx = state.transactions.filter(
        t => t.type === "Expense" && t.date >= start && t.date <= end && t.planId === p.id
      );
      const actualDirect = sumMoney(directTx, t => t.amount);
      return {
        plan: p,
        active,
        occurrences: occ,
        dailyEq: round2(dailyEq),
        weeklyEq: round2(dailyEq * 7),
        monthlyPlanned: plannedForMonth,
        actualDirect,
        directCount: directTx.length,
        nextDue: nextDueDateForPlan(p)
      };
    });

    // Actual total for the month across ALL expenses (plus per-category comparison)
    const monthExpenses = txInRange(state.transactions, start, end).filter(t => t.type === "Expense");
    const totalActual = sumMoney(monthExpenses, t => t.amount);
    const totalPlanned = fromCents(monthlyCents);
    const remaining = fromCents(monthlyCents - toCents(totalActual));

    // Per-category planned vs actual
    const byCat = new Map();
    rows.forEach(r => {
      if (!r.active) return;
      const key = r.plan.categoryId || "__none";
      const prev = byCat.get(key) || { planned: 0, actual: 0 };
      prev.planned += toCents(r.monthlyPlanned);
      byCat.set(key, prev);
    });
    monthExpenses.forEach(t => {
      const key = t.categoryId || "__none";
      const prev = byCat.get(key) || { planned: 0, actual: 0 };
      prev.actual += toCents(t.amount);
      byCat.set(key, prev);
    });
    const catComparison = [...byCat.entries()].map(([cid, v]) => ({
      categoryId: cid,
      name: cid === "__none" ? "Uncategorized" : catName(state, cid),
      planned: fromCents(v.planned),
      actual: fromCents(v.actual),
      remaining: fromCents(v.planned - v.actual),
      over: v.actual > v.planned
    })).sort((a, b) => Math.max(b.planned, b.actual) - Math.max(a.planned, a.actual));

    return {
      month: monthStr,
      daysInMonth: dim,
      activeCount: activePlans.length,
      totalDaily: fromCents(dailyCents),
      totalWeekly: fromCents(weeklyCents),
      totalMonthly: totalPlanned,
      fixedMonthly: fromCents(fixedCents),
      variableMonthly: fromCents(variableCents),
      totalActual,
      remaining: Math.max(0, remaining),
      overspent: remaining < 0 ? Math.abs(remaining) : 0,
      netRemaining: remaining,
      rows,
      catComparison
    };
  }

  // ---------- Budget Management Calculations ----------
  function budgetPeriodBounds(budget, refDateStr, weekStart = 1) {
    if (budget.period === "daily") return { start: refDateStr, end: refDateStr, prevStart: addDays(refDateStr, -1), prevEnd: addDays(refDateStr, -1) };
    if (budget.period === "weekly") {
      const cur = weekBounds(refDateStr, weekStart);
      const prev = weekBounds(addDays(cur.start, -1), weekStart);
      return { start: cur.start, end: cur.end, prevStart: prev.start, prevEnd: prev.end };
    }
    if (budget.period === "custom" && budget.startDate && budget.endDate) {
      return { start: budget.startDate, end: budget.endDate, prevStart: null, prevEnd: null };
    }
    const m = localMonthStr(refDateStr);
    const cur = monthBounds(m);
    const prev = monthBounds(shiftMonth(m, -1));
    return { start: cur.start, end: cur.end, prevStart: prev.start, prevEnd: prev.end };
  }

  function evaluateBudgets(state, refDateStr = localDateStr()) {
    const weekStart = state.settings.weekStart ?? 1;
    const refMonth = localMonthStr(refDateStr);
    const mBounds = monthBounds(refMonth);
    const monthPlanned = plannerSummary(state, refMonth).catComparison;
    const plannedMap = new Map(monthPlanned.map(x => [x.categoryId, x.planned]));

    const items = state.budgets.map(b => {
      const bounds = budgetPeriodBounds(b, refDateStr, weekStart);
      const spent = sumMoney(
        state.transactions.filter(t => t.type === "Expense" && t.categoryId === b.categoryId && t.date >= bounds.start && t.date <= bounds.end),
        t => t.amount
      );
      let rolloverAmt = 0;
      if (b.rollover && bounds.prevStart && bounds.prevEnd) {
        const prevSpent = sumMoney(
          state.transactions.filter(t => t.type === "Expense" && t.categoryId === b.categoryId && t.date >= bounds.prevStart && t.date <= bounds.prevEnd),
          t => t.amount
        );
        const diff = fromCents(toCents(b.amount) - toCents(prevSpent));
        if (diff > 0) rolloverAmt = diff;
      }
      const effectiveBudget = fromCents(toCents(b.amount) + toCents(rolloverAmt));
      const remaining = fromCents(toCents(effectiveBudget) - toCents(spent));
      const pct = effectiveBudget > 0 ? round2((spent / effectiveBudget) * 100) : 0;
      const status = pct >= 100 ? "over" : (pct >= 75 ? "warn" : "ok");
      const planned = b.period === "monthly" ? (plannedMap.get(b.categoryId) || 0) : 0;
      return {
        budget: b,
        categoryName: catName(state, b.categoryId),
        bounds,
        baseBudget: round2(b.amount),
        rolloverAmt,
        effectiveBudget,
        spent,
        remaining,
        pct,
        status,
        planned
      };
    });

    // Overall monthly budget (explicit setting or sum of monthly budgets)
    const monthExpenses = sumMoney(
      txInRange(state.transactions, mBounds.start, mBounds.end).filter(t => t.type === "Expense"),
      t => t.amount
    );
    const configuredOverall = round2(state.settings.overallMonthlyBudget || 0);
    const sumMonthlyBudgets = sumMoney(items.filter(x => x.budget.period === "monthly"), x => x.effectiveBudget);
    const overallBudget = configuredOverall > 0 ? configuredOverall : sumMonthlyBudgets;
    const overallRemaining = fromCents(toCents(overallBudget) - toCents(monthExpenses));
    const overallPct = overallBudget > 0 ? round2((monthExpenses / overallBudget) * 100) : 0;

    return {
      items,
      overallBudget,
      overallBudgetConfigured: configuredOverall > 0,
      overallSpent: monthExpenses,
      overallRemaining,
      overallPct,
      overallStatus: overallBudget <= 0 ? "none" : (overallPct >= 100 ? "over" : overallPct >= 75 ? "warn" : "ok")
    };
  }

  // ---------- Quantity & Consumption Planner Engine ----------
  function qtyPeriodBounds(plan, refDateStr, weekStart = 1) {
    if (plan.frequency === "daily") {
      return {
        start: refDateStr, end: refDateStr,
        prevStart: addDays(refDateStr, -1), prevEnd: addDays(refDateStr, -1),
        label: refDateStr
      };
    }
    if (plan.frequency === "weekly") {
      const cur = weekBounds(refDateStr, weekStart);
      const prev = weekBounds(addDays(cur.start, -1), weekStart);
      return { start: cur.start, end: cur.end, prevStart: prev.start, prevEnd: prev.end, label: `${cur.start} – ${cur.end}` };
    }
    if (plan.frequency === "custom") {
      const step = Math.max(1, Number(plan.customDays) || 7);
      const base = parseDate(plan.startDate || refDateStr);
      const ref = parseDate(refDateStr);
      const diffDays = Math.floor((ref - base) / 86400000);
      const idx = Math.floor(diffDays / step);
      const start = addDays(plan.startDate || refDateStr, idx * step);
      const end = addDays(start, step - 1);
      const prevStart = addDays(start, -step);
      const prevEnd = addDays(start, -1);
      return { start, end, prevStart, prevEnd, label: `${start} – ${end}` };
    }
    const m = localMonthStr(refDateStr);
    const cur = monthBounds(m);
    const prev = monthBounds(shiftMonth(m, -1));
    return { start: cur.start, end: cur.end, prevStart: prev.start, prevEnd: prev.end, label: m };
  }

  function evaluateQtyPlan(plan, allLogs, refDateStr = localDateStr(), weekStart = 1) {
    const logs = allLogs.filter(l => l.planId === plan.id);
    const bounds = qtyPeriodBounds(plan, refDateStr, weekStart);
    const unit = plan.unit;
    const mode = plan.trackingMode || "both"; // "both" | "purchase" | "consumption"

    const sumLogs = (list) => {
      let buyQty = 0, consQty = 0, costCents = 0, buyCount = 0, consCount = 0;
      list.forEach(l => {
        const conv = convertUnit(l.qty, l.unit, unit);
        const q = conv.ok ? conv.value : 0;
        if (l.kind === "consumption") {
          consQty += q;
          consCount++;
        } else {
          buyQty += q;
          costCents += toCents(l.actualCost || 0);
          buyCount++;
        }
      });
      return {
        buyQty: round3(buyQty),
        consQty: round3(consQty),
        actualCost: fromCents(costCents),
        buyCount,
        consCount
      };
    };

    const periodLogs = logs.filter(l => l.date >= bounds.start && l.date <= bounds.end);
    const cur = sumLogs(periodLogs);

    // Cumulative stock (all history up to bounds.end so stock carries accurately across periods!)
    const allUpToEnd = sumLogs(logs.filter(l => l.date <= bounds.end));
    const availableStock = round3(allUpToEnd.buyQty - allUpToEnd.consQty);

    // Optional carry-forward from immediately preceding period (only if plan existed then)
    let carryQty = 0;
    let carryBudget = 0;
    if (plan.carryForward && (!plan.startDate || bounds.prevEnd >= plan.startDate)) {
      const prevLogs = logs.filter(l => l.date >= bounds.prevStart && l.date <= bounds.prevEnd);
      const prev = sumLogs(prevLogs);
      const usedQty = mode === "consumption" ? prev.consQty : prev.buyQty;
      const diffQty = round3((Number(plan.plannedQty) || 0) - usedQty);
      if (diffQty > 0) carryQty = diffQty;
      const diffBudget = fromCents(toCents(plan.plannedBudget || 0) - toCents(prev.actualCost));
      if (diffBudget > 0) carryBudget = diffBudget;
    }

    const baseQty = round3(plan.plannedQty || 0);
    const effectiveQty = round3(baseQty + carryQty);
    const baseBudget = round2(plan.plannedBudget || 0);
    const effectiveBudget = fromCents(toCents(baseBudget) + toCents(carryBudget));

    const estUnitPrice = baseQty > 0 ? round2(baseBudget / baseQty) : 0;
    const actualUnitPrice = cur.buyQty > 0 ? round2(cur.actualCost / cur.buyQty) : 0;

    // For "purchase" or "both", budget remaining & primary qty remaining reflect purchases
    // For "consumption", qty remaining reflects consumption and estimated consumed cost uses actual avg or est price
    const trackedQty = mode === "consumption" ? cur.consQty : cur.buyQty;
    const qtyRemaining = round3(Math.max(0, effectiveQty - trackedQty));
    const qtyOverrun = trackedQty > effectiveQty ? round3(trackedQty - effectiveQty) : 0;
    const qtyProgressPct = effectiveQty > 0 ? round2((trackedQty / effectiveQty) * 100) : 0;

    const consProgressPct = effectiveQty > 0 ? round2((cur.consQty / effectiveQty) * 100) : 0;
    const consRemaining = round3(Math.max(0, effectiveQty - cur.consQty));

    const effectiveSpent = mode === "consumption" && cur.buyQty === 0
      ? round2(cur.consQty * estUnitPrice)
      : cur.actualCost;
    const budgetRemaining = fromCents(toCents(effectiveBudget) - toCents(cur.actualCost));
    const budgetProgressPct = effectiveBudget > 0 ? round2((cur.actualCost / effectiveBudget) * 100) : 0;
    const budgetOverrun = cur.actualCost > effectiveBudget ? fromCents(toCents(cur.actualCost) - toCents(effectiveBudget)) : 0;

    return {
      plan,
      bounds,
      mode,
      baseQty,
      carryQty,
      effectiveQty,
      baseBudget,
      carryBudget,
      effectiveBudget,
      estUnitPrice,
      actualUnitPrice,
      purchasedQty: cur.buyQty,
      consumedQty: cur.consQty,
      purchaseCount: cur.buyCount,
      consumptionCount: cur.consCount,
      actualCost: cur.actualCost,
      effectiveSpent,
      trackedQty,
      qtyRemaining,
      qtyOverrun,
      qtyProgressPct,
      consProgressPct,
      consRemaining,
      availableStock,
      budgetRemaining,
      budgetOverrun,
      budgetProgressPct,
      isOverQty: qtyOverrun > 0,
      isOverBudget: budgetOverrun > 0,
      periodLogs: periodLogs.slice().sort((a, b) => b.date.localeCompare(a.date)),
      allLogs: logs.slice().sort((a, b) => b.date.localeCompare(a.date))
    };
  }

  function shiftQtyRefDate(plan, refDateStr, delta) {
    if (plan.frequency === "daily") return addDays(refDateStr, delta);
    if (plan.frequency === "weekly") return addDays(refDateStr, delta * 7);
    if (plan.frequency === "custom") return addDays(refDateStr, delta * Math.max(1, Number(plan.customDays) || 7));
    const m = shiftMonth(localMonthStr(refDateStr), delta);
    return m + "-01";
  }

  // ---------- Calendar Day Map ----------
  function calendarMonthData(state, monthStr) {
    const { start, end } = monthBounds(monthStr);
    const txs = txInRange(state.transactions, start, end);
    const byDay = new Map();
    txs.forEach(t => {
      const entry = byDay.get(t.date) || { date: t.date, income: 0, expense: 0, transfer: 0, txs: [] };
      const c = toCents(t.amount);
      if (t.type === "Income") entry.income += c;
      else if (t.type === "Expense") entry.expense += c;
      else entry.transfer += c;
      entry.txs.push(t);
      byDay.set(t.date, entry);
    });
    const expDays = [];
    byDay.forEach(v => {
      v.income = fromCents(v.income);
      v.expense = fromCents(v.expense);
      v.transfer = fromCents(v.transfer);
      v.txs.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      if (v.expense > 0) expDays.push(v.expense);
    });
    const avgExp = expDays.length ? sumMoney(expDays) / expDays.length : 0;
    const maxExp = expDays.length ? Math.max(...expDays) : 0;
    const dailyLimit = Number(state.settings.dailySpendLimit) || 0;

    function levelFor(exp) {
      if (!exp || exp <= 0) return 0;
      const ref = dailyLimit > 0 ? dailyLimit : Math.max(avgExp, 1);
      if (dailyLimit > 0) {
        if (exp > dailyLimit) return 3;
        if (exp >= dailyLimit * 0.65) return 2;
        return 1;
      }
      if (exp >= ref * 1.4 && maxExp > avgExp) return 3;
      if (exp >= ref * 0.75) return 2;
      return 1;
    }

    return { month: monthStr, start, end, byDay, avgExp: round2(avgExp), maxExp: round2(maxExp), dailyLimit, levelFor };
  }

  root.LedgerCalcs = {
    computeAccountBalances, totalBalance, netWorthSummary,
    catMap, accMap, catName, accName,
    txInRange, summarizeTx, categoryTotals,
    monthlySeries, dailySeriesForRange, weeklySeriesForRange, yearlySeries,
    planActiveOn, planDailyEquivalent, planOccurrencesInRange, nextDueDateForPlan, plannerSummary,
    budgetPeriodBounds, evaluateBudgets,
    qtyPeriodBounds, evaluateQtyPlan, shiftQtyRefDate,
    calendarMonthData
  };
})(typeof window !== "undefined" ? window : globalThis);
