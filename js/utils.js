/* Shared utilities: local dates, exact money math, unit conversions, escaping, CSV, SVG icons */
(function (root) {
  "use strict";

  const PALETTE = [
    "#635bff", "#0f9f7f", "#d98218", "#dc4c5d",
    "#2f7dd1", "#9b59b6", "#16a085", "#e67e22",
    "#3b82f6", "#ec4899", "#65a30d", "#64748b"
  ];

  // ---------- IDs & Escaping ----------
  function uid() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    return "id_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 10);
  }

  function esc(v) {
    return String(v ?? "").replace(/[&<>"']/g, ch => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[ch]));
  }

  // ---------- Exact Money Math (integer minor units / cents-paise) ----------
  function toCents(n) {
    const x = Number(n);
    if (!Number.isFinite(x)) return 0;
    return Math.round((x + Number.EPSILON) * 100);
  }

  function fromCents(c) {
    return Math.round(c) / 100;
  }

  function round2(n) {
    return fromCents(toCents(n));
  }

  function round3(n) {
    const x = Number(n);
    if (!Number.isFinite(x)) return 0;
    return Math.round((x + Number.EPSILON) * 1000) / 1000;
  }

  function sumMoney(arr, getter) {
    let totalCents = 0;
    for (let i = 0; i < arr.length; i++) {
      totalCents += toCents(getter ? getter(arr[i]) : arr[i]);
    }
    return fromCents(totalCents);
  }

  const CURRENCY_LOCALES = {
    INR: "en-IN", USD: "en-US", EUR: "de-DE", GBP: "en-GB",
    AUD: "en-AU", CAD: "en-CA", JPY: "ja-JP"
  };
  const CURRENCY_SYMBOLS = {
    INR: "₹", USD: "$", EUR: "€", GBP: "£", AUD: "A$", CAD: "C$", JPY: "¥"
  };

  function currencySymbol(code) {
    return CURRENCY_SYMBOLS[code] || code || "₹";
  }

  function fmtMoney(n, code = "INR", opts = {}) {
    const val = round2(n);
    const cur = CURRENCY_LOCALES[code] ? code : "INR";
    const locale = CURRENCY_LOCALES[cur] || "en-IN";
    const hasFraction = Math.abs(val - Math.trunc(val)) > 0.001;
    const minF = opts.exact ? 2 : (hasFraction ? 2 : 0);
    const maxF = opts.exact ? 2 : (cur === "JPY" ? 0 : 2);
    try {
      return new Intl.NumberFormat(locale, {
        style: "currency",
        currency: cur,
        minimumFractionDigits: minF,
        maximumFractionDigits: maxF
      }).format(val);
    } catch {
      return currencySymbol(cur) + val.toFixed(minF);
    }
  }

  function fmtCompact(n, code = "INR") {
    const val = round2(n);
    const sym = currencySymbol(code);
    const abs = Math.abs(val);
    const sign = val < 0 ? "-" : "";
    if (code === "INR") {
      if (abs >= 1e7) return `${sign}${sym}${(abs / 1e7).toFixed(1)}Cr`;
      if (abs >= 1e5) return `${sign}${sym}${(abs / 1e5).toFixed(1)}L`;
      if (abs >= 1e3) return `${sign}${sym}${(abs / 1e3).toFixed(abs >= 1e4 ? 0 : 1)}k`;
    } else {
      if (abs >= 1e6) return `${sign}${sym}${(abs / 1e6).toFixed(1)}M`;
      if (abs >= 1e3) return `${sign}${sym}${(abs / 1e3).toFixed(abs >= 1e4 ? 0 : 1)}k`;
    }
    return `${sign}${sym}${abs % 1 ? abs.toFixed(1) : Math.round(abs)}`;
  }

  // ---------- Timezone-safe Local Date Helpers ----------
  function pad2(n) { return String(n).padStart(2, "0"); }

  function localDateStr(date = new Date()) {
    const d = date instanceof Date ? date : parseDate(date);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function localMonthStr(date = new Date()) {
    const d = date instanceof Date ? date : parseDate(date);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
  }

  function parseDate(str) {
    if (str instanceof Date) return new Date(str.getFullYear(), str.getMonth(), str.getDate());
    if (typeof str === "string") {
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(str);
      if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      const ym = /^(\d{4})-(\d{2})$/.exec(str);
      if (ym) return new Date(Number(ym[1]), Number(ym[2]) - 1, 1);
    }
    const d = new Date(str);
    return Number.isNaN(d.getTime()) ? new Date() : new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function isValidDateStr(s) {
    if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const d = parseDate(s);
    return localDateStr(d) === s;
  }

  function addDays(dateStr, delta) {
    const d = parseDate(dateStr);
    d.setDate(d.getDate() + delta);
    return localDateStr(d);
  }

  function shiftMonth(monthStr, delta) {
    const [y, m] = monthStr.split("-").map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return localMonthStr(d);
  }

  function daysInMonth(monthStr) {
    const [y, m] = monthStr.split("-").map(Number);
    return new Date(y, m, 0).getDate();
  }

  function monthBounds(monthStr) {
    return {
      start: `${monthStr}-01`,
      end: `${monthStr}-${pad2(daysInMonth(monthStr))}`
    };
  }

  function weekBounds(dateStr, weekStart = 0) {
    // weekStart: 0 = Sun, 1 = Mon
    const d = parseDate(dateStr);
    const diff = (d.getDay() - weekStart + 7) % 7;
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - diff);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    return { start: localDateStr(start), end: localDateStr(end) };
  }

  function fmtDate(dateStr, opts) {
    if (!dateStr) return "—";
    const d = parseDate(dateStr);
    return d.toLocaleDateString("en-IN", opts || { day: "numeric", month: "short", year: "numeric" });
  }

  function fmtMonth(monthStr, opts) {
    const d = parseDate(monthStr + "-01");
    return d.toLocaleDateString("en-IN", opts || { month: "long", year: "numeric" });
  }

  // ---------- Measurement Unit Conversions ----------
  const UNITS = {
    kg:    { label: "kg",     family: "weight", factor: 1000, step: 0.01 },
    g:     { label: "g",      family: "weight", factor: 1,    step: 1 },
    l:     { label: "L",      family: "volume", factor: 1000, step: 0.01 },
    ml:    { label: "ml",     family: "volume", factor: 1,    step: 1 },
    pcs:   { label: "pcs",    family: "count",  factor: 1,    step: 1 },
    dozen: { label: "dozen",  family: "count",  factor: 12,   step: 0.5 },
    pack:  { label: "packet", family: "pack",   factor: 1,    step: 1 },
    custom:{ label: "unit",   family: "custom", factor: 1,    step: 0.1 }
  };

  function unitFamily(unit) {
    return UNITS[unit]?.family || "custom";
  }

  function unitLabel(unit, customLabel) {
    if (unit === "custom" && customLabel) return customLabel;
    return UNITS[unit]?.label || unit || "unit";
  }

  function compatibleUnits(baseUnit) {
    const fam = unitFamily(baseUnit);
    if (fam === "weight") return ["kg", "g"];
    if (fam === "volume") return ["l", "ml"];
    if (fam === "count") return ["pcs", "dozen"];
    return [baseUnit];
  }

  function convertUnit(qty, fromUnit, toUnit) {
    const val = Number(qty);
    if (!Number.isFinite(val)) return { ok: false, error: "Invalid quantity" };
    if (fromUnit === toUnit) return { ok: true, value: val };
    const f = UNITS[fromUnit];
    const t = UNITS[toUnit];
    if (!f || !t || f.family !== t.family || f.family === "custom") {
      return {
        ok: false,
        error: `Incompatible unit: cannot convert ${unitLabel(fromUnit)} to ${unitLabel(toUnit)}.`
      };
    }
    const base = val * f.factor;
    return { ok: true, value: base / t.factor };
  }

  function fmtQty(qty, unit, customLabel) {
    const v = round3(qty);
    const num = Number.isInteger(v) ? String(v) : String(v).replace(/(\.\d*?[1-9])0+$/, "$1");
    return `${num} ${unitLabel(unit, customLabel)}`;
  }

  // ---------- Downloads & CSV (supports Browser + Capacitor Android APK) ----------
  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = String(reader.result || "");
        const idx = res.indexOf(",");
        resolve(idx >= 0 ? res.slice(idx + 1) : res);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  function downloadBlob(blob, filename) {
    const cap = root.Capacitor;
    const isNative = !!(cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform());
    if (isNative && cap.Plugins && cap.Plugins.Filesystem && cap.Plugins.Share) {
      blobToBase64(blob)
        .then(data => cap.Plugins.Filesystem.writeFile({
          path: filename,
          data,
          directory: "CACHE",
          recursive: true
        }))
        .then(res => cap.Plugins.Share.share({
          title: filename,
          url: res.uri,
          dialogTitle: "Save or share " + filename
        }))
        .catch((err) => {
          const msg = String(err?.message || err || "");
          if (/cancel/i.test(msg)) return;
          fallbackAnchorDownload(blob, filename);
        });
      return;
    }
    fallbackAnchorDownload(blob, filename);
  }

  function fallbackAnchorDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function toCsvCell(v) {
    const s = String(v ?? "");
    return `"${s.replace(/"/g, '""')}"`;
  }

  function exportCsv(filename, headers, rows) {
    const lines = [headers.map(toCsvCell).join(",")];
    rows.forEach(r => lines.push(r.map(toCsvCell).join(",")));
    downloadBlob(new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }), filename);
  }

  // ---------- Minimal Crisp SVG Icons ----------
  const ICONS = {
    dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
    tx: '<path d="M7 16V4m0 0L3 8m4-4l4 4M17 8v12m0 0l4-4m-4 4l-4-4"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    planner: '<path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M9 12h6M9 16h4"/>',
    scale: '<path d="M12 3v18M5 8h14M6 8l-3 7a3 3 0 006 0L6 8zm12 0l-3 7a3 3 0 006 0l-3-7z"/>',
    budget: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    wallet: '<path d="M21 7H5a2 2 0 01-2-2 2 2 0 012-2h14v4m0 0a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V5"/><circle cx="17" cy="13" r="1.2"/>',
    networth: '<path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>',
    goal: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
    analytics: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 01-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 010 4h-.09c-.658.003-1.25.396-1.51 1z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
    moon: '<path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/>',
    download: '<path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
    upload: '<path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
    edit: '<path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.12 2.12 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/>',
    trash: '<path d="M3 6h18M8 6V4a1 1 0 011-1h6a1 1 0 011 1v2m3 0v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6h14z"/>',
    menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
    x: '<path d="M18 6L6 18M6 6l12 12"/>',
    chevLeft: '<path d="M15 18l-6-6 6-6"/>',
    chevRight: '<path d="M9 18l6-6-6-6"/>',
    up: '<path d="M7 17L17 7M7 7h10v10"/>',
    down: '<path d="M7 7l10 10M17 7v10H7"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    check: '<path d="M20 6L9 17l-5-5"/>',
    alert: '<path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0zM12 9v4M12 17h.01"/>',
    brand: '<path d="M4 6h16M4 12h10M4 18h16"/><circle cx="18" cy="12" r="2.2"/>'
  };

  function icon(name, size = 18) {
    const body = ICONS[name] || ICONS.dashboard;
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }

  root.LedgerUtils = {
    PALETTE, uid, esc, toCents, fromCents, round2, round3, sumMoney,
    currencySymbol, fmtMoney, fmtCompact,
    localDateStr, localMonthStr, parseDate, isValidDateStr, addDays, shiftMonth,
    daysInMonth, monthBounds, weekBounds, fmtDate, fmtMonth,
    UNITS, unitFamily, unitLabel, compatibleUnits, convertUnit, fmtQty,
    downloadBlob, exportCsv, icon
  };
})(typeof window !== "undefined" ? window : globalThis);
