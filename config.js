// config.js - Safira Courier Configuration
window.SAFIRA_CONFIG = {
  API_BASE_URL: "https://safira-logistic.vercel.app",
  LOCATION_ENDPOINT: "https://safira-logistic.vercel.app/api/courier-location"
};

function normalizeCourierApiUrl(endpoint) {
  const raw = String(endpoint || "").trim();
  if (/^https?:\/\//i.test(raw)) {
    return raw.replace(/\/api\/api\//gi, "/api/");
  }

  const cleanBase = String(window.SAFIRA_CONFIG?.API_BASE_URL || "https://safira-logistic.vercel.app")
    .replace(/\/+$/, "");
  let cleanEndpoint = raw.replace(/^\/+/, "");

  if (!cleanEndpoint) {
    return `${cleanBase}/api`;
  }

  if (!/^api(\/|$)/i.test(cleanEndpoint)) {
    cleanEndpoint = `api/${cleanEndpoint}`;
  }

  return `${cleanBase}/${cleanEndpoint}`.replace(/\/api\/api\//gi, "/api/");
}

window.apiRequest = async function(endpoint, options = {}) {
  try {
    const url = normalizeCourierApiUrl(endpoint);

    const method = (options.method || "GET").toUpperCase();
    const headers = { ...(options.headers || {}) };
    if (options.body && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }

    const response = await fetch(url, {
      ...options,
      method,
      headers
    });

    const contentType = response.headers.get("content-type") || "";
    const data = contentType.includes("application/json")
      ? await response.json()
      : await response.text();

    if (!response.ok) {
      throw new Error(typeof data === "string" ? data : (data.message || `HTTP ${response.status}`));
    }

    return data;
  } catch (error) {
    console.error("API Request Error:", error);
    throw error;
  }
};
