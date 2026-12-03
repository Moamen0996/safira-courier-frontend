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
      throw new Error(typeof data === "string" ? data : (data.message || `HTTP ${response.status}`)); }  return data; } catch (error) { console.error("API Request Error:", error); throw error; } }; ```  ---  ### 2. ملف `App.js` (منطق المندوب الكامل + نظام التسوية والمستحقات حسب الحساب)  ```javascript // App.js - Safira Courier Application  const registeredCouriers = { "ahmed_gov": { id: "ahmed_gov", name: "أحمد محمود", accountMode: "settlement", // نظام تسوية وتوريد نقدية للشركة type: "governorates", zone: "الإسكندرية والبحيرة", avatar: "مح", password: "123" }, "cairo_karim": { id: "cairo_karim", name: "كريم الهواري", accountMode: "dues", // نظام طلب صرف المستحقات type: "cairo", zone: "القاهرة الكبرى الجيزة", avatar: "ق", password: "123" } };  let currentCourier = null; let activeTab = "orders"; let trackingInterval = null; let watchId = null; let activePostponeOrderId = null;  let ordersData = [ { id: 101, waybill: "SF-90812", customerName: "محمد عبد الله", phone: "01098765432", governorate: "الإسكندرية", address: "45 شارع كورنيش البحر", amount: 1450, shippingFee: 65, status: "جديد", notes: "", warehouseReceived: false, warehouseReturnStatus: null, postponeDate: null }, { id: 102, waybill: "SF-90813", customerName: "سارة محمد", phone: "01123456789", governorate: "البحيرة", address: "دمنهور الجمهورية", amount: 850, shippingFee: 55, status: "تم التسليم", notes: "تم التسليم بنجاح", warehouseReceived: true, warehouseReturnStatus: null, postponeDate: null }, { id: 103, waybill: "SF-90814", customerName: "محمود حسن", phone: "01234567890", governorate: "القاهرة", address: "مدينة نصر شارع مكرم عبيد", amount: 2200, shippingFee: 75, status: "مؤجل", notes: "سفر طارئ", warehouseReceived: true, warehouseReturnStatus: null, postponeDate: "2026-09-25" } ];  let notifications = [ { id: 1, title: "تنبيه إداري", message: "تم إسناد أوردرات جديدة لمحافظتك.", time: "منذ 10 دقائق" } ];  // تحديد نظام الحساب بدقة (تسوية نقدية أم صرف مستحقات) function getCourierAccountMode(courier = currentCourier) { if (!courier) return "settlement"; if (courier.accountMode === "settlement" \vert{}\vert{} courier.accountMode === "dues") { return courier.accountMode; } return courier.type === "cairo" ? "dues" : "settlement"; }  // حساب الإجماليات المالية من الشحنات المسلمة function calculateCourierFinancialSummary() { const delivered = ordersData.filter(o => o.status === "تم التسليم"); const totalCollected = delivered.reduce((sum, o) => sum + (Number(o.amount) \vert{}\vert{} 0), 0); const totalCommission = delivered.reduce((sum, o) => sum + (Number(o.shippingFee) \vert{}\vert{} 60), 0); const companyShare = Math.max(0, totalCollected - totalCommission);  return { deliveredOrders: delivered, totalCollected, totalCommission, companyShare }; }  // محاولة جلب شحنات المندوب من السيرفر مع الإبقاء على بيانات التجربة عند عدم توفر رد async function syncCourierShipmentsFromServer() { if (!currentCourier \vert{}\vert{} typeof window.apiRequest !== "function") return; const endpoints = [ `/api/shipments/assigned?courierId=${encodeURIComponent(currentCourier.id || "")}`,
    `/api/courier/shipments?courierId=${encodeURIComponent(currentCourier.id \vert{}\vert{} "")}` ];  for (const endpoint of endpoints) { try { const data = await window.apiRequest(endpoint); const list = Array.isArray(data) ? data : (data.shipments \vert{}\vert{} data.data); if (Array.isArray(list) && list.length > 0) { ordersData = list.map((s, idx) => ({ id: s.id \vert{}\vert{} s._id \vert{}\vert{} idx + 1, waybill: s.waybill \vert{}\vert{} s.trackingNumber \vert{}\vert{} `SF-${1000 + idx}`,
          customerName: s.customerName || s.recipientName || "عميل",
          phone: s.phone || s.recipientPhone || "",
          governorate: s.governorate || s.city || "",
          address: s.address || "",
          amount: Number(s.amount ?? s.price ?? s.cod ?? 0),
          shippingFee: Number(s.shippingFee ?? s.commission ?? 60),
          status: s.status || "جديد",
          notes: s.notes || "",
          warehouseReceived: Boolean(s.warehouseReceived),
          warehouseReturnStatus: s.warehouseReturnStatus || null,
          postponeDate: s.postponeDate || null
        }));
        renderAll();
        return;
      }
    } catch {
      // استمرار على البيانات المحلية عند عدم توفر المسار أو السيرفر
    }
  }
}

async function pushOrderStatusToServer(order) {
  if (!order || typeof window.apiRequest !== "function") return;
  try {
    await window.apiRequest(`/api/shipments/${encodeURIComponent(order.id)}/status`, { method: "PATCH", body: JSON.stringify({ status: order.status, notes: order.notes \vert{}\vert{} "", postponeDate: order.postponeDate \vert{}\vert{} null, courierId: currentCourier?.id \vert{}\vert{} null }) }); } catch { // عدم تعطيل الواجهة عند العمل المحلي/التجريبي } }  function handleLogin() { const userBox = document.getElementById("loginUsername")?.value.trim(); const passBox = document.getElementById("loginPassword")?.value.trim();  if (!registeredCouriers[userBox] \vert{}\vert{} registeredCouriers[userBox].password !== passBox) { showToast("خطأ في اسم المستخدم أو كلمة المرور المسجلة من الإدارة", "error"); return; }  currentCourier = registeredCouriers[userBox]; const mode = getCourierAccountMode(currentCourier); const modeLabel = mode === "settlement" ? "حساب تسوية وتوريد" : "حساب صرف مستحقات";  localStorage.setItem("courier_name", currentCourier.name); localStorage.setItem("courierId", currentCourier.id); sessionStorage.setItem("safira_active_courier", JSON.stringify(currentCourier));  document.getElementById("loginScreen")?.classList.add("hidden"); document.getElementById("mainHeader")?.classList.remove("hidden"); document.getElementById("statsSection")?.classList.remove("hidden"); document.getElementById("mainDashboard")?.classList.remove("hidden");  document.getElementById("courierNameDisplay").innerText = `${currentCourier.name} (${modeLabel})`; document.getElementById("courierZoneDisplay").innerText = `نطاق العمل: ${currentCourier.zone}`;
  document.getElementById("courierAvatar").innerText = currentCourier.avatar;

  showToast(`مرحباً بك ${currentCourier.name} — تم فتح ${modeLabel}.`, "success");

  startAutomaticGPSHeartbeat();
  renderAll();
  syncCourierShipmentsFromServer();
}

function handleLogout() {
  currentCourier = null;
  sessionStorage.removeItem("safira_active_courier");
  if (trackingInterval) clearInterval(trackingInterval);
  if (watchId && navigator.geolocation) navigator.geolocation.clearWatch(watchId);

  document.getElementById("loginScreen")?.classList.remove("hidden");
  document.getElementById("mainHeader")?.classList.add("hidden");
  document.getElementById("statsSection")?.classList.add("hidden");
  document.getElementById("mainDashboard")?.classList.add("hidden");
  showToast("تم تسجيل الخروج بنجاح", "warning");
}

function sendLiveLocation(lat, lng) {
  const courierName = currentCourier?.name || localStorage.getItem("courier_name") || "مندوب";
  const endpoint = window.SAFIRA_CONFIG?.LOCATION_ENDPOINT;
  if (!endpoint) return;

  fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ courierName, lat, lng })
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

  trackingInterval = setInterval(() => {
    const mockLat = 30.0444 + (Math.random() - 0.5) * 0.01;
    const mockLng = 31.2357 + (Math.random() - 0.5) * 0.01;
    sendLiveLocation(Number(mockLat.toFixed(4)), Number(mockLng.toFixed(4)));
  }, 30000);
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
  document.getElementById(`tabContent-${tabId}`)?.classList.remove("hidden"); const activeBtn = document.getElementById(`tabBtn-${tabId}`);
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

function updateBadges() {
  const pendingReceive = ordersData.filter(o => !o.warehouseReceived).length;
  const returnsReady = ordersData.filter(o =>
    (o.status === "مرتجع" || o.status === "رفض وتهرب" || o.status === "رفض بعد الوصول") &&
    o.warehouseReturnStatus !== "returned_confirmed"
  ).length;
  document.getElementById("warehouseCountTab").innerText = pendingReceive + returnsReady;
  document.getElementById("notifBadge").innerText = notifications.length;
}

function renderOrdersTable() {
  const tbody = document.getElementById("ordersTableBody");
  if (!tbody) return;
  tbody.innerHTML = "";

  const searchVal = (document.getElementById("orderSearchInput")?.value || "").toLowerCase().trim();
  const statusFilter = document.getElementById("orderStatusFilter")?.value || "all";

  const filtered = ordersData.filter(o => {
    const matchSearch =
      String(o.waybill || "").toLowerCase().includes(searchVal) ||
      String(o.customerName || "").toLowerCase().includes(searchVal) ||
      String(o.phone || "").toLowerCase().includes(searchVal);
    const matchStatus = statusFilter === "all" || o.status === statusFilter;
    return matchSearch && matchStatus;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="p-8 text-center text-slate-400">لا توجد أوردرات مطابقة</td></tr>`;
    return;
  }

  filtered.forEach(order => {
    const tr = document.createElement("tr");
    tr.className = "hover:bg-slate-50 transition";
    tr.innerHTML = `
      <td class="p-4 font-black text-slate-900">${order.waybill}</td>
      <td class="p-4">
        <div class="font-bold text-slate-800">${order.customerName}</div>
        <div class="text-xs text-slate-500">${order.phone}</div>
      </td>
      <td class="p-4">
        <div class="font-bold text-slate-700">${order.governorate}</div>
        <div class="text-xs text-slate-400">${order.address}</div>
      </td>
      <td class="p-4 font-black text-slate-900">${Number(order.amount || 0).toLocaleString()} ج.م</td>
      <td class="p-4">
        <select onchange="handleOrderStatusChange(${order.id}, this.value)" class="text-xs font-bold px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50">
          <option value="جديد" ${order.status === "جديد" ? "selected" : ""}>جديد</option>
          <option value="تم التسليم" ${order.status === "تم التسليم" ? "selected" : ""}>تم التسليم</option>
          <option value="مرتجع" ${order.status === "مرتجع" ? "selected" : ""}>مرتجع</option>
          <option value="رفض بعد الوصول" ${order.status === "رفض بعد الوصول" ? "selected" : ""}>رفض بعد الوصول</option>
          <option value="مؤجل" ${order.status === "مؤجل" ? "selected" : ""}>مؤجل</option>
        </select>
      </td>
      <td class="p-4">
        <input type="text" value="${order.notes \vert{}\vert{} ""}" onblur="updateOrderNotes(${order.id}, this.value)" class="w-full text-xs p-2 bg-slate-50 border border-slate-200 rounded
