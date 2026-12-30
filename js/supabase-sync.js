/* Ledger Supabase Cloud Sync Layer (Offline-first IndexedDB + Supabase JSONB sync) */
(function (root) {
  "use strict";

  const SUPABASE_URL = "https://cohazhsniuivecdcelsq.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_W3hNSpRnTCQv5-hXbdU93g_-pi5Ej_q";
  const TABLE = "ledger_records";

  const QUEUE_KEY = "ledgerSyncQueue_v1";
  const CURSOR_KEY = "ledgerSyncCursor_v1";
  const USER_KEY = "ledgerSyncUser_v1";
  const LAST_SYNC_KEY = "ledgerSyncLastAt_v1";
  const LOCAL_ONLY_SETTINGS = new Set(["initialized", "migratedFromLocalStorage", "migrationNoticeShown"]);
  const DATA_STORES = [
    "transactions", "accounts", "categories", "budgets", "plans",
    "qtyPlans", "qtyLogs", "goals", "assets", "liabilities", "settings"
  ];

  let client = null;
  let session = null;
  let user = null;
  let syncing = false;
  let pushTimer = null;
  let lastError = "";
  let listeners = new Set();

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
  }

  function getQueue() {
    const q = loadJson(QUEUE_KEY, {});
    return (q && typeof q === "object" && !Array.isArray(q)) ? q : {};
  }

  function setQueue(q) {
    saveJson(QUEUE_KEY, q);
  }

  function getCursor() {
    try { return localStorage.getItem(CURSOR_KEY) || ""; } catch { return ""; }
  }

  function setCursor(ts) {
    try { if (ts) localStorage.setItem(CURSOR_KEY, ts); } catch {}
  }

  function getLastSyncAt() {
    try { return localStorage.getItem(LAST_SYNC_KEY) || ""; } catch { return ""; }
  }

  function setLastSyncAt(iso) {
    try { localStorage.setItem(LAST_SYNC_KEY, iso); } catch {}
  }

  function getLastUserId() {
    try { return localStorage.getItem(USER_KEY) || ""; } catch { return ""; }
  }

  function setLastUserId(id) {
    try {
      if (id) localStorage.setItem(USER_KEY, id);
      else localStorage.removeItem(USER_KEY);
    } catch {}
  }

  function getStatus() {
    const pendingCount = Object.keys(getQueue()).length;
    const online = navigator.onLine !== false;
    return {
      configured: Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY),
      sdkReady: Boolean(client),
      online,
      signedIn: Boolean(user),
      userEmail: user?.email || "",
      userId: user?.id || "",
      syncing,
      pendingCount,
      lastSyncAt: getLastSyncAt(),
      lastError
    };
  }

  function emit(changeInfo) {
    const st = getStatus();
    listeners.forEach(fn => {
      try { fn(st, changeInfo || null); } catch {}
    });
  }

  function onStatus(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function initClient() {
    if (client) return client;
    const sdk = root.supabase;
    if (!sdk || typeof sdk.createClient !== "function") return null;
    client = sdk.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: "ledgerSupabaseAuth"
      }
    });
    return client;
  }

  function recordIdFor(storeName, recordOrKey) {
    if (storeName === "settings") {
      return typeof recordOrKey === "string" ? recordOrKey : String(recordOrKey?.key || "");
    }
    return typeof recordOrKey === "string" ? recordOrKey : String(recordOrKey?.id || "");
  }

  function enqueue(storeName, recordId, data, deleted) {
    if (!DATA_STORES.includes(storeName) || !recordId) return;
    if (storeName === "settings" && LOCAL_ONLY_SETTINGS.has(recordId)) return;
    const q = getQueue();
    q[`${storeName}:${recordId}`] = {
      store_name: storeName,
      record_id: recordId,
      data: deleted ? {} : data,
      deleted: Boolean(deleted)
    };
    setQueue(q);
    emit();
    schedulePush();
  }

  function schedulePush() {
    if (!client || !user || navigator.onLine === false) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => { syncNow({ reason: "auto" }); }, 1000);
  }

  function onLocalChange(op, storeName, recordOrKey) {
    if (!user && !getLastUserId()) return; // Stay purely local until user opts into cloud sync
    const id = recordIdFor(storeName, recordOrKey);
    if (!id) return;
    if (op === "del") enqueue(storeName, id, {}, true);
    else enqueue(storeName, id, recordOrKey, false);
  }

  async function onLocalRestore(newState) {
    if (!user || !client) return;
    await pushAllLocal(newState);
  }

  async function onLocalReset() {
    if (!user || !client) return;
    try {
      clearTimeout(pushTimer);
      setQueue({});
      const { error } = await client.from(TABLE).delete().eq("user_id", user.id);
      if (error) throw error;
      try { localStorage.removeItem(CURSOR_KEY); } catch {}
      setLastSyncAt(new Date().toISOString());
      lastError = "";
      emit({ dataChanged: false });
    } catch (err) {
      lastError = err.message || "Failed to clear cloud data";
      emit();
    }
  }

  async function upsertBatch(rows) {
    const CHUNK = 200;
    for (let i = 0; i < rows.length; i += CHUNK) {
      const slice = rows.slice(i, i + CHUNK).map(r => ({
        user_id: user.id,
        store_name: r.store_name,
        record_id: r.record_id,
        data: r.data,
        deleted: Boolean(r.deleted)
      }));
      const { error } = await client.from(TABLE).upsert(slice, {
        onConflict: "user_id,store_name,record_id"
      });
      if (error) throw error;
    }
  }

  async function pushQueue() {
    if (!client || !user) return 0;
    const q = getQueue();
    const keys = Object.keys(q);
    if (keys.length === 0) return 0;
    const rows = keys.map(k => q[k]);
    await upsertBatch(rows);
    // Remove only keys that weren't overwritten during upload
    const latestQ = getQueue();
    keys.forEach(k => {
      if (JSON.stringify(latestQ[k]) === JSON.stringify(q[k])) delete latestQ[k];
    });
    setQueue(latestQ);
    return rows.length;
  }

  async function collectAllLocalRows(state) {
    const DB = root.LedgerDB;
    const src = state || await DB.loadAllState();
    const rows = [];
    for (const store of DATA_STORES) {
      if (store === "settings") {
        const s = src.settings || {};
        for (const [key, value] of Object.entries(s)) {
          if (LOCAL_ONLY_SETTINGS.has(key)) continue;
          rows.push({ store_name: "settings", record_id: key, data: { key, value }, deleted: false });
        }
      } else {
        const list = Array.isArray(src[store]) ? src[store] : [];
        for (const item of list) {
          if (!item || !item.id) continue;
          rows.push({ store_name: store, record_id: String(item.id), data: item, deleted: false });
        }
      }
    }
    return rows;
  }

  async function pushAllLocal(state) {
    if (!client || !user) throw new Error("Sign in to Supabase first.");
    syncing = true;
    lastError = "";
    emit();
    try {
      const rows = await collectAllLocalRows(state);
      if (rows.length > 0) await upsertBatch(rows);
      setQueue({});
      setLastSyncAt(new Date().toISOString());
      return rows.length;
    } catch (err) {
      lastError = err.message || "Upload failed";
      throw err;
    } finally {
      syncing = false;
      emit();
    }
  }

  async function pullRemote(options = {}) {
    if (!client || !user) return { applied: 0, maxTs: "" };
    const DB = root.LedgerDB;
    const since = options.full ? "" : getCursor();
    const PAGE = 1000;
    let from = 0;
    let all = [];

    while (true) {
      let query = client
        .from(TABLE)
        .select("store_name, record_id, data, deleted, updated_at")
        .eq("user_id", user.id)
        .order("updated_at", { ascending: true })
        .range(from, from + PAGE - 1);
      if (since) query = query.gt("updated_at", since);
      const { data, error } = await query;
      if (error) throw error;
      if (!data || data.length === 0) break;
      all = all.concat(data);
      if (data.length < PAGE) break;
      from += PAGE;
    }

    if (all.length === 0) return { applied: 0, maxTs: since };

    const q = getQueue();
    let applied = 0;
    let maxTs = since;
    for (const row of all) {
      if (row.updated_at && (!maxTs || row.updated_at > maxTs)) maxTs = row.updated_at;
      const key = `${row.store_name}:${row.record_id}`;
      // Never clobber an unsynced local edit waiting in the queue
      if (q[key]) continue;
      if (row.deleted) {
        await DB.rawDel(row.store_name, row.record_id);
      } else if (row.store_name === "settings") {
        await DB.rawPut("settings", { key: row.record_id, value: row.data?.value });
      } else if (row.data && row.data.id) {
        await DB.rawPut(row.store_name, row.data);
      }
      applied++;
    }
    if (maxTs) setCursor(maxTs);
    return { applied, maxTs };
  }

  async function replaceLocalWithCloud() {
    const DB = root.LedgerDB;
    for (const store of DATA_STORES) {
      await DB.rawClearAndBulkPut(store, []);
    }
    await DB.rawPut("settings", { key: "initialized", value: true });
    await pullRemote({ full: true });
  }

  async function syncNow(opts = {}) {
    if (!client || !user) return { ok: false, reason: "signed_out" };
    if (navigator.onLine === false) return { ok: false, reason: "offline" };
    if (syncing) return { ok: false, reason: "busy" };

    syncing = true;
    lastError = "";
    emit();
    try {
      const pushed = await pushQueue();
      const { applied } = await pullRemote({ full: Boolean(opts.full) });
      setLastSyncAt(new Date().toISOString());
      const res = { ok: true, pushed, pulled: applied };
      emit({ dataChanged: applied > 0, reason: opts.reason || "manual" });
      return res;
    } catch (err) {
      lastError = err.message || "Sync failed";
      emit();
      return { ok: false, error: lastError };
    } finally {
      syncing = false;
      emit();
    }
  }

  async function handleFirstLoginMerge(getState) {
    // Check if the authenticated user already has any rows in Supabase
    const { count, error } = await client
      .from(TABLE)
      .select("record_id", { count: "exact", head: true })
      .eq("user_id", user.id);
    if (error) throw error;

    const currentState = getState ? getState() : await root.LedgerDB.loadAllState();
    if (!count || count === 0) {
      const uploaded = await pushAllLocal(currentState);
      return { mode: "uploaded", count: uploaded };
    }

    // Cloud already has data for this user
    const hasLocalActivity = (currentState.transactions?.length || 0) > 0
      || (currentState.plans?.length || 0) > 0
      || (currentState.qtyLogs?.length || 0) > 0;

    if (!hasLocalActivity) {
      await replaceLocalWithCloud();
      return { mode: "downloaded", count };
    }

    const merge = root.confirm(
      "Your Supabase account already has saved cloud data.\n\n" +
      "Click OK to merge your local records into the cloud.\n" +
      "Click Cancel to replace local data with your cloud copy."
    );
    if (merge) {
      await pushAllLocal(currentState);
      await pullRemote({ full: true });
      return { mode: "merged", count };
    } else {
      await replaceLocalWithCloud();
      return { mode: "downloaded", count };
    }
  }

  async function signUp(email, password) {
    initClient();
    if (!client) throw new Error("Cloud sync is unavailable right now. You can continue offline.");
    const isNativeCap = !!(root.Capacitor && typeof root.Capacitor.isNativePlatform === "function" && root.Capacitor.isNativePlatform());
    const emailRedirectTo = isNativeCap
      ? "https://ledger-personal-finance-three.vercel.app/"
      : (location.origin + location.pathname);
    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: { emailRedirectTo }
    });
    if (error) throw error;
    if (data.session) {
      session = data.session;
      user = data.session.user;
      const isNewUserLink = getLastUserId() !== user.id;
      setLastUserId(user.id);
      if (isNewUserLink) await handleFirstLoginMerge();
      else await syncNow({ reason: "login" });
      emit({ dataChanged: true, reason: "auth" });
      return { needsConfirm: false, user };
    }
    return { needsConfirm: true, user: data.user };
  }

  async function signIn(email, password) {
    initClient();
    if (!client) throw new Error("Cloud sync is unavailable right now. You can continue offline.");
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw error;
    session = data.session;
    user = data.user;
    const isNewUserLink = getLastUserId() !== user.id;
    setLastUserId(user.id);
    let outcome;
    if (isNewUserLink) {
      outcome = await handleFirstLoginMerge();
    } else {
      outcome = await syncNow({ reason: "login" });
    }
    emit({ dataChanged: true, reason: "auth" });
    return { user, outcome };
  }

  async function signOut() {
    clearTimeout(pushTimer);
    if (client) {
      await client.auth.signOut().catch(() => {});
    }
    session = null;
    user = null;
    lastError = "";
    emit({ dataChanged: false, reason: "signout" });
  }

  async function init(callbacks) {
    if (callbacks && typeof callbacks.onStatus === "function") onStatus(callbacks.onStatus);
    initClient();
    if (!client) {
      emit();
      return getStatus();
    }

    try {
      const { data } = await client.auth.getSession();
      session = data?.session || null;
      user = session?.user || null;
      if (user) {
        if (getLastUserId() !== user.id) {
          if (navigator.onLine !== false) {
            setLastUserId(user.id);
            await handleFirstLoginMerge(callbacks?.getState);
          }
        } else if (navigator.onLine !== false) {
          syncNow({ reason: "startup" });
        }
      }
    } catch (err) {
      lastError = err.message || "Could not restore session";
    }

    client.auth.onAuthStateChange((event, newSession) => {
      session = newSession || null;
      user = session?.user || null;
      if (event === "SIGNED_OUT") {
        lastError = "";
      }
      emit({ dataChanged: false, reason: event });
    });

    window.addEventListener("online", () => {
      emit();
      if (user) syncNow({ reason: "online" });
    });
    window.addEventListener("offline", () => emit());
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && user && navigator.onLine !== false) {
        syncNow({ reason: "focus" });
      }
    });

    emit();
    return getStatus();
  }

  root.LedgerSync = {
    SUPABASE_URL,
    init,
    onStatus,
    getStatus,
    signUp,
    signIn,
    signOut,
    syncNow,
    pushAllLocal,
    onLocalChange,
    onLocalRestore,
    onLocalReset
  };
})(typeof window !== "undefined" ? window : globalThis);
