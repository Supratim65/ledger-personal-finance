/* Zero-dependency crisp SVG charts with obsidian-emerald fintech styling */
(function (root) {
  "use strict";

  const { esc, fmtMoney, fmtCompact, PALETTE } = root.LedgerUtils;

  function niceMax(val) {
    if (!val || val <= 0) return 100;
    const exp = Math.floor(Math.log10(val));
    const base = Math.pow(10, exp);
    const f = val / base;
    let nice = 1;
    if (f <= 1) nice = 1;
    else if (f <= 2) nice = 2;
    else if (f <= 5) nice = 5;
    else nice = 10;
    return nice * base;
  }

  // Smooth Catmull-Rom -> cubic Bézier path for lush curved trendlines
  function smoothPath(pts) {
    if (pts.length === 0) return "";
    if (pts.length === 1) return `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
    let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[i + 2] || p2;
      const cp1x = p1.x + (p2.x - p0.x) / 6;
      const cp1y = p1.y + (p2.y - p0.y) / 6;
      const cp2x = p2.x - (p3.x - p1.x) / 6;
      const cp2y = p2.y - (p3.y - p1.y) / 6;
      d += ` C${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
    }
    return d;
  }

  /* Hero Income / Cashflow smooth area spline (matches reference emerald curve) */
  function splineAreaChart(data, primaryKey, secondaryKey, currency, opts = {}) {
    if (!data || !data.length) {
      return '<div class="empty"><p>Add transactions to see your trend.</p></div>';
    }
    const W = opts.width || 440;
    const H = opts.height || 156;
    const padL = 16, padR = 16, padT = 30, padB = 26;
    const chartW = W - padL - padR;
    const chartH = H - padT - padB;
    const gradId = `sg_${Math.random().toString(36).slice(2, 8)}`;

    const pVals = data.map(d => Math.max(0, Number(d[primaryKey]) || 0));
    const sVals = secondaryKey ? data.map(d => Math.max(0, Number(d[secondaryKey]) || 0)) : [];
    const maxVal = Math.max(100, ...pVals, ...sVals) * 1.15;

    const toPts = (vals) => vals.map((v, i) => ({
      x: vals.length === 1 ? padL + chartW / 2 : padL + (i / (vals.length - 1)) * chartW,
      y: padT + chartH - (v / maxVal) * chartH,
      v,
      d: data[i]
    }));

    const pPts = toPts(pVals);
    const sPts = sVals.length ? toPts(sVals) : [];
    const baseLineY = padT + chartH;

    const pLine = smoothPath(pPts);
    const pArea = `${pLine} L${pPts[pPts.length - 1].x.toFixed(1)},${baseLineY.toFixed(1)} L${pPts[0].x.toFixed(1)},${baseLineY.toFixed(1)} Z`;

    const sLineSvg = sPts.length
      ? `<path d="${smoothPath(sPts)}" fill="none" stroke="rgba(255,255,255,0.68)" stroke-width="1.6" stroke-linecap="round"/>`
      : "";

    // Highlight peak point
    let peakIdx = 0;
    pVals.forEach((v, i) => { if (v >= pVals[peakIdx]) peakIdx = i; });
    const peak = pPts[peakIdx];
    const peakLabel = `+ ${fmtCompact(peak.v, currency)}`;
    const tipX = Math.max(46, Math.min(W - 46, peak.x));
    const tipY = Math.max(14, peak.y - 16);

    const labelsSvg = pPts.map((p, idx) => {
      const show = data.length <= 7 || idx % 2 === 0 || idx === data.length - 1;
      return show
        ? `<text x="${p.x.toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="11" fill="var(--muted)" font-weight="500">${esc(p.d.label)}</text>`
        : "";
    }).join("");

    const hoverDots = pPts.map(p =>
      `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="10" fill="transparent"><title>${esc((p.d.fullLabel || p.d.label) + ": " + fmtMoney(p.v, currency))}</title></circle>`
    ).join("");

    return `
      <div class="chart-box">
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
          <defs>
            <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#19d36b" stop-opacity="0.72"/>
              <stop offset="68%" stop-color="#0f9f52" stop-opacity="0.28"/>
              <stop offset="100%" stop-color="#0f9f52" stop-opacity="0.02"/>
            </linearGradient>
          </defs>
          <path d="${pArea}" fill="url(#${gradId})"/>
          <path d="${pLine}" fill="none" stroke="#18d166" stroke-width="2.4" stroke-linecap="round"/>
          ${sLineSvg}
          <line x1="${peak.x.toFixed(1)}" y1="${peak.y.toFixed(1)}" x2="${peak.x.toFixed(1)}" y2="${baseLineY.toFixed(1)}" stroke="rgba(255,255,255,0.14)" stroke-dasharray="3 3"/>
          <circle cx="${peak.x.toFixed(1)}" cy="${peak.y.toFixed(1)}" r="5.5" fill="#131816" stroke="#ffffff" stroke-width="2.5"/>
          <text x="${tipX.toFixed(1)}" y="${tipY.toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="var(--ink)">${esc(peakLabel)}</text>
          ${hoverDots}
          ${labelsSvg}
        </svg>
      </div>`;
  }

  /* Compact glowing donut progress ring (matches middle Income/Expense cards) */
  function progressRing(pct, color = "#18d166", size = 76, stroke = 10) {
    const safePct = Math.max(0, Math.min(100, Number(pct) || 0));
    const r = (size - stroke) / 2;
    const circ = 2 * Math.PI * r;
    const dash = (safePct / 100) * circ;
    return `
      <div class="ring-wrap" style="width:${size}px;height:${size}px">
        <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">
          <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="${stroke}"/>
          <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round"
            stroke-dasharray="${dash.toFixed(2)} ${circ.toFixed(2)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
        </svg>
        <span class="ring-label">${Math.round(safePct)}%</span>
      </div>`;
  }

  /* Capsule range chart on thin vertical stems (matches Savings card) */
  function capsuleRangeChart(data, currency) {
    const W = 280, H = 92;
    const list = (data && data.length) ? data.slice(-7) : [{ label: "—", net: 0, expense: 0, income: 0 }];
    const maxAbs = Math.max(100, ...list.map(d => Math.max(Math.abs(d.savings || 0), Math.abs(d.income || 0), Math.abs(d.expense || 0))));
    const slotW = W / list.length;

    const bars = list.map((d, idx) => {
      const cx = idx * slotW + slotW / 2;
      const val = Number(d.savings ?? ((d.income || 0) - (d.expense || 0)));
      const norm = Math.min(1, Math.abs(val) / maxAbs);
      const barH = Math.max(14, norm * 58);
      const y = val >= 0 ? (H / 2 + 8 - barH) : (H / 2 - 8);
      const clampedY = Math.max(6, Math.min(H - 6 - barH, y));
      const color = idx % 2 === 0 ? "#18d166" : "#aef7c8";
      const title = `${d.fullLabel || d.label}: ${fmtMoney(val, currency)}`;
      return `
        <line x1="${cx.toFixed(1)}" y1="4" x2="${cx.toFixed(1)}" y2="${H - 4}" stroke="rgba(255,255,255,0.12)" stroke-width="1.2"/>
        <rect x="${(cx - 5).toFixed(1)}" y="${clampedY.toFixed(1)}" width="10" height="${barH.toFixed(1)}" rx="5" fill="${val >= 0 ? color : "#ff7f73"}" opacity="0.95">
          <title>${esc(title)}</title>
        </rect>`;
    }).join("");

    return `<div class="chart-box"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${bars}</svg></div>`;
  }

  /* Tall rounded vertical pill bars with highlighted WHITE peak bar (matches Expenses card) */
  function pillBarChart(data, valueKey, currency, opts = {}) {
    if (!data || !data.length) {
      return '<div class="empty"><p>No expense data yet.</p></div>';
    }
    const W = opts.width || 300;
    const H = opts.height || 176;
    const padX = 16, padT = 36, padB = 10;
    const chartH = H - padT - padB;
    const vals = data.map(d => Math.max(0, Number(d[valueKey]) || 0));
    const maxVal = Math.max(1, ...vals);
    let peakIdx = 0;
    vals.forEach((v, i) => { if (v >= vals[peakIdx]) peakIdx = i; });

    const slotW = (W - padX * 2) / data.length;
    const barW = Math.max(14, Math.min(26, slotW * 0.56));

    const bars = data.map((d, idx) => {
      const val = vals[idx];
      const h = val > 0 ? Math.max(22, (val / maxVal) * chartH) : 14;
      const x = padX + idx * slotW + (slotW - barW) / 2;
      const y = H - padB - h;
      const isPeak = idx === peakIdx && val > 0;
      const fill = val === 0 ? "rgba(255,255,255,0.08)" : (isPeak ? "#ffffff" : "#18d166");
      const title = `${d.fullLabel || d.label}: ${fmtMoney(val, currency)}`;
      const attr = d.date ? `data-act="jump-cal-date" data-date="${esc(d.date)}" style="cursor:pointer"` : "";
      let peakBadge = "";
      if (isPeak) {
        const cx = x + barW / 2;
        const badgeText = fmtCompact(val, currency);
        const bw = Math.max(54, badgeText.length * 7.2 + 16);
        const bx = Math.max(4, Math.min(W - bw - 4, cx - bw / 2));
        peakBadge = `
          <circle cx="${cx.toFixed(1)}" cy="${(y - 10).toFixed(1)}" r="5" fill="#131816" stroke="#ffffff" stroke-width="2.2"/>
          <rect x="${bx.toFixed(1)}" y="${Math.max(2, y - 34).toFixed(1)}" width="${bw}" height="20" rx="10" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.2)"/>
          <text x="${(bx + bw / 2).toFixed(1)}" y="${Math.max(16, y - 20).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#ffffff">${esc(badgeText)}</text>`;
      }
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="${(barW / 2).toFixed(1)}" fill="${fill}" ${attr}><title>${esc(title)}</title></rect>${peakBadge}`;
    }).join("");

    return `<div class="chart-box"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${bars}</svg></div>`;
  }

  function groupedBarChart(data, series, currency, opts = {}) {
    if (!data || !data.length) {
      return '<div class="empty"><p>No data for this period.</p></div>';
    }
    const W = opts.width || 640;
    const H = opts.height || 220;
    const padL = 54, padR = 14, padT = 14, padB = 30;
    const chartW = W - padL - padR;
    const chartH = H - padT - padB;

    let maxVal = 0;
    data.forEach(d => series.forEach(s => { if ((d[s.key] || 0) > maxVal) maxVal = d[s.key] || 0; }));
    maxVal = niceMax(maxVal * 1.08);

    const gridSteps = 4;
    let gridSvg = "";
    for (let i = 0; i <= gridSteps; i++) {
      const val = (maxVal / gridSteps) * i;
      const y = padT + chartH - (i / gridSteps) * chartH;
      gridSvg += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--line)" stroke-dasharray="${i === 0 ? "" : "3 3"}"/>`;
      gridSvg += `<text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10.5" fill="var(--muted)">${esc(fmtCompact(val, currency))}</text>`;
    }

    const slotW = chartW / data.length;
    const innerPad = Math.max(4, slotW * 0.22);
    const barGap = 3;
    const barW = Math.max(4, Math.min(26, (slotW - innerPad - barGap * (series.length - 1)) / series.length));
    const groupW = barW * series.length + barGap * (series.length - 1);

    let barsSvg = "";
    data.forEach((d, idx) => {
      const cx = padL + idx * slotW + slotW / 2;
      const startX = cx - groupW / 2;
      series.forEach((s, si) => {
        const val = Math.max(0, Number(d[s.key]) || 0);
        const h = maxVal > 0 ? (val / maxVal) * chartH : 0;
        const x = startX + si * (barW + barGap);
        const y = padT + chartH - h;
        const title = `${d.fullLabel || d.label} · ${s.name}: ${fmtMoney(val, currency)}`;
        barsSvg += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(val > 0 ? 2 : 0, h).toFixed(1)}" rx="5" fill="${s.color}" opacity="0.94"><title>${esc(title)}</title></rect>`;
      });
      const showLabel = data.length <= 14 || idx % Math.ceil(data.length / 10) === 0 || idx === data.length - 1;
      if (showLabel) {
        barsSvg += `<text x="${cx.toFixed(1)}" y="${H - 9}" text-anchor="middle" font-size="10.5" fill="var(--muted)">${esc(d.label)}</text>`;
      }
    });

    const legend = series.map(s => `<span><i class="dot" style="background:${s.color}"></i>${esc(s.name)}</span>`).join("");
    return `<div class="chart-box"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${gridSvg}${barsSvg}</svg></div>${opts.hideLegend ? "" : `<div class="chart-legend">${legend}</div>`}`;
  }

  function singleBarChart(data, valueKey, color, currency, opts = {}) {
    if (!data || !data.length) return '<div class="empty"><p>No spending data yet.</p></div>';
    const W = opts.width || 640;
    const H = opts.height || 175;
    const padL = 50, padR = 10, padT = 12, padB = 28;
    const chartW = W - padL - padR;
    const chartH = H - padT - padB;
    const maxVal = niceMax(Math.max(...data.map(d => Number(d[valueKey]) || 0)) * 1.1 || 100);

    let gridSvg = "";
    for (let i = 0; i <= 3; i++) {
      const val = (maxVal / 3) * i;
      const y = padT + chartH - (i / 3) * chartH;
      gridSvg += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--line)" stroke-dasharray="${i === 0 ? "" : "3 3"}"/>`;
      gridSvg += `<text x="${padL - 7}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--muted)">${esc(fmtCompact(val, currency))}</text>`;
    }

    const slotW = chartW / data.length;
    const barW = Math.max(3, Math.min(24, slotW * 0.66));
    let barsSvg = "";
    data.forEach((d, idx) => {
      const val = Math.max(0, Number(d[valueKey]) || 0);
      const h = (val / maxVal) * chartH;
      const x = padL + idx * slotW + (slotW - barW) / 2;
      const y = padT + chartH - h;
      const attr = opts.onClickDate && d.date ? `data-act="jump-cal-date" data-date="${esc(d.date)}" style="cursor:pointer"` : "";
      barsSvg += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(val > 0 ? 2 : 0, h).toFixed(1)}" rx="4" fill="${val > 0 ? color : "var(--bg-elevated)"}" opacity="${val > 0 ? 0.92 : 0.45}" ${attr}><title>${esc((d.fullLabel || d.label || d.date) + ": " + fmtMoney(val, currency))}</title></rect>`;
      const step = data.length > 20 ? 5 : (data.length > 12 ? 2 : 1);
      if (idx % step === 0 || idx === data.length - 1) {
        barsSvg += `<text x="${(x + barW / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="9.5" fill="var(--muted)">${esc(d.label)}</text>`;
      }
    });

    return `<div class="chart-box"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${gridSvg}${barsSvg}</svg></div>`;
  }

  function areaLineChart(data, valueKey, color, currency, opts = {}) {
    if (!data || data.length < 1) return '<div class="empty"><p>No trend data yet.</p></div>';
    const W = opts.width || 640;
    const H = opts.height || 200;
    const padL = 56, padR = 16, padT = 16, padB = 30;
    const chartW = W - padL - padR;
    const chartH = H - padT - padB;
    const vals = data.map(d => Number(d[valueKey]) || 0);
    const rawMin = Math.min(0, ...vals);
    const rawMax = Math.max(100, ...vals);
    const span = niceMax((rawMax - rawMin) * 1.1 || 100);
    const minVal = rawMin < 0 ? -niceMax(Math.abs(rawMin) * 1.1) : 0;
    const maxVal = minVal + Math.max(span, rawMax - minVal);
    const yFor = v => padT + chartH - ((v - minVal) / (maxVal - minVal || 1)) * chartH;

    let gridSvg = "";
    for (let i = 0; i <= 4; i++) {
      const val = minVal + ((maxVal - minVal) / 4) * i;
      const y = yFor(val);
      gridSvg += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--line)" stroke-dasharray="${val === 0 ? "" : "3 3"}"/>`;
      gridSvg += `<text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--muted)">${esc(fmtCompact(val, currency))}</text>`;
    }

    const pts = data.map((d, i) => {
      const x = data.length === 1 ? padL + chartW / 2 : padL + (i / (data.length - 1)) * chartW;
      const y = yFor(Number(d[valueKey]) || 0);
      return { x, y, d };
    });

    const linePath = smoothPath(pts);
    const zeroY = yFor(0);
    const areaPath = `${linePath} L${pts[pts.length - 1].x.toFixed(1)},${zeroY.toFixed(1)} L${pts[0].x.toFixed(1)},${zeroY.toFixed(1)} Z`;

    const dotsSvg = pts.map((p, idx) => {
      const step = data.length > 14 ? Math.ceil(data.length / 8) : 1;
      const lbl = (idx % step === 0 || idx === pts.length - 1)
        ? `<text x="${p.x.toFixed(1)}" y="${H - 9}" text-anchor="middle" font-size="10" fill="var(--muted)">${esc(p.d.label)}</text>` : "";
      return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4" fill="var(--panel)" stroke="${color}" stroke-width="2.2"><title>${esc((p.d.fullLabel || p.d.label) + ": " + fmtMoney(p.d[valueKey], currency))}</title></circle>${lbl}`;
    }).join("");

    return `<div class="chart-box"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${gridSvg}<path d="${areaPath}" fill="${color}" opacity="0.16"/><path d="${linePath}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>${dotsSvg}</svg></div>`;
  }

  function donutChart(items, total, currency, centerLabel = "spent") {
    const size = 164;
    const stroke = 20;
    const r = (size - stroke) / 2;
    const circ = 2 * Math.PI * r;
    if (!items || !items.length || total <= 0) {
      return `
        <div class="donut-layout">
          <div class="donut-svg-wrap">
            <svg viewBox="0 0 ${size} ${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--bg-elevated)" stroke-width="${stroke}"/></svg>
            <div class="donut-center"><strong>${esc(fmtCompact(0, currency))}</strong><small>${esc(centerLabel)}</small></div>
          </div>
          <div class="cat-breakdown"><p class="muted text-sm">No expenses recorded in this period.</p></div>
        </div>`;
    }

    let offset = 0;
    const arcs = items.slice(0, 8).map((it, i) => {
      const frac = it.amount / total;
      const len = Math.max(0, frac * circ);
      const col = it.color || PALETTE[i % PALETTE.length];
      const arc = `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${col}" stroke-width="${stroke}" stroke-dasharray="${len.toFixed(2)} ${circ.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 ${size / 2} ${size / 2})"><title>${esc(it.name + ": " + fmtMoney(it.amount, currency) + " (" + it.pct + "%)")}</title></circle>`;
      offset += len;
      return arc;
    }).join("");

    const rows = items.slice(0, 6).map((it, i) => `
      <div class="cat-line">
        <div class="cat-line-l">
          <i class="dot" style="background:${it.color || PALETTE[i % PALETTE.length]}"></i>
          <span>${esc(it.name)}</span>
        </div>
        <div class="mono fw-600" style="white-space:nowrap">${esc(fmtMoney(it.amount, currency))} <span class="muted text-xs">${it.pct.toFixed(0)}%</span></div>
      </div>`).join("");

    return `
      <div class="donut-layout">
        <div class="donut-svg-wrap">
          <svg viewBox="0 0 ${size} ${size}">${arcs}</svg>
          <div class="donut-center"><strong>${esc(fmtCompact(total, currency))}</strong><small>${esc(centerLabel)}</small></div>
        </div>
        <div class="cat-breakdown">${rows}${items.length > 6 ? `<div class="muted text-xs mt-12">+${items.length - 6} more categories</div>` : ""}</div>
      </div>`;
  }

  root.LedgerCharts = {
    splineAreaChart,
    progressRing,
    capsuleRangeChart,
    pillBarChart,
    groupedBarChart,
    singleBarChart,
    areaLineChart,
    donutChart
  };
})(typeof window !== "undefined" ? window : globalThis);
