// App.js - Safira Courier Application (Production / Server-Driven)

let currentCourier = null;
let activeTab = "orders";
let trackingInterval = null;
let watchId = null;
let activePostponeOrderId = null;

let ordersData = [];
let notifications = [];
const safiraSeenNotificationKeys = new Set();

function pushCourierNotification(title, message, options = {}) {
  const {
    type = "info",
    toast = false,
    dedupeKey = "",
    time = new Date().toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" })
  } = options;

  if (dedupeKey) {
    if (safiraSeenNotificationKeys.has(dedupeKey)) {
      return null;
    }
    safiraSeenNotificationKeys.add(dedupeKey);
  }

  if (!Array.isArray(notifications)) {
    notifications = [];
  }

  const entry = {
    id: `NTF-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: String(title || "إشعار جديد"),
    message: String(message || ""),
    type,
    time
  };

  notifications = [entry, ...notifications].slice(0, 60);

  if (typeof renderNotifications === "function") {
    renderNotifications();
  }
  if (typeof updateBadges === "function") {
    updateBadges();
  }
  if (toast && typeof showToast === "function") {
    showToast(`${entry.title}: ${entry.message}`, type === "error" ? "error" : type === "warning" ? "warning" : "info");
  }

  return entry;
}

function getCourierAccountMode(courier = currentCourier) {
  if (!courier) return "settlement";
  const rawMode = String(courier.accountMode || courier.settlementType || courier.billingType || "").toLowerCase();
  if (rawMode === "settlement" || rawMode === "gov" || rawMode === "governorates" || rawMode === "تسوية") {
    return "settlement";
  }
  if (rawMode === "dues" || rawMode === "cairo" || rawMode === "مستحقات") {
    return "dues";
  }
  return courier.type === "cairo" ? "dues" : "settlement";
}

function getCourierAvatarText(name = "") {
  const clean = String(name || "").trim();
  if (!clean) return "م";
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function applyCourierSessionUI(courier) {
  if (!courier) return;
  const mode = getCourierAccountMode(courier);
  const modeLabel = mode === "settlement" ? "حساب تسوية وتوريد" : "حساب صرف مستحقات";
  const zoneText = courier.zone || courier.governorate || courier.region || "نطاق محدد من الإدارة";

  document.getElementById("loginScreen")?.classList.add("hidden");
  document.getElementById("mainHeader")?.classList.remove("hidden");
  document.getElementById("statsSection")?.classList.remove("hidden");
  document.getElementById("mainDashboard")?.classList.remove("hidden");

  const nameEl = document.getElementById("courierNameDisplay");
  const zoneEl = document.getElementById("courierZoneDisplay");
  const avatarEl = document.getElementById("courierAvatar");

  if (nameEl) nameEl.innerText = `${courier.name || "مندوب"} (${modeLabel})`;
  if (zoneEl) zoneEl.innerText = `نطاق العمل: ${zoneText}`;
  if (avatarEl) avatarEl.innerText = courier.avatar || getCourierAvatarText(courier.name);
}

function isOrderCoveredByCourierRates(order) {
  if (!order) return false;

  const directVal =
    order.courierCommission ??
    order.cShip ??
    order.commission ??
    order.courierFee;

  if (directVal !== undefined && directVal !== null && directVal !== "") {
    const num = Number(directVal);
    if (!Number.isNaN(num) && num > 0) return true;
  }

  const courierRates =
    typeof getCourierRatesList === "function" ? getCourierRatesList() : [];
  if (!Array.isArray(courierRates) || courierRates.length === 0) return false;

  const normalizeText =
    typeof normalizeLocationText === "function"
      ? normalizeLocationText
      : (v) =>
          (v || "")
            .toString()
            .trim()
            .toLowerCase()
            .replace(/^محافظة\s+/u, "")
            .replace(/[أإآا]/g, "ا")
            .replace(/ى/g, "ي")
            .replace(/ة/g, "ه")
            .replace(/\s+/g, " ")
            .trim();

  const rawCity =
    order.city ||
    order.governorate ||
    order.gov ||
    order.destCity ||
    order.toCity ||
    "";
  const rawRegion =
    order.region ||
    order.area ||
    order.district ||
    order.zone ||
    order.destRegion ||
    "";
  const rawAddress = order.address || order.street || "";

  const cNorm = normalizeText(rawCity);
  let rNorm = normalizeText(rawRegion);
  const addrNorm = normalizeText(rawAddress);
  const combinedLocationText = `${rNorm} ${addrNorm}`.trim();

  if (!rNorm && addrNorm) {
    rNorm = addrNorm;
  }

  let resolvedAliasRegion = "";
  const aliasesMap =
    typeof COURIER_SUBZONE_ALIASES !== "undefined" && COURIER_SUBZONE_ALIASES
      ? COURIER_SUBZONE_ALIASES
      : {};

  for (const [aliasKey, mainRegion] of Object.entries(aliasesMap)) {
    const aliasNorm = normalizeText(aliasKey);
    if (!aliasNorm) continue;
    if (rNorm === aliasNorm || combinedLocationText.includes(aliasNorm)) {
      resolvedAliasRegion = normalizeText(mainRegion);
      break;
    }
  }

  const targetRegions = [];
  if (resolvedAliasRegion) targetRegions.push(resolvedAliasRegion);
  if (rNorm && !targetRegions.includes(rNorm)) targetRegions.push(rNorm);

  if (cNorm && targetRegions.length > 0) {
    const exactMatch = courierRates.some((item) => {
      const iCity = normalizeText(item.city || item.governorate || item.gov || "");
      const iRegion = normalizeText(
        item.region || item.area || item.district || item.zone || ""
      );
      return iCity === cNorm && iRegion && targetRegions.includes(iRegion);
    });
    if (exactMatch) return true;
  }

  if (cNorm && combinedLocationText) {
    const partialMatch = courierRates.some((item) => {
      const iCity = normalizeText(item.city || item.governorate || item.gov || "");
      const iRegion = normalizeText(
        item.region || item.area || item.district || item.zone || ""
      );
      if (iCity !== cNorm || !iRegion) return false;
      return (
        combinedLocationText.includes(iRegion) ||
        targetRegions.some((tr) => iRegion.includes(tr) || tr.includes(iRegion))
      );
    });
    if (partialMatch) return true;
  }

  if (!cNorm && targetRegions.length > 0) {
    const regionOnlyMatch = courierRates.some((item) => {
      const iRegion = normalizeText(
        item.region || item.area || item.district || item.zone || ""
      );
      return (
        iRegion &&
        (targetRegions.includes(iRegion) ||
          targetRegions.some((tr) => iRegion.includes(tr) || tr.includes(iRegion)))
      );
    });
    if (regionOnlyMatch) return true;
  }

  if (cNorm) {
    const cityGeneralMatch = courierRates.some((item) => {
      const iCity = normalizeText(item.city || item.governorate || item.gov || "");
      const iRegion = normalizeText(
        item.region || item.area || item.district || item.zone || ""
      );
      return (
        iCity === cNorm &&
        (!iRegion || iRegion.includes("عام") || iRegion.includes("كل"))
      );
    });
    if (cityGeneralMatch) return true;
  }

  return false;
}

function enforceOutOfCoverageReturn(order, syncToServer = false) {
  if (!order) return false;

  if (typeof isDeliveredFinalStatus === "function" && isDeliveredFinalStatus(order.status)) {
    order.isOutOfCoverage = false;
    return false;
  }

  const covered = isOrderCoveredByCourierRates(order);
  if (covered) {
    order.isOutOfCoverage = false;
    return false;
  }

  order.isOutOfCoverage = true;
  order.autoReturnedOutOfCoverage = true;

  const alreadyReturned = String(order.status || "").trim() === "مرتجع";
  order.status = "مرتجع";

  if (!String(order.notes || "").trim()) {
    order.notes = "خارج التغطية - تحويل تلقائي إلى مرتجع";
  }

  if (typeof applyStatusRuleToOrder === "function") {
    applyStatusRuleToOrder(order, "مرتجع");
  }

  const waybillLabel = order.waybill || order.id || "";
  pushCourierNotification(
    "شحنة خارج التغطية",
    `تم تحويل البوليصة (${waybillLabel}) تلقائياً إلى مرتجع لخروجها عن نطاق التغطية`,
    {
      type: "warning",
      dedupeKey: `out-of-coverage:${String(order.id || order.waybill || "")}`
    }
  );

  if (syncToServer && !alreadyReturned && typeof pushOrderStatusToServer === "function") {
    pushOrderStatusToServer(order).catch(() => {});
  }

  return true;
}

function applyOutOfCoverageRulesToOrders(ordersList = ordersData, syncToServer = false) {
  const list = Array.isArray(ordersList) ? ordersList : [];
  let changedCount = 0;

  for (const order of list) {
    if (enforceOutOfCoverageReturn(order, syncToServer)) {
      changedCount++;
    }
  }

  if (changedCount > 0) {
    if (typeof saveCourierOrdersToStorage === "function") {
      saveCourierOrdersToStorage(list);
    } else {
      try {
        const prevCache = JSON.parse(localStorage.getItem("app_shipping_data") || "{}") || {};
        localStorage.setItem("app_shipping_data", JSON.stringify({
          ...prevCache,
          orders: list
        }));
      } catch (_) {}
    }
  }

  return changedCount;
}

async function pushOrderStatusToServer(order) {
  if (!order || typeof window.apiRequest !== "function") return;

  const shipmentId = String(order.id || order._id || order.waybill || "").trim();
  if (!shipmentId) return;

  const token =
    (currentCourier && currentCourier.token) ||
    sessionStorage.getItem("courier_token") ||
    localStorage.getItem("courier_token") ||
    "";
  const headers = token ? { Authorization: `Bearer ${token}` } : {};

  const lifecyclePayload = {
    warehouseReceived: Boolean(order.warehouseReceived),
    receivedAt: order.receivedAt || null,
    returnAssignedToWarehouse: Boolean(order.returnAssignedToWarehouse),
    warehouseReturnStatus: order.warehouseReturnStatus || null,
    warehouseApproved: Boolean(order.warehouseApproved),
    warehouseApprovedAt: order.warehouseApprovedAt || null,
    warehouseReceiverName: order.warehouseReceiverName || "",
    returnAssignedBy: order.returnAssignedBy || "",
    returnSubmittedAt: order.returnSubmittedAt || null,
    returnAssignedAt: order.returnAssignedAt || null,
    assignedToMerchant: Boolean(order.assignedToMerchant),
    assignedToMerchantAt: order.assignedToMerchantAt || null,
    lifecycleHistory: Array.isArray(order.lifecycleHistory) ? order.lifecycleHistory : []
  };

  const statusPayload = {
    orderId: order.waybill || shipmentId,
    id: shipmentId,
    _id: order._id || shipmentId,
    waybill: order.waybill || shipmentId,
    status: order.status,
    notes: order.notes || "",
    note: order.notes || "",
    location: (currentCourier && currentCourier.name) || order.location || "",
    updatedByCourier: true,
    ...lifecyclePayload
  };

  try {
    await window.apiRequest("/api/shipments-status", {
      method: "PUT",
      headers,
      body: JSON.stringify(statusPayload)
    });

    await window.apiRequest("/api/shipments", {
      method: "PUT",
      headers,
      body: JSON.stringify({
        id: shipmentId,
        _id: order._id || shipmentId,
        waybill: order.waybill || shipmentId,
        status: order.status,
        notes: order.notes || "",
        note: order.notes || "",
        ...lifecyclePayload
      })
    });
  } catch (error) {
    console.error("Failed to sync order status/notes:", error);
    throw error;
  }
}

async function syncCourierShipmentsFromServer() {
  if (!currentCourier || typeof window.apiRequest !== "function") return;

  const courierId = String(currentCourier.id || currentCourier._id || "").trim().toLowerCase();
  const courierName = String(currentCourier.name || "").trim().toLowerCase();
  const courierUsername = String(currentCourier.username || currentCourier.code || "").trim().toLowerCase();
  const token =
    currentCourier.token ||
    sessionStorage.getItem("courier_token") ||
    localStorage.getItem("courier_token") ||
    "";
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

  try {
    const data = await window.apiRequest("/api/shipments", {
      method: "GET",
      headers: authHeaders
    });

    const rawList = Array.isArray(data)
      ? data
      : (data?.shipments || data?.orders || data?.data || []);

    const matchedShipments = rawList.filter(s => {
      if (!s || s.isDeleted === true) return false;

      const assignedIds = [
        s.courierId,
        s.delegateId,
        s.assignedCourierId,
        s.courier?._id,
        s.courier?.id,
        s.delegate?._id,
        s.delegate?.id
      ]
        .filter(Boolean)
        .map(v => String(v).trim().toLowerCase());

      const assignedNames = [
        s.courierAssigned,
        s.courierName,
        s.delegateName,
        s.courier,
        s.deliveryAgent,
        s.courier?.name,
        s.delegate?.name
      ]
        .filter(Boolean)
        .map(v => String(v).trim().toLowerCase());

      const idMatch = courierId && assignedIds.includes(courierId);
      const userMatch = courierUsername && (assignedIds.includes(courierUsername) || assignedNames.includes(courierUsername));
      const nameMatch = courierName && assignedNames.some(val => val === courierName || val.includes(courierName) || courierName.includes(val));

      return idMatch || userMatch || nameMatch;
    });

    const hadExistingOrders = Array.isArray(ordersData) && ordersData.length > 0;
    const previousByKey = new Map(
      (Array.isArray(ordersData) ? ordersData : []).map(o => [
        String(o.id || o._id || o.waybill || "").trim(),
        o
      ])
    );

    const newlyAssignedWaybills = [];

    ordersData = matchedShipments.map((item, idx) => {
      const normalized = typeof normalizeShipment === "function" ? normalizeShipment(item, idx) : item;
      const key = String(normalized.id || item._id || normalized.waybill || "").trim();
      const prev = previousByKey.get(key);
      const waybillText = normalized.waybill || key;

      if (!prev && hadExistingOrders) {
        newlyAssignedWaybills.push(waybillText);
      }

      if (prev) {
        const prevStatus = String(prev.status || "").trim();
        const nextStatus = String(normalized.status || "").trim();
        if (prevStatus && nextStatus && prevStatus !== nextStatus && !prev.autoReturnedOutOfCoverage) {
          pushCourierNotification(
            "تحديث حالة شحنة من الإدارة",
            `تم تغيير حالة البوليصة (${waybillText}) من (${prevStatus}) إلى (${nextStatus})`,
            {
              type: "info",
              dedupeKey: `order-status:${key}:${nextStatus}`
            }
          );
        }

        const wasWhApproved = Boolean(prev.warehouseApproved) || prev.warehouseReturnStatus === "approved" || prev.warehouseReturnStatus === "returned_confirmed";
        const isWhApproved = Boolean(item.warehouseApproved) || item.warehouseReturnStatus === "approved" || item.warehouseReturnStatus === "returned_confirmed";
        if (!wasWhApproved && isWhApproved) {
          pushCourierNotification(
            "اعتماد مرتجع بالمخزن",
            `تم اعتماد استلام المرتجع للبوليصة (${waybillText}) في المخزن`,
            {
              type: "success",
              dedupeKey: `wh-approved:${key}`
            }
          );
        }

        if (!prev.attemptApproved && Boolean(item.attemptApproved)) {
          pushCourierNotification(
            "اعتماد محاولة جديدة",
            `وافقت الإدارة على فتح محاولة تسليم جديدة للبوليصة (${waybillText})`,
            {
              type: "success",
              dedupeKey: `attempt-approved:${key}:${item.attemptNumber || item.attemptCount || ""}`
            }
          );
        }
      }

      return {
        ...normalized,
        warehouseReceived: Boolean(item.warehouseReceived ?? prev?.warehouseReceived),
        receivedAt: item.receivedAt || prev?.receivedAt || null,
        returnAssignedToWarehouse: Boolean(item.returnAssignedToWarehouse ?? prev?.returnAssignedToWarehouse),
        warehouseReturnStatus: item.warehouseReturnStatus || prev?.warehouseReturnStatus || null,
        warehouseApproved: Boolean(item.warehouseApproved ?? prev?.warehouseApproved),
        warehouseApprovedAt: item.warehouseApprovedAt || prev?.warehouseApprovedAt || null,
        warehouseReceiverName: item.warehouseReceiverName || prev?.warehouseReceiverName || "",
        returnSubmittedAt: item.returnSubmittedAt || prev?.returnSubmittedAt || null,
        returnAssignedAt: item.returnAssignedAt || prev?.returnAssignedAt || null,
        assignedToMerchant: Boolean(item.assignedToMerchant ?? prev?.assignedToMerchant),
        assignedToMerchantAt: item.assignedToMerchantAt || prev?.assignedToMerchantAt || null,
        lifecycleHistory: Array.isArray(item.lifecycleHistory) && item.lifecycleHistory.length
          ? item.lifecycleHistory
          : (Array.isArray(prev?.lifecycleHistory) ? prev.lifecycleHistory : [])
      };
    });

    if (newlyAssignedWaybills.length > 0) {
      pushCourierNotification(
        "شحنات جديدة مخصصة لك",
        `تم إضافة ${newlyAssignedWaybills.length} شحنة جديدة (${newlyAssignedWaybills.slice(0, 3).join("، ")})`,
        {
          type: "info",
          toast: true,
          dedupeKey: `new-shipments:${newlyAssignedWaybills.join("|")}`
        }
      );
    }

    if (typeof applyOutOfCoverageRulesToOrders === "function") {
      applyOutOfCoverageRulesToOrders(ordersData, true);
    }
    if (typeof saveCourierOrdersToStorage === "function") {
      saveCourierOrdersToStorage(ordersData);
    }

    const lastUpdatedEl = document.getElementById("lastUpdatedTime");
    if (lastUpdatedEl) {
      lastUpdatedEl.innerText = `آخر تحديث: ${new Date().toLocaleTimeString("ar-EG")}`;
    }

    renderAll();
  } catch (error) {
    console.error("Failed to sync shipments:", error);
    renderAll();
  }
}

async function handleLogin() {
  const usernameInput = document.getElementById("loginUsername")?.value.trim();
  const passwordInput = document.getElementById("loginPassword")?.value.trim();

  if (!usernameInput || !passwordInput) {
    showToast("يرجى إدخال اسم المستخدم أو الكود وكلمة المرور", "error");
    return;
  }

  if (typeof window.apiRequest !== "function") {
    showToast("إعدادات الاتصال بالسيرفر غير متوفرة", "error");
    return;
  }

  try {
    const data = await window.apiRequest("/api/couriers", { method: "GET" });
    const couriersList = Array.isArray(data)
      ? data
      : (data?.couriers || data?.delegates || data?.data || []);

    const matchedCourier = couriersList.find(c => {
      if (!c) return false;
      const possibleUsers = [
        c.username,
        c.user,
        c.code,
        c.courierCode,
        c.phone,
        c.email,
        c.name,
        c.id
      ]
        .filter(Boolean)
        .map(v => String(v).trim().toLowerCase());

      const inputLower = usernameInput.toLowerCase();
      const userMatches = possibleUsers.includes(inputLower);
      const passMatches = String(c.password ?? c.pass ?? "").trim() === passwordInput;

      return userMatches && passMatches;
    });

    if (!matchedCourier) {
      showToast("اسم المستخدم أو كلمة المرور غير صحيحة", "error");
      return;
    }

    currentCourier = {
      ...matchedCourier,
      id: matchedCourier._id || matchedCourier.id || matchedCourier.username || usernameInput,
      name: matchedCourier.name || matchedCourier.fullName || matchedCourier.username || usernameInput,
      zone: matchedCourier.zone || matchedCourier.governorate || matchedCourier.region || "نطاق محدد من الإدارة"
    };

    localStorage.setItem("courier_name", currentCourier.name);
    localStorage.setItem("courierId", currentCourier.id);
    sessionStorage.setItem("safira_active_courier", JSON.stringify(currentCourier));

    applyCourierSessionUI(currentCourier);
    showToast(`مرحباً بك ${currentCourier.name}`, "success");

    startAutomaticGPSHeartbeat();
    renderAll();
    await syncCourierShipmentsFromServer();
  } catch (error) {
    console.error("Courier login failed:", error);
    showToast("تعذر الاتصال بالسيرفر للتحقق من الحساب", "error");
  }
}

function handleLogout() {
  currentCourier = null;
  ordersData = [];
  notifications = [];
  safiraSeenNotificationKeys.clear();

  if (typeof setCourierAuthToken === "function") {
    setCourierAuthToken("");
  } else {
    sessionStorage.removeItem("courier_token");
    localStorage.removeItem("courier_token");
  }

  sessionStorage.removeItem("safira_active_courier");
  localStorage.removeItem("courier_name");
  localStorage.removeItem("courierId");

  if (trackingInterval) clearInterval(trackingInterval);
  if (watchId && navigator.geolocation) navigator.geolocation.clearWatch(watchId);

  document.getElementById("loginScreen")?.classList.remove("hidden");
  document.getElementById("mainHeader")?.classList.add("hidden");
  document.getElementById("statsSection")?.classList.add("hidden");
  document.getElementById("mainDashboard")?.classList.add("hidden");
  renderAll();
  showToast("تم تسجيل الخروج بنجاح", "warning");
}

let lastSentAt = 0;
let lastCoords = null;
let isSendingLocation = false;

function hasMeaningfulLocationChange(lat, lng) {
  const now = Date.now();
  const minIntervalMs = 10000; // 10 ثوانٍ كحد أدنى بين الإرسالات

  if (!lastCoords) return now - lastSentAt >= minIntervalMs;

  const latDiff = Math.abs(lat - lastCoords.lat);
  const lngDiff = Math.abs(lng - lastCoords.lng);
  const movedEnough = latDiff >= 0.00015 || lngDiff >= 0.00015; // ~15-20 متر تقريباً

  return movedEnough || now - lastSentAt >= minIntervalMs;
}

async function sendLiveLocation(lat, lng) {
  const courierName = currentCourier?.name || localStorage.getItem("courier_name") || "";
  const courierId = currentCourier?.id || localStorage.getItem("courierId") || "";
  const endpoint = window.SAFIRA_CONFIG?.LOCATION_ENDPOINT || "/api/courier-location";
  if (!endpoint || !courierId) return;

  if (!hasMeaningfulLocationChange(lat, lng) || isSendingLocation) return;

  isSendingLocation = true;
  const payload = JSON.stringify({ courierId, courierName, lat, lng });

  try {
    if (typeof window.apiRequest === "function" && endpoint.startsWith("/")) {
      await window.apiRequest(endpoint, { method: "POST", body: payload });
    } else {
      await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload
      });
    }
    lastSentAt = Date.now();
    lastCoords = { lat, lng };
  } catch (_) {
  } finally {
    isSendingLocation = false;
  }
}

function startAutomaticGPSHeartbeat() {
  if (trackingInterval) clearInterval(trackingInterval);
  if (typeof watchId !== "undefined" && watchId !== null && navigator.geolocation?.clearWatch) {
    navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }
  if (!("geolocation" in navigator)) return;

  navigator.geolocation.getCurrentPosition(
    position => {
      sendLiveLocation(position.coords.latitude, position.coords.longitude);
    },
    () => {},
    { enableHighAccuracy: true, maximumAge: 10000, timeout: 5000 }
  );

  watchId = navigator.geolocation.watchPosition(
    position => {
      sendLiveLocation(position.coords.latitude, position.coords.longitude);
    },
    () => {},
    { enableHighAccuracy: true, maximumAge: 10000, timeout: 5000 }
  );
}
function renderAll() {
  if (typeof updateStats === "function") updateStats();
  if (typeof renderOrdersTable === "function") renderOrdersTable();
  if (typeof renderWarehouseOperations === "function") renderWarehouseOperations();
  if (typeof syncWarehouseSubBadges === "function") {
    const pendingReceive = typeof getPendingReceiveOrdersList === "function" ? getPendingReceiveOrdersList().length : 0;
    const pendingReturn = typeof getPendingReturnOrdersList === "function" ? getPendingReturnOrdersList().length : 0;
    syncWarehouseSubBadges(pendingReceive, pendingReturn);
  }
  if (typeof renderFinancials === "function") renderFinancials();
  if (typeof updateBadges === "function") updateBadges();
  if (typeof renderNotifications === "function") renderNotifications();
}

function switchTab(tabId) {
  activeTab = tabId;
  document.querySelectorAll(".tab-content").forEach(el => el.classList.add("hidden"));
  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.className = "tab-btn px-5 py-2.5 rounded-xl font-bold text-sm bg-white text-slate-600 hover:bg-slate-100 shadow-sm border border-slate-200 flex items-center gap-2 transition";
  });
  document.getElementById(`tabContent-${tabId}`)?.classList.remove("hidden");
  const activeBtn = document.getElementById(`tabBtn-${tabId}`);
  if (activeBtn) {
    activeBtn.className = "tab-btn px-5 py-2.5 rounded-xl font-bold text-sm bg-safira-600 text-white shadow-md flex items-center gap-2 transition";
  }
}

function escapeCourierHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function syncWarehouseSubBadges(pendingReceiveCount, pendingReturnCount) {
  const receiveIds = [
    "warehouseReceiveCount",
    "pendingReceiveBadge",
    "receiveOrdersCount",
    "warehouseReceiveBadge"
  ];
  const returnIds = [
    "warehouseReturnCount",
    "pendingReturnBadge",
    "returnOrdersCount",
    "warehouseReturnBadge"
  ];

  for (const id of receiveIds) {
    const el = document.getElementById(id);
    if (el) el.innerText = `${pendingReceiveCount} بوليصة`;
  }

  for (const id of returnIds) {
    const el = document.getElementById(id);
    if (el) el.innerText = `${pendingReturnCount} أوردر`;
  }

  const whTabContent = document.getElementById("tabContent-warehouse") || document.body;
  whTabContent.querySelectorAll("span, div").forEach(el => {
    if (el.children.length > 0) return;
    const txt = String(el.textContent || "").trim();
    if (/^\d+\s*بوليصة$/.test(txt)) {
      el.textContent = `${pendingReceiveCount} بوليصة`;
    } else if (/^\d+\s*أوردر$/.test(txt)) {
      el.textContent = `${pendingReturnCount} أوردر`;
    }
  });
}

function confirmCourierOrderReceipt(orderId) {
  const order = (Array.isArray(ordersData) ? ordersData : []).find(
    o => String(o?.id) === String(orderId)
  );
  if (!order) return;

  const nowIso = new Date().toISOString();
  const actorName =
    (typeof currentCourier !== "undefined" && currentCourier?.name)
      ? currentCourier.name
      : (order.courier || order.courierName || "المندوب");

  order.warehouseReceived = true;
  order.receivedAt = nowIso;

  if (typeof appendShipmentLifecycleEvent === "function") {
    appendShipmentLifecycleEvent(order, "courier_receipt_confirmed", actorName);
  } else {
    if (!Array.isArray(order.lifecycleHistory)) order.lifecycleHistory = [];
    order.lifecycleHistory.push({
      stage: "courier_receipt_confirmed",
      status: order.status || "",
      actor: actorName,
      at: nowIso
    });
  }

  if (typeof saveCourierOrdersToStorage === "function") {
    saveCourierOrdersToStorage(ordersData);
  }

  if (typeof enqueueOrPushOrderUpdate === "function") {
    enqueueOrPushOrderUpdate(order);
  } else if (typeof pushOrderStatusToServer === "function") {
    Promise.resolve(pushOrderStatusToServer(order)).catch(() => {});
  }

  if (typeof showToast === "function") {
    showToast(`تم تأكيد استلام البوليصة (${order.waybill || order.id})`, "success");
  }
  if (typeof renderAll === "function") {
    renderAll();
  }
}

function isOrderFinalOrActionedStatus(status) {
  const raw = String(status || "").trim();
  if (!raw || raw === "جديد" || raw === "مؤجل") return false;

  const key = typeof normalizeStatusKey === "function"
    ? normalizeStatusKey(raw)
    : raw.toLowerCase();

  const builtInFinal = [
    "تم التسليم",
    "مرتجع",
    "رفض بعد الوصول",
    "رفض وتهرب"
  ];

  if (
    builtInFinal.includes(raw) ||
    builtInFinal.some(s => (typeof normalizeStatusKey === "function" ? normalizeStatusKey(s) : s) === key)
  ) {
    return true;
  }

  const rule = typeof findMatchingStatusRule === "function"
    ? findMatchingStatusRule(raw)
    : (typeof findStatusRule === "function" ? findStatusRule(raw) : null);

  if (!rule) return false;

  return Boolean(
    rule.warehouseAction === "return_to_warehouse" ||
    String(rule.collectionType || "zero") !== "zero" ||
    String(rule.courierCommissionType || "zero") !== "zero" ||
    String(rule.damageTarget || "none") !== "none"
  );
}

function classifyOrderForStats(order) {
  const status = String(order?.status || "جديد").trim();
  const key = typeof normalizeStatusKey === "function"
    ? normalizeStatusKey(status)
    : status.toLowerCase();

  if (status === "تم التسليم" || key === "تم التسليم" || key === "مسلم" || key === "delivered") {
    return "delivered";
  }

  if (status === "مؤجل" || key === "مؤجل" || key.includes("مؤجل")) {
    return "postponed";
  }

  const rule = typeof findMatchingStatusRule === "function"
    ? findMatchingStatusRule(status)
    : (typeof findStatusRule === "function" ? findStatusRule(status) : null);

  const isEscapeOrRefusal =
    status === "رفض وتهرب" ||
    key.includes("تهرب") ||
    key.includes("رفض وتهرب");

  if (isEscapeOrRefusal) {
    return "refusedEscaped";
  }

  const isRefusedAfterArrival =
    status === "رفض بعد الوصول" ||
    key.includes("رفض بعد الوصول") ||
    key.includes("رفض عند الاستلام");

  if (isRefusedAfterArrival) {
    return "refusedArrival";
  }

  const isReturn =
    status === "مرتجع" ||
    key === "مرتجع" ||
    key.includes("مرتجع") ||
    rule?.warehouseAction === "return_to_warehouse";

  if (isReturn) {
    return "returned";
  }

  return "new";
}

function updateStats() {
  const list = Array.isArray(ordersData) ? ordersData : [];
  let newCount = 0;
  let deliveredCount = 0;
  let returnedCount = 0;
  let refusedArrivalCount = 0;
  let refusedEscapedCount = 0;
  let postponedCount = 0;

  for (const order of list) {
    if (!order) continue;
    const bucket = classifyOrderForStats(order);
    if (bucket === "delivered") deliveredCount++;
    else if (bucket === "returned") returnedCount++;
    else if (bucket === "refusedArrival") refusedArrivalCount++;
    else if (bucket === "refusedEscaped") refusedEscapedCount++;
    else if (bucket === "postponed") postponedCount++;
    else newCount++;
  }

  const setStat = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.innerText = val;
  };

  setStat("statTotal", list.length);
  setStat("statNew", newCount);
  setStat("statDelivered", deliveredCount);
  setStat("statReturned", returnedCount);
  setStat("statRefusedArrival", refusedArrivalCount);
  setStat("statRefusedEscaped", refusedEscapedCount);
  setStat("statPostponed", postponedCount);
  setStat("ordersCountTab", list.length);
}

function getPendingReceiveOrdersList() {
  const list = Array.isArray(ordersData) ? ordersData : [];
  return list.filter(o => {
    if (!o || o.warehouseReceived === true) return false;
    if (isOrderFinalOrActionedStatus(o.status)) return false;
    return true;
  });
}

function submitOrderReturnToWarehouse(orderId) {
  const order = (Array.isArray(ordersData) ? ordersData : []).find(
    o => String(o?.id) === String(orderId)
  );
  if (!order) return;

  const safeKey = String(orderId).replace(/[^a-zA-Z0-9_-]/g, "_");
  const receiverInput = document.getElementById(`returnReceiverInput_${safeKey}`);
  const receiverName = String(receiverInput?.value || "").trim();

  if (!receiverName) {
    if (typeof showToast === "function") {
      showToast("من فضلك اكتب أو اختر اسم موظف المخزن المستلم", "error");
    }
    receiverInput?.focus();
    return;
  }

  const nowIso = new Date().toISOString();
  const courierName =
    (typeof currentCourier !== "undefined" && currentCourier?.name)
      ? currentCourier.name
      : (order.courier || order.courierName || "المندوب");

  order.warehouseReturnStatus = "pending";
  order.returnAssignedToWarehouse = true;
  order.warehouseApproved = false;
  order.warehouseReceiverName = receiverName;
  order.returnAssignedBy = courierName;
  order.returnSubmittedAt = nowIso;
  order.returnAssignedAt = nowIso;
  order.courierChangedAt = order.courierChangedAt || nowIso;
  order.returnedAt = order.returnedAt || nowIso;

  if (typeof appendShipmentLifecycleEvent === "function") {
    appendShipmentLifecycleEvent(order, "return_assigned_to_warehouse", courierName, {
      warehouseReceiverName: receiverName
    });
  }

  if (typeof saveCourierOrdersToStorage === "function") {
    saveCourierOrdersToStorage(ordersData);
  }

  if (typeof enqueueOrPushOrderUpdate === "function") {
    enqueueOrPushOrderUpdate(order);
  } else if (typeof pushOrderStatusToServer === "function") {
    Promise.resolve(pushOrderStatusToServer(order)).catch(() => {});
  }

  if (typeof pushCourierNotification === "function") {
    pushCourierNotification(
      "إسناد مرتجع للمخزن",
      `تم إسناد البوليصة (${order.waybill || order.id}) للمخزن باسم (${receiverName})`,
      {
        type: "info",
        dedupeKey: `return-assigned:${order.id}:${nowIso}`
      }
    );
  }

  if (typeof showToast === "function") {
    showToast(`تم إرسال المرتجع (${order.waybill || order.id}) للمخزن باسم (${receiverName})`, "success");
  }

  if (typeof renderAll === "function") {
    renderAll();
  }
}

function getPendingReturnOrdersList() {
  const list = Array.isArray(ordersData) ? ordersData : [];
  return list.filter(o => {
    if (!o) return false;
    const isReturn = typeof isWarehouseReturnStatus === "function"
      ? isWarehouseReturnStatus(o)
      : (o.status === "مرتجع" || o.status === "رفض وتهرب" || o.status === "رفض بعد الوصول");

    const alreadySubmitted =
      o.warehouseReturnStatus === "returned_confirmed" ||
      o.warehouseReturnStatus === "pending" ||
      o.warehouseReturnStatus === "pending_admin_approval" ||
      o.warehouseReturnStatus === "approved" ||
      Boolean(o.returnAssignedToWarehouse) ||
      Boolean(o.warehouseApproved);

    return isReturn && !alreadySubmitted;
  });
}

function getRuleDrivenFinancialOrders() {
  const list = Array.isArray(ordersData) ? ordersData : [];
  return list.filter(o => {
    if (!o) return false;
    if (o.status === "تم التسليم") return true;
    const rule = typeof findStatusRule === "function" ? findStatusRule(o.status) : null;
    if (!rule) return false;
    return (
      rule.courierCommissionType === "table" ||
      rule.collectionType === "shipping_table" ||
      rule.collectionType === "fixed" ||
      rule.collectionType === "percentage" ||
      rule.collectionType === "order_amount" ||
      Number(o.collectedAmount || 0) > 0 ||
      Number(o.courierCommission || 0) > 0
    );
  });
}

function renderWarehouseOperations() {
  const receiveContainer = document.getElementById("warehouseReceiveGrid");
  const returnContainer = document.getElementById("warehouseReturnGrid");

  const pendingReceiveOrders = getPendingReceiveOrdersList();
  const returnOrders = getPendingReturnOrdersList();

  if (receiveContainer) {
    if (!pendingReceiveOrders.length) {
      receiveContainer.innerHTML = `<div class="col-span-full p-4 text-center text-slate-400 bg-slate-50 rounded-xl">لا توجد بوليصات معلقة للاستلام</div>`;
    } else {
      receiveContainer.innerHTML = pendingReceiveOrders.map(o => `
        <div class="p-4 rounded-xl border border-slate-200 bg-white flex items-center justify-between gap-3">
          <div>
            <div class="font-black text-slate-900 text-sm">${escapeCourierHtml(o.waybill || o.id)}</div>
            <div class="text-xs text-slate-500">${escapeCourierHtml(o.customerName || "-")} • ${escapeCourierHtml(o.governorate || "-")}</div>
            <div class="text-[11px] font-bold text-blue-700 mt-1">الحالة: ${escapeCourierHtml(o.status || "جديد")}</div>
          </div>
          <button type="button" onclick="confirmCourierOrderReceipt('${escapeCourierHtml(o.id)}')" data-allow-rapid="true"
            class="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shrink-0">
            تأكيد الاستلام
          </button>
        </div>
      `).join("");
    }
  }

  if (returnContainer) {
    if (!returnOrders.length) {
      returnContainer.innerHTML = `<div class="col-span-full p-4 text-center text-slate-400 bg-slate-50 rounded-xl">لا توجد مرتجعات للمخزن</div>`;
    } else {
      returnContainer.innerHTML = returnOrders.map(o => {
        const safeKey = String(o.id).replace(/[^a-zA-Z0-9_-]/g, "_");
        return `
          <div class="p-4 rounded-xl border border-amber-200 bg-amber-50/40 space-y-3">
            <div class="flex items-start justify-between gap-2">
              <div>
                <div class="font-black text-slate-900 text-sm">${escapeCourierHtml(o.waybill || o.id)}</div>
                <div class="text-xs text-slate-600">${escapeCourierHtml(o.customerName || "-")} • ${escapeCourierHtml(o.governorate || "-")}</div>
              </div>
              <span class="text-xs font-bold px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800">${escapeCourierHtml(o.status || "مرتجع")}</span>
            </div>

            <div class="flex items-center gap-2">
              <input type="text" id="returnReceiverInput_${escapeCourierHtml(safeKey)}" value="${escapeCourierHtml(o.warehouseReceiverName || "")}"
                placeholder="اسم موظف المخزن المستلم..."
                class="flex-1 text-xs px-3 py-2 rounded-xl border border-slate-300 bg-white" />
              <button type="button" onclick="submitOrderReturnToWarehouse('${escapeCourierHtml(o.id)}')" data-allow-rapid="true"
                class="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black shrink-0">
                إسناد للمخزن
              </button>
            </div>
          </div>
        `;
      }).join("");
    }
  }

  updateBadges();
}

function updateBadges() {
  const pendingReceive = getPendingReceiveOrdersList().length;
  const returnsReady = getPendingReturnOrdersList().length;
  const whTabEl = document.getElementById("warehouseCountTab");
  if (whTabEl) whTabEl.innerText = pendingReceive + returnsReady;

  const notifEl = document.getElementById("notifBadge");
  if (notifEl) notifEl.innerText = Array.isArray(notifications) ? notifications.length : 0;
}

function isDeliveredFinalStatus(statusVal) {
  const norm = typeof normalizeStatusKey === "function"
    ? normalizeStatusKey(statusVal || "")
    : String(statusVal || "").trim().toLowerCase();
  return norm === "تم التسليم" || norm === "delivered";
}

function renderOrdersTable() {
  const tbody = document.getElementById("ordersTableBody");
  if (!tbody) return;
  tbody.innerHTML = "";

  const normalizeSt = (v) =>
    typeof normalizeStatusKey === "function"
      ? normalizeStatusKey(v || "")
      : String(v || "").trim().toLowerCase();

  const searchVal = (document.getElementById("orderSearchInput")?.value || "").toLowerCase().trim();
  const statusFilter = document.getElementById("orderStatusFilter")?.value || "all";
  const statusFilterNorm = normalizeSt(statusFilter);

  const availableStatuses =
    typeof getAvailableCourierStatuses === "function"
      ? getAvailableCourierStatuses()
      : ["جديد", "تم التسليم", "مرتجع", "رفض بعد الوصول", "مؤجل"];

  const filtered = (Array.isArray(ordersData) ? ordersData : []).filter(o => {
    if (!o) return false;
    const matchSearch =
      String(o.waybill || "").toLowerCase().includes(searchVal) ||
      String(o.customerName || "").toLowerCase().includes(searchVal) ||
      String(o.phone || "").toLowerCase().includes(searchVal);
    const matchStatus =
      statusFilter === "all" ||
      o.status === statusFilter ||
      normalizeSt(o.status) === statusFilterNorm;
    return matchSearch && matchStatus;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="p-8 text-center text-slate-400">لا توجد أوردرات مخصصة لك حالياً</td></tr>`;
    return;
  }

  const maxAttempts = typeof MAX_ORDER_ATTEMPTS === "number" ? MAX_ORDER_ATTEMPTS : 3;

  filtered.forEach(order => {
    const currentStatus = String(order.status || "جديد");
    const currentStatusNorm = normalizeSt(currentStatus);
    const isDelivered = isDeliveredFinalStatus(currentStatus);
    const isReturnedStatus =
      currentStatusNorm === normalizeSt("مرتجع") || currentStatusNorm === "returned";

    const hasCourierRatesLoaded =
      typeof getCourierRatesList === "function" &&
      Array.isArray(getCourierRatesList()) &&
      getCourierRatesList().length > 0;

    const isOutOfCoverage = isDelivered
      ? false
      : hasCourierRatesLoaded && typeof isOrderCoveredByCourierRates === "function"
        ? !isOrderCoveredByCourierRates(order)
        : Boolean(order.isOutOfCoverage || order.autoReturnedOutOfCoverage);

    const isAutoReturnedOutOfCoverage =
      !isDelivered &&
      isOutOfCoverage &&
      (Boolean(order.autoReturnedOutOfCoverage) || isReturnedStatus);

    const attemptNum =
      typeof getOrderAttemptCount === "function"
        ? getOrderAttemptCount(order)
        : Math.min(maxAttempts, Math.max(1, Number(order.attemptNumber ?? order.attemptCount ?? 1) || 1));

    const isLocked = isDelivered
      ? true
      : typeof isOrderStatusLockedForCourier === "function"
        ? isOrderStatusLockedForCourier(order)
        : (isAutoReturnedOutOfCoverage || (currentStatusNorm !== "" && currentStatusNorm !== normalizeSt("جديد") && !order.attemptApproved));

    const canReqAttempt = isDelivered || isOutOfCoverage || isAutoReturnedOutOfCoverage
      ? false
      : typeof canRequestAnotherAttempt === "function"
        ? canRequestAnotherAttempt(order)
        : (currentStatusNorm !== "" && currentStatusNorm !== normalizeSt("جديد") && attemptNum < maxAttempts && order.attemptRequestStatus !== "pending");

    const isPendingAttempt = !isDelivered && !isOutOfCoverage && !isAutoReturnedOutOfCoverage && order.attemptRequestStatus === "pending";
    const isMaxedOut = !isDelivered && !isOutOfCoverage && !isAutoReturnedOutOfCoverage && attemptNum >= maxAttempts && currentStatusNorm !== "" && currentStatusNorm !== normalizeSt("جديد");

    const statusOptionsList = [...availableStatuses];
    const hasCurrent = statusOptionsList.some(st => normalizeSt(st) === currentStatusNorm);
    if (currentStatus && !hasCurrent) {
      statusOptionsList.unshift(currentStatus);
    }

    const optionsHtml = statusOptionsList
      .map(st => {
        const isSelected = normalizeSt(st) === currentStatusNorm ? "selected" : "";
        return `<option value="${escapeCourierHtml(st)}" ${isSelected}>${escapeCourierHtml(st)}</option>`;
      })
      .join("");

    const attemptBadgeHtml = (attemptNum > 1 || (isLocked && !isDelivered))
      ? `<span class="inline-block mr-1.5 px-2 py-0.5 text-[11px] font-bold rounded-full bg-indigo-100 text-indigo-800">محاولة رقم ${attemptNum}</span>`
      : "";

    const locObj = order.statusLocation;
    const hasCoords =
      locObj && Number.isFinite(Number(locObj.lat)) && Number.isFinite(Number(locObj.lng));
    const isNonNewStatus =
      currentStatusNorm !== "" && currentStatusNorm !== normalizeSt("جديد");

    const statusLocationHtml = hasCoords
      ? `<div class="mt-1.5 inline-flex flex-wrap items-center gap-1.5 px-2 py-1 rounded-lg bg-sky-50 border border-sky-200 text-[11px] font-bold text-sky-900">
           <span>📍</span>
           <a href="https://www.google.com/maps?q=${encodeURIComponent(locObj.lat)},${encodeURIComponent(locObj.lng)}" target="_blank" rel="noopener noreferrer" class="text-sky-700 hover:underline" dir="ltr">
             ${Number(locObj.lat).toFixed(5)}, ${Number(locObj.lng).toFixed(5)}
           </a>
           ${locObj.accuracy ? `<span class="text-sky-600/80 font-normal">(±${Math.round(locObj.accuracy)}م)</span>` : ""}
         </div>`
      : isNonNewStatus
        ? `<div class="mt-1 text-[11px] font-bold text-slate-400">📍 بدون إحداثيات</div>`
        : "";

    const lockNoticeHtml = isAutoReturnedOutOfCoverage
      ? `<div class="mt-1 text-[11px] font-bold text-rose-600">خارج التغطية (مرتجع تلقائي - مقفول)</div>`
      : isDelivered
        ? `<div class="mt-1 text-[11px] font-bold text-emerald-700">تم التسليم (نهائي ومقفول)</div>`
        : canReqAttempt
          ? `<button type="button" onclick="requestAnotherOrderAttempt('${escapeCourierHtml(order.id)}')" class="mt-1.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 transition">طلب محاولة أخرى</button>`
          : isPendingAttempt
            ? `<div class="mt-1.5 text-[11px] font-bold text-amber-600">بانتظار اعتماد الإدارة لمحاولة رقم ${order.requestedAttemptNumber || Math.min(maxAttempts, attemptNum + 1)}</div>`
            : isMaxedOut
              ? `<div class="mt-1.5 text-[11px] font-bold text-rose-600">الحد الأقصى للمحاولات (${maxAttempts}/${maxAttempts})</div>`
              : "";

    const tr = document.createElement("tr");
    tr.className = "hover:bg-slate-50 transition";
    tr.innerHTML = `
      <td class="p-4 font-black text-slate-900">${escapeCourierHtml(order.waybill)}</td>
      <td class="p-4">
        <div class="font-bold text-slate-800">${escapeCourierHtml(order.customerName)}</div>
        <div class="text-xs text-slate-500">${escapeCourierHtml(order.phone)}</div>
      </td>
      <td class="p-4">
        <div class="font-bold text-slate-700">${escapeCourierHtml(order.governorate)}</div>
        <div class="text-xs text-slate-400">${escapeCourierHtml(order.address)}</div>
      </td>
      <td class="p-4 font-black text-slate-900">${Number(order.amount || 0).toLocaleString()} ج.م</td>
      <td class="p-4">
        <div class="flex flex-wrap items-center gap-1">
          <select ${isLocked ? "disabled" : ""} onchange="handleOrderStatusChange('${escapeCourierHtml(order.id)}', this.value)" class="text-xs font-bold px-3 py-1.5 rounded-xl border border-slate-300 ${isLocked ? "bg-slate-100 text-slate-500 cursor-not-allowed opacity-80" : "bg-slate-50"}">
            ${optionsHtml}
          </select>
          ${attemptBadgeHtml}
        </div>
        ${statusLocationHtml}
        ${lockNoticeHtml}
      </td>
      <td class="p-4">
        <input type="text" value="${escapeCourierHtml(order.notes || "")}" onblur="updateOrderNotes('${escapeCourierHtml(order.id)}', this.value)" class="w-full text-xs p-2 bg-slate-50 border border-slate-200 rounded-lg">
      </td>
    `;
    tbody.appendChild(tr);
  });
}
function filterOrders() {
  renderOrdersTable();
}

function updateOrderNotes(id, val) {
  const order = ordersData.find(x => String(x?.id) === String(id));
  if (!order) return;
  order.notes = val;
  if (typeof saveCourierOrdersToStorage === "function") {
    saveCourierOrdersToStorage(ordersData);
  }
  if (typeof enqueueOrPushOrderUpdate === "function") {
    enqueueOrPushOrderUpdate(order);
  } else if (typeof pushOrderStatusToServer === "function") {
    Promise.resolve(pushOrderStatusToServer(order)).catch(() => {});
  }
  if (typeof showToast === "function") {
    showToast("تم حفظ الملاحظة", "success");
  }
}

function normalizeShipment(s, idx = 0) {
  return {
    id: s.id || s._id || `SHP-${idx + 1}`,
    waybill: s.waybill || s.trackingNumber || s.code || s.id || `SF-${idx + 1}`,
    customerName: s.customerName || s.recipientName || s.clientName || "عميل",
    phone: s.phone || s.recipientPhone || s.clientPhone || "",
    governorate: s.governorate || s.city || s.area || "",
    address: s.address || s.street || "",
    amount: Number(s.amount ?? s.price ?? s.cod ?? s.totalAmount ?? 0),
    shippingFee: Number(s.shippingFee ?? s.shipping ?? s.commission ?? s.deliveryFee ?? 0),
    collectedAmount: Number(s.collectedAmount ?? 0),
    courierCommission: Number(s.courierCommission ?? s.cShip ?? s.commission ?? 0),
    merchantShippingCharge: Number(s.merchantShippingCharge ?? 0),
    damageAmount: Number(s.damageAmount ?? 0),
    damageTarget: s.damageTarget || "none",
    status: s.status || "جديد",
    notes: s.notes || "",
    warehouseReceived: Boolean(s.warehouseReceived),
    warehouseReturnStatus: s.warehouseReturnStatus || null,
    returnAssignedToWarehouse: Boolean(s.returnAssignedToWarehouse),
    warehouseReceiverName: s.warehouseReceiverName || "",
    postponeDate: s.postponeDate || null,
    custodyReturned: Boolean(s.custodyReturned),
    custodyApproved: Boolean(s.custodyApproved),
    custodyPending: Boolean(s.custodyPending),
    custodyReturnedAmount: Number(s.custodyReturnedAmount ?? 0) || 0,
    custodyPendingAmount: Number(s.custodyPendingAmount ?? 0) || 0,
    settled: Boolean(s.settled)
  };
}

function applyStatusRuleToOrder(order, statusName) {
  if (!order) return order;
  const targetStatus = String(statusName ?? order.status ?? "جديد").trim();
  order.status = targetStatus;

  const evalRes = typeof evaluateOrderByStatusRule === "function"
    ? evaluateOrderByStatusRule(order)
    : null;

  if (evalRes) {
    order.collectedAmount = Number(evalRes.collectedAmount || 0);
    order.courierCommission = Number(evalRes.courierCommission || 0);
    order.merchantShippingCharge = Number(evalRes.merchantShippingCharge || 0);
    order.damageAmount = Number(evalRes.damageAmount || 0);
    order.damageTarget = evalRes.damageTarget || "none";
    order.requiresWarehouseReturn = Boolean(evalRes.requiresWarehouseReturn);
    order.appliedStatusRule = evalRes.rule?.statusName || targetStatus;

    if (evalRes.requiresWarehouseReturn && order.warehouseReturnStatus !== "returned_confirmed") {
      if (!order.warehouseReturnStatus) {
        order.warehouseReturnStatus = "pending_warehouse_return";
      }
    } else if (!evalRes.requiresWarehouseReturn && order.warehouseReturnStatus === "pending_warehouse_return") {
      order.warehouseReturnStatus = null;
    }
  }

  return order;
}

function confirmPostponeDate() {
  const dateVal = document.getElementById("postponeDateInput")?.value;
  const order = (Array.isArray(ordersData) ? ordersData : []).find(
    o => String(o?.id) === String(activePostponeOrderId)
  );

  if (order && dateVal) {
    order.postponeDate = dateVal;
    const chosenDate = new Date(dateVal);
    const diffDays = (chosenDate - new Date()) / (1000 * 60 * 60 * 24);
    const nextStatus = diffDays > 7 ? "مرتجع" : "مؤجل";

    if (typeof applyStatusRuleToOrder === "function") {
      applyStatusRuleToOrder(order, nextStatus);
    } else {
      order.status = nextStatus;
    }

    if (nextStatus === "مرتجع" && !String(order.notes || "").trim()) {
      order.notes = `تحويل تلقائي إلى مرتجع لتجاوز موعد التأجيل 7 أيام (${dateVal})`;
    }

    if (typeof appendShipmentLifecycleEvent === "function") {
      appendShipmentLifecycleEvent(
        order,
        nextStatus === "مرتجع" ? "postpone_auto_returned" : "postponed",
        currentCourier?.name || "المندوب",
        { postponeDate: dateVal, notes: order.notes || "" }
      );
    }

    if (typeof saveCourierOrdersToStorage === "function") {
      saveCourierOrdersToStorage(ordersData);
    }

    if (typeof enqueueOrPushOrderUpdate === "function") {
      enqueueOrPushOrderUpdate(order);
    } else if (typeof pushOrderStatusToServer === "function") {
      Promise.resolve(pushOrderStatusToServer(order)).catch(() => {});
    }

    const waybillLabel = order.waybill || order.id || "";
    if (order.status === "مرتجع") {
      if (typeof pushCourierNotification === "function") {
        pushCourierNotification(
          "تحويل تلقائي إلى مرتجع",
          `تم تحويل البوليصة (${waybillLabel}) إلى مرتجع لتجاوز موعد التأجيل 7 أيام (${dateVal})`,
          {
            type: "warning",
            dedupeKey: `postpone-return:${order.id}:${dateVal}`
          }
        );
      }
      if (typeof showToast === "function") {
        showToast("تم تحويل الأوردر آلياً إلى مرتجع لتجاوز التأجيل أسبوعاً", "success");
      }
    } else if (typeof showToast === "function") {
      showToast("تم تأجيل الأوردر بنجاح", "success");
    }
  }

  activePostponeOrderId = null;
  const dateInput = document.getElementById("postponeDateInput");
  if (dateInput) dateInput.value = "";
  document.getElementById("postponeModal")?.classList.add("hidden");
  if (typeof renderAll === "function") {
    renderAll();
  }
}

function closePostponeModal() {
  activePostponeOrderId = null;
  const dateInput = document.getElementById("postponeDateInput");
  if (dateInput) dateInput.value = "";
  document.getElementById("postponeModal")?.classList.add("hidden");
  if (typeof renderOrdersTable === "function") {
    renderOrdersTable();
  }
}

function getOrderFinancialBreakdown(order) {
  if (!order) {
    return {
      collectedAmount: 0,
      courierCommission: 0,
      netCourierCommission: 0,
      merchantShippingCharge: 0,
      damageAmount: 0,
      damageTarget: "none",
      netCompanyAmount: 0,
      hasFinancialImpact: false
    };
  }

  if (typeof evaluateOrderByStatusRule === "function") {
    return evaluateOrderByStatusRule(order);
  }

  const isDelivered = String(order.status || "").trim() === "تم التسليم";
  const collectedAmount = isDelivered ? (Number(order.amount ?? order.cod ?? 0) || 0) : 0;
  const courierCommission = typeof resolveOrderCourierCommission === "function"
    ? Number(resolveOrderCourierCommission(order) || 0)
    : (Number(order.courierCommission ?? order.cShip ?? order.commission ?? 0) || 0);

  return {
    collectedAmount,
    courierCommission,
    netCourierCommission: courierCommission,
    merchantShippingCharge: 0,
    damageAmount: 0,
    damageTarget: "none",
    netCompanyAmount: collectedAmount - courierCommission,
    hasFinancialImpact: isDelivered || collectedAmount > 0 || courierCommission > 0
  };
}

function calculateCourierFinancialSummary() {
  const list = Array.isArray(ordersData) ? ordersData : [];
  const roundMoney = typeof roundCourierMoney === "function"
    ? roundCourierMoney
    : (n) => Math.round((Number(n) || 0) * 100) / 100;

  const financialEntries = list
    .map(order => ({
      order,
      evalData: getOrderFinancialBreakdown(order)
    }))
    .filter(({ order, evalData }) => {
      const isDelivered = String(order?.status || "").trim() === "تم التسليم";
      return isDelivered || Boolean(evalData?.hasFinancialImpact);
    });

  const deliveredOrders = financialEntries.map(item => item.order);

  const totalCollected = roundMoney(
    financialEntries.reduce(
      (sum, { evalData }) => sum + (Number(evalData?.collectedAmount) || 0),
      0
    )
  );

  const totalCommission = roundMoney(
    financialEntries.reduce(
      (sum, { evalData }) => sum + (Number(evalData?.netCourierCommission ?? evalData?.courierCommission) || 0),
      0
    )
  );

  const grossCustody = roundMoney(
    financialEntries.reduce((sum, { evalData }) => {
      const netComp = Number(evalData?.netCompanyAmount);
      const fallbackNet = (Number(evalData?.collectedAmount) || 0) - (Number(evalData?.courierCommission) || 0);
      return sum + (Number.isNaN(netComp) ? fallbackNet : netComp);
    }, 0)
  );

  const returnedCustody = roundMoney(
    financialEntries.reduce((sum, { order, evalData }) => {
      const netComp = Number(evalData?.netCompanyAmount);
      const fallbackNet = (Number(evalData?.collectedAmount) || 0) - (Number(evalData?.courierCommission) || 0);
      const fullNet = Math.max(0, roundMoney(Number.isNaN(netComp) ? fallbackNet : netComp));

      if (order?.custodyReturned || order?.custodyApproved || order?.settled) {
        return sum + fullNet;
      }
      const partialReturned = Number(order?.custodyReturnedAmount || 0) || 0;
      return sum + Math.min(fullNet, Math.max(0, roundMoney(partialReturned)));
    }, 0)
  );

  const pendingCustody = roundMoney(
    financialEntries.reduce((sum, { order, evalData }) => {
      const netComp = Number(evalData?.netCompanyAmount);
      const fallbackNet = (Number(evalData?.collectedAmount) || 0) - (Number(evalData?.courierCommission) || 0);
      const fullNet = Math.max(0, roundMoney(Number.isNaN(netComp) ? fallbackNet : netComp));

      const alreadyReturned = (order?.custodyReturned || order?.custodyApproved || order?.settled)
        ? fullNet
        : Math.min(fullNet, Math.max(0, roundMoney(Number(order?.custodyReturnedAmount || 0) || 0)));

      const remainingOnOrder = Math.max(0, roundMoney(fullNet - alreadyReturned));
      if (remainingOnOrder <= 0) return sum;

      if (order?.custodyPending && !Number(order?.custodyPendingAmount)) {
        return sum + remainingOnOrder;
      }
      const partialPending = Number(order?.custodyPendingAmount || 0) || 0;
      return sum + Math.min(remainingOnOrder, Math.max(0, roundMoney(partialPending)));
    }, 0)
  );

  const remainingCustody = Math.max(0, roundMoney(grossCustody - returnedCustody - pendingCustody));
  const companyShare = remainingCustody;
  const custodyReturned = remainingCustody === 0 && pendingCustody === 0 && grossCustody > 0;

  return {
    deliveredOrders,
    financialEntries,
    totalCollected,
    totalCommission,
    grossCustody,
    returnedCustody,
    pendingCustody,
    remainingCustody,
    companyShare,
    custodyReturned
  };
}

function getDeliveredOrderCommission(o) {
  const breakdown = getOrderFinancialBreakdown(o);
  return Number(breakdown.netCourierCommission ?? breakdown.courierCommission ?? 0) || 0;
}

function renderFinancials() {
  const banner = document.getElementById("financialBannerContainer");
  const tableBody = document.getElementById("financialTableBody");
  if (!banner || !tableBody) return;

  const summary = calculateCourierFinancialSummary();
  const mode = getCourierAccountMode(currentCourier);
  const entries = Array.isArray(summary.financialEntries) ? summary.financialEntries : [];

  if (entries.length === 0) {
    tableBody.innerHTML = `<tr><td colspan="6" class="p-4 text-center text-slate-400">لا توجد عمليات مالية مكتملة بعد</td></tr>`;
  } else {
    tableBody.innerHTML = "";
    entries.forEach(({ order: o, evalData }) => {
      const collected = Number(evalData?.collectedAmount ?? 0) || 0;
      const comm = Number(evalData?.netCourierCommission ?? evalData?.courierCommission ?? 0) || 0;
      const companyNet = Number(evalData?.netCompanyAmount ?? (collected - comm)) || 0;
      const statusText = String(o.status || "جديد").trim();
      const isDeliveredStatus = statusText === "تم التسليم";

      const badgeClass = isDeliveredStatus
        ? "bg-emerald-100 text-emerald-800"
        : "bg-amber-100 text-amber-800";

      const tr = document.createElement("tr");
      tr.className = "hover:bg-slate-50 transition";
      tr.innerHTML = `
        <td class="p-3 font-bold text-slate-900">${escapeCourierHtml(o.waybill || o.code || "")}</td>
        <td class="p-3 text-slate-700">${escapeCourierHtml(o.customerName || o.customer || "-")}</td>
        <td class="p-3"><span class="${badgeClass} text-xs px-2.5 py-1 rounded-full font-bold">${escapeCourierHtml(statusText)}</span></td>
        <td class="p-3 font-bold text-slate-900">${collected.toLocaleString()} ج.م</td>
        <td class="p-3 font-bold text-safira-600">${comm.toLocaleString()} ج.م</td>
        <td class="p-3 font-bold text-blue-600">${companyNet.toLocaleString()} ج.م</td>
      `;
      tableBody.appendChild(tr);
    });
  }

  const collectedTotal = Number(summary.totalCollected ?? 0);
  const commissionTotal = Number(summary.totalCommission ?? 0);
  const custodyDue = Number(summary.remainingCustody ?? summary.custodyDue ?? summary.companyShare ?? 0);
  const pendingCustodyTotal = Number(summary.pendingCustody ?? 0);
  const hasFinancialItems = entries.length > 0;
  const custodyReturned = Boolean(
    summary.custodyReturned ||
    summary.isCustodyReturned ||
    (hasFinancialItems && custodyDue === 0 && pendingCustodyTotal === 0)
  );

  const custodyBadge = !hasFinancialItems
    ? `<span class="bg-slate-100 text-slate-700 px-2.5 py-0.5 rounded-full font-bold">لا توجد عهدة</span>`
    : custodyReturned
      ? `<span class="bg-emerald-100 text-emerald-800 px-2.5 py-0.5 rounded-full font-bold">تم رد العهدة ✓</span>`
      : pendingCustodyTotal > 0 && custodyDue === 0
        ? `<span class="bg-blue-100 text-blue-800 px-2.5 py-0.5 rounded-full font-bold">عهدة قيد المراجعة</span>`
        : `<span class="bg-amber-100 text-amber-800 px-2.5 py-0.5 rounded-full font-bold">بانتظار رد العهدة</span>`;

  const canRequestDues = custodyReturned && commissionTotal > 0;

  const actionButtonHtml = mode === "settlement"
    ? `<button type="button" onclick="openGovPaymentModal()" class="px-5 py-2.5 bg-safira-600 hover:bg-safira-700 text-white font-bold rounded-xl text-xs transition">
         رد العهدة وتوريد النقدية
       </button>`
    : `<div class="flex flex-wrap gap-2">
         <button type="button" onclick="openGovPaymentModal()" class="px-4 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl text-xs transition">
           رد العهدة أولاً
         </button>
         <button type="button" onclick="openCairoDuesModal()" ${!canRequestDues ? 'disabled title="يجب رد العهدة بالكامل واعتمادها أولاً قبل طلب صرف المستحقات"' : ''} class="px-5 py-2.5 ${canRequestDues ? 'bg-blue-600 hover:bg-blue-700' : 'bg-slate-600 opacity-50 cursor-not-allowed'} text-white font-bold rounded-xl text-xs transition">
           طلب صرف المستحقات
         </button>
       </div>`;

  const modalDuesEl = document.getElementById("modalCairoDuesAmount");
  if (modalDuesEl) {
    modalDuesEl.innerText = `${commissionTotal.toLocaleString()} ج.م`;
  }

  const pendingNoteHtml = pendingCustodyTotal > 0
    ? ` | قيد اعتماد الإدارة: <strong class="text-sky-300">${pendingCustodyTotal.toLocaleString()} ج.م</strong>`
    : "";

  banner.innerHTML = `
    <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-700 pb-4">
      <div>
        <div class="flex items-center gap-2">
          <span class="text-lg font-black text-white">${mode === "settlement" ? "حسابات رد العهدة والتسوية" : "حسابات العهدة والمستحقات"}</span>
          ${custodyBadge}
        </div>
        <div class="text-xs text-slate-300 mt-1">
          إجمالي المحصّل: <strong class="text-white">${collectedTotal.toLocaleString()} ج.م</strong>
          | عهدة متاحة للرد: <strong class="text-amber-300">${custodyDue.toLocaleString()} ج.م</strong>${pendingNoteHtml}
          | مستحقاتك (العمولات): <strong class="text-emerald-300">${commissionTotal.toLocaleString()} ج.م</strong>
        </div>
      </div>
      ${actionButtonHtml}
    </div>
  `;
}

function normalizeLocationText(val) {
  return (val || "")
    .toString()
    .trim()
    .toLowerCase()
    .replace(/^محافظة\s+/u, "")
    .replace(/[أإآا]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ")
    .trim();
}

window.__SAFIRA_COURIER_RATES__ = window.__SAFIRA_COURIER_RATES__ || [];
window.__SAFIRA_COURIER_RATES_LOADING__ = false;

function getCourierRatesList() {
  if (Array.isArray(window.__SAFIRA_COURIER_RATES__) && window.__SAFIRA_COURIER_RATES__.length > 0) {
    return window.__SAFIRA_COURIER_RATES__;
  }
  if (Array.isArray(window._cachedCourierRates) && window._cachedCourierRates.length > 0) {
    return window._cachedCourierRates;
  }
  if (Array.isArray(window.appData?.courierRates) && window.appData.courierRates.length > 0) {
    return window.appData.courierRates;
  }
  if (Array.isArray(window.appData?.courierPricing) && window.appData.courierPricing.length > 0) {
    return window.appData.courierPricing;
  }

  if (!window.__SAFIRA_COURIER_RATES_LOADING__) {
    window.__SAFIRA_COURIER_RATES_LOADING__ = true;
    const base = typeof getCourierApiBaseUrl === "function"
      ? getCourierApiBaseUrl()
      : "https://safira-logistic.vercel.app/api";

    fetch(`${base}/rates`, { cache: "no-store" })
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        const list = Array.isArray(data?.courierRates)
          ? data.courierRates
          : (Array.isArray(data?.data?.courierRates) ? data.data.courierRates : []);

        if (list.length > 0) {
          window.__SAFIRA_COURIER_RATES__ = list;
          window._cachedCourierRates = list;
          window.appData = Object.assign({}, window.appData || {}, {
            courierRates: list,
            courierPricing: list
          });
          if (typeof renderFinancials === "function") {
            renderFinancials();
          }
          if (typeof renderOrdersTable === "function") {
            renderOrdersTable();
          }
        }
      })
      .catch(err => console.warn("Direct courierRates fetch error:", err))
      .finally(() => {
        window.__SAFIRA_COURIER_RATES_LOADING__ = false;
      });
  }

  return [];
}

const COURIER_SUBZONE_ALIASES = {
  "مايو": "حلوان",
  "15 مايو": "حلوان",
  "مدينه 15 مايو": "حلوان",
  "حدائق حلوان": "حلوان",
  "المعصره": "حلوان",
  "طره": "حلوان",
  "التجمع": "القاهره الجديده",
  "التجمع الاول": "القاهره الجديده",
  "التجمع الخامس": "القاهره الجديده",
  "التجمع الثالث": "القاهره الجديده",
  "الرحاب": "القاهره الجديده",
  "مدينتي": "القاهره الجديده",
  "القطاميه": "القاهره الجديده",
  "مصر الجديده": "مصر الجديده",
  "هليوبوليس": "مصر الجديده",
  "الكوربه": "مصر الجديده",
  "النزهه": "النزهه",
  "شيراتون": "النزهه",
  "مساكن شيراتون": "النزهه",
  "مدينه نصر": "مدينه نصر",
  "الحي العاشر": "مدينه نصر",
  "الحي السابع": "مدينه نصر",
  "الحي الثامن": "مدينه نصر",
  "العباسيه": "العباسيه",
  "الوايلي": "الوايلي",
  "غمره": "الوايلي",
  "المعادي": "المعادي",
  "زهراء المعادي": "المعادي",
  "حدائق المعادي": "المعادي",
  "دار السلام": "دار السلام",
  "البساتين": "البساتين",
  "المقطم": "المقطم",
  "الهضبه الوسطي": "المقطم",
  "السيده زينب": "السيده زينب",
  "السيده عائشه": "الخليفه",
  "الامام الشافعي": "مصر القديمه",
  "المنيل": "مصر القديمه",
  "فم الخليج": "مصر القديمه",
  "شبرا": "شبرا",
  "شبرا الخيمه": "شبرا الخيمه",
  "روض الفرج": "روض الفرج",
  "الزاويه الحمراء": "الزاويه الحمراء",
  "الشرابيه": "الشرابيه",
  "حدائق القبه": "حدائق القبه",
  "الزيتون": "الزيتون",
  "المطريه": "المطريه",
  "عين شمس": "عين شمس",
  "عزبه النخل": "المرج",
  "المرج": "المرج",
  "الخانكه": "الخانكه",
  "الشروق": "الشروق",
  "بدر": "بدر",
  "العاصمه الاداريه": "العاصمه الاداريه",
  "فيصل": "الهرم",
  "شارع فيصل": "الهرم",
  "المريوطيه": "الهرم",
  "الطوابق": "الهرم",
  "كفر طهرمس": "الهرم",
  "حدائق الاهرام": "الهرم",
  "الرمايه": "الهرم",
  "بولاق الدكرور": "بولاق الدكرور",
  "ناهيا": "بولاق الدكرور",
  "الدقي": "الدقي",
  "المهندسين": "العجوزه",
  "العجوزه": "العجوزه",
  "الكيت كات": "امبابه",
  "امبابه": "امبابه",
  "الوراق": "الوراق",
  "اوسيم": "اوسيم",
  "كرداسه": "كرداسه",
  "ابو النمرس": "ابو النمرس",
  "الحوامديه": "الحوامديه",
  "البدرشين": "البدرشين",
  "العياط": "العياط",
  "الصف": "الصف",
  "اطفيح": "اطفيح",
  "6 اكتوبر": "6 اكتوبر",
  "السادس من اكتوبر": "6 اكتوبر",
  "الحي المتميز": "6 اكتوبر",
  "حدائق اكتوبر": "حدائق اكتوبر",
  "الشيخ زايد": "الشيخ زايد",
  "زايد": "الشيخ زايد",
  "سموحه": "سيدي جابر",
  "سيدي جابر": "سيدي جابر",
  "كليوباترا": "سيدي جابر",
  "سبورتنج": "سيدي جابر",
  "محطه الرمل": "وسط الاسكندريه",
  "المنشيه": "الجمرك",
  "بحري": "الجمرك",
  "الابراهيميه": "باب شرق",
  "كامب شيزار": "باب شرق",
  "الشاطبي": "باب شرق",
  "الازاريطه": "باب شرق",
  "ميامي": "المنتزه",
  "العصافره": "المنتزه",
  "سيدي بشر": "المنتزه",
  "المندره": "المنتزه",
  "ابو قير": "المنتزه",
  "الفلک": "المنتزه",
  "الدخيله": "الدخيله",
  "العجمي": "العجمي",
  "الهانوفيل": "العجمي",
  "البيطاش": "العجمي",
  "برج العرب": "برج العرب",
  "العامريه": "العامريه",
  "بنها": "بنها",
  "قليوب": "قليوب",
  "القناطر الخيريه": "القناطر الخيريه",
  "الخصوص": "الخصوص",
  "العبور": "العبور",
  "شبين القناطر": "شبين القناطر",
  "كفر شكر": "كفر شكر",
  "طوخ": "طوخ",
  "المنصوره": "المنصوره",
  "طلخا": "طلخا",
  "ميت غمر": "ميت غمر",
  "السنبلاوين": "السنبلاوين",
  "دكرنس": "دكرنس",
  "بلقاس": "بلقاس",
  "المنزله": "المنزله",
  "شربين": "شربين",
  "اجا": "اجا",
  "منيه النصر": "منيه النصر",
  "جمصه": "جمصه",
  "المطريه دقهليه": "المطريه",
  "الزقازيق": "الزقازيق",
  "العاشر من رمضان": "العاشر من رمضان",
  "العاشر": "العاشر من رمضان",
  "بلبيس": "بلبيس",
  "منيا القمح": "منيا القمح",
  "ابو كبير": "ابو كبير",
  "فاقوس": "فاقوس",
  "الحسينيه": "الحسينيه",
  "ههيا": "ههيا",
  "الابراهيميه شرقيه": "الابراهيميه",
  "ديرب نجم": "ديرب نجم",
  "مشتول السوق": "مشتول السوق",
  "القنايات": "القنايات",
  "كفر صقر": "كفر صقر",
  "اولاد صقر": "اولاد صقر",
  "الصالحيه الجديده": "الصالحيه الجديده",
  "طنطا": "طنطا",
  "المحله الكبري": "المحله الكبري",
  "المحله": "المحله الكبري",
  "كفر الزيات": "كفر الزيات",
  "زفتي": "زفتي",
  "السنطه": "السنطه",
  "قطور": "قطور",
  "بسيون": "بسيون",
  "سمنود": "سمنود",
  "شبين الكوم": "شبين الكوم",
  "السادات": "السادات",
  "مدينه السادات": "السادات",
  "منوف": "منوف",
  "اشمون": "اشمون",
  "الباجور": "الباجور",
  "تلا": "تلا",
  "قويسنا": "قويسنا",
  "بركه السبع": "بركه السبع",
  "الشهداء": "الشهداء",
  "دمنهور": "دمنهور",
  "كفر الدوار": "كفر الدوار",
  "رشيد": "رشيد",
  "ادكو": "ادكو",
  "ابو حمص": "ابو حمص",
  "الدلنجات": "الدلنجات",
  "المحموديه": "المحموديه",
  "ايتاي البارود": "ايتاي البارود",
  "حوش عيسي": "حوش عيسي",
  "شبراخيت": "شبراخيت",
  "كوم حماده": "كوم حماده",
  "بدر بحيره": "بدر",
  "وادي النطرون": "وادي النطرون",
  "النوباريه": "النوباريه",
  "كفر الشيخ": "كفر الشيخ",
  "دسوق": "دسوق",
  "فوه": "فوه",
  "مطوبس": "مطوبس",
  "بلطيم": "بلطيم",
  "الحامول": "الحامول",
  "بيلا": "بيلا",
  "الرياض": "الرياض",
  "سيدي سالم": "سيدي سالم",
  "قلين": "قلين",
  "دمياط": "دمياط",
  "دمياط الجديده": "دمياط الجديده",
  "فارسكور": "فارسكور",
  "الزرقا": "الزرقا",
  "كفر البطيخ": "كفر البطيخ",
  "راس البر": "راس البر",
  "بورسعيد": "بورسعيد",
  "بورفؤاد": "بورفؤاد",
  "الزهور": "بورسعيد",
  "العرب": "بورسعيد",
  "المناخ": "بورسعيد",
  "الضواحي": "بورسعيد",
  "الاسماعيليه": "الاسماعيليه",
  "الشيخ زايد اسماعيليه": "الاسماعيليه",
  "فايد": "فايد",
  "القنطره شرق": "القنطره شرق",
  "القنطره غرب": "القنطره غرب",
  "التل الكبير": "التل الكبير",
  "ابو صوير": "ابو صوير",
  "القصاصين": "القصاصين",
  "السويس": "السويس",
  "الاربعين": "الاربعين",
  "الجناين": "الجناين",
  "عتاقه": "عتاقه",
  "فيصل السويس": "فيصل",
  "الفيوم": "الفيوم",
  "الفيوم الجديده": "الفيوم الجديده",
  "طاميه": "طاميه",
  "سنورس": "سنورس",
  "ابشواي": "ابشواي",
  "اطسا": "اطسا",
  "يوسف الصديق": "يوسف الصديق",
  "بني سويف": "بني سويف",
  "بني سويف الجديده": "بني سويف الجديده",
  "الواسطي": "الواسطي",
  "ناصر": "ناصر",
  "اهناسيا": "اهناسيا",
  "ببا": "ببا",
  "سمسطا": "سمسطا",
  "الفشن": "الفشن",
  "المنيا": "المنيا",
  "المنيا الجديده": "المنيا الجديده",
  "مغاغه": "مغاغه",
  "بني مزار": "بني مزار",
  "مطاي": "مطاي",
  "سمالوط": "سمالوط",
  "ابو قرقاص": "ابو قرقاص",
  "ملوي": "ملوي",
  "دير مواس": "دير مواس",
  "العدوه": "العدوه",
  "اسيوط": "اسيوط",
  "اسيوط الجديده": "اسيوط الجديده",
  "ديروط": "ديروط",
  "القوصيه": "القوصيه",
  "ابنووب": "ابنووب",
  "منفلوط": "منفلوط",
  "ابو تيج": "ابو تيج",
  "الغنايم": "الغنايم",
  "ساحل سليم": "ساحل سليم",
  "البداري": "البداري",
  "صدفا": "صدفا",
  "الفتح": "الفتح",
  "سوهاج": "سوهاج",
  "سوهاج الجديده": "سوهاج الجديده",
  "اخميم": "اخميم",
  "البلينا": "البلينا",
  "المراغه": "المراغه",
  "المنشاه": "المنشاه",
  "دار السلام سوهاج": "دار السلام",
  "جرجا": "جرجا",
  "جهينه": "جهينه",
  "ساقلتة": "ساقلتة",
  "طما": "طما",
  "طهطا": "طهطا",
  "قنا": "قنا",
  "قنا الجديده": "قنا الجديده",
  "نجع حمادي": "نجع حمادي",
  "دشنا": "دشنا",
  "قوص": "قوص",
  "نقاده": "نقاده",
  "ابو تشت": "ابو تشت",
  "الوقف": "الوقف",
  "فرشوط": "فرشوط",
  "الاقصر": "الاقصر",
  "الاقصر الجديده": "الاقصر الجديده",
  "الكرنك": "الاقصر",
  "الطيبه": "الطيبه",
  "الزينيه": "الزينيه",
  "البياضيه": "البياضيه",
  "اسنا": "اسنا",
  "ارمنت": "ارمنت",
  "القرنه": "القرنه",
  "اسوان": "اسوان",
  "اسوان الجديده": "اسوان الجديده",
  "كوم امبو": "كوم امبو",
  "ادفو": "ادفو",
  "دراو": "دراو",
  "نصر النوبه": "نصر النوبه",
  "ابو سمبل": "ابو سمبل",
  "الغردقه": "الغردقه",
  "الدهار": "الغردقه",
  "الممشا": "الغردقه",
  "الجونه": "الغردقه",
  "سفاجا": "سفاجا",
  "القصير": "القصير",
  "مرسي علم": "مرسي علم",
  "راس غارب": "راس غارب",
  "شلاتين": "شلاتين",
  "حلايب": "حلايب",
  "الخارجه": "الخارجه",
  "الداخله": "الداخله",
  "الفرافره": "الفرافره",
  "باريس": "باريس",
  "بلاط": "بلاط",
  "مرسي مطروح": "مرسي مطروح",
  "مطروح": "مرسي مطروح",
  "العلمين": "العلمين",
  "العلمين الجديده": "العلمين الجديده",
  "الساحل الشمالي": "العلمين",
  "مارينا": "العلمين",
  "الحمام": "الحمام",
  "الضبعه": "الضبعه",
  "السلوم": "السلوم",
  "سيوه": "سيوه",
  "سيدي براني": "سيدي براني",
  "النجيله": "النجيله",
  "العريش": "العريش",
  "الشيخ زويد": "الشيخ زويد",
  "رفح": "رفح",
  "بئر العبد": "بئر العبد",
  "الحسنه": "الحسنه",
  "نخل": "نخل",
  "الطور": "الطور",
  "طور سيناء": "الطور",
  "شرم الشيخ": "شرم الشيخ",
  "دهب": "دهب",
  "نويبع": "نويبع",
  "طابا": "طابا",
  "سانت كاترين": "سانت كاترين",
  "ابو رديس": "ابو رديس",
  "ابو زنيمه": "ابو زنيمه",
  "راس سدر": "راس سدر"
};

function resolveOrderCourierCommission(order) {
  if (!order) return 0;

  const directVal =
    order.courierCommission ??
    order.cShip ??
    order.commission ??
    order.courierFee;

  if (directVal !== undefined && directVal !== null && directVal !== "") {
    const num = Number(directVal);
    if (!Number.isNaN(num) && num > 0) return num;
  }

  const courierRates =
    typeof getCourierRatesList === "function" ? getCourierRatesList() : [];
  if (!Array.isArray(courierRates) || courierRates.length === 0) return 0;

  const normalizeText =
    typeof normalizeLocationText === "function"
      ? normalizeLocationText
      : (v) =>
          (v || "")
            .toString()
            .trim()
            .toLowerCase()
            .replace(/^محافظة\s+/u, "")
            .replace(/[أإآا]/g, "ا")
            .replace(/ى/g, "ي")
            .replace(/ة/g, "ه")
            .replace(/\s+/g, " ")
            .trim();

  const rawCity =
    order.city ||
    order.governorate ||
    order.gov ||
    order.destCity ||
    order.toCity ||
    "";
  const rawRegion =
    order.region ||
    order.area ||
    order.district ||
    order.zone ||
    order.destRegion ||
    "";
  const rawAddress = order.address || order.street || "";
  const rawShipType = normalizeText(
    order.shippingType || order.deliveryType || order.type || ""
  );

  const cNorm = normalizeText(rawCity);
  let rNorm = normalizeText(rawRegion);
  const addrNorm = normalizeText(rawAddress);
  const combinedLocationText = `${rNorm} ${addrNorm}`.trim();

  if (!rNorm && addrNorm) {
    rNorm = addrNorm;
  }

  let resolvedAliasRegion = "";
  const aliasesMap =
    typeof COURIER_SUBZONE_ALIASES !== "undefined" && COURIER_SUBZONE_ALIASES
      ? COURIER_SUBZONE_ALIASES
      : {};

  for (const [aliasKey, mainRegion] of Object.entries(aliasesMap)) {
    const aliasNorm = normalizeText(aliasKey);
    if (!aliasNorm) continue;

    const hasAlias =
      rNorm === aliasNorm ||
      combinedLocationText.includes(aliasNorm);

    if (hasAlias) {
      resolvedAliasRegion = normalizeText(mainRegion);
      break;
    }
  }

  const targetRegions = [];
  if (resolvedAliasRegion) targetRegions.push(resolvedAliasRegion);
  if (rNorm && !targetRegions.includes(rNorm)) targetRegions.push(rNorm);

  const getRateNum = (item) => {
    const v =
      item.courierPrice ??
      item.courierCommission ??
      item.commission ??
      item.price ??
      item.rate ??
      item.amount;
    const n = Number(v);
    return Number.isNaN(n) ? null : n;
  };

  const preferMatchingType = (candidates) => {
    if (!Array.isArray(candidates) || candidates.length === 0) return null;
    if (rawShipType) {
      const exactType = candidates.find(
        (item) => normalizeText(item.shippingType || item.deliveryType || "") === rawShipType
      );
      if (exactType) return exactType;
    }
    const normalType = candidates.find((item) => {
      const t = normalizeText(item.shippingType || item.deliveryType || "");
      return !t || t === "عادي" || t === "normal";
    });
    return normalType || candidates[0];
  };

  let match = null;

  if (cNorm && targetRegions.length > 0) {
    const exactMatches = courierRates.filter((item) => {
      const iCity = normalizeText(item.city || item.governorate || item.gov || "");
      const iRegion = normalizeText(
        item.region || item.area || item.district || item.zone || ""
      );
      return iCity === cNorm && iRegion && targetRegions.includes(iRegion);
    });
    match = preferMatchingType(exactMatches);
  }

  if (!match && cNorm && combinedLocationText) {
    const partialMatches = courierRates.filter((item) => {
      const iCity = normalizeText(item.city || item.governorate || item.gov || "");
      const iRegion = normalizeText(
        item.region || item.area || item.district || item.zone || ""
      );
      if (iCity !== cNorm || !iRegion) return false;
      return (
        combinedLocationText.includes(iRegion) ||
        targetRegions.some((tr) => iRegion.includes(tr) || tr.includes(iRegion))
      );
    });
    match = preferMatchingType(partialMatches);
  }

  if (!match && !cNorm && targetRegions.length > 0) {
    const regionOnlyMatches = courierRates.filter((item) => {
      const iRegion = normalizeText(
        item.region || item.area || item.district || item.zone || ""
      );
      return (
        iRegion &&
        (targetRegions.includes(iRegion) ||
          targetRegions.some((tr) => iRegion.includes(tr) || iRegion.includes(tr)))
      );
    });
    match = preferMatchingType(regionOnlyMatches);
  }

  if (!match && cNorm) {
    const cityGeneralMatches = courierRates.filter((item) => {
      const iCity = normalizeText(item.city || item.governorate || item.gov || "");
      const iRegion = normalizeText(
        item.region || item.area || item.district || item.zone || ""
      );
      return (
        iCity === cNorm &&
        (!iRegion || iRegion.includes("عام") || iRegion.includes("كل"))
      );
    });
    match = preferMatchingType(cityGeneralMatches);
  }

  if (match) {
    const rateVal = getRateNum(match);
    if (rateVal !== null && rateVal >= 0) return rateVal;
  }

  return 0;
}

window.__SAFIRA_STATUS_RULES__ = window.__SAFIRA_STATUS_RULES__ || [];

function extractStatusRulesArray(payload) {
  if (!payload) return [];
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload.statusRules)) return payload.statusRules;
  if (Array.isArray(payload.rules)) return payload.rules;
  if (Array.isArray(payload.data?.statusRules)) return payload.data.statusRules;
  if (Array.isArray(payload.data?.rules)) return payload.data.rules;
  return [];
}

function persistStatusRulesEverywhere(rules) {
  const normalized = Array.isArray(rules) ? rules : [];
  window.__SAFIRA_STATUS_RULES__ = normalized;
  window._cachedStatusRules = normalized;
  window.adminStatusRules = normalized;
  window.appData = Object.assign({}, window.appData || {}, {
    statusRules: normalized
  });

  try {
    localStorage.setItem("safira_status_rules", JSON.stringify(normalized));
  } catch (_) {}

  try {
    const prevCache = JSON.parse(localStorage.getItem("app_shipping_data") || "{}") || {};
    localStorage.setItem("app_shipping_data", JSON.stringify({
      ...prevCache,
      statusRules: normalized
    }));
  } catch (_) {}

  return normalized;
}

function getAllStatusRules() {
  if (Array.isArray(window.__SAFIRA_STATUS_RULES__) && window.__SAFIRA_STATUS_RULES__.length > 0) {
    return window.__SAFIRA_STATUS_RULES__;
  }
  if (Array.isArray(window._cachedStatusRules) && window._cachedStatusRules.length > 0) {
    return window._cachedStatusRules;
  }
  if (Array.isArray(window.appData?.statusRules) && window.appData.statusRules.length > 0) {
    return window.appData.statusRules;
  }
  if (Array.isArray(window.adminStatusRules) && window.adminStatusRules.length > 0) {
    return window.adminStatusRules;
  }

  try {
    const directRules = JSON.parse(localStorage.getItem("safira_status_rules") || "null");
    if (Array.isArray(directRules) && directRules.length > 0) {
      return directRules;
    }
  } catch (_) {}

  try {
    const cached = JSON.parse(localStorage.getItem("app_shipping_data") || "{}");
    if (Array.isArray(cached?.statusRules) && cached.statusRules.length > 0) {
      return cached.statusRules;
    }
  } catch (_) {}

  return [];
}

function getCourierStatusRulesList() {
  return getAllStatusRules();
}

async function fetchLatestStatusRules() {
  const rawBase =
    (typeof getCourierApiBaseUrl === "function" ? getCourierApiBaseUrl() : "") ||
    window.API_BASE ||
    window.API_BASE_URL ||
    window.BACKEND_URL ||
    "https://safira-logistic.vercel.app/api";

  const cleanBase = String(rawBase).replace(/\/+$/, "").replace(/\/api$/i, "");
  const endpoints = [
    `${cleanBase}/api/rates`,
    `${cleanBase}/api/sync`
  ];

  for (const url of endpoints) {
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) continue;
      const json = await res.json();
      const candidate = extractStatusRulesArray(json);
      if (Array.isArray(candidate) && candidate.length > 0) {
        return persistStatusRulesEverywhere(candidate);
      }
    } catch (_) {}
  }

  return getAllStatusRules();
}

function normalizeStatusKey(val) {
  return String(val || "")
    .trim()
    .toLowerCase()
    .replace(/[أإآا]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ");
}

function findStatusRule(statusName) {
  const key = normalizeStatusKey(statusName);
  if (!key) return null;
  const rules = getAllStatusRules();
  return rules.find(r => normalizeStatusKey(r?.statusName) === key) || null;
}

function findMatchingStatusRule(orderStatus) {
  const target = normalizeStatusKey(orderStatus);
  if (!target) return null;
  const rules = getCourierStatusRulesList();
  if (!Array.isArray(rules) || rules.length === 0) return null;

  let rule = rules.find((r) => {
    if (!r || r.enabled === false || r.active === false) return false;
    const keys = [r.statusName, r.status, r.name, r.label, r.key].filter(Boolean);
    return keys.some((k) => normalizeStatusKey(k) === target);
  });

  if (!rule) {
    rule = rules.find((r) => {
      if (!r || r.enabled === false || r.active === false) return false;
      const keys = [r.statusName, r.status, r.name, r.label, r.key].filter(Boolean);
      return keys.some((k) => {
        const nk = normalizeStatusKey(k);
        return nk && (target.includes(nk) || nk.includes(target));
      });
    });
  }

  return rule || null;
}

function getAvailableCourierStatuses() {
  const baseStatuses = ["جديد", "تم التسليم", "مرتجع", "رفض بعد الوصول", "مؤجل"];
  const rules = getAllStatusRules();
  const result = [];
  const seen = new Set();

  for (const st of baseStatuses) {
    const rule = findStatusRule(st);
    if (rule && (rule.enabled === false || rule.allowCourierSelect === false)) {
      continue;
    }
    const k = normalizeStatusKey(st);
    if (!seen.has(k)) {
      seen.add(k);
      result.push(st);
    }
  }

  for (const rule of rules) {
    const name = String(rule?.statusName || "").trim();
    if (!name) continue;
    if (rule.enabled === false || rule.allowCourierSelect === false) continue;
    const k = normalizeStatusKey(name);
    if (!seen.has(k)) {
      seen.add(k);
      result.push(name);
    }
  }

  return result.length ? result : baseStatuses;
}

function resolveRuleBasedOrderFinancials(order) {
  const rule = findStatusRule(order?.status);
  const orderAmt = Number(order?.amount ?? order?.cod ?? 0) || 0;
  const shipAmt = Number(order?.shippingFee ?? order?.shipping ?? order?.merchantShipping ?? 0) || 0;

  let collected = Number(order?.collectedAmount ?? 0) || 0;
  if (rule) {
    if (rule.collectionType === "order_amount") collected = orderAmt;
    else if (rule.collectionType === "shipping_table") collected = shipAmt;
    else if (rule.collectionType === "fixed") collected = Number(rule.collectionFixedAmount || 0);
    else if (rule.collectionType === "percentage") {
      const pct = Math.min(100, Math.max(1, Number(rule.collectionPercentage || 1)));
      const basis = rule.collectionBasis === "shipping" ? shipAmt : orderAmt;
      collected = (basis * pct) / 100;
    } else if (rule.collectionType === "none" || rule.collectionType === "zero") {
      collected = 0;
    }
  }

  const commission = typeof getDeliveredOrderCommission === "function"
    ? getDeliveredOrderCommission(order)
    : (Number(order?.courierCommission ?? order?.cShip ?? order?.commission ?? 0) || 0);

  return {
    collected: Number(collected.toFixed(2)),
    commission: Number(commission.toFixed(2)),
    hasRuleCommission: Boolean(rule && rule.courierCommissionType === "table" && commission > 0)
  };
}

function isWarehouseReturnStatus(order) {
  const st = String(order?.status || "").trim();
  const key = normalizeStatusKey(st);
  const builtInReturnKeys = new Set([
    normalizeStatusKey("مرتجع"),
    normalizeStatusKey("رفض بعد الوصول"),
    normalizeStatusKey("رفض وتهرب")
  ]);

  const rule = findStatusRule(st);
  const ruleWantsReturn = rule?.warehouseAction === "return_to_warehouse";

  return (builtInReturnKeys.has(key) || ruleWantsReturn) &&
    order?.warehouseReturnStatus !== "returned_confirmed";
}

function getFallbackRuleForStatus(statusText) {
  const s = normalizeStatusKey(statusText);
  const isDelivered = s === "تم التسليم" || s === "مسلم" || s === "delivered";
  const isPostArrival =
    s.includes("رفض بعد الوصول") ||
    s.includes("رفض عند الاستلام") ||
    s.includes("تهرب") ||
    s.includes("رفض وتهرب");
  const isReturn = isPostArrival || s === "مرتجع" || s.includes("مرتجع") || s === "returned";

  if (isDelivered) {
    return {
      statusName: statusText,
      collectionType: "order_amount",
      courierCommissionType: "table",
      merchantShippingType: "full",
      warehouseAction: "none",
      damageTarget: "none",
      damageAmountType: "none"
    };
  }

  if (isPostArrival) {
    return {
      statusName: statusText,
      collectionType: "zero",
      courierCommissionType: "table",
      merchantShippingType: "full",
      warehouseAction: "return_to_warehouse",
      damageTarget: "none",
      damageAmountType: "none"
    };
  }

  if (isReturn) {
    return {
      statusName: statusText,
      collectionType: "zero",
      courierCommissionType: "zero",
      merchantShippingType: "none",
      warehouseAction: "return_to_warehouse",
      damageTarget: "none",
      damageAmountType: "none"
    };
  }

  return {
    statusName: statusText,
    collectionType: "zero",
    courierCommissionType: "zero",
    merchantShippingType: "none",
    warehouseAction: "none",
    damageTarget: "none",
    damageAmountType: "none"
  };
}

function evaluateOrderByStatusRule(order) {
  const orderAmount = Number(order?.amount ?? order?.cod ?? order?.total ?? 0) || 0;
  const shippingFee = Number(order?.shippingFee ?? order?.shipping ?? order?.deliveryFee ?? 0) || 0;
  const tableCourierRate = Number(resolveOrderCourierCommission(order) || 0);

  const matchedRule = findMatchingStatusRule(order?.status);
  const fallbackRule = getFallbackRuleForStatus(order?.status);
  const rule = Object.assign({}, fallbackRule, matchedRule || {});

  const clampPct = (val) => {
    const n = Number(val);
    if (Number.isNaN(n)) return 0;
    return Math.min(100, Math.max(1, n));
  };

  let collectedAmount = 0;
  const cType = String(rule.collectionType || "zero");
  if (cType === "order_amount") {
    collectedAmount = orderAmount;
  } else if (cType === "shipping_table") {
    collectedAmount = shippingFee;
  } else if (cType === "fixed") {
    collectedAmount = Number(rule.collectionFixedAmount ?? 0) || 0;
  } else if (cType === "percentage") {
    const pct = clampPct(rule.collectionPercentage);
    const basis = rule.collectionBasis === "shipping" ? shippingFee : orderAmount;
    collectedAmount = (basis * pct) / 100;
  }

  let courierCommission = 0;
  const mType = String(rule.courierCommissionType || "zero");
  if (mType === "table") {
    courierCommission = tableCourierRate;
  } else if (mType === "fixed") {
    courierCommission = Number(rule.courierFixedAmount ?? 0) || 0;
  } else if (mType === "percentage") {
    const pct = clampPct(rule.courierPercentage);
    const basis =
      rule.courierBasis === "collected"
        ? collectedAmount
        : rule.courierBasis === "order"
        ? orderAmount
        : shippingFee;
    courierCommission = (basis * pct) / 100;
  }

  let merchantShippingCharge = 0;
  const sType = String(rule.merchantShippingType || "none");
  if (sType === "full") {
    merchantShippingCharge = shippingFee;
  } else if (sType === "percentage") {
    const pct = clampPct(rule.merchantShippingPercentage);
    merchantShippingCharge = (shippingFee * pct) / 100;
  }

  let damageAmount = 0;
  const damageTarget = String(rule.damageTarget || "none");
  if (damageTarget !== "none") {
    if (rule.damageAmountType === "fixed") {
      damageAmount = Number(rule.damageFixedAmount ?? 0) || 0;
    } else if (rule.damageAmountType === "percentage") {
      const pct = clampPct(rule.damagePercentage);
      damageAmount = (orderAmount * pct) / 100;
    } else {
      damageAmount = orderAmount;
    }
  }

  const courierDamageDeduction = damageTarget === "courier" ? damageAmount : 0;
  const merchantDamageDeduction = damageTarget === "merchant" ? damageAmount : 0;
  const companyDamageDeduction = damageTarget === "company" ? damageAmount : 0;

  const netCompanyAmount = collectedAmount - courierCommission - companyDamageDeduction;
  const netCourierCommission = courierCommission - courierDamageDeduction;
  const requiresWarehouseReturn = String(rule.warehouseAction || "none") === "return_to_warehouse";

  const hasFinancialImpact =
    collectedAmount > 0 ||
    courierCommission > 0 ||
    merchantShippingCharge > 0 ||
    damageAmount > 0 ||
    requiresWarehouseReturn;

  return {
    rule,
    collectedAmount,
    courierCommission,
    netCourierCommission,
    merchantShippingCharge,
    damageTarget,
    damageAmount,
    courierDamageDeduction,
    merchantDamageDeduction,
    companyDamageDeduction,
    netCompanyAmount,
    requiresWarehouseReturn,
    hasFinancialImpact
  };
}

const MAX_ORDER_ATTEMPTS = 3;

function getOrderAttemptCount(order) {
  const raw = Number(order?.attemptNumber ?? order?.attemptCount ?? order?.deliveryAttempt ?? 1);
  if (Number.isNaN(raw) || raw < 1) return 1;
  return Math.min(MAX_ORDER_ATTEMPTS, Math.floor(raw));
}

function isOrderStatusLockedForCourier(order) {
  if (!order) return true;
  if (order.isOutOfCoverage || order.autoReturnedOutOfCoverage) {
    return true;
  }
  const st = String(order.status || "").trim();
  const approvedForNewAttempt = Boolean(order.attemptApproved && st === "جديد");
  if (approvedForNewAttempt) {
    return false;
  }
  return st !== "" && st !== "جديد";
}

function canRequestAnotherAttempt(order) {
  if (!order) return false;
  if (order.isOutOfCoverage || order.autoReturnedOutOfCoverage) return false;
  const st = String(order.status || "").trim();
  if (st === "" || st === "جديد") return false;
  const attempt = getOrderAttemptCount(order);
  if (attempt >= MAX_ORDER_ATTEMPTS) return false;
  if (order.attemptRequestStatus === "pending") return false;
  return true;
}

function applyApprovedAttemptFromAdmin(order) {
  if (!order || order.isOutOfCoverage || order.autoReturnedOutOfCoverage) {
    return { ok: false, reason: "out_of_coverage" };
  }
  const currentAttempt = getOrderAttemptCount(order);
  if (currentAttempt >= MAX_ORDER_ATTEMPTS) {
    return { ok: false, reason: "max_attempts_reached" };
  }
  const nextAttempt = currentAttempt + 1;
  order.attemptNumber = nextAttempt;
  order.attemptCount = nextAttempt;
  order.attemptApproved = true;
  order.attemptRequestStatus = "approved";
  order.status = "جديد";

  if (typeof appendShipmentLifecycleEvent === "function") {
    appendShipmentLifecycleEvent(order, "attempt_approved_by_admin", "الإدارة", {
      attemptNumber: nextAttempt
    });
  }
  if (typeof saveCourierOrdersToStorage === "function") {
    saveCourierOrdersToStorage(ordersData);
  }
  if (typeof pushCourierNotification === "function") {
    pushCourierNotification(
      "اعتماد محاولة جديدة",
      `تمت الموافقة على محاولة رقم (${nextAttempt}) للبوليصة (${order.waybill || order.id})`,
      {
        type: "success",
        toast: true,
        dedupeKey: `attempt-approved-fn:${order.id}:${nextAttempt}`
      }
    );
  }

  return { ok: true, attemptNumber: nextAttempt };
}

async function requestAnotherOrderAttempt(orderId) {
  const list = Array.isArray(ordersData) ? ordersData : [];
  const order = list.find(o => String(o?.id) === String(orderId) || String(o?.waybill) === String(orderId));
  if (!order) return;

  if (!canRequestAnotherAttempt(order)) {
    const attempt = getOrderAttemptCount(order);
    const msg = order.isOutOfCoverage
      ? "لا يمكن طلب محاولة جديدة لأوردر خارج التغطية"
      : attempt >= MAX_ORDER_ATTEMPTS
        ? `تم الوصول للحد الأقصى للمحاولات (${MAX_ORDER_ATTEMPTS} محاولات)`
        : "يوجد طلب محاولة قيد المراجعة بالفعل أو الأوردر متاح للتعديل";
    if (typeof showToast === "function") showToast(msg, "warning");
    return;
  }

  const currentAttempt = getOrderAttemptCount(order);
  const requestedAttempt = Math.min(MAX_ORDER_ATTEMPTS, currentAttempt + 1);

  order.attemptRequestStatus = "pending";
  order.attemptApproved = false;
  order.requestedAttemptNumber = requestedAttempt;

  if (typeof saveCourierOrdersToStorage === "function") {
    saveCourierOrdersToStorage(ordersData);
  }

  try {
    if (typeof window.apiRequest === "function") {
      await window.apiRequest("/api/attempt-requests", {
        method: "POST",
        body: JSON.stringify({
          orderId: order.id || order._id || order.waybill,
          waybill: order.waybill || order.id,
          courierId: currentCourier?.id || currentCourier?._id || null,
          courierName: currentCourier?.name || "",
          currentStatus: order.status,
          currentAttempt,
          requestedAttempt,
          status: "pending"
        })
      });
    }

    if (typeof recordCourierRequestEntry === "function") {
      recordCourierRequestEntry({
        type: "attempt",
        label: `طلب محاولة رقم ${requestedAttempt}`,
        amount: 0,
        ref: order.waybill || order.id,
        status: "قيد المراجعة"
      });
    }

    if (typeof pushOrderStatusToServer === "function") {
      await pushOrderStatusToServer(order).catch(() => {});
    }

    if (typeof pushCourierNotification === "function") {
      pushCourierNotification(
        "إرسال طلب محاولة",
        `تم إرسال طلب محاولة رقم (${requestedAttempt}) للبوليصة (${order.waybill || order.id}) إلى الإدارة`,
        {
          type: "info",
          dedupeKey: `attempt-req-sent:${order.id}:${requestedAttempt}`
        }
      );
    }

    if (typeof showToast === "function") {
      showToast(`تم إرسال طلب محاولة رقم ${requestedAttempt} إلى الإدارة للاعتماد`, "success");
    }
  } catch (err) {
    console.warn("Attempt request sync warning:", err);
  } finally {
    if (typeof renderAll === "function") {
      renderAll();
    } else if (typeof renderOrders === "function") {
      renderOrders();
    }
  }
}

function roundCourierMoney(num) {
  return Math.round((Number(num) || 0) * 100) / 100;
}

function getRequiredSettlementAmount() {
  const summary = typeof calculateCourierFinancialSummary === "function"
    ? calculateCourierFinancialSummary()
    : { companyShare: 0, remainingCustody: 0 };
  return roundCourierMoney(summary.remainingCustody ?? summary.custodyDue ?? summary.companyShare ?? 0);
}

function getFinancialEligibleOrders(summary) {
  if (Array.isArray(summary?.deliveredOrders) && summary.deliveredOrders.length > 0) {
    return summary.deliveredOrders;
  }
  const list = Array.isArray(ordersData) ? ordersData : [];
  return list.filter(o => {
    if (!o) return false;
    if (String(o.status || "").trim() === "تم التسليم") return true;
    const bd = typeof getOrderFinancialBreakdown === "function" ? getOrderFinancialBreakdown(o) : null;
    return Boolean(bd?.hasFinancialImpact);
  });
}

function getOrderNetCustodyValue(order, evalData) {
  const netComp = Number(evalData?.netCompanyAmount);
  if (!Number.isNaN(netComp)) return roundCourierMoney(netComp);
  const collected = Number(evalData?.collectedAmount ?? order?.collectedAmount ?? 0) || 0;
  const comm = Number(evalData?.netCourierCommission ?? evalData?.courierCommission ?? order?.courierCommission ?? 0) || 0;
  return roundCourierMoney(collected - comm);
}

function getOrderReturnedCustodyValue(order, evalData) {
  const fullNet = Math.max(0, getOrderNetCustodyValue(order, evalData));
  if (order?.custodyReturned || order?.custodyApproved || order?.settled) {
    return fullNet;
  }
  const partialReturned = Number(order?.custodyReturnedAmount || 0) || 0;
  return Math.min(fullNet, Math.max(0, roundCourierMoney(partialReturned)));
}

function getOrderPendingCustodyValue(order, evalData) {
  const fullNet = Math.max(0, getOrderNetCustodyValue(order, evalData));
  const alreadyReturned = getOrderReturnedCustodyValue(order, evalData);
  const remainingOnOrder = Math.max(0, roundCourierMoney(fullNet - alreadyReturned));
  if (remainingOnOrder <= 0) return 0;

  if (order?.custodyPending && !Number(order?.custodyPendingAmount)) {
    return remainingOnOrder;
  }
  const partialPending = Number(order?.custodyPendingAmount || 0) || 0;
  return Math.min(remainingOnOrder, Math.max(0, roundCourierMoney(partialPending)));
}

function calculateCourierFinancialSummary() {
  const list = Array.isArray(ordersData) ? ordersData : [];

  const financialEntries = list
    .map(order => ({
      order,
      evalData: typeof getOrderFinancialBreakdown === "function"
        ? getOrderFinancialBreakdown(order)
        : null
    }))
    .filter(({ order, evalData }) => {
      const isDelivered = String(order?.status || "").trim() === "تم التسليم";
      return isDelivered || Boolean(evalData?.hasFinancialImpact);
    });

  const deliveredOrders = financialEntries.map(item => item.order);

  const totalCollected = roundCourierMoney(
    financialEntries.reduce(
      (sum, { evalData }) => sum + (Number(evalData?.collectedAmount) || 0),
      0
    )
  );

  const totalCommission = roundCourierMoney(
    financialEntries.reduce(
      (sum, { evalData }) => sum + (Number(evalData?.netCourierCommission ?? evalData?.courierCommission) || 0),
      0
    )
  );

  const grossCustody = roundCourierMoney(
    financialEntries.reduce((sum, { order, evalData }) => {
      return sum + getOrderNetCustodyValue(order, evalData);
    }, 0)
  );

  const returnedCustody = roundCourierMoney(
    financialEntries.reduce((sum, { order, evalData }) => {
      return sum + getOrderReturnedCustodyValue(order, evalData);
    }, 0)
  );

  const pendingCustody = roundCourierMoney(
    financialEntries.reduce((sum, { order, evalData }) => {
      return sum + getOrderPendingCustodyValue(order, evalData);
    }, 0)
  );

  const remainingCustody = Math.max(0, roundCourierMoney(grossCustody - returnedCustody - pendingCustody));
  const companyShare = remainingCustody;
  const custodyReturned = remainingCustody === 0 && pendingCustody === 0 && grossCustody > 0;

  return {
    deliveredOrders,
    financialEntries,
    totalCollected,
    totalCommission,
    grossCustody,
    returnedCustody,
    pendingCustody,
    remainingCustody,
    companyShare,
    custodyReturned
  };
}

function getSplitPaymentBreakdown() {
  const cash = Math.max(0, Number(document.getElementById("splitCashAmount")?.value) || 0);
  const wallet = Math.max(0, Number(document.getElementById("splitWalletAmount")?.value) || 0);
  const instapay = Math.max(0, Number(document.getElementById("splitInstapayAmount")?.value) || 0);
  const totalSplit = roundCourierMoney(cash + wallet + instapay);

  return { cash, wallet, instapay, totalSplit };
}

function openGovPaymentModal() {
  if (!currentCourier) return;
  const requiredAmount = getRequiredSettlementAmount();

  if (requiredAmount <= 0) {
    if (typeof showToast === "function") {
      showToast("لا توجد مبالغ متاحة للتسوية حالياً", "warning");
    }
    return;
  }

  const cashEl = document.getElementById("splitCashAmount");
  const walletEl = document.getElementById("splitWalletAmount");
  const instapayEl = document.getElementById("splitInstapayAmount");
  const totalEl = document.getElementById("modalGovTotalDues");
  const sumEl = document.getElementById("splitSumDisplay");
  const msgEl = document.getElementById("splitValidationMsg");

  if (cashEl) cashEl.value = "";
  if (walletEl) walletEl.value = "";
  if (instapayEl) instapayEl.value = "";
  if (totalEl) totalEl.innerText = `${requiredAmount.toLocaleString()} ج.م`;
  if (sumEl) sumEl.innerText = "0 ج.م";
  if (msgEl) {
    msgEl.innerText = "";
    msgEl.className = "text-xs";
  }

  document.getElementById("govPaymentModal")?.classList.remove("hidden");
}

function calculateSplitTotal() {
  const requiredAmount = getRequiredSettlementAmount();
  const { totalSplit } = getSplitPaymentBreakdown();

  const sumEl = document.getElementById("splitSumDisplay");
  if (sumEl) sumEl.innerText = `${totalSplit.toLocaleString()} ج.م`;

  const msgEl = document.getElementById("splitValidationMsg");
  if (!msgEl) return;

  if (totalSplit <= 0) {
    msgEl.innerText = `أدخل مبلغاً أكبر من 0 (المتاح للرد: ${requiredAmount.toLocaleString()} ج.م)`;
    msgEl.className = "text-slate-500 font-bold text-xs";
    return;
  }

  if (totalSplit > requiredAmount) {
    const excess = roundCourierMoney(totalSplit - requiredAmount);
    msgEl.innerText = `المبلغ يتجاوز العهدة المتاحة بـ ${excess.toLocaleString()} ج.م`;
    msgEl.className = "text-rose-600 font-bold text-xs";
    return;
  }

  const remainingAfter = roundCourierMoney(requiredAmount - totalSplit);
  msgEl.innerText = remainingAfter === 0
    ? "سيتم رد كامل العهدة المتبقية ✓"
    : `سداد جزئي صالح ✓ — سيتبقى من العهدة: ${remainingAfter.toLocaleString()} ج.م`;
  msgEl.className = "text-emerald-600 font-bold text-xs";
}

async function submitGovCompanyPayment() {
  if (!currentCourier) return;
  const requiredAmount = getRequiredSettlementAmount();

  if (requiredAmount <= 0) {
    if (typeof showToast === "function") {
      showToast("لا توجد عهدة متاحة للرد حالياً", "warning");
    }
    return;
  }

  const { cash, wallet, instapay, totalSplit } = getSplitPaymentBreakdown();

  if (totalSplit <= 0) {
    if (typeof showToast === "function") {
      showToast("يرجى إدخال مبلغ أكبر من صفر لرد العهدة", "error");
    }
    return;
  }

  if (totalSplit > requiredAmount) {
    if (typeof showToast === "function") {
      showToast(
        `المبلغ المدخل (${totalSplit.toLocaleString()} ج.م) أكبر من العهدة المتاحة (${requiredAmount.toLocaleString()} ج.م)`,
        "error"
      );
    }
    return;
  }

  const receiver = (document.getElementById("govReceiverSelect")?.value || "").trim();
  if (!receiver) {
    if (typeof showToast === "function") {
      showToast("يرجى اختيار جهة أو مسئول استلام العهدة", "error");
    }
    return;
  }

  const summary = calculateCourierFinancialSummary();
  const entries = Array.isArray(summary.financialEntries) ? summary.financialEntries : [];
  let leftToAllocate = totalSplit;
  const affectedOrderRefs = [];
  const rollbackSnapshots = [];

  for (const { order, evalData } of entries) {
    if (leftToAllocate <= 0) break;
    const fullNet = Math.max(0, getOrderNetCustodyValue(order, evalData));
    const alreadyReturned = getOrderReturnedCustodyValue(order, evalData);
    const alreadyPending = getOrderPendingCustodyValue(order, evalData);
    const availableOnOrder = Math.max(0, roundCourierMoney(fullNet - alreadyReturned - alreadyPending));

    if (availableOnOrder <= 0) continue;

    const allocated = Math.min(availableOnOrder, leftToAllocate);
    leftToAllocate = roundCourierMoney(leftToAllocate - allocated);

    rollbackSnapshots.push({
      order,
      prevPendingAmount: order.custodyPendingAmount,
      prevPendingFlag: order.custodyPending
    });

    order.custodyPendingAmount = roundCourierMoney(alreadyPending + allocated);
    order.custodyPending = true;

    const ref = order.waybill || order.id || order._id;
    if (ref) affectedOrderRefs.push(ref);
  }

  const remainingCustodyAfter = roundCourierMoney(requiredAmount - totalSplit);

  const payload = {
    courierId: currentCourier.id || currentCourier._id,
    name: currentCourier.name,
    zone: currentCourier.zone || "",
    accountMode: typeof getCourierAccountMode === "function" ? getCourierAccountMode(currentCourier) : "settlement",
    requestType: "custody_return",
    isPartial: remainingCustodyAfter > 0,
    amount: totalSplit,
    remainingCustodyAfter,
    breakdown: { cash, wallet, instapay },
    receiver,
    orderIds: affectedOrderRefs,
    status: "قيد المراجعة",
    createdAt: new Date().toISOString()
  };

  try {
    if (typeof window.apiRequest !== "function") {
      throw new Error("apiRequest is not defined");
    }

    await window.apiRequest("/api/settlements", {
      method: "POST",
      body: JSON.stringify(payload)
    });

    if (typeof saveCourierOrdersToStorage === "function") {
      saveCourierOrdersToStorage(ordersData);
    }
    if (typeof recordCourierRequestEntry === "function") {
      recordCourierRequestEntry({
        type: "settlement",
        label: remainingCustodyAfter > 0 ? "رد عهدة جزئي" : "طلب رد عهدة وتوريد",
        amount: totalSplit,
        ref: receiver,
        status: "قيد المراجعة"
      });
    }
    if (typeof pushCourierNotification === "function") {
      pushCourierNotification(
        remainingCustodyAfter > 0 ? "إرسال رد عهدة جزئي" : "إرسال طلب رد عهدة",
        remainingCustodyAfter > 0
          ? `تم إرسال دفعة بقيمة (${totalSplit.toLocaleString()} ج.م) إلى (${receiver}) وتبقى (${remainingCustodyAfter.toLocaleString()} ج.م)`
          : `تم إرسال طلب رد العهدة بقيمة (${totalSplit.toLocaleString()} ج.م) إلى (${receiver})`,
        {
          type: "info",
          dedupeKey: `settlement-sent:${payload.createdAt}:${totalSplit}`
        }
      );
    }
    if (typeof renderFinancials === "function") {
      renderFinancials();
    }

    if (typeof showToast === "function") {
      showToast(
        remainingCustodyAfter > 0
          ? `تم إرسال دفعة بقيمة (${totalSplit.toLocaleString()} ج.م) وتبقى (${remainingCustodyAfter.toLocaleString()} ج.م)`
          : "تم إرسال طلب رد العهدة وتوريد النقدية بنجاح إلى الإدارة",
        "success"
      );
    }
    closeGovPaymentModal();
  } catch (error) {
    rollbackSnapshots.forEach(({ order, prevPendingAmount, prevPendingFlag }) => {
      order.custodyPendingAmount = prevPendingAmount;
      order.custodyPending = prevPendingFlag;
    });
    if (typeof saveCourierOrdersToStorage === "function") {
      saveCourierOrdersToStorage(ordersData);
    }
    console.error("Settlement error:", error);
    if (typeof showToast === "function") {
      showToast("تعذر إرسال طلب رد العهدة إلى السيرفر", "error");
    }
  }
}

function closeGovPaymentModal() {
  document.getElementById("govPaymentModal")?.classList.add("hidden");
}

function openCairoDuesModal() {
  const summary = calculateCourierFinancialSummary();
  const eligibleOrders = getFinancialEligibleOrders(summary);
  const hasPendingCustody =
    Number(summary.pendingCustody || 0) > 0 ||
    eligibleOrders.some(
      o => o.custodyPending && !o.custodyReturned && !o.custodyApproved && !o.settled
    );

  if (Number(summary.remainingCustody || 0) > 0 || hasPendingCustody) {
    if (typeof showToast === "function") {
      showToast("يجب رد العهدة بالكامل واعتمادها من الإدارة أولاً قبل طلب صرف المستحقات", "warning");
    }
    return;
  }

  const totalCommission = Number(summary.totalCommission) || 0;
  if (totalCommission <= 0) {
    if (typeof showToast === "function") {
      showToast("لا توجد عمولات مستحقة للصرف حالياً", "warning");
    }
    return;
  }

  const duesAmountEl = document.getElementById("modalCairoDuesAmount");
  if (duesAmountEl) {
    duesAmountEl.innerText = `${totalCommission.toLocaleString()} ج.م`;
  }
  document.getElementById("cairoDuesModal")?.classList.remove("hidden");
}

function closeCairoDuesModal() {
  document.getElementById("cairoDuesModal")?.classList.add("hidden");
}

async function submitCairoDuesRequest() {
  const method = document.getElementById("cairoPayoutMethod")?.value || "انستا باي";
  const { totalCommission } = calculateCourierFinancialSummary();

  if (totalCommission <= 0) {
    if (typeof showToast === "function") {
      showToast("لا توجد عمولات متاحة للصرف حالياً", "warning");
    }
    return;
  }

  try {
    if (typeof window.apiRequest === "function") {
      await window.apiRequest("/api/dues-requests", {
        method: "POST",
        body: JSON.stringify({
          courierId: currentCourier?.id || currentCourier?._id || null,
          name: currentCourier?.name || "",
          accountMode: "dues",
          amount: totalCommission,
          method
        })
      });
    }
    if (typeof recordCourierRequestEntry === "function") {
      recordCourierRequestEntry({
        type: "dues",
        label: "طلب صرف مستحقات",
        amount: totalCommission,
        ref: method,
        status: "قيد المراجعة"
      });
    }
    if (typeof pushCourierNotification === "function") {
      pushCourierNotification(
        "إرسال طلب صرف مستحقات",
        `تم إرسال طلب صرف مستحقات بقيمة (${totalCommission.toLocaleString()} ج.م) عبر (${method})`,
        {
          type: "info",
          dedupeKey: `dues-sent:${totalCommission}:${method}:${Date.now().toString().slice(0, -3)}`
        }
      );
    }
    if (typeof showToast === "function") {
      showToast("تم إرسال طلب صرف المستحقات بنجاح للإدارة", "success");
    }
    closeCairoDuesModal();
  } catch (error) {
    console.error("Dues request error:", error);
    if (typeof showToast === "function") {
      showToast("تعذر إرسال طلب صرف المستحقات إلى السيرفر", "error");
    }
  }
}

function openNotificationModal() {
  document.getElementById("notificationModal")?.classList.remove("hidden");
}

function closeNotificationModal() {
  document.getElementById("notificationModal")?.classList.add("hidden");
}

function renderNotifications() {
  const container = document.getElementById("notificationListContainer");
  if (!container) return;
  container.innerHTML = "";
  if (!Array.isArray(notifications) || notifications.length === 0) {
    container.innerHTML = `<div class="text-xs text-slate-400 text-center p-4">لا توجد إشعارات جديدة</div>`;
    return;
  }
  const escapeFn = typeof escapeCourierHtml === "function"
    ? escapeCourierHtml
    : (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  notifications.forEach(n => {
    const div = document.createElement("div");
    div.className = "bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs flex flex-col gap-1";
    div.innerHTML = `<strong class="text-slate-900">${escapeFn(n?.title)}</strong><span class="text-slate-600">${escapeFn(n?.message)}</span><span class="text-[10px] text-slate-400">${escapeFn(n?.time)}</span>`;
    container.appendChild(div);
  });
}

function showToast(message, type = "success") {
  const container = document.getElementById("toastContainer");
  if (!container) return;
  const toast = document.createElement("div");
  const bgClass = type === "error" ? "bg-rose-600" : (type === "warning" ? "bg-amber-600" : "bg-emerald-600");
  toast.className = `${bgClass} text-white px-4 py-3 rounded-xl text-xs font-bold shadow-lg transition-all duration-300 transform translate-y-2`;
  toast.innerText = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.classList.add("opacity-0", "translate-y-2");
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

document.addEventListener("DOMContentLoaded", async () => {
  try {
    const saved = sessionStorage.getItem("safira_active_courier");
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && (parsed.id || parsed.name)) {
        currentCourier = parsed;

        if (typeof startAutomaticGPSHeartbeat === "function") {
          startAutomaticGPSHeartbeat();
        }

        if (typeof syncCourierCloudDataBeforeOpen === "function") {
          await syncCourierCloudDataBeforeOpen(currentCourier);
        }

        if (typeof fetchLatestStatusRules === "function") {
          await fetchLatestStatusRules();
        }

        if (typeof applyCourierSessionUI === "function") {
          applyCourierSessionUI(currentCourier);
        }

        if (typeof renderAll === "function") {
          renderAll();
        }

        if (typeof syncCourierShipmentsFromServer === "function") {
          await syncCourierShipmentsFromServer();
          if (typeof fetchLatestStatusRules === "function") {
            await fetchLatestStatusRules();
          }
          if (typeof renderAll === "function") {
            renderAll();
          }
        }
      }
    }
  } catch (err) {
    console.error("DOMContentLoaded courier init error:", err);
  }
});

function getCourierApiBaseUrl() {
  if (typeof API_BASE_URL !== "undefined" && API_BASE_URL) {
    return String(API_BASE_URL).replace(/\/+$/, "");
  }
  if (typeof window.API_BASE_URL === "string" && window.API_BASE_URL) {
    return window.API_BASE_URL.replace(/\/+$/, "");
  }
  return "https://safira-logistic.vercel.app/api";
}

async function fetchCourierJsonSafe(url, options = {}) {
  if (typeof window.apiRequest === "function") {
    const cleanPath = url.startsWith("http")
      ? url.replace(getCourierApiBaseUrl(), "")
      : url;
    return await window.apiRequest(cleanPath, options);
  }

  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return await res.json();
}

function extractOrdersArray(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.orders)) return payload.orders;
  if (Array.isArray(payload?.shipments)) return payload.shipments;
  if (Array.isArray(payload?.data?.orders)) return payload.data.orders;
  if (Array.isArray(payload?.data?.shipments)) return payload.data.shipments;
  if (Array.isArray(payload?.data)) return payload.data;
  return [];
}

function extractCourierRatesArray(payload) {
  if (Array.isArray(payload?.courierRates)) return payload.courierRates;
  if (Array.isArray(payload?.courierPricing)) return payload.courierPricing;
  if (Array.isArray(payload?.data?.courierRates)) return payload.data.courierRates;
  if (Array.isArray(payload?.data?.courierPricing)) return payload.data.courierPricing;
  if (Array.isArray(payload?.rates)) {
    return payload.rates.filter(r => r && (r.courierPrice !== undefined || r.commission !== undefined || r.type === "courier"));
  }
  return [];
}

async function syncCourierCloudDataBeforeOpen(courier = currentCourier) {
  const base = typeof getCourierApiBaseUrl === "function"
    ? getCourierApiBaseUrl()
    : "https://safira-logistic.vercel.app/api";
  const courierId = String(courier?.id || courier?._id || "").trim().toLowerCase();
  const courierName = String(courier?.name || courier?.username || "").trim().toLowerCase();

  let fetchedOrders = [];
  let fetchedRates = [];
  let fetchedStatusRules = [];

  try {
    const shipmentsRes = await fetchCourierJsonSafe(`${base}/shipments`).catch(() => null);
    let allShipments = extractOrdersArray(shipmentsRes);

    let syncData = null;
    if (!allShipments || allShipments.length === 0) {
      syncData = await fetchCourierJsonSafe(`${base}/sync`).catch(() => null);
      allShipments = extractOrdersArray(syncData);
    }

    if (Array.isArray(allShipments) && (courierId || courierName)) {
      fetchedOrders = allShipments.filter(s => {
        if (s?.isDeleted === true) return false;
        const ids = [
          s?.courierId,
          s?.delegateId,
          s?.assignedCourierId,
          s?.courier_id,
          s?.courier?._id,
          s?.courier?.id
        ]
          .filter(Boolean)
          .map(v => String(v).trim().toLowerCase());

        const names = [
          s?.courier,
          s?.courierName,
          s?.deliveryAgent,
          s?.assignedCourier,
          s?.courierAssigned,
          s?.courier?.name
        ]
          .filter(Boolean)
          .map(v => String(v).trim().toLowerCase());

        return (courierId && ids.includes(courierId)) || (courierName && names.includes(courierName));
      });
    } else {
      fetchedOrders = Array.isArray(allShipments) ? allShipments : [];
    }

    const normalizedOrders = fetchedOrders.map((item, idx) =>
      typeof normalizeShipment === "function" ? normalizeShipment(item, idx) : item
    );

    const ratesRes = await fetchCourierJsonSafe(`${base}/rates`).catch(() => null);
    fetchedRates = extractCourierRatesArray(ratesRes);

    if (!fetchedRates || fetchedRates.length === 0) {
      const syncFallback = syncData || (await fetchCourierJsonSafe(`${base}/sync`).catch(() => null));
      fetchedRates = extractCourierRatesArray(syncFallback);
      if (!fetchedStatusRules.length && typeof extractStatusRulesArray === "function") {
        fetchedStatusRules = extractStatusRulesArray(syncFallback);
      }
    }

    if (!fetchedStatusRules.length && typeof extractStatusRulesArray === "function") {
      fetchedStatusRules = extractStatusRulesArray(ratesRes);
    }

    if (!fetchedStatusRules.length) {
      const syncRulesFallback = syncData || (await fetchCourierJsonSafe(`${base}/sync`).catch(() => null));
      if (typeof extractStatusRulesArray === "function") {
        fetchedStatusRules = extractStatusRulesArray(syncRulesFallback);
      }
    }

    window.ordersData = normalizedOrders;
    if (typeof ordersData !== "undefined") {
      ordersData = normalizedOrders;
    }

    if (Array.isArray(fetchedRates) && fetchedRates.length > 0) {
      window.__SAFIRA_COURIER_RATES__ = fetchedRates;
      window._cachedCourierRates = fetchedRates;
      window.appData = Object.assign({}, window.appData || {}, {
        courierRates: fetchedRates,
        courierPricing: fetchedRates
      });
    }

    if (Array.isArray(fetchedStatusRules) && fetchedStatusRules.length > 0) {
      if (typeof persistStatusRulesEverywhere === "function") {
        persistStatusRulesEverywhere(fetchedStatusRules);
      } else {
        window.__SAFIRA_STATUS_RULES__ = fetchedStatusRules;
        window._cachedStatusRules = fetchedStatusRules;
        window.appData = Object.assign({}, window.appData || {}, {
          statusRules: fetchedStatusRules
        });
      }
    }

    if (typeof saveCourierOrdersToStorage === "function") {
      saveCourierOrdersToStorage(normalizedOrders);
    }

    try {
      const prevCache = JSON.parse(localStorage.getItem("app_shipping_data") || "{}") || {};
      const nextCache = {
        ...prevCache,
        orders: normalizedOrders,
        courierRates: (Array.isArray(fetchedRates) && fetchedRates.length > 0)
          ? fetchedRates
          : (prevCache.courierRates || []),
        courierPricing: (Array.isArray(fetchedRates) && fetchedRates.length > 0)
          ? fetchedRates
          : (prevCache.courierPricing || []),
        statusRules: (Array.isArray(fetchedStatusRules) && fetchedStatusRules.length > 0)
          ? fetchedStatusRules
          : (prevCache.statusRules || []),
        lastCourierSyncAt: new Date().toISOString()
      };
      localStorage.setItem("app_shipping_data", JSON.stringify(nextCache));
    } catch (_) {}

    return {
      ok: true,
      ordersCount: normalizedOrders.length,
      ratesCount: Array.isArray(fetchedRates) ? fetchedRates.length : 0,
      rulesCount: Array.isArray(fetchedStatusRules) ? fetchedStatusRules.length : 0
    };
  } catch (err) {
    console.warn("Courier pre-open cloud sync fallback to cache:", err);
    try {
      const courierCacheKey = typeof SAFIRA_COURIER_ORDERS_KEY !== "undefined"
        ? SAFIRA_COURIER_ORDERS_KEY
        : "safira_courier_orders_cache_v1";
      let cachedOrders = null;

      try {
        const directOrders = JSON.parse(localStorage.getItem(courierCacheKey) || "null");
        if (Array.isArray(directOrders) && directOrders.length > 0) {
          cachedOrders = directOrders;
        }
      } catch (_) {}

      const cached = JSON.parse(localStorage.getItem("app_shipping_data") || "{}") || {};
      if (!cachedOrders && Array.isArray(cached.orders)) {
        cachedOrders = cached.orders;
      }

      if (Array.isArray(cachedOrders)) {
        const normalizedCached = cachedOrders.map((item, idx) =>
          typeof normalizeShipment === "function" ? normalizeShipment(item, idx) : item
        );
        window.ordersData = normalizedCached;
        if (typeof ordersData !== "undefined") ordersData = normalizedCached;
      }
      if (Array.isArray(cached.courierRates) && cached.courierRates.length > 0) {
        window.__SAFIRA_COURIER_RATES__ = cached.courierRates;
        window._cachedCourierRates = cached.courierRates;
        window.appData = Object.assign({}, window.appData || {}, {
          courierRates: cached.courierRates,
          courierPricing: cached.courierRates
        });
      }
      if (Array.isArray(cached.statusRules) && cached.statusRules.length > 0) {
        if (typeof persistStatusRulesEverywhere === "function") {
          persistStatusRulesEverywhere(cached.statusRules);
        }
      }
    } catch (_) {}

    return { ok: false, error: err };
  }
}

// courier-extensions.js - Safira Courier Production Extensions

const SAFIRA_OFFLINE_QUEUE_KEY = "safira_courier_offline_queue_v1";
const SAFIRA_REQUESTS_LOG_KEY = "safira_courier_requests_log_v1";
const SAFIRA_COURIER_ORDERS_KEY = "safira_courier_orders_cache_v1";

window.courierRequestsLog = Array.isArray(window.courierRequestsLog)
  ? window.courierRequestsLog
  : (typeof loadCourierRequestsLog === "function" ? loadCourierRequestsLog() : []);

let safiraCustodySyncTimer = null;
let safiraOfflineFlushing = false;

function getCourierAuthToken() {
  return (
    (typeof currentCourier !== "undefined" && currentCourier?.token) ||
    sessionStorage.getItem("courier_token") ||
    localStorage.getItem("courier_token") ||
    ""
  );
}

function setCourierAuthToken(token) {
  const clean = String(token || "").trim();
  if (typeof currentCourier !== "undefined" && currentCourier) {
    currentCourier.token = clean || null;
  }
  if (!clean) {
    try {
      sessionStorage.removeItem("courier_token");
      localStorage.removeItem("courier_token");
    } catch (_) {}
    return;
  }
  try {
    sessionStorage.setItem("courier_token", clean);
    localStorage.setItem("courier_token", clean);
  } catch (_) {}
}

function normalizeSafiraRequestUrl(endpoint) {
  const raw = String(endpoint || "").trim();
  const base =
    typeof getCourierApiBaseUrl === "function"
      ? getCourierApiBaseUrl()
      : "https://safira-logistic.vercel.app";

  const cleanBase = String(base || "https://safira-logistic.vercel.app")
    .replace(/\/+$/, "")
    .replace(/\/api$/i, "");

  let rawUrl;
  if (/^https?:\/\//i.test(raw)) {
    rawUrl = raw;
  } else {
    let cleanEndpoint = raw.replace(/^\/+/, "");
    if (!cleanEndpoint) {
      cleanEndpoint = "api";
    } else if (!/^api(\/|$)/i.test(cleanEndpoint)) {
      cleanEndpoint = `api/${cleanEndpoint}`;
    }
    rawUrl = `${cleanBase}/${cleanEndpoint}`;
  }

  const dedupedUrl = rawUrl.replace(/\/api\/api(\/|$)/gi, "/api$1");

  return dedupedUrl
    .replace(
      /(\/api\/)courier-location(\?.*)?$/i,
      (_, apiPrefix, qs = "") =>
        `${apiPrefix}couriers?action=courier-location${qs ? "&" + qs.slice(1) : ""}`
    )
    .replace(
      /(\/api\/)(?:auth\/courier-login|couriers\/login)(\?.*)?$/i,
      (_, apiPrefix, qs = "") =>
        `${apiPrefix}couriers?action=login${qs ? "&" + qs.slice(1) : ""}`
    )
    .replace(
      /(\/api\/)(settlements|dues-requests|attempt-requests)(\?.*)?$/i,
      (_, apiPrefix, scopeName, qs = "") =>
        `${apiPrefix}finance?scope=${encodeURIComponent(scopeName.toLowerCase())}${qs ? "&" + qs.slice(1) : ""}`
    );
}

// 1. أداة اتصال موحدة تحقن Bearer Token تلقائياً مع مسار احتياطي
if (typeof window.apiRequest !== "function") {
  window.apiRequest = async function apiRequest(endpoint, options = {}) {
    const finalUrl = normalizeSafiraRequestUrl(endpoint);
    const token = typeof getCourierAuthToken === "function" ? getCourierAuthToken() : "";

    const headers = {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {})
    };

    const response = await fetch(finalUrl, {
      ...options,
      headers
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      const error = new Error(errText || `HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }

    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      return await response.json();
    }
    return await response.text();
  };
}

// 2. دوال دورة حياة الشحنة وحفظ الكاش وتهيئة الداشبورد
function appendShipmentLifecycleEvent(order, stage, actor = "", meta = {}) {
  if (!order || typeof order !== "object") return order;
  if (!Array.isArray(order.lifecycleHistory)) {
    order.lifecycleHistory = [];
  }
  const actorName =
    actor ||
    (typeof currentCourier !== "undefined" && currentCourier?.name) ||
    order.courierName ||
    order.courier ||
    "المندوب";

  order.lifecycleHistory.push({
    stage: String(stage || "update"),
    status: String(order.status || ""),
    actor: String(actorName),
    at: new Date().toISOString(),
    ...meta
  });
  return order;
}

function saveCourierOrdersToStorage(list = ordersData) {
  const safeList = Array.isArray(list) ? list : [];
  try {
    localStorage.setItem(SAFIRA_COURIER_ORDERS_KEY, JSON.stringify(safeList));
  } catch (_) {}

  try {
    const prevCache = JSON.parse(localStorage.getItem("app_shipping_data") || "{}") || {};
    localStorage.setItem("app_shipping_data", JSON.stringify({
      ...prevCache,
      orders: safeList,
      updatedAt: new Date().toISOString()
    }));
  } catch (_) {}

  return safeList;
}

function initCourierDashboard(courier = currentCourier) {
  if (!courier) return;
  if (typeof applyCourierSessionUI === "function") {
    applyCourierSessionUI(courier);
  }
  if (typeof startAutomaticGPSHeartbeat === "function") {
    startAutomaticGPSHeartbeat();
  }
  if (typeof startCustodyAndRequestsSyncLoop === "function") {
    startCustodyAndRequestsSyncLoop();
  }
  flushCourierOfflineQueue().catch(() => {});
  if (typeof renderCourierRequestsLog === "function") {
    renderCourierRequestsLog();
  }
}

// 3. مصادقة سيرفرية مع دعم التوكن
async function authenticateCourierWithServer(usernameInput, passwordInput) {
  const loginEndpoints = ["/api/auth/courier-login", "/api/couriers/login"];

  for (const endpoint of loginEndpoints) {
    try {
      const res = await window.apiRequest(endpoint, {
        method: "POST",
        body: JSON.stringify({
          username: usernameInput,
          code: usernameInput,
          password: passwordInput
        })
      });

      const courierObj = res?.courier || res?.user || res?.data?.courier || res?.data || null;
      const token = res?.token || res?.accessToken || res?.data?.token || "";

      if (courierObj && (courierObj.id || courierObj._id || courierObj.name || courierObj.username)) {
        if (token) setCourierAuthToken(token);
        return { ok: true, courier: courierObj, token };
      }
    } catch (err) {
      if (err && (err.status === 401 || err.status === 403)) {
        return { ok: false, reason: "invalid_credentials" };
      }
    }
  }

  // مسار احتياطي للتوافق مع الواجهة الخلفية الحالية في حال عدم تفعيل مسار تسجيل الدخول المستقل
  const data = await window.apiRequest("/api/couriers", { method: "GET" });
  const couriersList = Array.isArray(data)
    ? data
    : (data?.couriers || data?.delegates || data?.data || []);

  const inputLower = String(usernameInput || "").trim().toLowerCase();
  const matchedCourier = couriersList.find(c => {
    if (!c) return false;
    const possibleUsers = [
      c.username,
      c.user,
      c.code,
      c.courierCode,
      c.phone,
      c.email,
      c.name,
      c.id,
      c._id
    ]
      .filter(Boolean)
      .map(v => String(v).trim().toLowerCase());

    const userMatches = possibleUsers.includes(inputLower);
    const passMatches = String(c.password ?? c.pass ?? "").trim() === String(passwordInput || "").trim();
    return userMatches && passMatches;
  });

  if (!matchedCourier) {
    return { ok: false, reason: "invalid_credentials" };
  }

  if (matchedCourier.token) {
    setCourierAuthToken(matchedCourier.token);
  }

  return { ok: true, courier: matchedCourier, token: matchedCourier.token || "" };
}

const safiraBaseHandleLogin = typeof handleLogin === "function" ? handleLogin : null;
window.handleLogin = async function handleLogin() {
  const usernameInput = document.getElementById("loginUsername")?.value.trim() || "";
  const passwordInput = document.getElementById("loginPassword")?.value.trim() || "";

  if (!usernameInput || !passwordInput) {
    if (typeof showToast === "function") {
      showToast("يرجى إدخال اسم المستخدم أو الكود وكلمة المرور", "error");
    }
    return;
  }

  try {
    const authResult = await authenticateCourierWithServer(usernameInput, passwordInput);
    if (!authResult.ok) {
      if (typeof showToast === "function") {
        showToast("اسم المستخدم أو كلمة المرور غير صحيحة", "error");
      }
      return;
    }

    const matchedCourier = authResult.courier;
    const resolvedToken = authResult.token || matchedCourier.token || getCourierAuthToken() || null;
    if (resolvedToken) {
      setCourierAuthToken(resolvedToken);
    }

    currentCourier = {
      ...matchedCourier,
      id: matchedCourier._id || matchedCourier.id || matchedCourier.username || usernameInput,
      name: matchedCourier.name || matchedCourier.fullName || matchedCourier.username || usernameInput,
      zone: matchedCourier.zone || matchedCourier.governorate || matchedCourier.region || "نطاق محدد من الإدارة",
      token: resolvedToken
    };

    localStorage.setItem("courier_name", currentCourier.name);
    localStorage.setItem("courierId", currentCourier.id);
    sessionStorage.setItem("safira_active_courier", JSON.stringify(currentCourier));

    initCourierDashboard(currentCourier);
    if (typeof showToast === "function") {
      showToast(`مرحباً بك ${currentCourier.name}`, "success");
    }

    if (typeof renderAll === "function") renderAll();
    if (typeof syncCourierShipmentsFromServer === "function") {
      await syncCourierShipmentsFromServer();
    }
    if (typeof syncCustodyAndRequestsStatusFromServer === "function") {
      await syncCustodyAndRequestsStatusFromServer();
    }
  } catch (error) {
    console.error("Courier login failed:", error);
    if (safiraBaseHandleLogin && error?.status !== 401) {
      return await safiraBaseHandleLogin();
    }
    if (typeof showToast === "function") {
      showToast("تعذر الاتصال بالسيرفر للتحقق من الحساب", "error");
    }
  }
};

// 4. إلزامية السبب/الملاحظة في حالات الرفض والمرتجع والتأجيل + تأكيد التحصيل والقفل قبل الحفظ
function statusRequiresReasonNote(statusName) {
  const norm = typeof normalizeStatusKey === "function"
    ? normalizeStatusKey(statusName || "")
    : String(statusName || "").trim().toLowerCase();

  return (
    norm.includes("مرتجع") ||
    norm.includes("رفض") ||
    norm.includes("تهرب") ||
    norm.includes("مؤجل") ||
    norm === "returned" ||
    norm === "rejected" ||
    norm === "postponed"
  );
}

function buildOrderFieldSummaryText(order, nextStatus) {
  const breakdown = typeof getOrderFinancialBreakdown === "function"
    ? getOrderFinancialBreakdown({ ...order, status: nextStatus })
    : { collectedAmount: Number(order.amount || 0) || 0, courierCommission: 0 };

  const collectAmt = Number(breakdown.collectedAmount || 0);
  const commAmt = Number(breakdown.netCourierCommission ?? breakdown.courierCommission ?? 0);
  const lockNote = order.isOutOfCoverage ? " | تنبيه: خارج التغطية" : "";

  return `بوليصة ${order.waybill || order.id} -> ${nextStatus} | تحصيل متوقع: ${collectAmt.toLocaleString()} ج.م | عمولة: ${commAmt.toLocaleString()} ج.م${lockNote}`;
}


function getLocationWithFallback(timeoutMs = 4000, maxAgeMs = 15000) {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) {
      resolve(null);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy || 0),
          capturedAt: new Date().toISOString()
        });
      },
      () => resolve(null),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: maxAgeMs }
    );
  });
}

async function handleOrderStatusChange(orderId, newStatus) {
  const order = (Array.isArray(ordersData) ? ordersData : []).find(
    o => String(o?.id) === String(orderId)
  );
  if (!order) return;

  if (typeof isOrderStatusLockedForCourier === "function" && isOrderStatusLockedForCourier(order)) {
    if (typeof showToast === "function") {
      showToast("هذا الأوردر مقفول؛ اطلب محاولة جديدة من الإدارة أولاً", "warning");
    }
    if (typeof renderOrdersTable === "function") renderOrdersTable();
    return;
  }

  if (newStatus === "مؤجل") {
    activePostponeOrderId = orderId;
    document.getElementById("postponeModal")?.classList.remove("hidden");
    return;
  }

  if (statusRequiresReasonNote(newStatus) && !String(order.notes || "").trim()) {
    const enteredReason = window.prompt(
      `يرجى إدخال سبب (${newStatus}) للبوليصة ${order.waybill || order.id} (مطلوب):`,
      ""
    );
    const cleanReason = String(enteredReason || "").trim();
    if (!cleanReason) {
      if (typeof showToast === "function") {
        showToast(`يجب كتابة سبب واضح عند اختيار حالة (${newStatus})`, "error");
      }
      if (typeof renderOrdersTable === "function") renderOrdersTable();
      return;
    }
    order.notes = cleanReason;
  }

  const summaryMsg = buildOrderFieldSummaryText(order, newStatus);
  const shouldConfirm = newStatus === "تم التسليم" || statusRequiresReasonNote(newStatus);
  if (shouldConfirm && !window.confirm(`تأكيد حفظ الحالة:\n${summaryMsg}`)) {
    if (typeof renderOrdersTable === "function") renderOrdersTable();
    return;
  }

  const statusLocation = await getLocationWithFallback(4000, 15000);
  if (statusLocation) {
    order.statusLocation = {
      ...statusLocation,
      status: newStatus
    };
  }

  applyStatusRuleToOrder(order, newStatus);
  appendShipmentLifecycleEvent(order, "status_updated", currentCourier?.name || "المندوب", {
    notes: order.notes || "",
    location: statusLocation || null
  });
  saveCourierOrdersToStorage(ordersData);
  enqueueOrPushOrderUpdate(order);

  if (typeof pushCourierNotification === "function") {
    pushCourierNotification(
      "تحديث حالة شحنة",
      `تم تحديث حالة البوليصة (${order.waybill || order.id}) إلى (${newStatus})`,
      {
        type: "success",
        dedupeKey: `courier-status-update:${order.id}:${newStatus}:${Date.now().toString().slice(0, -3)}`
      }
    );
  }

  if (typeof showToast === "function") {
    const locMsg = statusLocation ? "مع توثيق الموقع" : "بدون إحداثيات GPS";
    showToast(`تم تحديث الحالة إلى (${newStatus}) ${locMsg}`, "success");
  }
  if (typeof renderAll === "function") renderAll();
}

window.handleOrderStatusChange = handleOrderStatusChange;

const safiraBaseUpdateNotes = typeof updateOrderNotes === "function" ? updateOrderNotes : null;
window.updateOrderNotes = function updateOrderNotes(id, val) {
  const order = (Array.isArray(ordersData) ? ordersData : []).find(x => String(x?.id) === String(id));
  if (!order) return;
  order.notes = String(val ?? "").trim();
  appendShipmentLifecycleEvent(order, "notes_updated", currentCourier?.name || "المندوب");
  saveCourierOrdersToStorage(ordersData);
  enqueueOrPushOrderUpdate(order);
  if (typeof showToast === "function") {
    showToast("تم حفظ الملاحظة", "success");
  }
  if (safiraBaseUpdateNotes && false) safiraBaseUpdateNotes(id, val);
};



// 5. صف انتظار أوفلاين عند انقطاع الشبكة
function getCourierOfflineQueue() {
  try {
    const raw = JSON.parse(localStorage.getItem(SAFIRA_OFFLINE_QUEUE_KEY) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch (_) {
    return [];
  }
}

function saveCourierOfflineQueue(queue) {
  try {
    localStorage.setItem(SAFIRA_OFFLINE_QUEUE_KEY, JSON.stringify(Array.isArray(queue) ? queue : []));
  } catch (_) {}
}

function enqueueCourierAction(endpoint, method, payload, dedupeKey = "") {
  const queue = getCourierOfflineQueue();
  const item = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    dedupeKey,
    endpoint,
    method: method || "POST",
    payload,
    createdAt: new Date().toISOString()
  };

  const filtered = dedupeKey
    ? queue.filter(q => q.dedupeKey !== dedupeKey)
    : queue;

  filtered.push(item);
  saveCourierOfflineQueue(filtered);
  return item;
}

function buildOfflineOrderPayload(order) {
  const shipmentId = String(order.id || order._id || order.waybill || "").trim();
  return {
    id: shipmentId,
    _id: order._id || shipmentId,
    waybill: order.waybill || shipmentId,
    status: order.status,
    notes: order.notes || "",
    note: order.notes || "",
    postponeDate: order.postponeDate || null,
    warehouseReceived: Boolean(order.warehouseReceived),
    receivedAt: order.receivedAt || null,
    returnAssignedToWarehouse: Boolean(order.returnAssignedToWarehouse),
    warehouseReturnStatus: order.warehouseReturnStatus || null,
    warehouseReceiverName: order.warehouseReceiverName || "",
    custodyPending: Boolean(order.custodyPending),
    custodyPendingAmount: Number(order.custodyPendingAmount || 0) || 0,
    custodyReturned: Boolean(order.custodyReturned),
    custodyReturnedAmount: Number(order.custodyReturnedAmount || 0) || 0,
    lifecycleHistory: Array.isArray(order.lifecycleHistory) ? order.lifecycleHistory : []
  };
}

async function enqueueOrPushOrderUpdate(order) {
  if (!order) return;
  const shipmentId = String(order.id || order._id || order.waybill || "").trim();
  if (!shipmentId) return;

  if (!navigator.onLine) {
    enqueueCourierAction(
      "/api/shipments",
      "PUT",
      buildOfflineOrderPayload(order),
      `order:${shipmentId}`
    );
    if (typeof showToast === "function") {
      showToast("لا يوجد اتصال بالإنترنت — تم حفظ التحديث في قائمة الإرسال التلقائي", "warning");
    }
    return;
  }

  try {
    if (typeof pushOrderStatusToServer === "function") {
      await pushOrderStatusToServer(order);
    }
  } catch (_) {
    enqueueCourierAction(
      "/api/shipments",
      "PUT",
      buildOfflineOrderPayload(order),
      `order:${shipmentId}`
    );
  }
}

async function flushCourierOfflineQueue() {
  if (safiraOfflineFlushing || !navigator.onLine) return;
  const queue = getCourierOfflineQueue();
  if (!queue.length || typeof window.apiRequest !== "function") return;

  safiraOfflineFlushing = true;
  const remaining = [];

  try {
    for (const item of queue) {
      try {
        await window.apiRequest(item.endpoint, {
          method: item.method || "POST",
          body: JSON.stringify(item.payload || {})
        });
      } catch (_) {
        remaining.push(item);
      }
    }
    saveCourierOfflineQueue(remaining);
    const syncedCount = queue.length - remaining.length;
    if (syncedCount > 0) {
      if (typeof pushCourierNotification === "function") {
        pushCourierNotification(
          "مزامنة عمليات مؤجلة",
          `تمت مزامنة ${syncedCount} عملية كانت محفوظة بدون إنترنت مع السيرفر`,
          {
            type: "success",
            dedupeKey: `offline-flushed:${syncedCount}:${Date.now().toString().slice(0, -3)}`
          }
        );
      }
      if (typeof showToast === "function") {
        showToast(`تمت مزامنة ${syncedCount} عملية مؤجلة مع السيرفر`, "success");
      }
    }
  } finally {
    safiraOfflineFlushing = false;
  }
}

window.addEventListener("online", () => {
  flushCourierOfflineQueue()
    .then(() => {
      if (typeof syncCustodyAndRequestsStatusFromServer === "function") {
        return syncCustodyAndRequestsStatusFromServer();
      }
    })
    .catch(() => {});
});

// 6. سجل الطلبات المرسلة (محاولات - رد عهدة - صرف مستحقات) ومزامنة حالة العهدة من السيرفر
function loadCourierRequestsLog() {
  try {
    const raw = JSON.parse(localStorage.getItem(SAFIRA_REQUESTS_LOG_KEY) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch (_) {
    return [];
  }
}

function saveCourierRequestsLog(list) {
  window.courierRequestsLog = Array.isArray(list) ? list : [];
  try {
    localStorage.setItem(SAFIRA_REQUESTS_LOG_KEY, JSON.stringify(window.courierRequestsLog));
  } catch (_) {}
}

function recordCourierRequestEntry(entry) {
  if (!entry) return null;
  const current = loadCourierRequestsLog();
  const nextEntry = {
    id: entry.id || `REQ-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type: entry.type || "request",
    label: entry.label || "طلب إداري",
    amount: Number(entry.amount || 0) || 0,
    ref: entry.ref || "",
    status: entry.status || "قيد المراجعة",
    createdAt: entry.createdAt || new Date().toISOString()
  };

  const deduped = current.filter(item => item.id !== nextEntry.id);
  const updated = [nextEntry, ...deduped].slice(0, 50);
  saveCourierRequestsLog(updated);
  if (typeof renderCourierRequestsLog === "function") {
    renderCourierRequestsLog();
  }
  return nextEntry;
}

function normalizeRequestStatusLabel(rawStatus) {
  const s = String(rawStatus || "").trim().toLowerCase();
  if (["approved", "accepted", "confirmed", "paid", "معتمد", "تم الاعتماد", "مقبول"].includes(s)) {
    return "معتمد";
  }
  if (["rejected", "declined", "cancelled", "مرفوض"].includes(s)) {
    return "مرفوض";
  }
  return "قيد المراجعة";
}

function renderCourierRequestsLog() {
  const container = document.getElementById("courierRequestsLogContainer");
  if (!container) return;

  const list = Array.isArray(window.courierRequestsLog) ? window.courierRequestsLog : [];
  if (!list.length) {
    container.innerHTML = `<div class="text-xs text-slate-400 text-center p-4">لا توجد طلبات مسجلة حتى الآن</div>`;
    return;
  }

  const escapeFn = typeof escapeCourierHtml === "function"
    ? escapeCourierHtml
    : (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  container.innerHTML = list.map(item => {
    const statusLabel = normalizeRequestStatusLabel(item.status);
    const badgeClass =
      statusLabel === "معتمد"
        ? "bg-emerald-100 text-emerald-800"
        : statusLabel === "مرفوض"
          ? "bg-rose-100 text-rose-800"
          : "bg-amber-100 text-amber-800";

    const amountText = Number(item.amount || 0) > 0
      ? `<span class="text-xs font-black text-slate-800">${Number(item.amount).toLocaleString()} ج.م</span>`
      : "";

    return `
      <div class="p-3 rounded-xl border border-slate-200 bg-white flex items-center justify-between gap-2 text-xs">
        <div class="space-y-0.5">
          <div class="font-bold text-slate-900">${escapeFn(item.label)} ${escapeFn(item.ref ? `(${item.ref})` : "")}</div>
          <div class="text-[11px] text-slate-400">${escapeFn(new Date(item.createdAt || Date.now()).toLocaleString("ar-EG"))}</div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          ${amountText}
          <span class="px-2.5 py-1 rounded-full font-bold ${badgeClass}">${escapeFn(statusLabel)}</span>
        </div>
      </div>
    `;
  }).join("");
}

async function syncCustodyAndRequestsStatusFromServer() {
  if (!currentCourier || typeof window.apiRequest !== "function" || !navigator.onLine) return;
  const courierId = String(currentCourier.id || currentCourier._id || "").trim();
  const courierName = String(currentCourier.name || "").trim().toLowerCase();
  if (!courierId && !courierName) return;

  const belongsToCourier = (row) => {
    if (!row) return false;
    const rId = String(row.courierId || row.delegateId || row.courier?._id || row.courier?.id || "").trim();
    const rName = String(row.courierName || row.name || row.courier?.name || "").trim().toLowerCase();
    return (courierId && rId === courierId) || (courierName && rName === courierName);
  };

  try {
    const previousLogById = new Map(
      (Array.isArray(window.courierRequestsLog) ? window.courierRequestsLog : []).map(item => [
        String(item.id),
        item
      ])
    );

    const [settlementsRes, duesRes, attemptsRes] = await Promise.all([
      window.apiRequest("/api/settlements", { method: "GET" }).catch(() => null),
      window.apiRequest("/api/dues-requests", { method: "GET" }).catch(() => null),
      window.apiRequest("/api/attempt-requests", { method: "GET" }).catch(() => null)
    ]);

    const settlementsList = Array.isArray(settlementsRes)
      ? settlementsRes
      : (settlementsRes?.settlements || settlementsRes?.data || []);

    const mySettlements = settlementsList.filter(belongsToCourier);
    const approvedOrderRefs = new Set();
    const pendingOrderRefs = new Set();

    for (const s of mySettlements) {
      const st = normalizeRequestStatusLabel(s.status);
      const refs = Array.isArray(s.orderIds) ? s.orderIds : [];
      if (st === "معتمد") {
        refs.forEach(r => approvedOrderRefs.add(String(r)));
      } else if (st === "قيد المراجعة") {
        refs.forEach(r => pendingOrderRefs.add(String(r)));
      }
    }

    if (Array.isArray(ordersData) && ordersData.length > 0) {
      let mutated = false;
      for (const o of ordersData) {
        const ref = String(o.waybill || o.id || o._id || "");
        if (approvedOrderRefs.has(ref) && !o.custodyApproved) {
          o.custodyApproved = true;
          o.custodyReturned = true;
          o.custodyPending = false;
          mutated = true;
        } else if (pendingOrderRefs.has(ref) && !o.custodyApproved && !o.custodyReturned) {
          o.custodyPending = true;
          mutated = true;
        }
      }
      if (mutated && typeof saveCourierOrdersToStorage === "function") {
        saveCourierOrdersToStorage(ordersData);
      }
    }

    const duesList = Array.isArray(duesRes)
      ? duesRes
      : (duesRes?.duesRequests || duesRes?.requests || duesRes?.data || []);
    const myDues = duesList.filter(belongsToCourier);

    const attemptsList = Array.isArray(attemptsRes)
      ? attemptsRes
      : (attemptsRes?.attemptRequests || attemptsRes?.requests || attemptsRes?.data || []);
    const myAttempts = attemptsList.filter(belongsToCourier);

    const syncedLog = [];

    for (const s of mySettlements) {
      syncedLog.push({
        id: s._id || s.id || `SET-${s.createdAt || Math.random()}`,
        type: "settlement",
        label: s.isPartial ? "رد عهدة جزئي" : "طلب رد عهدة وتوريد",
        amount: Number(s.amount || 0) || 0,
        ref: s.receiver || "",
        status: normalizeRequestStatusLabel(s.status),
        createdAt: s.createdAt || s.updatedAt || new Date().toISOString()
      });
    }

    for (const d of myDues) {
      syncedLog.push({
        id: d._id || d.id || `DUE-${d.createdAt || Math.random()}`,
        type: "dues",
        label: "طلب صرف مستحقات",
        amount: Number(d.amount || 0) || 0,
        ref: d.method || "",
        status: normalizeRequestStatusLabel(d.status),
        createdAt: d.createdAt || d.updatedAt || new Date().toISOString()
      });
    }

    for (const a of myAttempts) {
      syncedLog.push({
        id: a._id || a.id || `ATT-${a.createdAt || Math.random()}`,
        type: "attempt",
        label: `طلب محاولة رقم ${a.requestedAttempt || ""}`.trim(),
        amount: 0,
        ref: a.waybill || a.orderId || "",
        status: normalizeRequestStatusLabel(a.status),
        createdAt: a.createdAt || a.updatedAt || new Date().toISOString()
      });
    }

    if (syncedLog.length > 0) {
      for (const item of syncedLog) {
        const prev = previousLogById.get(String(item.id));
        const prevStatus = prev ? normalizeRequestStatusLabel(prev.status) : null;
        if (prev && prevStatus === "قيد المراجعة" && item.status !== "قيد المراجعة") {
          if (typeof pushCourierNotification === "function") {
            pushCourierNotification(
              item.status === "معتمد" ? "تم اعتماد طلبك" : "تم رفض طلبك",
              `${item.label}${item.ref ? ` (${item.ref})` : ""} أصبح (${item.status})`,
              {
                type: item.status === "معتمد" ? "success" : "error",
                toast: true,
                dedupeKey: `req-status:${item.id}:${item.status}`
              }
            );
          }
        }
      }

      syncedLog.sort((x, y) => new Date(y.createdAt) - new Date(x.createdAt));
      saveCourierRequestsLog(syncedLog);
    }

    if (typeof renderFinancials === "function") {
      renderFinancials();
    }
    if (typeof renderOrdersTable === "function") {
      renderOrdersTable();
    }
  } catch (err) {
    console.warn("Failed to sync custody and requests status:", err);
  }
}

function startCustodyAndRequestsSyncLoop(intervalMs = 30000) {
  if (safiraCustodySyncTimer) {
    clearInterval(safiraCustodySyncTimer);
  }
  syncCustodyAndRequestsStatusFromServer().catch(() => {});
  safiraCustodySyncTimer = setInterval(() => {
    if (currentCourier && navigator.onLine) {
      syncCustodyAndRequestsStatusFromServer().catch(() => {});
    }
  }, intervalMs);
}

// ربط تسجيل الطلبات الجديدة في السجل المحلي في حال استدعاء دوال خارجية لم تسجل مسبقاً
const safiraBaseSubmitSettlement = typeof submitGovCompanyPayment === "function" ? submitGovCompanyPayment : null;
if (safiraBaseSubmitSettlement && !safiraBaseSubmitSettlement.__safiraLogged) {
  const wrappedSettlement = async function submitGovCompanyPayment() {
    const beforeCount = loadCourierRequestsLog().length;
    const requiredAmount = typeof getRequiredSettlementAmount === "function" ? getRequiredSettlementAmount() : 0;
    const receiver = (document.getElementById("govReceiverSelect")?.value || "").trim();
    const res = await safiraBaseSubmitSettlement();
    const afterCount = loadCourierRequestsLog().length;
    if (afterCount === beforeCount && requiredAmount > 0 && receiver) {
      recordCourierRequestEntry({
        type: "settlement",
        label: "طلب رد عهدة وتوريد",
        amount: requiredAmount,
        ref: receiver,
        status: "قيد المراجعة"
      });
    }
    return res;
  };
  wrappedSettlement.__safiraLogged = true;
  window.submitGovCompanyPayment = wrappedSettlement;
}

const safiraBaseSubmitDues = typeof submitCairoDuesRequest === "function" ? submitCairoDuesRequest : null;
if (safiraBaseSubmitDues && !safiraBaseSubmitDues.__safiraLogged) {
  const wrappedDues = async function submitCairoDuesRequest() {
    const beforeCount = loadCourierRequestsLog().length;
    const method = document.getElementById("cairoPayoutMethod")?.value || "انستا باي";
    const summary = typeof calculateCourierFinancialSummary === "function"
      ? calculateCourierFinancialSummary()
      : { totalCommission: 0 };
    const amount = Number(summary.totalCommission || 0) || 0;
    const res = await safiraBaseSubmitDues();
    const afterCount = loadCourierRequestsLog().length;
    if (afterCount === beforeCount && amount > 0) {
      recordCourierRequestEntry({
        type: "dues",
        label: "طلب صرف مستحقات",
        amount,
        ref: method,
        status: "قيد المراجعة"
      });
    }
    return res;
  };
  wrappedDues.__safiraLogged = true;
  window.submitCairoDuesRequest = wrappedDues;
}

const safiraBaseRequestAttempt = typeof requestAnotherOrderAttempt === "function" ? requestAnotherOrderAttempt : null;
if (safiraBaseRequestAttempt && !safiraBaseRequestAttempt.__safiraLogged) {
  const wrappedAttempt = async function requestAnotherOrderAttempt(orderId) {
    const beforeCount = loadCourierRequestsLog().length;
    const order = (Array.isArray(ordersData) ? ordersData : []).find(
      o => String(o?.id) === String(orderId) || String(o?.waybill) === String(orderId)
    );
    const res = await safiraBaseRequestAttempt(orderId);
    const afterCount = loadCourierRequestsLog().length;
    if (afterCount === beforeCount && order) {
      recordCourierRequestEntry({
        type: "attempt",
        label: `طلب محاولة رقم ${order.requestedAttemptNumber || ""}`.trim(),
        amount: 0,
        ref: order.waybill || order.id,
        status: "قيد المراجعة"
      });
    }
    return res;
  };
  wrappedAttempt.__safiraLogged = true;
  window.requestAnotherOrderAttempt = wrappedAttempt;
}

async function openCourierPortalWithCloudSync(courier) {
  const loginBox = document.getElementById("courierLoginOverlay") || document.getElementById("loginOverlay");
  const dashboardBox = document.getElementById("courierDashboard") || document.getElementById("mainDashboard");

  if (typeof showToast === "function") {
    showToast("جاري تحديث البيانات من السيرفر...", "info");
  }

  if (typeof syncCourierCloudDataBeforeOpen === "function") {
    await syncCourierCloudDataBeforeOpen(courier);
  }

  loginBox?.classList.add("hidden");
  dashboardBox?.classList.remove("hidden");

  if (typeof applyCourierSessionUI === "function") {
    applyCourierSessionUI(courier);
  }
  if (typeof initCourierDashboard === "function") {
    initCourierDashboard(courier);
  }
  if (typeof renderAll === "function") {
    renderAll();
  } else {
    if (typeof renderOrders === "function") renderOrders();
    if (typeof renderFinancials === "function") renderFinancials();
  }
  if (typeof syncCourierShipmentsFromServer === "function") {
    await syncCourierShipmentsFromServer();
    if (typeof renderAll === "function") {
      renderAll();
    }
  }
}

let safiraCourierDomInitialized = false;
document.addEventListener("DOMContentLoaded", async () => {
  if (safiraCourierDomInitialized) return;
  safiraCourierDomInitialized = true;

  try {
    if (typeof fetchLatestStatusRules === "function") {
      await fetchLatestStatusRules();
    }

    const saved = sessionStorage.getItem("safira_active_courier");
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && (parsed.id || parsed.name)) {
        currentCourier = parsed;

        if (typeof startAutomaticGPSHeartbeat === "function") {
          startAutomaticGPSHeartbeat();
        }

        if (typeof syncCourierCloudDataBeforeOpen === "function") {
          await syncCourierCloudDataBeforeOpen(currentCourier);
        }

        if (typeof applyCourierSessionUI === "function") {
          applyCourierSessionUI(currentCourier);
        }

        if (typeof renderAll === "function") {
          renderAll();
        }

        if (typeof syncCourierShipmentsFromServer === "function") {
          await syncCourierShipmentsFromServer();
          if (typeof fetchLatestStatusRules === "function") {
            await fetchLatestStatusRules();
          }
          if (typeof renderAll === "function") {
            renderAll();
          }
        }
      }
    } else if (typeof renderAll === "function") {
      renderAll();
    }
  } catch (err) {
    console.error("DOMContentLoaded courier init error:", err);
  }
});

(function initCourierExtensionsUI() {
  const badge = document.getElementById("offlineQueueBadge");
  if (!badge) return;
  const updateQueueBadge = () => {
    const count = typeof getCourierOfflineQueue === "function" ? getCourierOfflineQueue().length : 0;
    if (!navigator.onLine) {
      badge.className = "inline-flex items-center gap-1 bg-amber-500/20 text-amber-300 px-2 py-0.5 rounded-full font-bold text-[10px] border border-amber-500/30";
      badge.innerHTML = `<i class="fa-solid fa-wifi"></i> وضع أوفلاين (${count} مؤجل)`;
    } else if (count > 0) {
      badge.className = "inline-flex items-center gap-1 bg-blue-500/20 text-blue-300 px-2 py-0.5 rounded-full font-bold text-[10px] border border-blue-500/30";
      badge.innerHTML = `<i class="fa-solid fa-rotate"></i> بانتظار المزامنة (${count})`;
    } else {
      badge.className = "inline-flex items-center gap-1 bg-slate-800 text-slate-300 px-2 py-0.5 rounded-full font-bold text-[10px] border border-slate-700";
      badge.innerHTML = `<i class="fa-solid fa-cloud-check text-safira-400"></i> متصل ومزامَن`;
    }
  };
  updateQueueBadge();
  window.addEventListener("online", updateQueueBadge);
  window.addEventListener("offline", updateQueueBadge);
  window.addEventListener("storage", updateQueueBadge);
  setInterval(updateQueueBadge, 4000);
})();
