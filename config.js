// config.js - Safira Courier Configuration
const SAFIRA_API_BASE = "https://safira-logistic.vercel.app";

const existingOverride =
  typeof window.SAFIRA_CONFIG === "object" && window.SAFIRA_CONFIG !== null
    ? window.SAFIRA_CONFIG
    : {};

const resolvedApiBase = String(
  existingOverride.API_BASE_URL || SAFIRA_API_BASE
).replace(/\/+$/, "");

window.SAFIRA_CONFIG = {
  ...existingOverride,
  API_BASE_URL: resolvedApiBase || SAFIRA_API_BASE,
  LOCATION_ENDPOINT:
    existingOverride.LOCATION_ENDPOINT ||
    `${resolvedApiBase || SAFIRA_API_BASE}/api/courier-location`
};

const SCOPE_ENDPOINT_MAP = {
  settlements: "settlements",
  "dues-requests": "dues-requests",
  "attempt-requests": "attempt-requests"
};

function getCourierTokenSafe() {
  try {
    return (
      (typeof currentCourier !== "undefined" && currentCourier?.token) ||
      sessionStorage.getItem("courier_token") ||
      localStorage.getItem("courier_token") ||
      ""
    );
  } catch (_) {
    return "";
  }
}

function normalizeCourierApiUrl(endpoint) {
  let raw = String(endpoint || "").trim();

  // تحويل المسارات المدمجة تلقائياً إلى finance?scope=...
  for (const [pathKey, scopeValue] of Object.entries(SCOPE_ENDPOINT_MAP)) {
    const relRegex = new RegExp(`^(\\/?api\\/)?${pathKey}(\\?.*)?$`, "i");
    const fullRegex = new RegExp(`/api/${pathKey}(\\?.*)?$`, "i");
    if (relRegex.test(raw) || fullRegex.test(raw)) {
      const existingQuery = raw.includes("?") ? "&" + raw.split("?")[1] : "";
      raw = `/api/finance?scope=${encodeURIComponent(scopeValue)}${existingQuery}`;
      break;
    }
  }

  if (/^https?:\/\//i.test(raw)) {
    return raw.replace(/\/api\/api\//gi, "/api/");
  }

  const base = String(
    window.SAFIRA_CONFIG?.API_BASE_URL || SAFIRA_API_BASE
  ).replace(/\/+$/, "");

  let cleanEndpoint = raw.replace(/^\/+/, "");
  if (!cleanEndpoint) {
    return `${base}/api`;
  }

  if (!/^api(\/|$)/i.test(cleanEndpoint)) {
    cleanEndpoint = `api/${cleanEndpoint}`;
  }

  return `${base}/${cleanEndpoint}`.replace(/\/api\/api\//gi, "/api/");
}

window.apiRequest = async function apiRequest(endpoint, options = {}) {
  try {
    const url = normalizeCourierApiUrl(endpoint);
    const method = String(options.method || "GET").toUpperCase();
    const token = getCourierTokenSafe();

    const headers = {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {})
    };

    if (options.body && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }

    const response = await fetch(url, {
      ...options,
      method,
      headers
    });

    const contentType = response.headers.get("content-type") || "";
    let data = null;

    if (response.status !== 204) {
      if (contentType.includes("application/json")) {
        data = await response.json().catch(() => null);
      } else {
        data = await response.text().catch(() => "");
      }
    }

    if (!response.ok) {
      const errMsg =
        typeof data === "string" && data.trim()
          ? data.trim()
          : data?.message || data?.error || `HTTP ${response.status}`;
      const err = new Error(errMsg);
      err.status = response.status;
      err.data = data;
      throw err;
    }

    return data;
  } catch (error) {
    console.error("API Request Error:", error);
    throw error;
  }
};
