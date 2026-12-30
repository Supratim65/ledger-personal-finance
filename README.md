# Ledger — Personal Finance & Smart Budget Management System

A complete, offline-first personal finance, expense planner, quantity & consumption tracker, and budgeting web app built with vanilla HTML/CSS/JavaScript and **IndexedDB** — zero external CDNs, zero backend, zero build step required.

---

## Quick Start (Run Locally)

1. Make sure **Python 3** is installed.
2. Open a terminal inside this folder and run:
   ```powershell
   python serve.py
   ```
   *(Or use `py -m http.server 8000` / `python3 -m http.server 8000`.)*
3. Open **http://localhost:8000** in Chrome, Edge, or Firefox.

> **Important:** Always open Ledger at the **exact same address and port** (`http://localhost:8000`) in the same browser profile. Opening `index.html` directly, switching ports, or using another browser creates a separate IndexedDB database.

---

## Offline Functionality (PWA)

- On your first visit over `http://localhost:8000` (or HTTPS), the Service Worker (`sw.js`) caches all app assets locally.
- After that first load, **Ledger works completely offline** — even with the internet disconnected or `serve.py` stopped.
- All charts, icons, styles, and scripts are bundled locally with **no external CDN dependencies**.
- In Chrome or Edge, click the **Install** icon in the address bar to install Ledger as a standalone desktop/mobile app.

---

## Where Your Data Is Stored

- **Primary database:** Browser **IndexedDB** (`ledger_finance_db`, version 1) stored on your computer inside your browser profile.
- **Object stores:** `transactions`, `accounts`, `categories`, `budgets`, `plans`, `qtyPlans`, `qtyLogs`, `goals`, `assets`, `liabilities`, and `settings`.
- **Automatic persistence:** Every create, edit, or delete saves immediately to IndexedDB. Data survives:
  - Browser refreshes
  - Closing and reopening the browser
  - Restarting your computer
  - Stopping and restarting `serve.py`
- **Legacy migration:** If you previously used the older single-file Ledger (`localStorage["ledgerDB"]`), your records are automatically migrated to IndexedDB on first load.
- **Important note on local files:** For security, browsers cannot silently overwrite an arbitrary JSON file on your disk without permission. IndexedDB handles automatic local persistence; use **Backup & Restore** to keep portable JSON copies on disk.
- **Warning:** Clearing browser site data or using incognito/private mode deletes IndexedDB data. Back up regularly!

---

## Backup & Restore

- **JSON Backup:** Click **Backup** in the top bar or **Settings → Backup JSON** to download a complete snapshot of all 11 IndexedDB stores.
- **Save Backup to Chosen File:** On Chromium browsers supporting the File System Access API, Settings offers **Choose file…** so you can manually save a JSON backup to a file you pick.
- **JSON Restore:** Go to **Settings → Restore**. Ledger validates the JSON structure, checks transaction amounts/dates, supports both v2 backups and legacy v1 `ledgerDB` backups, previews record counts, lets you download a safety backup first, and **always asks for confirmation** before replacing existing records.
- **CSV Exports:** Export spreadsheets for:
  - Transactions (`Transactions → Export CSV` or Settings)
  - Quantity & Consumption logs (`Quantity Planner → Export Logs CSV` or Settings)
  - Monthly Expense Plans (`Expense Planner → Export CSV`)
  - 12-Month Analytics Report (`Analytics → Export Report CSV`)

---

## Included Features

1. **Dashboard** — Total balance, monthly income, monthly expenses, remaining budget, savings & savings rate, budget utilisation, 6/12-month Income vs Expenses chart, category donut chart, clickable daily spending chart, recent transactions, budget progress, upcoming planned expenses, and quantity plan progress.
2. **Transactions** — Expense, Income, and Account Transfers with amount, date, category, account, description, merchant/place, tags, and notes. Account balances are **computed dynamically** from `initialBalance + ledger` using account IDs (so renaming accounts never breaks history, and transfers are never counted as income or expense).
3. **Advanced Calendar & Daily Explorer** — Switch between **Calendar View** (color-coded low/moderate/high spending days, today indicator, clickable day detail panel with category breakdown and transactions) and **Daily Expense List** (chronological expandable day cards with Expand All / Collapse All).
4. **Expense Planner** — Define fixed & variable commitments (PG Rent, Gym, Electricity, Mobile/Internet, Groceries, Chicken, Eggs, Soya chunks, Rice, Dal, Vegetables, Supplements, Transport, Personal care, Misc) with Daily/Weekly/Monthly/Custom frequencies, due dates, optional end dates, and Planned vs Actual comparison. Plans never auto-record as transactions until you click **Log** and confirm.
5. **Quantity & Consumption Planner** — Track measurable items (`kg`, `g`, `L`, `ml`, `pcs`, `dozen`, `packet`, or custom units) with automatic compatible unit conversion (`500 g → 0.5 kg`, `500 ml → 0.5 L`), strict unit safety, **logically separate Purchase & Consumption tracking** (with real-time available stock so consumption never double-counts spending), estimated vs actual unit prices, overrun alerts, optional carry-forward rollover, and historical logs.
6. **Budget Management** — Overall monthly budget cap, daily spending limit (used by Calendar heatmap), and Daily/Weekly/Monthly/Custom category budgets with rollover support and approaching (≥75%) / exceeded (≥100%) warnings.
7. **Accounts, Assets, Liabilities & Net Worth** — Multiple accounts with history modal and quick transfer, full CRUD for assets & liabilities, live net worth calculation (`Accounts + Assets − Liabilities`).
8. **Savings Goals** — Progress tracking, quick **Add funds**, and required monthly saving estimate based on target date.
9. **Analytics & Reports** — Custom date ranges plus presets, daily/weekly/monthly/yearly reports, food & grocery spending breakdown, quantity/consumption cost analysis, planned vs actual comparison, and savings trend chart.
10. **Light & Dark Mode** — Defaults to system theme on first visit, toggleable in the top bar or Settings, persisted without flash on reload.
11. **Category Manager** — Add, edit, and delete custom Expense & Income categories with custom colors.

---

## Project Structure

```
ledger-finance-app/
├── index.html              # App shell, theme bootstrap, modal & toast containers
├── manifest.webmanifest    # PWA manifest
├── sw.js                   # Offline-first service worker (caches all local assets)
├── serve.py                # Local HTTP server helper (port 8000)
├── README.md               # Documentation & manual verification guide
├── assets/
│   └── icon.svg            # App icon
├── css/
│   └── app.css             # Complete light/dark design system & responsive layouts
└── js/
    ├── utils.js            # Exact minor-unit money math, local dates, unit conversion, CSV, SVG icons
    ├── db.js               # IndexedDB storage layer, migration, backup validation/restore
    ├── calcs.js            # Pure calculation engine (balances, budgets, planner, quantity, calendar)
    ├── charts.js           # Zero-dependency responsive SVG charts
    ├── views-core.js       # Dashboard, Transactions, Calendar, Accounts, Net Worth
    ├── views-plan.js       # Expense Planner, Quantity Planner, Budgets
    ├── views-insights.js   # Analytics, Goals, Settings & Category Manager
    └── app.js              # Router, forms/validation, theme manager, SW registration
```

---

## Manual Verification Checklist

1. **Persistence & Restart:** Add an expense → refresh browser → stop `serve.py` and restart it → verify the expense remains.
2. **Transfers & Balances:** Create a transfer between two accounts → verify source decreases, destination increases, and neither Dashboard Income nor Expense increases.
3. **Edit/Delete & Rename:** Rename an account → edit/delete an older transaction on it → verify balance stays exact.
4. **Calendar & Daily List:** Click a date with multiple transactions → verify exact day totals & category breakdown → switch to **Daily Expense List** and expand/collapse dates.
5. **Chicken Quantity Test:** Add **Chicken** (`3 kg`, `₹1,000`, `Weekly`, `Purchase & Consumption`) → verify estimated price is `₹333.33/kg`. Log **Purchase** of `1 kg` for `₹333.33` → verify `2 kg` remaining, `₹666.67` remaining, `33.3%` progress, `1 kg` stock. Log **Consumption** of `500 g` → verify stock becomes `0.5 kg` while spending remains `₹333.33` (no double-count).
6. **Incompatible Units:** Try logging `ml` on a `kg` item → verify the unit dropdown restricts/rejects incompatible units.
7. **Backup & Restore:** Export JSON backup → open **Restore** → verify record preview & confirmation modal work before replacing.
8. **Offline Mode:** Stop `serve.py` after loading once → refresh `http://localhost:8000` → verify the app loads and saves new transactions offline.
9. **Themes & Responsive:** Toggle Light/Dark mode across all pages and resize down to mobile width to test bottom nav + **More** drawer.
