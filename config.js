// داخل config.js استبدل جزء SCOPE_ENDPOINT_MAP و normalizeCourierApiUrl بهذا:
const ENDPOINT_REWRITE_MAP = [
  { match: /^(\/?api\/)?settlements(\?.*)?$/i, target: "/api/finance?scope=settlements" },
  { match: /^(\/?api\/)?dues-requests(\?.*)?$/i, target: "/api/finance?scope=dues-requests" },
  { match: /^(\/?api\/)?attempt-requests(\?.*)?$/i, target: "/api/finance?scope=attempt-requests" },
  { match: /^(\/?api\/)?auth\/courier-login(\?.*)?$/i, target: "/api/couriers?action=login" },
  { match: /^(\/?api\/)?couriers\/login(\?.*)?$/i, target: "/api/couriers?action=login" }
];

function normalizeCourierApiUrl(endpoint) {
  let raw = String(endpoint || "").trim();

  // إزالة الدومين مؤقتاً لفحص المسار ثم إعادته
  const pathOnly = raw.replace(/^https?:\/\/[^/]+/i, "");

  for (const rule of ENDPOINT_REWRITE_MAP) {
    if (rule.match.test(pathOnly)) {
      const existingQuery = pathOnly.includes("?") ? "&" + pathOnly.split("?")[1] : "";
      raw = `${rule.target}${existingQuery}`;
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
