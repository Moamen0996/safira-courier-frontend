// config.js - Safira Courier Configuration
window.SAFIRA_CONFIG = {
  API_BASE_URL: "https://safira-logistic-production.up.railway.app",
  LOCATION_ENDPOINT: "https://safira-logistic.vercel.app/api/courier-location"
};

window.apiRequest = async function(endpoint, options = {}) {
  try {
    const cleanBase = String(window.SAFIRA_CONFIG.API_BASE_URL || "").replace(/\/+$/, "");
    const cleanEndpoint = String(endpoint || "").replace(/^\/+/, "");
    const url = `${cleanBase}/${cleanEndpoint}`;

    const response = await fetch(url, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {})
      }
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
