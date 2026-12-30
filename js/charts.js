/* Zero-dependency crisp SVG charts with full light/dark theme support */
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

  function groupedBarChart(data, series, currency, opts = {}) {
    // data: [{ label, fullLabel?, ...keys }], series: [{ key, name, color }]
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
        barsSvg += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(val > 0 ? 2 : 0, h).toFixed(1)}" rx="4" fill="${s.color}" opacity="0.92"><title>${esc(title)}</title></rect>`;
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
      barsSvg += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(val > 0 ? 2 : 0, h).toFixed(1)}" rx="3" fill="${val > 0 ? color : "var(--bg-elevated)"}" opacity="${val > 0 ? 0.9 : 0.45}" ${attr}><title>${esc((d.fullLabel || d.label || d.date) + ": " + fmtMoney(val, currency))}</title></rect>`;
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

    const linePath = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    const zeroY = yFor(0);
    const areaPath = `${linePath} L${pts[pts.length - 1].x.toFixed(1)},${zeroY.toFixed(1)} L${pts[0].x.toFixed(1)},${zeroY.toFixed(1)} Z`;

    const dotsSvg = pts.map((p, idx) => {
      const step = data.length > 14 ? Math.ceil(data.length / 8) : 1;
      const lbl = (idx % step === 0 || idx === pts.length - 1)
        ? `<text x="${p.x.toFixed(1)}" y="${H - 9}" text-anchor="middle" font-size="10" fill="var(--muted)">${esc(p.d.label)}</text>` : "";
      return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.5" fill="var(--panel)" stroke="${color}" stroke-width="2"><title>${esc((p.d.fullLabel || p.d.label) + ": " + fmtMoney(p.d[valueKey], currency))}</title></circle>${lbl}`;
    }).join("");

    return `<div class="chart-box"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${gridSvg}<path d="${areaPath}" fill="${color}" opacity="0.12"/><path d="${linePath}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>${dotsSvg}</svg></div>`;
  }

  function donutChart(items, total, currency, centerLabel = "spent") {
    const size = 164;
    const stroke = 22;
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

  root.LedgerCharts = { groupedBarChart, singleBarChart, areaLineChart, donutChart };
})(typeof window !== "undefined" ? window : globalThis);
