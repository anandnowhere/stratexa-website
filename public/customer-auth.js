/* Customer account client for the OVH backend API.
   Sessions are expected to be HttpOnly cookies set by api.stratexa.in;
   this static frontend never stores passwords or payment secrets. */
(function () {
  "use strict";
  const cfg = window.STRATEXA_CONFIG || {};
  const apiBase = String(cfg.apiBase || "https://api.stratexa.in").replace(/\/$/, "");

  async function api(path, options = {}) {
    const res = await fetch(apiBase + path, {
      credentials: "include", cache: "no-store",
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options,
    });
    let data = null;
    try { data = await res.json(); } catch { /* non-JSON error body */ }
    if (!res.ok) {
      const detail = data && data.detail;
      const msg = (data && (data.error || data.message)) ||
        (detail && !Array.isArray(detail) && (detail.error || detail.message)) ||
        (Array.isArray(detail) ? detail.map(d => d.msg || d.message).filter(Boolean).join(". ") : "") ||
        `Request failed (${res.status})`;
      const err = new Error(msg);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  const post = (path, body) => api(path, { method: "POST", body: JSON.stringify(body || {}) });

  window.StratexaCustomer = {
    apiBase,
    register: (name, email, password, username, phone) =>
      post("/auth/register", { name, email, password, username: username || "", phone: phone || "" }),
    signupOtpRequest: (name, email, username, phone) =>
      post("/auth/signup/otp/request", { name, email, username: username || "", phone: phone || "" }),
    signupOtpVerify: (name, email, username, phone, password, code) =>
      post("/auth/signup/otp/verify", { name, email, username: username || "", phone: phone || "", password, code }),
    login: (identifier, password) => post("/auth/login", { identifier, password }),
    google: (credential) => post("/auth/google", { credential }),
    logout: () => post("/auth/logout"),
    me: () => api("/auth/me"),
    dashboard: () => api("/customer/dashboard"),
    profile: () => api("/customer/profile"),
    notifications: (limit) => api(`/customer/notifications?limit=${limit || 50}`),
    reports: () => api("/customer/reports"),
    reportDownloadUrl: (strategyKey, fileId) =>
      `${apiBase}/customer/reports/download?strategy_key=${encodeURIComponent(strategyKey)}&file_id=${encodeURIComponent(fileId)}`,
    strategyDetail: (key) => api(`/customer/strategies/${encodeURIComponent(key)}`),
    strategySettings: (key) => api(`/customer/strategies/${encodeURIComponent(key)}/settings`),
    updateStrategySettings: (key, settings) => post(`/customer/strategies/${encodeURIComponent(key)}/settings`, { settings, confirm: true }),
    entitlements: () => api("/customer/entitlements"),
    createUnlockOrder: (strategyId) => post("/payments/unlock-order", { strategy_id: strategyId, amount_paise: 24900 }),
    verifyUnlock: (strategyId, paymentId, orderId, signature) => post("/payments/unlock-verify", {
      strategy_id: strategyId, razorpay_payment_id: paymentId,
      razorpay_order_id: orderId || null, razorpay_signature: signature || null }),
    monthlyReport: (strategyId) => api(`/reports/${encodeURIComponent(strategyId)}/monthly`),
    fullReport: (strategyId) => api(`/reports/${encodeURIComponent(strategyId)}`),
    reportFileUrl: (strategyId, kind) =>
      `${apiBase}/reports/${encodeURIComponent(strategyId)}/files/${kind}`,
    live: () => api("/customer/live"),
    currentTrades: async (strategyId) => { const r = await fetch(`${apiBase}/public/strategies/${encodeURIComponent(strategyId)}/current-trades`, { cache: "no-store" }); if (!r.ok) throw Object.assign(new Error(`Request failed (${r.status})`), { status: r.status }); return r.json(); },
    phoneStart: (phone) => post("/customer/phone/start", { phone }),
    phoneStatus: () => api("/customer/phone/status"),
    adminPhonePending: () => api("/admin/phone-verifications"),
    adminPhoneConfirm: (customerId, code) => post("/admin/phone-verifications/confirm", { customer_id: customerId, code }),
    adminPhoneReject: (customerId, reason) => post("/admin/phone-verifications/reject", { customer_id: customerId, reason: reason || "" }),
    squareOff: (strategyKey) => post("/customer/square-off", { strategy_key: strategyKey || null, confirm: true }),
    addStrategyNote: (key, title, body) => post(`/customer/strategies/${encodeURIComponent(key)}/notes`, { title: title || "", body: body || "" }),
    deleteStrategyNote: (key, noteId) => api(`/customer/strategies/${encodeURIComponent(key)}/notes/${encodeURIComponent(noteId)}`, { method: "DELETE" }),
    /* Account endpoints (profile email, password change, sessions). */
    updateEmail: (email) => post("/customer/profile/email", { email }),
    changePassword: (currentPassword, newPassword) =>
      post("/auth/password/change", { current_password: currentPassword, new_password: newPassword }),
    sessions: () => api("/auth/sessions"),
    logoutAll: () => post("/auth/logout-all"),
    downloadAuthenticated: async (url) => {
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) throw new Error(`Download failed (${res.status})`);
      const blob = await res.blob();
      const a = document.createElement("a");
      const disp = res.headers.get("Content-Disposition") || "";
      const m = disp.match(/filename="?([^";]+)"?/);
      a.href = URL.createObjectURL(blob);
      a.download = m ? m[1] : "stratexa-report";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    },
    lead: (payload) => post("/leads", payload),
    /* Marketplace subscriptions, pre-built setup orders, custom requests.
       Amounts are always computed server-side; the browser only sends the
       catalog id + lots/broker/capital/params. */
    prebuiltCatalog: () => api("/public/prebuilt-catalog"),
    orders: () => api("/customer/orders"),
    quoteOrder: (kind, strategyId, lots) =>
      post("/customer/orders/quote", { kind, strategy_id: strategyId, lots: lots || 1 }),
    createOrder: (payload) => post("/customer/orders", payload),
    verifyOrder: (deploymentOrderId, paymentId, orderId, signature) =>
      post("/customer/orders/verify", {
        deployment_order_id: deploymentOrderId, razorpay_payment_id: paymentId,
        razorpay_order_id: orderId || null, razorpay_signature: signature || null }),
    strategyRequests: () => api("/customer/strategy-requests"),
    createStrategyRequest: (payload) => post("/customer/strategy-requests", payload),
    requestPasswordReset: (email) => post("/auth/password-reset/request", { email }),
    confirmPasswordReset: (token, password) => post("/auth/password-reset/confirm", { token, password }),
  };
})();
