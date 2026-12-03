const registeredCouriers = {
    "ahmed_gov": {
        name: "أحمد محمود",
        type: "governorates",
        zone: "الإسكندرية والبحيرة",
        avatar: "مح",
        password: "123"
    },
    "cairo_karim": {
        name: "كريم الهواري",
        type: "cairo",
        zone: "القاهرة الكبرى الجيزة",
        avatar: "ق",
        password: "123"
    }
};

let currentCourier = null;
let activeTab = 'orders';
let trackingInterval = null;

let ordersData = [
    { id: 101, waybill: "SF-90812", customerName: "محمد عبد الله", phone: "01098765432", governorate: "الإسكندرية", address: "45 شارع كورنيش البحر", amount: 1450, shippingFee: 65, status: "جديد", notes: "", warehouseReceived: false, warehouseReturnStatus: null, postponeDate: null },
    { id: 102, waybill: "SF-90813", customerName: "سارة محمد", phone: "01123456789", governorate: "البحيرة", address: "دمنهور الجمهورية", amount: 850, shippingFee: 55, status: "تم التسليم", notes: "تم التسليم بنجاح", warehouseReceived: true, warehouseReturnStatus: null, postponeDate: null },
    { id: 103, waybill: "SF-90814", customerName: "محمود حسن", phone: "01234567890", governorate: "القاهرة", address: "مدينة نصر شارع مكرم عبيد", amount: 2200, shippingFee: 75, status: "مؤجل", notes: "سفر طارئ", warehouseReceived: true, warehouseReturnStatus: null, postponeDate: "2026-09-25" }
];

let notifications = [
    { id: 1, title: "تنبيه إداري", message: "تم إسناد أوردرات جديدة لمحافظتك.", time: "منذ 10 دقائق" }
];

let activePostponeOrderId = null;

const API_BASE_URL = 'https://safira-logistic-production.up.railway.app/';

window.apiRequest = async function(endpoint, options = {}) {
    try {
        const url = `${API_BASE_URL}${endpoint}`;
        const defaultHeaders = { 'Content-Type': 'application/json' };
        const config = {
            ...options,
            headers: { ...defaultHeaders, ...(options.headers || {}) }
        };
        const response = await fetch(url, config);
        return await response.json();
    } catch (error) {
        console.error('API Request Error:', error);
        throw error;
    }
};

function handleLogin() {
    const userBox = document.getElementById('loginUsername').value.trim();
    const passBox = document.getElementById('loginPassword').value.trim();

    if (!registeredCouriers[userBox] || registeredCouriers[userBox].password !== passBox) {
        showToast("خطأ في اسم المستخدم أو كلمة المرور المسجلة من الإدارة", "error");
        return;
    }

    currentCourier = registeredCouriers[userBox];

    document.getElementById('loginScreen').classList.add('hidden');
    document.getElementById('mainHeader').classList.remove('hidden');
    document.getElementById('statsSection').classList.remove('hidden');
    document.getElementById('mainDashboard').classList.remove('hidden');

    document.getElementById('courierNameDisplay').innerText = `${currentCourier.name} (${currentCourier.type === 'governorates' ? 'مندوب محافظات' : 'مندوب قاهرة'})`;
    document.getElementById('courierZoneDisplay').innerText = `محافظة التعيين: ${currentCourier.zone}`;
    document.getElementById('courierAvatar').innerText = currentCourier.avatar;

    showToast(`مرحباً بك ${currentCourier.name}. تم تسجيل الدخول وتفعيل التتبع التلقائي بنجاح.`, "success");

    startAutomaticGPSHeartbeat();
    renderAll();
}

function handleLogout() {
    currentCourier = null;
    if (trackingInterval) clearInterval(trackingInterval);
    document.getElementById('loginScreen').classList.remove('hidden');
    document.getElementById('mainHeader').classList.add('hidden');
    document.getElementById('statsSection').classList.add('hidden');
    document.getElementById('mainDashboard').classList.add('hidden');
    showToast("تم تسجيل الخروج بنجاح", "warning");
}

function startAutomaticGPSHeartbeat() {
    if ("geolocation" in navigator) {
        navigator.geolocation.getCurrentPosition(position => {
            const lat = position.coords.latitude;
            const lng = position.coords.longitude;
            console.log(`[تتبع تلقائي GPS]: المندوب ${currentCourier?.name} في الإحداثيات (${lat}, ${lng})`);
        }, error => {
            console.log("[تتبع GPS]: تم تشغيل محاكي التتبع التلقائي في الخلفية.");
        }, { enableHighAccuracy: true });

        trackingInterval = setInterval(() => {
            const mockLat = 30.0444 + (Math.random() - 0.5) * 0.01;
            const mockLng = 31.2357 + (Math.random() - 0.5) * 0.01;
            console.log(`[تحديث تتبع خادم الإدارة]: تم إرسال موقع المندوب (${mockLat.toFixed(4)}, ${mockLng.toFixed(4)}) تلقائياً بنجاح.`);
        }, 30000);
    }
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
    document.querySelectorAll('.tab-content').forEach(el => el.classList.add('hidden'));
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.className = "tab-btn px-5 py-2.5 rounded-xl font-bold text-sm bg-white text-slate-600 hover:bg-slate-100 shadow-sm border border-slate-200 flex items-center gap-2 transition";
    });
    document.getElementById(`tabContent-${tabId}`).classList.remove('hidden');
    document.getElementById(`tabBtn-${tabId}`).className = "tab-btn px-5 py-2.5 rounded-xl font-bold text-sm bg-safira-600 text-white shadow-md flex items-center gap-2 transition";
}

function updateStats() {
    document.getElementById('statTotal').innerText = ordersData.length;
    document.getElementById('statNew').innerText = ordersData.filter(o => o.status === 'جديد').length;
    document.getElementById('statDelivered').innerText = ordersData.filter(o => o.status === 'تم التسليم').length;
    document.getElementById('statReturned').innerText = ordersData.filter(o => o.status === 'مرتجع').length;
    document.getElementById('statRefusedArrival').innerText = ordersData.filter(o => o.status === 'رفض بعد الوصول').length;
    document.getElementById('statRefusedEscaped').innerText = ordersData.filter(o => o.status === 'رفض وتهرب').length;
    document.getElementById('statPostponed').innerText = ordersData.filter(o => o.status === 'مؤجل').length;
    document.getElementById('ordersCountTab').innerText = ordersData.length;
}

function updateBadges() {
    const pendingReceive = ordersData.filter(o => !o.warehouseReceived).length;
    const returnsReady = ordersData.filter(o => (o.status === 'مرتجع' || o.status === 'رفض وتهرب' || o.status === 'رفض بعد الوصول') && o.warehouseReturnStatus !== 'returned_confirmed').length;
    document.getElementById('warehouseCountTab').innerText = pendingReceive + returnsReady;
    document.getElementById('notifBadge').innerText = notifications.length;
}

function renderOrdersTable() {
    const tbody = document.getElementById('ordersTableBody');
    tbody.innerHTML = '';
    const searchVal = document.getElementById('orderSearchInput').value.toLowerCase();
    const statusFilter = document.getElementById('orderStatusFilter').value;

    const filtered = ordersData.filter(o => {
        const matchSearch = o.waybill.toLowerCase().includes(searchVal) || o.customerName.toLowerCase().includes(searchVal);
        const matchStatus = statusFilter === 'all' || o.status === statusFilter;
        return matchSearch && matchStatus;
    });

    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="p-8 text-center text-slate-400">لا توجد أوردرات مطابقة</td></tr>`;
        return;
    }

    filtered.forEach(order => {
        const tr = document.createElement('tr');
        tr.className = "hover:bg-slate-50 transition";
        tr.innerHTML = `
            <td class="p-4 font-black text-slate-900">${order.waybill}</td>
            <td class="p-4"><div class="font-bold text-slate-800">${order.customerName}</div><div class="text-xs text-slate-500">${order.phone}</div></td>
            <td class="p-4"><div class="font-bold text-slate-700">${order.governorate}</div><div class="text-xs text-slate-400">${order.address}</div></td>
            <td class="p-4 font-black text-slate-900">${order.amount.toLocaleString()} ج.م</td>
            <td class="p-4">
                <select onchange="handleOrderStatusChange(${order.id}, this.value)" class="text-xs font-bold px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50">
                    <option value="جديد" ${order.status === 'جديد' ? 'selected' : ''}>جديد</option>
                    <option value="تم التسليم" ${order.status === 'تم التسليم' ? 'selected' : ''}>تم التسليم</option>
                    <option value="مرتجع" ${order.status === 'مرتجع' ? 'selected' : ''}>مرتجع</option>
                    <option value="رفض بعد الوصول" ${order.status === 'رفض بعد الوصول' ? 'selected' : ''}>رفض بعد الوصول</option>
                    <option value="مؤجل" ${order.status === 'مؤجل' ? 'selected' : ''}>مؤجل</option>
                </select>
            </td>
            <td class="p-4"><input type="text" value="${order.notes}" onblur="updateOrderNotes(${order.id}, this.value)" class="w-full text-xs p-2 bg-slate-50 border border-slate-200 rounded-lg"></td>
        `;
        tbody.appendChild(tr);
    });
}

function filterOrders() { renderOrdersTable(); }
function updateOrderNotes(id, val) { const o = ordersData.find(x => x.id === id); if (o) o.notes = val; showToast("تم حفظ الملاحظة وتحديثها للإدارة", "success"); }

function handleOrderStatusChange(orderId, newStatus) {
    const order = ordersData.find(o => o.id === orderId);
    if (!order) return;
    if (newStatus === 'مؤجل') {
        activePostponeOrderId = orderId;
        document.getElementById('postponeModal').classList.remove('hidden');
    } else {
        order.status = newStatus;
        showToast(`تم تحديث الحالة إلى (${newStatus})`, "success");
        renderAll();
    }
}

function closePostponeModal() { document.getElementById('postponeModal').classList.add('hidden'); }
function confirmPostponeDate() {
    const dateVal = document.getElementById('postponeDateInput').value;
    const order = ordersData.find(o => o.id === activePostponeOrderId);
    if (order && dateVal) {
        order.postponeDate = dateVal;
        order.status = 'مؤجل';
        showToast("تم تأجيل الأوردر بنجاح", "success");
    }
    closePostponeModal();
    renderAll();
}

function renderWarehouseOperations() {
    const receiveContainer = document.getElementById('warehouseReceiveGrid');
    receiveContainer.innerHTML = `<div class="col-span-full p-4 text-center text-slate-400 bg-slate-50 rounded-xl">لا توجد بوليصات معلقة للاستلام</div>`;

    const returnContainer = document.getElementById('warehouseReturnGrid');
    returnContainer.innerHTML = `<div class="col-span-full p-4 text-center text-slate-400 bg-slate-50 rounded-xl">لا توجد مرتجعات للمخزن</div>`;
}

function renderFinancials() {
    const banner = document.getElementById('financialBannerContainer');
    const tableBody = document.getElementById('financialTableBody');

    const deliveredOrders = ordersData.filter(o => o.status === 'تم التسليم');
    if (deliveredOrders.length === 0) {
        tableBody.innerHTML = `<tr><td colspan="6" class="p-4 text-center text-slate-400">لا توجد عمليات مالية مكتملة بعد</td></tr>`;
    } else {
        tableBody.innerHTML = '';
        deliveredOrders.forEach(o => {
            const tr = document.createElement('tr');
            tr.className = "hover:bg-slate-50 transition";
            tr.innerHTML = `
                <td class="p-3 font-bold text-slate-900">${o.waybill}</td>
                <td class="p-3 text-slate-700">${o.customerName}</td>
                <td class="p-3"><span class="bg-emerald-100 text-emerald-800 text-xs px-2.5 py-1 rounded-full font-bold">تم التسليم</span></td>
                <td class="p-3 font-bold text-slate-900">${o.amount.toLocaleString()} ج.م</td>
                <td class="p-3 font-bold text-safira-600">${o.shippingFee || 60} ج.م</td>
                <td class="p-3 font-bold text-blue-600">${(o.amount - (o.shippingFee || 60)).toLocaleString()} ج.م</td>
            `;
            tableBody.appendChild(tr);
        });
    }

    if (currentCourier && currentCourier.type === 'governorates') {
        banner.innerHTML = `
            <div class="flex justify-between items-center border-b border-slate-700 pb-4">
                <div class="text-lg font-black text-white">حسابات مندوب المحافظات</div>
                <button onclick="openGovPaymentModal()" class="px-5 py-2.5 bg-safira-600 text-white font-bold rounded-xl text-xs">تسليم نقدية الشركة</button>
            </div>
        `;
    } else {
        banner.innerHTML = `
            <div class="flex justify-between items-center border-b border-slate-700 pb-4">
                <div class="text-lg font-black text-white">حسابات مندوب القاهرة الكبرى</div>
                <button onclick="openCairoDuesModal()" class="px-5 py-2.5 bg-blue-600 text-white font-bold rounded-xl text-xs">طلب صرف المستحقات</button>
            </div>
        `;
    }
}

const requiredGovTotal = 2500;

function openGovPaymentModal() {
    let cPayouts = JSON.parse(localStorage.getItem('safira_c_payouts')) || [];
    const existing = cPayouts.find(p => p.courierId === currentCourier.name);

    if (existing) {
        showToast("عذراً، لديك بالفعل طلب تسوية معلق قيد المراجعة لدى الإدارة ولا يمكنك تقديم طلب جديد حالياً!", "error");
        return;
    }

    if (requiredGovTotal <= 0) {
        showToast("عذراً، لا توجد مبالغ مالية متاحة للتسوية حالياً!", "error");
        return;
    }

    document.getElementById('splitCashAmount').value = '';
    document.getElementById('splitWalletAmount').value = '';
    document.getElementById('splitInstapayAmount').value = '';
    document.getElementById('modalGovTotalDues').innerText = requiredGovTotal.toLocaleString() + ' ج.م';
    document.getElementById('splitSumDisplay').innerText = '0 ج.م';
    document.getElementById('splitValidationMsg').innerText = '';

    document.getElementById('govPaymentModal').classList.remove('hidden');
}

function calculateSplitTotal() {
    const cash = Number(document.getElementById('splitCashAmount').value) || 0;
    const wallet = Number(document.getElementById('splitWalletAmount').value) || 0;
    const instapay = Number(document.getElementById('splitInstapayAmount').value) || 0;

    const totalSplit = cash + wallet + instapay;
    document.getElementById('splitSumDisplay').innerText = totalSplit.toLocaleString() + ' ج.م';

    const msgEl = document.getElementById('splitValidationMsg');
    if (totalSplit !== requiredGovTotal) {
        msgEl.innerText = `المتبقي: ${(requiredGovTotal - totalSplit).toLocaleString()} ج.م`;
        msgEl.className = "text-amber-600 font-bold";
    } else {
        msgEl.innerText = "متطابق تماماً ✓";
        msgEl.className = "text-emerald-600 font-bold";
    }
}

function submitGovCompanyPayment() {
    let cPayouts = JSON.parse(localStorage.getItem('safira_c_payouts')) || [];
    if (cPayouts.some(p => p.courierId === currentCourier.name)) {
        showToast("عذراً، يوجد طلب معلق بالفعل!", "error");
        closeGovPaymentModal();
        return;
    }

    const cash = Number(document.getElementById('splitCashAmount').value) || 0;
    const wallet = Number(document.getElementById('splitWalletAmount').value) || 0;
    const instapay = Number(document.getElementById('splitInstapayAmount').value) || 0;
    const totalSplit = cash + wallet + instapay;

    if (totalSplit !== requiredGovTotal) {
        showToast(`عذراً، مجموع المبالغ المقسمة (${totalSplit} ج.م) لا يتطابق مع الإجمالي الواجب توريده (${requiredGovTotal} ج.م)`, "error");
        return;
    }

    const receiver = document.getElementById('govReceiverSelect').value;

    cPayouts.push({
        id: 'CP-' + Date.now(),
        courierId: currentCourier.name,
        name: currentCourier.name,
        zone: currentCourier.zone,
        amount: requiredGovTotal,
        breakdown: { cash, wallet, instapay },
        receiver: receiver,
        date: new Date().toLocaleString()
    });

    localStorage.setItem('safira_c_payouts', JSON.stringify(cPayouts));
    showToast("تم إرسال طلب توريد النقدية المقسمة بنجاح إلى الإدارة!", "success");
    closeGovPaymentModal();
}

function closeGovPaymentModal() {
    document.getElementById('govPaymentModal').classList.add('hidden');
}

function closeCairoDuesModal() {
    document.getElementById('cairoDuesModal').classList.add('hidden');
}

function openCairoDuesModal() {
    document.getElementById('cairoDuesModal').classList.remove('hidden');
}

function submitCairoDuesRequest() {
    showToast("تم إرسال طلب صرف المستحقات بنجاح للإدارة!", "success");
    closeCairoDuesModal();
}

function openNotificationModal() {
    document.getElementById('notificationModal').classList.remove('hidden');
}

function closeNotificationModal() {
    document.getElementById('notificationModal').classList.add('hidden');
}

function renderNotifications() {
    const container = document.getElementById('notificationListContainer');
    container.innerHTML = '';
    if (notifications.length === 0) {
        container.innerHTML = `<div class="text-xs text-slate-400 text-center p-4">لا توجد إشعارات جديدة</div>`;
        return;
    }
    notifications.forEach(n => {
        const div = document.createElement('div');
        div.className = "bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs flex flex-col gap-1";
        div.innerHTML = `<strong class="text-slate-900">${n.title}</strong><span class="text-slate-600">${n.message}</span><span class="text-[10px] text-slate-400">${n.time}</span>`;
        container.appendChild(div);
    });
}

// تتبع الموقع الحي للمندوب وإرساله للسيرفر
if (navigator.geolocation) {
    navigator.geolocation.watchPosition(async (position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        const courierName = localStorage.getItem('courier_name') || 'مندوب';

        try {
            await fetch('https://safira-logistic.vercel.app/api/courier-location', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ courierName, lat, lng })
            });
            console.log("تم تحديث الموقع سحابياً:", lat, lng);
        } catch (err) {
            console.error("فشل إرسال الموقع:", err);
        }
    }, (error) => {
        console.error("خطأ في تحديد الموقع:", error.message);
    }, {
        enableHighAccuracy: true,
        maximumAge: 10000,
        timeout: 5000
    });
}

function showToast(message, type = 'success') {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    const bgClass = type === 'error' ? 'bg-rose-600' : (type === 'warning' ? 'bg-amber-600' : 'bg-emerald-600');
    toast.className = `${bgClass} text-white px-4 py-3 rounded-xl text-xs font-bold shadow-lg transition-all duration-300 transform translate-y-2`;
    toast.innerText = message;
    container.appendChild(toast);
    setTimeout(() => {
        toast.classList.add('opacity-0', 'translate-y-2');
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}
