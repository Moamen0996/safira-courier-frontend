// config.js - Safira Courier Configuration
const SAFIRA_REMOTE_API_BASE = "https://safira-logistic.vercel.app";

const resolvedDefaultApiBase = (() => {
  try {
    const loc = window.location;
    if (loc && (loc.protocol === "http:" || loc.protocol === "https:")) {
      return "";
    }
  } catch (_) {}
  return SAFIRA_REMOTE_API_BASE;
})();

window.SAFIRA_CONFIG = Object.assign(
  {
    API_BASE_URL: resolvedDefaultApiBase,
    REMOTE_API_BASE_URL: SAFIRA_REMOTE_API_BASE,
    LOCATION_ENDPOINT: `${resolvedDefaultApiBase || SAFIRA_REMOTE_API_BASE}/api/courier-location`
  },
  window.SAFIRA_CONFIG || {}
);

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
  const raw = String(endpoint || "").trim();
  if (/^https?:\/\//i.test(raw)) {
    return raw.replace(/\/api\/api\//gi, "/api/");
  }

  const configuredBase = String(
    window.SAFIRA_CONFIG?.API_BASE_URL ?? resolvedDefaultApiBase
  ).replace(/\/+$/, "");

  let cleanEndpoint = raw.replace(/^\/+/, "");
  if (!cleanEndpoint) {
    return configuredBase ? `${configuredBase}/api` : "/api";
  }

  if (!/^api(\/|$)/i.test(cleanEndpoint)) {
    cleanEndpoint = `api/${cleanEndpoint}`;
  }

  const combined = configuredBase ? `${configuredBase}/${cleanEndpoint}` : `/${cleanEndpoint}`;
  return combined.replace(/\/api\/api\//gi, "/api/");
}

window.apiRequest = async function apiRequest(endpoint, options = {}) {
  try {
    const url = normalizeCourierApiUrl(endpoint);
    const method = (options.method || "GET").toUpperCase();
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
        const text = await response.text().catch(() => "");
        data = text;
      }
    }

    if (!response.ok) {
      const errMsg =
        typeof data === "string"
          ? data
          : (data?.message || data?.error || `HTTP ${response.status}`);
      const err = new Error(errMsg || `HTTP ${response.status}`);
      err.status = response.status;
      throw err;
    }

    return data;
  } catch (error) {
    console.error("API Request Error:", error);
    throw error;
  }
};
