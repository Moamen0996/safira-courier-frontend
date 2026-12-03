// App.js - Safira Courier Application (Production / Server-Driven)

let currentCourier = null;
let activeTab = "orders";
let trackingInterval = null;
let watchId = null;
let activePostponeOrderId = null;

let ordersData = [];
let notifications = [];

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

function calculateCourierFinancialSummary() {
  const delivered = ordersData.filter(o => o.status === "تم التسليم");
  const totalCollected = delivered.reduce((sum, o) => sum + (Number(o.amount) || 0), 0);
  const totalCommission = delivered.reduce((sum, o) => sum + (Number(o.shippingFee) || 0), 0);
  const companyShare = Math.max(0, totalCollected - totalCommission);

  return {
    deliveredOrders: delivered,
    totalCollected,
    totalCommission,
    companyShare
  };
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
    shippingFee: Number(s.shippingFee ?? s.commission ?? s.deliveryFee ?? 0),
    status: s.status || "جديد",
    notes: s.notes || "",
    warehouseReceived: Boolean(s.warehouseReceived),
    warehouseReturnStatus: s.warehouseReturnStatus || null,
    postponeDate: s.postponeDate || null
  };
}

async function syncCourierShipmentsFromServer() {
  if (!currentCourier || typeof window.apiRequest !== "function") return;

  const courierId = currentCourier.id || currentCourier._id || "";
  const token = currentCourier.token || localStorage.getItem("courier_token") || "";
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

  const endpoints = [
    `/api/shipments/assigned?courierId=${encodeURIComponent(courierId)}`,
    `/api/courier/shipments?courierId=${encodeURIComponent(courierId)}`,
    `/api/couriers/shipments`
  ];

  for (const endpoint of endpoints) {
    try {
      const data = await window.apiRequest(endpoint, { headers: authHeaders });
      const list = Array.isArray(data) ? data : (data.shipments || data.data || data.orders);
      if (Array.isArray(list)) {
        ordersData = list.map((item, idx) => normalizeShipment(item, idx));
        const lastUpdatedEl = document.getElementById("lastUpdatedTime");
        if (lastUpdatedEl) {
          lastUpdatedEl.innerText = `آخر تحديث: ${new Date().toLocaleTimeString("ar-EG")}`;
        }
        renderAll();
        return;
      }
    } catch {
      // تجربة المسار التالي
    }
  }

  ordersData = [];
  renderAll();
  showToast("تعذر جلب الشحنات من السيرفر حالياً", "warning");
}

async function pushOrderStatusToServer(order) {
  if (!order || typeof window.apiRequest !== "function") return;
  const token = currentCourier?.token || localStorage.getItem("courier_token") || "";
  const headers = token ? { Authorization: `Bearer ${token}` } : {};

  try {
    await window.apiRequest(`/api/shipments/${encodeURIComponent(order.id)}/status`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({
        status: order.status,
        notes: order.notes || "",
        postponeDate: order.postponeDate || null,
        courierId: currentCourier?.id || currentCourier?._id || null
      })
    });
  } catch (error) {
    console.error("Failed to update shipment on server:", error);
    showToast("تم التحديث محلياً، تعذر إرسال التغيير للسيرفر", "warning");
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

  const loginEndpoints = [
    "/api/couriers/login",
    "/api/courier/login",
    "/api/auth/courier/login",
    "/api/auth/login"
  ];

  let loggedInData = null;

  for (const endpoint of loginEndpoints) {
    try {
      const res = await window.apiRequest(endpoint, {
        method: "POST",
        body: JSON.stringify({
          username: usernameInput,
          code: usernameInput,
          email: usernameInput,
          password: passwordInput
        })
      });

      const courierObj = res.courier || res.user || res.data?.courier || res.data?.user || res.data;
      if (courierObj && (courierObj.name || courierObj.id || courierObj._id || courierObj.username)) {
        loggedInData = {
          ...courierObj,
          id: courierObj.id || courierObj._id || courierObj.username || usernameInput,
          name: courierObj.name || courierObj.fullName || courierObj.username || usernameInput,
          token: res.token || res.data?.token || courierObj.token || ""
        };
        break;
      }
    } catch {
      // تجربة مسار تسجيل الدخول التالي
    }
  }

  if (!loggedInData) {
    showToast("بيانات الدخول غير صحيحة أو تعذر الاتصال بخادم المصادقة", "error");
    return;
  }

  currentCourier = loggedInData;
  localStorage.setItem("courier_name", currentCourier.name);
  localStorage.setItem("courierId", currentCourier.id);
  if (currentCourier.token) {
    localStorage.setItem("courier_token", currentCourier.token);
  }
  sessionStorage.setItem("safira_active_courier", JSON.stringify(currentCourier));

  applyCourierSessionUI(currentCourier);
  showToast(`مرحباً بك ${currentCourier.name}`, "success");

  startAutomaticGPSHeartbeat();
  renderAll();
  await syncCourierShipmentsFromServer();
}

function handleLogout() {
  currentCourier = null;
  ordersData = [];
  notifications = [];
  sessionStorage.removeItem("safira_active_courier");
  localStorage.removeItem("courier_token");

  if (trackingInterval) clearInterval(trackingInterval);
  if (watchId && navigator.geolocation) navigator.geolocation.clearWatch(watchId);

  document.getElementById("loginScreen")?.classList.remove("hidden");
  document.getElementById("mainHeader")?.classList.add("hidden");
  document.getElementById("statsSection")?.classList.add("hidden");
  document.getElementById("mainDashboard")?.classList.add("hidden");
  renderAll();
  showToast("تم تسجيل الخروج بنجاح", "warning");
}

function sendLiveLocation(lat, lng) {
  const courierName = currentCourier?.name || localStorage.getItem("courier_name") || "";
  const courierId = currentCourier?.id || localStorage.getItem("courierId") || "";
  const endpoint = window.SAFIRA_CONFIG?.LOCATION_ENDPOINT;
  if (!endpoint || !courierId) return;

  fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ courierId, courierName, lat, lng })
  }).catch(() => {});
}

function startAutomaticGPSHeartbeat() {
  if (trackingInterval) clearInterval(trackingInterval);
  if (!("geolocation" in navigator)) return;

  navigator.geolocation.getCurrentPosition(
    position => {
      sendLiveLocation(position.coords.latitude, position.coords.longitude);
    },
    () => {},
    { enableHighAccuracy: true }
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
  updateStats();
  renderOrdersTable();
  renderWarehouseOperations();
  renderFinancials();
  updateBadges();
  renderNotifications();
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

function updateStats() {
  document.getElementById("statTotal").innerText = ordersData.length;
  document.getElementById("statNew").innerText = ordersData.filter(o => o.status === "جديد").length;
  document.getElementById("statDelivered").innerText = ordersData.filter(o => o.status === "تم التسليم").length;
  document.getElementById("statReturned").innerText = ordersData.filter(o => o.status === "مرتجع").length;
  document.getElementById("statRefusedArrival").innerText = ordersData.filter(o => o.status === "رفض بعد الوصول").length;
  document.getElementById("statRefusedEscaped").innerText = ordersData.filter(o => o.status === "رفض وتهرب").length;
  document.getElementById("statPostponed").innerText = ordersData.filter(o => o.status === "مؤجل").length;
  document.getElementById("ordersCountTab").innerText = ordersData.length;
}
