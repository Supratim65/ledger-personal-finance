/* IndexedDB persistence layer, schema defaults, legacy localStorage migration, backup & restore */
(function (root) {
  "use strict";

  const { uid, localDateStr, round2, isValidDateStr, unitLabel } = root.LedgerUtils;

  const DB_NAME = "ledger_finance_db";
  const DB_VERSION = 1;
  const STORES = [
    "transactions",
    "accounts",
    "categories",
    "budgets",
    "plans",
    "qtyPlans",
    "qtyLogs",
    "goals",
    "assets",
    "liabilities",
    "settings"
  ];

  const DEFAULT_CATEGORIES = [
    // Expenses (including user's requested planner items)
    { id: "cat_pg_rent",       name: "PG Rent",          type: "Expense", color: "#635bff" },
    { id: "cat_food",          name: "Food & Dining",    type: "Expense", color: "#dc4c5d" },
    { id: "cat_groceries",     name: "Groceries",        type: "Expense", color: "#0f9f7f" },
    { id: "cat_protein",       name: "Meat, Eggs & Protein", type: "Expense", color: "#e67e22" },
    { id: "cat_vegetables",    name: "Vegetables & Dairy", type: "Expense", color: "#65a30d" },
    { id: "cat_supplements",   name: "Supplements",      type: "Expense", color: "#9b59b6" },
    { id: "cat_gym",           name: "Gym & Fitness",    type: "Expense", color: "#2f7dd1" },
    { id: "cat_electricity",   name: "Electricity",      type: "Expense", color: "#d98218" },
    { id: "cat_recharge",      name: "Mobile & Internet", type: "Expense", color: "#3b82f6" },
    { id: "cat_transport",     name: "Transportation",   type: "Expense", color: "#16a085" },
    { id: "cat_healthcare",    name: "Healthcare",       type: "Expense", color: "#ec4899" },
    { id: "cat_personal",      name: "Personal Care",    type: "Expense", color: "#a855f7" },
    { id: "cat_shopping",      name: "Shopping",         type: "Expense", color: "#f43f5e" },
    { id: "cat_education",     name: "Education",        type: "Expense", color: "#0ea5e9" },
    { id: "cat_entertainment", name: "Entertainment",    type: "Expense", color: "#8b5cf6" },
    { id: "cat_misc",          name: "Miscellaneous",    type: "Expense", color: "#64748b" },
    // Income
    { id: "cat_salary",        name: "Salary",           type: "Income",  color: "#0f9f7f" },
    { id: "cat_freelance",     name: "Freelance",        type: "Income",  color: "#16a085" },
    { id: "cat_business",      name: "Business",         type: "Income",  color: "#2f7dd1" },
    { id: "cat_investments",   name: "Investment Returns", type: "Income", color: "#635bff" },
    { id: "cat_gifts",         name: "Gifts",            type: "Income",  color: "#ec4899" },
    { id: "cat_other_inc",     name: "Other Income",     type: "Income",  color: "#64748b" }
  ];

  const DEFAULT_ACCOUNTS = [
    { id: "acc_cash", name: "Cash", type: "Cash", initialBalance: 0, note: "Cash in hand" },
    { id: "acc_bank", name: "Main Bank", type: "Bank", initialBalance: 0, note: "Primary bank account" },
    { id: "acc_upi",  name: "UPI Wallet", type: "UPI", initialBalance: 0, note: "Daily UPI payments" }
  ];

  const DEFAULT_SETTINGS = {
    currency: "INR",
    theme: "dark", // "dark" | "light" | "system"
    weekStart: 1,    // 1 = Monday, 0 = Sunday
    overallMonthlyBudget: 0,
    dailySpendLimit: 0,
    migratedFromLocalStorage: false,
    schemaVersion: 2
  };

  let idb = null;

  function openDB() {
    if (idb) return Promise.resolve(idb);
    return new Promise((resolve, reject) => {
      if (!root.indexedDB) {
        return reject(new Error("IndexedDB is not supported in this browser."));
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        STORES.forEach(name => {
          if (db.objectStoreNames.contains(name)) return;
          if (name === "settings") {
            db.createObjectStore(name, { keyPath: "key" });
          } else {
            const store = db.createObjectStore(name, { keyPath: "id" });
            if (name === "transactions") {
              store.createIndex("date", "date", { unique: false });
              store.createIndex("type", "type", { unique: false });
              store.createIndex("accountId", "accountId", { unique: false });
              store.createIndex("categoryId", "categoryId", { unique: false });
            } else if (name === "qtyLogs") {
              store.createIndex("planId", "planId", { unique: false });
              store.createIndex("date", "date", { unique: false });
            }
          }
        });
      };
      req.onsuccess = (e) => {
        idb = e.target.result;
        resolve(idb);
      };
      req.onerror = () => reject(req.error || new Error("Failed to open IndexedDB."));
    });
  }

  function txPromise(storeName, mode, fn) {
    return openDB().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      let result;
      try {
        result = fn(store);
      } catch (err) {
        reject(err);
        return;
      }
      tx.oncomplete = () => resolve(result && "result" in result ? result.result : result);
      tx.onerror = () => reject(tx.error || new Error(`IndexedDB error in ${storeName}`));
      tx.onabort = () => reject(tx.error || new Error(`IndexedDB aborted in ${storeName}`));
    }));
  }

  function getAll(storeName) {
    return txPromise(storeName, "readonly", s => s.getAll());
  }

  function rawPut(storeName, record) {
    return txPromise(storeName, "readwrite", s => s.put(record));
  }

  function rawDel(storeName, key) {
    return txPromise(storeName, "readwrite", s => s.delete(key));
  }

  function rawClearAndBulkPut(storeName, records) {
    return clearAndBulkPut(storeName, records);
  }

  async function put(storeName, record) {
    const res = await rawPut(storeName, record);
    if (root.LedgerSync && typeof root.LedgerSync.onLocalChange === "function") {
      root.LedgerSync.onLocalChange("put", storeName, record);
    }
    return res;
  }

  async function del(storeName, key) {
    const res = await rawDel(storeName, key);
    if (root.LedgerSync && typeof root.LedgerSync.onLocalChange === "function") {
      root.LedgerSync.onLocalChange("del", storeName, key);
    }
    return res;
  }

  function clearAndBulkPut(storeName, records) {
    return openDB().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      store.clear();
      records.forEach(r => store.put(r));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    }));
  }

  async function saveSetting(key, value) {
    return put("settings", { key, value });
  }

  async function loadAllState() {
    const raw = {};
    for (const s of STORES) {
      raw[s] = await getAll(s);
    }

    const settings = { ...DEFAULT_SETTINGS };
    raw.settings.forEach(entry => { settings[entry.key] = entry.value; });

    // First-run seeding
    if (raw.categories.length === 0 && raw.accounts.length === 0 && !settings.initialized) {
      await migrateOrSeed(raw, settings);
      return loadAllState();
    }

    return {
      transactions: raw.transactions,
      accounts: raw.accounts,
      categories: raw.categories,
      budgets: raw.budgets,
      plans: raw.plans,
      qtyPlans: raw.qtyPlans,
      qtyLogs: raw.qtyLogs,
      goals: raw.goals,
      assets: raw.assets,
      liabilities: raw.liabilities,
      settings
    };
  }

  async function migrateOrSeed(raw, settings) {
    let legacy = null;
    try {
      const txt = localStorage.getItem("ledgerDB");
      if (txt) legacy = JSON.parse(txt);
    } catch {
      legacy = null;
    }

    const categories = DEFAULT_CATEGORIES.map(c => ({ ...c }));
    const accounts = [];
    const transactions = [];
    const budgets = [];
    const goals = [];
    const assets = [];
    const liabilities = [];

    if (legacy && typeof legacy === "object" && Array.isArray(legacy.accounts)) {
      const catByName = new Map(categories.map(c => [c.name.toLowerCase(), c.id]));
      const ensureCat = (name, type) => {
        const clean = (name || "Miscellaneous").trim();
        const key = clean.toLowerCase();
        if (catByName.has(key)) return catByName.get(key);
        const c = { id: uid(), name: clean, type: type === "Income" ? "Income" : "Expense", color: "#64748b" };
        categories.push(c);
        catByName.set(key, c.id);
        return c.id;
      };

      const accByName = new Map();
      legacy.accounts.forEach(a => {
        const id = a.id != null ? String(a.id) : uid();
        const acc = {
          id,
          name: String(a.name || "Account").trim(),
          type: String(a.type || "Bank"),
          // We recompute initialBalance after migrating transactions so balance stays exact!
          initialBalance: round2(a.balance || 0),
          note: ""
        };
        accounts.push(acc);
        accByName.set(acc.name.toLowerCase(), acc);
      });

      const legacyTx = Array.isArray(legacy.transactions) ? legacy.transactions : [];
      legacyTx.forEach(t => {
        const amount = round2(t.amount || 0);
        if (amount <= 0) return;
        const type = ["Expense", "Income", "Transfer"].includes(t.type) ? t.type : "Expense";
        const date = isValidDateStr(t.date) ? t.date : localDateStr();
        const id = t.id != null ? String(t.id) : uid();

        if (type === "Transfer") {
          const fromAcc = accByName.get(String(t.from || t.account || "").toLowerCase()) || accounts[0];
          const toAcc = accByName.get(String(t.to || "").toLowerCase()) || accounts[1] || accounts[0];
          if (!fromAcc || !toAcc || fromAcc.id === toAcc.id) return;
          // Legacy balance already included this transfer; subtract its effect from initialBalance
          fromAcc.initialBalance = round2(fromAcc.initialBalance + amount);
          toAcc.initialBalance = round2(toAcc.initialBalance - amount);
          transactions.push({
            id, type, amount, date,
            fromAccountId: fromAcc.id,
            toAccountId: toAcc.id,
            accountId: fromAcc.id,
            categoryId: "",
            description: String(t.description || ""),
            merchant: "",
            tags: parseTags(t.tags),
            notes: String(t.notes || ""),
            createdAt: Date.now()
          });
        } else {
          const acc = accByName.get(String(t.account || "").toLowerCase()) || accounts[0];
          if (!acc) return;
          // Reverse legacy tx from saved balance to derive true initialBalance
          if (type === "Income") acc.initialBalance = round2(acc.initialBalance - amount);
          else acc.initialBalance = round2(acc.initialBalance + amount);
          transactions.push({
            id, type, amount, date,
            accountId: acc.id,
            categoryId: ensureCat(t.category, type),
            description: String(t.description || ""),
            merchant: "",
            tags: parseTags(t.tags),
            notes: String(t.notes || ""),
            createdAt: Date.now()
          });
        }
      });

      (Array.isArray(legacy.budgets) ? legacy.budgets : []).forEach(b => {
        budgets.push({
          id: b.id != null ? String(b.id) : uid(),
          categoryId: ensureCat(b.category, "Expense"),
          period: "monthly",
          amount: round2(b.amount || 0),
          rollover: false,
          notes: ""
        });
      });

      (Array.isArray(legacy.goals) ? legacy.goals : []).forEach(g => {
        goals.push({
          id: g.id != null ? String(g.id) : uid(),
          name: String(g.name || "Goal"),
          target: round2(g.target || 0),
          saved: round2(g.saved || 0),
          targetDate: isValidDateStr(g.date) ? g.date : "",
          notes: ""
        });
      });

      (Array.isArray(legacy.assets) ? legacy.assets : []).forEach(x => {
        assets.push({
          id: x.id != null ? String(x.id) : uid(),
          name: String(x.name || "Asset"),
          type: "Other",
          amount: round2(x.amount || 0),
          note: String(x.note || "")
        });
      });

      (Array.isArray(legacy.liabilities) ? legacy.liabilities : []).forEach(x => {
        liabilities.push({
          id: x.id != null ? String(x.id) : uid(),
          name: String(x.name || "Liability"),
          type: "Other",
          amount: round2(x.amount || 0),
          note: String(x.note || "")
        });
      });

      settings.currency = legacy.currency || "INR";
      settings.theme = typeof legacy.dark === "boolean" ? (legacy.dark ? "dark" : "light") : "system";
      settings.migratedFromLocalStorage = true;
    }

    if (accounts.length === 0) {
      DEFAULT_ACCOUNTS.forEach(a => accounts.push({ ...a }));
    }

    settings.initialized = true;

    await clearAndBulkPut("categories", categories);
    await clearAndBulkPut("accounts", accounts);
    await clearAndBulkPut("transactions", transactions);
    await clearAndBulkPut("budgets", budgets);
    await clearAndBulkPut("goals", goals);
    await clearAndBulkPut("assets", assets);
    await clearAndBulkPut("liabilities", liabilities);
    for (const [key, value] of Object.entries(settings)) {
      await saveSetting(key, value);
    }
  }

  function parseTags(v) {
    if (Array.isArray(v)) return v.map(x => String(x).trim()).filter(Boolean);
    return String(v || "").split(",").map(x => x.trim()).filter(Boolean);
  }

  // ---------- Backup Export, Validation & Restore ----------
  function buildBackupObject(state) {
    return {
      app: "ledger-finance",
      version: 2,
      exportedAt: new Date().toISOString(),
      counts: {
        transactions: state.transactions.length,
        accounts: state.accounts.length,
        categories: state.categories.length,
        budgets: state.budgets.length,
        plans: state.plans.length,
        qtyPlans: state.qtyPlans.length,
        qtyLogs: state.qtyLogs.length,
        goals: state.goals.length,
        assets: state.assets.length,
        liabilities: state.liabilities.length
      },
      data: {
        transactions: state.transactions,
        accounts: state.accounts,
        categories: state.categories,
        budgets: state.budgets,
        plans: state.plans,
        qtyPlans: state.qtyPlans,
        qtyLogs: state.qtyLogs,
        goals: state.goals,
        assets: state.assets,
        liabilities: state.liabilities,
        settings: state.settings
      }
    };
  }

  function validateBackup(rawText) {
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return { ok: false, error: "This file is not valid JSON." };
    }
    if (!parsed || typeof parsed !== "object") {
      return { ok: false, error: "Backup file format is unrecognized." };
    }

    // Support both v2 Ledger backups and legacy v1 ledgerDB backups
    if (parsed.app === "ledger-finance" && parsed.data && typeof parsed.data === "object") {
      const d = parsed.data;
      const requiredArrays = ["transactions", "accounts", "categories"];
      for (const k of requiredArrays) {
        if (!Array.isArray(d[k])) {
          return { ok: false, error: `Backup is missing required "${k}" list.` };
        }
      }
      // Basic sanity checks on transactions & accounts
      for (const acc of d.accounts) {
        if (!acc || !acc.id || !acc.name) {
          return { ok: false, error: "Backup contains an invalid account record." };
        }
      }
      for (const t of d.transactions) {
        if (!t || !t.id || !Number.isFinite(Number(t.amount)) || Number(t.amount) <= 0 || !isValidDateStr(t.date)) {
          return { ok: false, error: "Backup contains a malformed transaction record (invalid amount or date)." };
        }
      }
      const normalized = {
        transactions: d.transactions,
        accounts: d.accounts,
        categories: d.categories,
        budgets: Array.isArray(d.budgets) ? d.budgets : [],
        plans: Array.isArray(d.plans) ? d.plans : [],
        qtyPlans: Array.isArray(d.qtyPlans) ? d.qtyPlans : [],
        qtyLogs: Array.isArray(d.qtyLogs) ? d.qtyLogs : [],
        goals: Array.isArray(d.goals) ? d.goals : [],
        assets: Array.isArray(d.assets) ? d.assets : [],
        liabilities: Array.isArray(d.liabilities) ? d.liabilities : [],
        settings: { ...DEFAULT_SETTINGS, ...(d.settings && typeof d.settings === "object" ? d.settings : {}), initialized: true }
      };
      return {
        ok: true,
        format: "v2",
        exportedAt: parsed.exportedAt || null,
        counts: Object.fromEntries(Object.entries(normalized).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.length])),
        data: normalized
      };
    }

    // Legacy v1 single-file ledgerDB format
    if (Array.isArray(parsed.transactions) && Array.isArray(parsed.accounts)) {
      return {
        ok: true,
        format: "legacy-v1",
        exportedAt: null,
        counts: {
          transactions: parsed.transactions.length,
          accounts: parsed.accounts.length,
          budgets: Array.isArray(parsed.budgets) ? parsed.budgets.length : 0,
          goals: Array.isArray(parsed.goals) ? parsed.goals.length : 0,
          assets: Array.isArray(parsed.assets) ? parsed.assets.length : 0,
          liabilities: Array.isArray(parsed.liabilities) ? parsed.liabilities.length : 0
        },
        legacy: parsed
      };
    }

    return { ok: false, error: "Incompatible backup file. Expected a Ledger JSON backup." };
  }

  async function restoreBackup(validated) {
    let next;
    if (validated.format === "legacy-v1") {
      localStorage.setItem("ledgerDB", JSON.stringify(validated.legacy));
      await clearAllData(false);
      await migrateOrSeed({}, { ...DEFAULT_SETTINGS });
      next = await loadAllState();
    } else {
      const d = validated.data;
      for (const s of STORES) {
        if (s === "settings") {
          await clearAndBulkPut("settings", Object.entries(d.settings).map(([key, value]) => ({ key, value })));
        } else {
          await clearAndBulkPut(s, d[s] || []);
        }
      }
      next = await loadAllState();
    }
    if (root.LedgerSync && typeof root.LedgerSync.onLocalRestore === "function") {
      root.LedgerSync.onLocalRestore(next).catch(() => {});
    }
    return next;
  }

  async function clearAllData(reseed = true) {
    for (const s of STORES) {
      await clearAndBulkPut(s, []);
    }
    if (reseed) {
      const settings = { ...DEFAULT_SETTINGS, initialized: true };
      await clearAndBulkPut("categories", DEFAULT_CATEGORIES.map(c => ({ ...c })));
      await clearAndBulkPut("accounts", DEFAULT_ACCOUNTS.map(a => ({ ...a })));
      for (const [key, value] of Object.entries(settings)) {
        await rawPut("settings", { key, value });
      }
      if (root.LedgerSync && typeof root.LedgerSync.onLocalReset === "function") {
        root.LedgerSync.onLocalReset().catch(() => {});
      }
    }
  }

  async function getStorageInfo() {
    let estimate = null;
    let persisted = null;
    try {
      if (navigator.storage && navigator.storage.estimate) {
        estimate = await navigator.storage.estimate();
      }
      if (navigator.storage && navigator.storage.persisted) {
        persisted = await navigator.storage.persisted();
      }
    } catch {
      // ignore unsupported browsers
    }
    return {
      dbName: DB_NAME,
      dbVersion: DB_VERSION,
      origin: location.origin,
      estimate,
      persisted
    };
  }

  async function requestPersistentStorage() {
    try {
      if (navigator.storage && navigator.storage.persist) {
        return await navigator.storage.persist();
      }
    } catch {
      // ignore
    }
    return false;
  }

  root.LedgerDB = {
    DB_NAME, DB_VERSION, STORES, DEFAULT_CATEGORIES, DEFAULT_ACCOUNTS, DEFAULT_SETTINGS,
    openDB, getAll, put, del, rawPut, rawDel, rawClearAndBulkPut, saveSetting, loadAllState,
    parseTags, buildBackupObject, validateBackup, restoreBackup, clearAllData,
    getStorageInfo, requestPersistentStorage, unitLabel
  };
})(typeof window !== "undefined" ? window : globalThis);
