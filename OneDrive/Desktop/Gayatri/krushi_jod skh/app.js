// Krushiजोड (Connecting Farmers, People & Resources) - Core Application Logic

// ==========================================
// CENTRALIZED STATE ENGINE
// ==========================================
const state = {
  currentLang: localStorage.getItem("krushi_lang") || "mr", // "mr", "hi", "en"
  currentView: "landing", // "landing", "auth", "farmer-dash", "farmer-labour", "farmer-community", "farmer-equip", "farmer-dealers", "farmer-bookings", "farmer-favorites", "labour-dash", "labour-jobs", "labour-community", "labour-profile", "labour-earnings", "dealer-dash", "dealer-fleet", "dealer-requests", "dealer-analytics"
  isAuthenticated: false,
  isLowDataMode: false,
  currentUser: null, // { name, email, role: 'farmer'|'labour'|'dealer', village, phone, verified, profileCompletion }
  currentLocation: APP_DATA.locations[0], // Kopargaon default
  communityRequests: [...APP_DATA.communityRequests],
  bookings: [...APP_DATA.initialBookings],
  notifications: [...APP_DATA.initialNotifications],
  savedFavorites: [], // IDs of saved labour / dealers
  comparisonQueue: [],
  labourFilters: { skill: "all", maxWage: 1000, maxDist: 15 },
  equipFilters: { type: "all", maxRate: 2000, maxDist: 15 },
  authMode: "login", // "login" or "register"
  signupRole: "farmer" // "farmer", "labour", "dealer" (fixed at registration)
};

// LocalStorage Persistence loader
(function loadPersistedState() {
  try {
    const savedState = localStorage.getItem("krushi_state");
    if (savedState) {
      const parsed = JSON.parse(savedState);
      if (parsed.currentUser) {
        state.currentUser = parsed.currentUser;
        state.isAuthenticated = true;
      }
      if (parsed.communityRequests) state.communityRequests = parsed.communityRequests;
      if (parsed.bookings) state.bookings = parsed.bookings;
      if (parsed.savedFavorites) state.savedFavorites = parsed.savedFavorites;
    }
  } catch (e) {
    console.error("Error loading persisted state", e);
  }
})();

function persistState() {
  try {
    localStorage.setItem("krushi_state", JSON.stringify({
      currentUser: state.currentUser,
      communityRequests: state.communityRequests,
      bookings: state.bookings,
      savedFavorites: state.savedFavorites
    }));
    localStorage.setItem("krushi_lang", state.currentLang);
  } catch (e) {
    console.error("Error persisting state", e);
  }
}

function getLocalizedValue(value) {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (typeof value === "object") {
    return value[state.currentLang] || value.en || Object.values(value)[0] || "";
  }
  return String(value);
}

// Helper: Translation lookup
function t(key, params = {}) {
  const dict = APP_DATA.translations[state.currentLang] || APP_DATA.translations.en;
  let value = dict[key] || APP_DATA.translations.en[key] || key;

  Object.entries(params).forEach(([paramKey, paramValue]) => {
    const safeValue = typeof paramValue === "object" ? getLocalizedValue(paramValue) : paramValue;
    value = value.replace(new RegExp(`\\{${paramKey}\\}`, "g"), String(safeValue));
  });

  return value;
}

function getNotificationText(notification) {
  if (notification.textKey) {
    return t(notification.textKey, notification.params || {});
  }
  return notification.text || "";
}

function getLocalizedTimeText(timeValue) {
  if (!timeValue || typeof timeValue !== "string") return "";

  const localizedMap = {
    "Just now": { mr: "अद्याप", hi: "अभी अभी", en: "Just now" },
    "10 mins ago": { mr: "१० मिनिटांपूर्वी", hi: "१० मिनट पहले", en: "10 mins ago" },
    "1 hour ago": { mr: "१ तासापूर्वी", hi: "१ घंटे पहले", en: "1 hour ago" },
    "3 hours ago": { mr: "३ तासांपूर्वी", hi: "३ घंटे पहले", en: "3 hours ago" },
    "Yesterday": { mr: "काल", hi: "कल", en: "Yesterday" },
    "Today": { mr: "आज", hi: "आज", en: "Today" },
    "Tomorrow": { mr: "उद्या", hi: "कल", en: "Tomorrow" }
  };

  const match = localizedMap[timeValue];
  if (match) return match[state.currentLang] || match.en || timeValue;
  return timeValue;
}

// ==========================================
// ATOMIC BACKEND SERVICE SIMULATOR
// ==========================================
const krushiBackend = {
  // Atomic transaction to join community labour request (mutex/lock simulation)
  _lock: false,

  async joinCommunityRequestAtomic(requestId, userEmail, userName) {
    while (this._lock) {
      await new Promise(res => setTimeout(res, 50));
    }
    this._lock = true;

    try {
      const req = state.communityRequests.find(r => r.id === requestId);
      if (!req) return { success: false, message: t("communityRequestNotFound") };

      if (req.joinedUserEmails.includes(userEmail)) {
        this._lock = false;
        return { success: false, message: t("communityAlreadyJoined") };
      }

      if (req.joinedWorkers >= req.requiredWorkers || req.status === "filled") {
        req.status = "filled";
        this._lock = false;
        return { success: false, message: t("communitySeatsFull") };
      }

      // Atomic increment
      req.joinedWorkers += 1;
      req.joinedUserEmails.push(userEmail);
      req.chatMessages.push({
        sender: userName,
        text: `joined the labour group (${req.joinedWorkers}/${req.requiredWorkers})`,
        time: "Just now"
      });

      if (req.joinedWorkers >= req.requiredWorkers) {
        req.status = "filled";
      }

      persistState();
      this._lock = false;
      return {
        success: true,
        message: t("communityJoinedSuccess", { joined: req.joinedWorkers, total: req.requiredWorkers }),
        filled: req.status === "filled"
      };
    } catch (err) {
      this._lock = false;
      return { success: false, message: t("communityTransactionError") };
    }
  },

  // Post new community request
  postCommunityRequest(newReqData) {
    const req = {
      id: "comm-" + Date.now(),
      farmerName: state.currentUser.name,
      farmerEmail: state.currentUser.email,
      village: state.currentUser.village || state.currentLocation.name.en,
      cropType: newReqData.cropType,
      workDate: newReqData.workDate,
      requiredWorkers: parseInt(newReqData.requiredWorkers),
      joinedWorkers: 0,
      dailyWage: parseInt(newReqData.dailyWage),
      status: "open",
      description: newReqData.description,
      joinedUserEmails: [],
      chatMessages: [
        { sender: `${state.currentUser.name} (Farmer)`, text: `Created group requirement for ${newReqData.cropType}.`, time: "Just now" }
      ]
    };
    state.communityRequests.unshift(req);
    persistState();
    return req;
  },

  // Authorize View Route per role
  authorizeRoute(view) {
    if (!state.isAuthenticated) {
      if (view !== "landing" && view !== "auth") return "landing";
      return view;
    }

    const role = state.currentUser ? state.currentUser.role : "farmer";
    if (view.startsWith("farmer-") && role !== "farmer") return `${role}-dash`;
    if (view.startsWith("labour-") && role !== "labour") return `${role}-dash`;
    if (view.startsWith("dealer-") && role !== "dealer") return `${role}-dash`;

    return view;
  }
};

// DOM Elements
const appContainer = document.getElementById("app-view-container");
const sidebarEl = document.getElementById("app-sidebar");
const modalOverlay = document.getElementById("modal-overlay");
const modalBody = document.getElementById("modal-body-container");
const langSelect = document.getElementById("lang-select");
const notifBtn = document.getElementById("notif-btn");
const notifDot = document.getElementById("notif-dot");
const notifPopover = document.getElementById("notification-popover");
const authGroup = document.getElementById("auth-actions-group");

// Initialize Application
document.addEventListener("DOMContentLoaded", () => {
  setupEventListeners();
  updateUIStrings();
  navigateTo(state.currentView);
});

// Setup Global Event Listeners
function setupEventListeners() {
  langSelect.addEventListener("change", (e) => {
    state.currentLang = e.target.value;
    persistState();
    updateUIStrings();
    renderCurrentView();
  });

  document.getElementById("logo-btn").addEventListener("click", (e) => {
    e.preventDefault();
    if (state.isAuthenticated) {
      navigateTo(`${state.currentUser.role}-dash`);
    } else {
      navigateTo("landing");
    }
  });

  notifBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const isVisible = notifPopover.style.display === "block";
    notifPopover.style.display = isVisible ? "none" : "block";
    if (!isVisible) renderNotificationsList();
  });

  document.addEventListener("click", () => {
    notifPopover.style.display = "none";
  });

  document.getElementById("mark-read-btn").addEventListener("click", () => {
    state.notifications.forEach(n => n.read = true);
    updateNotificationBadge();
    renderNotificationsList();
  });

  document.getElementById("sidebar-toggle-btn").addEventListener("click", (e) => {
    e.stopPropagation();
    sidebarEl.classList.toggle("open");
    const overlay = document.getElementById("sidebar-overlay");
    overlay.style.display = sidebarEl.classList.contains("open") ? "block" : "none";
  });

  document.getElementById("sidebar-overlay").addEventListener("click", () => {
    closeMobileSidebar();
  });
}

function closeMobileSidebar() {
  sidebarEl.classList.remove("open");
  document.getElementById("sidebar-overlay").style.display = "none";
}

function navigateTo(view) {
  state.currentView = krushiBackend.authorizeRoute(view);
  renderCurrentView();
  window.scrollTo({ top: 0, behavior: "smooth" });
  closeMobileSidebar();
}

function handleNavClick(target, event) {
  if (event) event.preventDefault();
  if (target === "home") {
    navigateTo(state.isAuthenticated ? `${state.currentUser.role}-dash` : "landing");
  } else if (target === "howitworks") {
    openHowItWorksModal();
  } else if (target === "labour") {
    if (state.isAuthenticated && state.currentUser.role === "farmer") navigateTo("farmer-labour");
    else if (!state.isAuthenticated) openLoginModal();
    else navigateTo(`${state.currentUser.role}-dash`);
  } else if (target === "equipment") {
    if (state.isAuthenticated && state.currentUser.role === "farmer") navigateTo("farmer-equip");
    else if (!state.isAuthenticated) openLoginModal();
    else navigateTo(`${state.currentUser.role}-dash`);
  } else if (target === "community") {
    if (state.isAuthenticated && state.currentUser.role === "farmer") navigateTo("farmer-community");
    else if (state.isAuthenticated && state.currentUser.role === "labour") navigateTo("labour-community");
    else if (!state.isAuthenticated) openLoginModal();
    else navigateTo(`${state.currentUser.role}-dash`);
  } else if (target === "dealers") {
    if (state.isAuthenticated && state.currentUser.role === "farmer") navigateTo("farmer-dealers");
    else if (!state.isAuthenticated) openLoginModal();
    else navigateTo(`${state.currentUser.role}-dash`);
  } else if (target === "about") {
    alert(t("aboutPlatform"));
  }
}

function updateUIStrings() {
  langSelect.value = state.currentLang;
  updateNotificationBadge();

  const navMap = {
    "nav-link-home": t("navHome"),
    "nav-link-how": t("navHowItWorks"),
    "nav-link-labour": t("navLabour"),
    "nav-link-equipment": t("navEquipment"),
    "nav-link-community": t("navCommunity"),
    "nav-link-dealers": t("navDealers"),
    "nav-link-about": t("navAbout")
  };

  Object.entries(navMap).forEach(([id, label]) => {
    const el = document.getElementById(id);
    if (el) el.textContent = label;
  });

  const notificationsTitle = document.getElementById("notifications-title");
  if (notificationsTitle) notificationsTitle.textContent = t("notifications");

  const markReadBtn = document.getElementById("mark-read-btn");
  if (markReadBtn) markReadBtn.textContent = t("markAllRead");

  const combinedAuthBtn = document.getElementById("auth-combined-btn");
  if (combinedAuthBtn) {
    combinedAuthBtn.textContent = `${t("login")} / ${t("register")}`;
  }

  document.title = `${t("brand")} — ${t("tagline")}`;

  if (state.isAuthenticated) {
    authGroup.innerHTML = `
      <div style="display: flex; align-items: center; gap: 0.5rem;">
        <span style="font-size: 0.85rem; font-weight: 700; color: var(--forest-deep);">${state.currentUser.name}</span>
        <button class="btn-secondary btn-sm" onclick="handleLogout()">${t("logout")}</button>
      </div>
    `;
  } else {
    authGroup.innerHTML = `
      <button id="auth-combined-btn" class="btn-primary btn-sm" onclick="openLoginModal()">${t("login")} / ${t("register")}</button>
    `;
  }
}

function updateNotificationBadge() {
  const role = state.currentUser ? state.currentUser.role : "all";
  const unreadCount = state.notifications.filter(n => !n.read && (n.role === role || n.role === "all")).length;
  notifDot.style.display = unreadCount > 0 ? "block" : "none";
}

function renderNotificationsList() {
  const role = state.currentUser ? state.currentUser.role : "all";
  const filtered = state.notifications.filter(n => n.role === role || n.role === "all");
  const container = document.getElementById("notifications-list-container");

  if (filtered.length === 0) {
    container.innerHTML = `<p style="font-size: 0.85rem; color: var(--text-muted); padding: 0.5rem 0;">${t("noNewNotifications")}</p>`;
    return;
  }

  container.innerHTML = filtered.map(n => `
    <div class="notification-item" style="${n.read ? '' : 'font-weight: 600; background: var(--leaf-light); border-radius: 4px; padding: 0.5rem;'}">
      <p style="color: var(--text-dark); margin-bottom: 0.2rem;">${getNotificationText(n)}</p>
      <span style="font-size: 0.75rem; color: var(--text-muted);">${getLocalizedTimeText(n.time)}</span>
    </div>
  `).join("");
}

function toggleLowDataMode() {
  state.isLowDataMode = !state.isLowDataMode;
  document.body.classList.toggle("low-bandwidth-mode", state.isLowDataMode);
  const btn = document.getElementById("low-data-btn");
  btn.style.borderColor = state.isLowDataMode ? "var(--leaf-green)" : "var(--border-subtle)";
  alert(state.isLowDataMode ? t("lowDataEnabled") : t("lowDataDisabled"));
}

// ==========================================
// SIDEBAR RENDERER
// ==========================================
function renderSidebar() {
  if (!state.isAuthenticated) {
    sidebarEl.innerHTML = "";
    sidebarEl.style.display = "none";
    return;
  }

  sidebarEl.style.display = "flex";
  const role = state.currentUser.role;

  const roleMap = {
    farmer: { icon: "sprout", iconClass: "farmer", name: t("roleFarmer"), sub: state.currentUser.village || "Kopargaon" },
    labour: { icon: "users", iconClass: "labour", name: t("roleLabour"), sub: state.currentUser.skill || "Harvesting Expert" },
    dealer: { icon: "tractor", iconClass: "dealer", name: t("roleDealer"), sub: state.currentUser.businessName || "Agro Dealer" }
  };
  const roleInfo = roleMap[role] || roleMap.farmer;

  const farmerMenuItems = [
    { view: "farmer-dash",      icon: "home",            label: t("dashboard") },
    { view: "farmer-labour",    icon: "users",           label: t("navLabour") },
    { view: "farmer-community", icon: "users-round",     label: t("communityRequestsTitle") },
    { view: "farmer-equip",     icon: "tractor",         label: t("navEquipment") },
    { view: "farmer-dealers",   icon: "store",           label: t("navDealers") },
    { view: "farmer-bookings",  icon: "calendar-check",  label: t("myBookings"), badge: state.bookings.length },
    { view: "farmer-favorites", icon: "bookmark",        label: t("savedContacts"), badge: state.savedFavorites.length || null }
  ];

  const labourMenuItems = [
    { view: "labour-dash",      icon: "layout-dashboard", label: t("dashboard") },
    { view: "labour-community", icon: "users-round",     label: t("communityRequestsTitle") },
    { view: "labour-jobs",      icon: "briefcase",        label: t("incomingJobs") },
    { view: "labour-profile",   icon: "user-circle-2",    label: t("myProfile") },
    { view: "labour-earnings",  icon: "indian-rupee",     label: t("myEarnings") }
  ];

  const dealerMenuItems = [
    { view: "dealer-dash",      icon: "layout-dashboard", label: t("dashboard") },
    { view: "dealer-fleet",     icon: "tractor",          label: t("myEquipmentFleet") },
    { view: "dealer-requests",  icon: "clipboard-list",   label: t("rentalRequests") },
    { view: "dealer-analytics", icon: "bar-chart-2",      label: t("analyticsRevenue") }
  ];

  const menuMap = { farmer: farmerMenuItems, labour: labourMenuItems, dealer: dealerMenuItems };
  const menuItems = menuMap[role] || farmerMenuItems;

  const menuHTML = menuItems.map(item => `
    <button class="sidebar-nav-item ${state.currentView === item.view ? 'active' : ''}"
            onclick="navigateTo('${item.view}')">
      <span class="nav-item-icon">
        <i data-lucide="${item.icon}" style="width: 18px; height: 18px;"></i>
      </span>
      <span style="flex: 1;">${item.label}</span>
      ${item.badge ? `<span class="nav-badge">${item.badge}</span>` : ""}
    </button>
  `).join("");

  sidebarEl.innerHTML = `
    <div class="sidebar-role-section">
      <div class="sidebar-role-label">${t("loggedInRole")}</div>
      <div class="sidebar-role-badge">
        <div class="sidebar-role-icon ${roleInfo.iconClass}">
          <i data-lucide="${roleInfo.icon}" style="width: 20px; height: 20px;"></i>
        </div>
        <div>
          <div class="sidebar-role-name">${roleInfo.name}</div>
          <div class="sidebar-role-sub">${roleInfo.sub}</div>
        </div>
      </div>
      <div style="font-size: 0.72rem; color: rgba(255,255,255,0.7); text-align: center; margin-top: 0.3rem;">
        🔒 ${t("fixedRole")}
      </div>
    </div>

    <nav class="sidebar-nav">
      <div class="sidebar-section-title">${t("navigation")}</div>
      ${menuHTML}
    </nav>

    <div class="sidebar-footer">
      <div style="display: flex; align-items: center; gap: 0.4rem; justify-content: center;">
        <i data-lucide="map-pin" style="width: 12px; height: 12px; color: var(--leaf-green);"></i>
        <span>${state.currentLocation.name[state.currentLang] || state.currentLocation.name.en}</span>
        <button style="background: none; border: none; color: var(--leaf-green); font-size: 0.72rem; font-weight: 700; cursor: pointer; padding: 0;" onclick="openLocationModal()">${t("change")}</button>
      </div>
    </div>
  `;

  lucide.createIcons();
}

// Router Renderer
function renderCurrentView() {
  renderSidebar();

  switch (state.currentView) {
    case "landing":          renderLandingPage(); break;
    case "farmer-dash":      renderFarmerDashboard(); break;
    case "farmer-labour":    renderLabourSearch(); break;
    case "farmer-community": renderFarmerCommunity(); break;
    case "farmer-equip":     renderEquipmentSearch(); break;
    case "farmer-dealers":   renderDealersSection(); break;
    case "farmer-bookings":  renderFarmerBookings(); break;
    case "farmer-favorites": renderFarmerFavorites(); break;

    case "labour-dash":      renderLabourDashboard(); break;
    case "labour-community": renderLabourCommunity(); break;
    case "labour-jobs":      renderLabourJobs(); break;
    case "labour-profile":   renderLabourProfilePage(); break;
    case "labour-earnings":  renderLabourEarnings(); break;

    case "dealer-dash":      renderDealerDashboard(); break;
    case "dealer-fleet":     renderDealerFleet(); break;
    case "dealer-requests":  renderDealerRequests(); break;
    case "dealer-analytics": renderDealerAnalytics(); break;

    default:
      if (state.isAuthenticated) renderFarmerDashboard();
      else renderLandingPage();
  }

  lucide.createIcons();
}

// ==========================================
// 1. PUBLIC MARKETING LANDING PAGE
// ==========================================
function renderLandingPage() {
  appContainer.innerHTML = `
    <!-- Hero Section -->
    <div class="hero-card" style="padding: 0; overflow: hidden; margin-bottom: 3rem;">
      <div style="position: relative; height: 320px; min-height: 280px;">
        <img src="farmer_soil_bond.jpg" alt="Farmer Field Soil Nature" style="width: 100%; height: 100%; object-fit: cover;">
        <div style="position: absolute; inset: 0; background: linear-gradient(to right, rgba(26, 59, 43, 0.94) 0%, rgba(26, 59, 43, 0.75) 60%, rgba(0,0,0,0.3) 100%); display: flex; flex-direction: column; justify-content: center; padding: 2.5rem;">
          <div class="serving-tag">
            <i data-lucide="shield-check" style="width: 16px; height: 16px; color: #4ADE80;"></i>
            <span>${t("servingBadge")}</span>
          </div>
          <h1 class="hero-title">${t("heroTitle")}</h1>
          <p class="hero-subtitle">${t("heroSub")}</p>
          <div class="hero-cta-group">
            <button class="hero-btn-accent" onclick="openRegisterModal()">${t("findResources")}</button>
            <button class="hero-btn-outline" onclick="openOnboardingTourModal()">${t("howItWorksBtn")} (3-Slide Tour)</button>
          </div>
        </div>
      </div>
    </div>

    <!-- Problem Section -->
    <div style="margin-bottom: 3.5rem;">
      <div style="text-align: center; max-width: 700px; margin: 0 auto 2rem;">
        <h2 class="section-title" style="font-size: 1.6rem; text-align: center;">${t("problemTitle")}</h2>
        <p style="color: var(--text-muted); font-size: 0.95rem;">${t("problemSub")}</p>
      </div>

      <div class="options-grid">
        <div style="background: white; border: 1px solid var(--border-subtle); border-top: 4px solid #EF4444; border-radius: var(--radius-md); padding: 1.5rem;">
          <div style="width: 44px; height: 44px; border-radius: 50%; background: #FEE2E2; color: #DC2626; display: flex; align-items: center; justify-content: center; margin-bottom: 1rem;">
            <i data-lucide="alert-triangle" style="width: 22px;"></i>
          </div>
          <h3 style="font-size: 1.1rem; font-weight: 700; color: var(--forest-deep); margin-bottom: 0.5rem;">${t("problem1Title")}</h3>
          <p style="font-size: 0.9rem; color: var(--text-muted);">${t("problem1Desc")}</p>
        </div>

        <div style="background: white; border: 1px solid var(--border-subtle); border-top: 4px solid #F59E0B; border-radius: var(--radius-md); padding: 1.5rem;">
          <div style="width: 44px; height: 44px; border-radius: 50%; background: #FEF3C7; color: #D97706; display: flex; align-items: center; justify-content: center; margin-bottom: 1rem;">
            <i data-lucide="tractor" style="width: 22px;"></i>
          </div>
          <h3 style="font-size: 1.1rem; font-weight: 700; color: var(--forest-deep); margin-bottom: 0.5rem;">${t("problem2Title")}</h3>
          <p style="font-size: 0.9rem; color: var(--text-muted);">${t("problem2Desc")}</p>
        </div>

        <div style="background: white; border: 1px solid var(--border-subtle); border-top: 4px solid #3B82F6; border-radius: var(--radius-md); padding: 1.5rem;">
          <div style="width: 44px; height: 44px; border-radius: 50%; background: #DBEAFE; color: #2563EB; display: flex; align-items: center; justify-content: center; margin-bottom: 1rem;">
            <i data-lucide="clock" style="width: 22px;"></i>
          </div>
          <h3 style="font-size: 1.1rem; font-weight: 700; color: var(--forest-deep); margin-bottom: 0.5rem;">${t("problem3Title")}</h3>
          <p style="font-size: 0.9rem; color: var(--text-muted);">${t("problem3Desc")}</p>
        </div>
      </div>
    </div>

    <!-- Solution Section -->
    <div style="background: white; border: 1px solid var(--border-subtle); border-radius: var(--radius-lg); padding: 2.5rem; margin-bottom: 3.5rem; box-shadow: var(--shadow-sm);">
      <div style="text-align: center; max-width: 700px; margin: 0 auto 2.5rem;">
        <span style="font-size: 0.85rem; font-weight: 700; color: var(--leaf-green); text-transform: uppercase; letter-spacing: 0.8px;">Krushiजोड Workflow</span>
        <h2 style="font-size: 1.6rem; font-weight: 700; color: var(--forest-deep); margin-top: 0.3rem;">${t("solutionTitle")}</h2>
        <p style="color: var(--text-muted); font-size: 0.95rem;">${t("solutionSub")}</p>
      </div>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1.25rem;">
        <div style="text-align: center; padding: 1rem; border: 1px solid var(--border-subtle); border-radius: var(--radius-md);">
          <strong style="color: var(--leaf-green); font-size: 1.1rem;">${t("step1")}</strong>
          <p style="font-size: 0.85rem; color: var(--text-muted); margin-top: 0.4rem;">${t("step1Desc")}</p>
        </div>
        <div style="text-align: center; padding: 1rem; border: 1px solid var(--border-subtle); border-radius: var(--radius-md);">
          <strong style="color: var(--leaf-green); font-size: 1.1rem;">${t("step2")}</strong>
          <p style="font-size: 0.85rem; color: var(--text-muted); margin-top: 0.4rem;">${t("step2Desc")}</p>
        </div>
        <div style="text-align: center; padding: 1rem; border: 1px solid var(--border-subtle); border-radius: var(--radius-md);">
          <strong style="color: var(--leaf-green); font-size: 1.1rem;">${t("step3")}</strong>
          <p style="font-size: 0.85rem; color: var(--text-muted); margin-top: 0.4rem;">${t("step3Desc")}</p>
        </div>
        <div style="text-align: center; padding: 1rem; border: 1px solid var(--border-subtle); border-radius: var(--radius-md);">
          <strong style="color: var(--leaf-green); font-size: 1.1rem;">${t("step4")}</strong>
          <p style="font-size: 0.85rem; color: var(--text-muted); margin-top: 0.4rem;">${t("step4Desc")}</p>
        </div>
        <div style="text-align: center; padding: 1rem; border: 1px solid var(--border-subtle); border-radius: var(--radius-md);">
          <strong style="color: var(--leaf-green); font-size: 1.1rem;">${t("step5")}</strong>
          <p style="font-size: 0.85rem; color: var(--text-muted); margin-top: 0.4rem;">${t("step5Desc")}</p>
        </div>
      </div>
    </div>

    <!-- Machinery Showcase (Connected directly to real equipment marketplace) -->
    <div style="margin-bottom: 3.5rem;">
      <div style="display: flex; justify-content: space-between; align-items: flex-end; margin-bottom: 1.5rem; flex-wrap: wrap; gap: 1rem;">
        <div>
          <span class="verified-badge"><i data-lucide="check-circle-2" style="width: 12px;"></i> ${t("realMarketplaceBadge")}</span>
          <h2 class="section-title" style="margin-bottom: 0.2rem;">${t("showcaseTitle")}</h2>
          <p style="color: var(--text-muted); font-size: 0.92rem;">${t("showcaseSub")}</p>
        </div>
        <button class="btn-primary" onclick="openRegisterModal()">${t("rentEquipment")} →</button>
      </div>

      <div class="cards-grid">
        ${APP_DATA.equipmentList.slice(0, 3).map(eq => `
          <div class="item-card">
            <img src="${eq.image}" class="item-img" alt="${eq.name}">
            <div class="item-body">
              <span class="verified-badge"><i data-lucide="shield-check" style="width: 12px;"></i> RTO Record (Demo Data)</span>
              <h4 class="item-title">${eq.name}</h4>
              <div class="item-meta">
                <span>📍 ${eq.village} (${eq.distanceKm} km • ~${eq.etaMins} mins ETA)</span>
                <span>⭐ ${eq.rating} (${eq.reviewCount} ${t("ratingsCount")})</span>
              </div>
              <div class="item-price">₹${eq.hourlyRate} / hour</div>
              <button class="btn-secondary btn-sm" onclick="openLoginModal()">${t("loginToViewDetails")}</button>
            </div>
          </div>
        `).join("")}
      </div>
    </div>

    <!-- Group Labour Community Showcase -->
    <div style="background: linear-gradient(135deg, #1E4D35 0%, #153826 100%); color: white; border-radius: var(--radius-lg); padding: 2.5rem; margin-bottom: 3.5rem;">
      <div style="max-width: 800px;">
        <span style="background: rgba(255,255,255,0.15); font-size: 0.8rem; font-weight: 700; padding: 0.25rem 0.75rem; border-radius: var(--radius-full);">
          ${t("communityBadge")}
        </span>
        <h2 style="font-size: 1.7rem; font-weight: 700; margin: 0.75rem 0 0.5rem;">${t("communityTitle")}</h2>
        <p style="color: #D3E0D6; font-size: 0.98rem; margin-bottom: 1.75rem; line-height: 1.6;">${t("communitySub")}</p>

        <!-- Live Sample Card -->
        <div style="background: white; color: var(--text-dark); border-radius: var(--radius-md); padding: 1.5rem;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem; flex-wrap: wrap; gap: 0.5rem;">
            <strong style="font-size: 1.1rem; color: var(--forest-deep);">Sugarcane Harvesting Group — Kopargaon</strong>
            <span style="background: #DCFCE7; color: var(--status-confirmed); font-weight: 700; font-size: 0.8rem; padding: 0.2rem 0.6rem; border-radius: var(--radius-full);">
              5/8 Joined Live
            </span>
          </div>
          <div class="fill-progress-track">
            <div class="fill-progress-bar" style="width: 62.5%;"></div>
          </div>
          <p style="font-size: 0.85rem; color: var(--text-muted); margin-bottom: 1rem;">
            Farmer: Rajesh Patil • Date: Tomorrow 8:00 AM • Offered: ₹650/day
          </p>
          <button class="btn-primary btn-sm" onclick="openRegisterModal()">${t("joinPlatformCommunity")}</button>
        </div>
      </div>
    </div>
  `;
}

// ==========================================
// AUTHENTICATION & ONBOARDING MODALS
// ==========================================
function openLoginModal() {
  state.authMode = "login";
  renderAuthModal();
}

function openRegisterModal() {
  state.authMode = "register";
  renderAuthModal();
}

function renderAuthModal() {
  modalBody.innerHTML = `
    <div class="modal-header">
      <h3 class="modal-title">${state.authMode === 'login' ? t("login") : t("register")} — Krushiजोड</h3>
      <button class="close-btn" onclick="closeModal()">✕</button>
    </div>

    <div class="auth-tabs">
      <button class="auth-tab-btn ${state.authMode === 'login' ? 'active' : ''}" onclick="state.authMode='login'; renderAuthModal();">${t("login")}</button>
      <button class="auth-tab-btn ${state.authMode === 'register' ? 'active' : ''}" onclick="state.authMode='register'; renderAuthModal();">${t("register")}</button>
    </div>

    ${state.authMode === 'register' ? `
      <div style="margin-bottom: 1.25rem;">
        <label style="display: block; font-size: 0.85rem; font-weight: 700; margin-bottom: 0.4rem; color: var(--forest-deep);">
          ${t("selectAccountRole")}
        </label>
        <div class="role-cards-container">
          <div class="role-card-select ${state.signupRole === 'farmer' ? 'active' : ''}" onclick="state.signupRole='farmer'; renderAuthModal();">
            <i data-lucide="sprout" style="width: 24px; color: var(--leaf-green);"></i>
            <div style="font-weight: 700; font-size: 0.9rem;">${t("roleFarmer")}</div>
          </div>
          <div class="role-card-select ${state.signupRole === 'labour' ? 'active' : ''}" onclick="state.signupRole='labour'; renderAuthModal();">
            <i data-lucide="users" style="width: 24px; color: var(--leaf-green);"></i>
            <div style="font-weight: 700; font-size: 0.9rem;">${t("roleLabour")}</div>
          </div>
          <div class="role-card-select ${state.signupRole === 'dealer' ? 'active' : ''}" onclick="state.signupRole='dealer'; renderAuthModal();">
            <i data-lucide="tractor" style="width: 24px; color: var(--leaf-green);"></i>
            <div style="font-weight: 700; font-size: 0.9rem;">${t("roleDealer")}</div>
          </div>
        </div>
      </div>
    ` : ''}

    <!-- Google 1-Tap Auth -->
    <button class="btn-google" onclick="openGoogleAccountPicker()">
      <svg class="google-icon-svg" viewBox="0 0 24 24">
        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
        <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
      </svg>
      <span>${t("continueWithGoogle")}</span>
    </button>

    <div class="divider-with-text">
      <span>${state.authMode === 'login' ? t("signInWithEmail") : t("registerWithEmail")}</span>
    </div>

    <form onsubmit="handleAuthSubmit(event)">
      ${state.authMode === 'register' ? `
        <div style="margin-bottom: 0.85rem;">
          <label style="display: block; font-size: 0.85rem; font-weight: 600; margin-bottom: 0.2rem;">${t("fullName")}</label>
          <input type="text" id="auth-name" required placeholder="${t("exampleName")}" class="filter-input" style="width: 100%;">
        </div>
      ` : ''}

      <div style="margin-bottom: 0.85rem;">
        <label style="display: block; font-size: 0.85rem; font-weight: 600; margin-bottom: 0.2rem;">${t("gmailAddress")}</label>
        <input type="email" id="auth-email" required placeholder="name@gmail.com" class="filter-input" style="width: 100%;">
      </div>

      <div style="margin-bottom: 0.85rem;">
        <label style="display: block; font-size: 0.85rem; font-weight: 600; margin-bottom: 0.2rem;">${t("password")}</label>
        <input type="password" required placeholder="••••••••" class="filter-input" style="width: 100%;">
      </div>

      ${state.authMode === 'register' ? `
        <div style="margin-bottom: 0.85rem;">
          <label style="display: block; font-size: 0.85rem; font-weight: 600; margin-bottom: 0.2rem;">${t("villageLocation")}</label>
          <select id="auth-village" class="filter-select" style="width: 100%;">
            ${APP_DATA.locations.map(loc => `<option value="${loc.name.en}">${loc.name.en} (${loc.district})</option>`).join("")}
          </select>
        </div>
      ` : ''}

      <button type="submit" class="btn-primary" style="width: 100%; justify-content: center; padding: 0.75rem; margin-top: 0.5rem;">
        ${state.authMode === 'login' ? t("login") : t("register")}
      </button>
    </form>
  `;

  modalOverlay.style.display = "flex";
  lucide.createIcons();
}

function openGoogleAccountPicker() {
  modalBody.innerHTML = `
    <div class="modal-header">
      <h3 class="modal-title">${t("signInWithGoogleTitle")}</h3>
      <button class="close-btn" onclick="closeModal()">✕</button>
    </div>

    <p style="font-size: 0.9rem; color: var(--text-muted); margin-bottom: 1.25rem;">
      ${t("selectGoogleAccount")}
    </p>

    <div style="display: flex; flex-direction: column; gap: 0.75rem;">
      ${APP_DATA.demoGoogleAccounts.map(acc => `
        <div style="display: flex; align-items: center; justify-content: space-between; padding: 0.85rem 1rem; border: 1px solid var(--border-subtle); border-radius: var(--radius-md); cursor: pointer;"
             onmouseover="this.style.backgroundColor='#F0F7F2'" onmouseout="this.style.backgroundColor='white'"
             onclick="completeAuth('${getLocalizedValue(acc.name)}', '${acc.email}', '${acc.role}', '${acc.village}')">
          <div style="display: flex; align-items: center; gap: 0.85rem;">
            <div style="width: 38px; height: 38px; border-radius: 50%; background: var(--leaf-green); color: white; font-weight: 700; display: flex; align-items: center; justify-content: center;">
              ${getLocalizedValue(acc.name).charAt(0)}
            </div>
            <div>
              <strong style="font-size: 0.95rem;">${getLocalizedValue(acc.name)}</strong>
              <div style="font-size: 0.8rem; color: var(--text-muted);">${acc.email}</div>
            </div>
          </div>
          <span style="font-size: 0.75rem; background: #DCFCE7; color: var(--status-confirmed); font-weight: 700; padding: 0.2rem 0.5rem; border-radius: 4px;">
            ${acc.role === 'farmer' ? t('roleFarmer') : acc.role === 'labour' ? t('roleLabour') : t('roleDealer')}
          </span>
        </div>
      `).join("")}
    </div>
  `;
  modalOverlay.style.display = "flex";
}

function handleAuthSubmit(e) {
  e.preventDefault();
  const email = document.getElementById("auth-email").value;
  const name = document.getElementById("auth-name") ? document.getElementById("auth-name").value : email.split("@")[0];
  const role = state.authMode === "register" ? state.signupRole : "farmer";
  const village = document.getElementById("auth-village") ? document.getElementById("auth-village").value : "Kopargaon";

  completeAuth(name, email, role, village);
}

function completeAuth(name, email, role, village) {
  state.isAuthenticated = true;
  state.currentUser = {
    name: name,
    email: email,
    role: role,
    village: village,
    phone: "+91 98221 45890",
    verified: true,
    profileCompletion: 85
  };

  persistState();
  closeModal();
  updateUIStrings();
  const roleLabel = role === 'farmer' ? t('roleFarmer') : role === 'labour' ? t('roleLabour') : t('roleDealer');
  alert(t("authSuccess", { name, role: roleLabel }));
  navigateTo(`${role}-dash`);
}

function handleLogout() {
  if (confirm(t("logoutConfirm"))) {
    state.isAuthenticated = false;
    state.currentUser = null;
    persistState();
    updateUIStrings();
    navigateTo("landing");
  }
}

function openOnboardingTourModal() {
  let slide = 1;
  const renderSlide = () => {
    modalBody.innerHTML = `
      <div class="modal-header">
        <h3 class="modal-title">${t("tourTitle")} (${slide}/3)</h3>
        <button class="close-btn" onclick="closeModal()">✕</button>
      </div>

      <div style="text-align: center; padding: 1.5rem 0;">
        ${slide === 1 ? `
          <i data-lucide="map-pin" style="width: 56px; height: 56px; color: var(--leaf-green); margin-bottom: 1rem;"></i>
          <h4 style="font-size: 1.25rem; font-weight: 700; color: var(--forest-deep); margin-bottom: 0.5rem;">${t("tourSlide1Title")}</h4>
          <p style="font-size: 0.95rem; color: var(--text-muted);">${t("tourSlide1Desc")}</p>
        ` : slide === 2 ? `
          <i data-lucide="users" style="width: 56px; height: 56px; color: var(--sun-gold); margin-bottom: 1rem;"></i>
          <h4 style="font-size: 1.25rem; font-weight: 700; color: var(--forest-deep); margin-bottom: 0.5rem;">${t("tourSlide2Title")}</h4>
          <p style="font-size: 0.95rem; color: var(--text-muted);">${t("tourSlide2Desc")}</p>
        ` : `
          <i data-lucide="shield-check" style="width: 56px; height: 56px; color: #2563EB; margin-bottom: 1rem;"></i>
          <h4 style="font-size: 1.25rem; font-weight: 700; color: var(--forest-deep); margin-bottom: 0.5rem;">${t("tourSlide3Title")}</h4>
          <p style="font-size: 0.95rem; color: var(--text-muted);">${t("tourSlide3Desc")}</p>
        `}
      </div>

      <div style="display: flex; justify-content: space-between; margin-top: 1.5rem;">
        <button class="btn-secondary btn-sm" onclick="closeModal()">${t("skipTour")}</button>
        ${slide < 3 ? `
          <button class="btn-primary btn-sm" onclick="(${() => { slide++; renderSlide(); }})()">${t("nextSlide")} →</button>
        ` : `
          <button class="btn-primary btn-sm" onclick="closeModal(); openRegisterModal();">${t("finishTour")}</button>
        `}
      </div>
    `;
    modalOverlay.style.display = "flex";
    lucide.createIcons();
  };
  renderSlide();
}

// ==========================================
// 2. FARMER WORKFLOW DASHBOARD & PAGES
// ==========================================
function renderFarmerDashboard() {
  const locName = state.currentLocation.name[state.currentLang] || state.currentLocation.name.en;
  const activeBooking = state.bookings[0];

  appContainer.innerHTML = `
    <!-- Top Greeting & Profile Bar -->
    <div class="dashboard-top">
      <div>
        <h2 class="greeting-text">${t("greeting")}, ${state.currentUser.name} 🌾</h2>
        <p style="color: var(--text-muted); font-size: 0.88rem; margin-top: 0.2rem;">📍 Village: ${state.currentUser.village || locName} • Role: Farmer</p>
      </div>
      <button class="location-pill" onclick="openLocationModal()">
        <i data-lucide="map-pin" style="width: 16px; color: var(--leaf-green);"></i>
        <span>📍 ${locName}</span>
      </button>
    </div>

    <!-- Profile Progress Bar -->
    <div class="profile-progress-container">
      <i data-lucide="user-check" style="width: 20px; color: var(--leaf-green);"></i>
      <div style="flex: 1;">
        <div style="display: flex; justify-content: space-between; font-size: 0.8rem; font-weight: 700; color: var(--forest-deep); margin-bottom: 0.2rem;">
          <span>${t("profileCompletion")}</span>
          <span>${state.currentUser.profileCompletion || 85}%</span>
        </div>
        <div class="profile-progress-bar-wrap">
          <div class="profile-progress-bar-fill" style="width: ${state.currentUser.profileCompletion || 85}%;"></div>
        </div>
      </div>
      <span class="verified-badge">${t("selfDeclaredBadge")}</span>
    </div>

    <!-- Active Booking Widget -->
    ${activeBooking ? `
      <div class="booking-widget">
        <div class="booking-widget-header">
          <h3 style="font-size: 1.05rem; font-weight: 700; color: var(--forest-deep);">Active Booking</h3>
          <span class="booking-status-tag">Status: ${activeBooking.status}</span>
        </div>
        <div class="booking-detail-row">
          <div><strong>${activeBooking.title}</strong> — ${activeBooking.date}</div>
          <div style="color: var(--text-muted);">Provider: ${activeBooking.providerName}</div>
          <div style="color: var(--leaf-green); font-weight: 700;">Rate: ${activeBooking.rate}</div>
          <span class="payment-badge pending">${t("paymentPending")}</span>
        </div>
        <div class="contact-action-bar">
          <button class="btn-primary btn-sm" onclick="alert(t('callingOwnerPhone', { phone: '${activeBooking.unlockedPhone}' }))">
            <i data-lucide="phone" style="width: 14px;"></i> Call Owner
          </button>
          <button class="btn-secondary btn-sm" onclick="openRatingModal('${activeBooking.id}', '${activeBooking.title}')">
            <i data-lucide="star" style="width: 14px;"></i> Complete &amp; Rate
          </button>
          <button class="btn-secondary btn-sm" style="color: #DC2626;" onclick="alert(t('disputeReported'))">
            ${t("disputeBooking")}
          </button>
        </div>
      </div>
    ` : ''}

    <!-- Quick Action Options Grid -->
    <h3 class="section-title">${t("whatDoYouNeed")}</h3>
    <div class="options-grid">
      <div class="option-card" onclick="navigateTo('farmer-labour')">
        <div class="option-icon"><i data-lucide="users"></i></div>
        <div>
          <h4 class="option-title">${t("findLabourCard")}</h4>
          <p class="option-sub">${t("findLabourSub")}</p>
        </div>
        <div class="option-link">${t("findLabourCard")} <i data-lucide="arrow-right" style="width: 16px;"></i></div>
      </div>

      <div class="option-card" onclick="navigateTo('farmer-community')">
        <div class="option-icon" style="background: #FEF3C7; color: var(--sun-gold);"><i data-lucide="users-round"></i></div>
        <div>
          <h4 class="option-title">${t("communityRequestsTitle")}</h4>
          <p class="option-sub">Post or join group labour requests with atomic seat locking.</p>
        </div>
        <div class="option-link">Group Hiring <i data-lucide="arrow-right" style="width: 16px;"></i></div>
      </div>

      <div class="option-card" onclick="navigateTo('farmer-equip')">
        <div class="option-icon" style="background: #FFF7ED; color: var(--sun-gold);"><i data-lucide="tractor"></i></div>
        <div>
          <h4 class="option-title">${t("findEquipmentCard")}</h4>
          <p class="option-sub">${t("findEquipmentSub")}</p>
        </div>
        <div class="option-link">${t("findEquipmentCard")} <i data-lucide="arrow-right" style="width: 16px;"></i></div>
      </div>
    </div>

    <!-- Recommended for You Section -->
    <div style="margin-bottom: 2.5rem;">
      <div style="display: flex; justify-content: space-between; align-items: flex-end; margin-bottom: 1rem;">
        <div>
          <h3 class="section-title" style="margin-bottom: 0.2rem;">${t("recommendedTitle")}</h3>
          <p style="font-size: 0.85rem; color: var(--text-muted);">${t("recommendedSub")}</p>
        </div>
      </div>

      <div class="cards-grid">
        ${APP_DATA.labourList.slice(0, 2).map(l => `
          <div class="item-card">
            <div class="item-body">
              <div class="labour-card-header">
                <img src="${l.avatar}" class="avatar-img" alt="${getLocalizedValue(l.name)}">
                <div>
                  <h4 class="item-title">${getLocalizedValue(l.name)}</h4>
                  <span style="font-size: 0.85rem; color: var(--leaf-green); font-weight: 600;">${l.skillName[state.currentLang] || l.skillName.en}</span>
                  <div style="font-size: 0.8rem; color: var(--text-muted);">📍 ${l.distanceKm} km • ~${l.etaMins} mins ETA</div>
                </div>
              </div>
              <div class="item-price">₹${l.dailyWage} / day</div>
              <button class="btn-primary btn-sm" onclick="openLabourModal('${l.id}')">${t("hireLabour")}</button>
            </div>
          </div>
        `).join("")}
      </div>
    </div>
  `;
}

function renderLabourSearch() {
  const filteredLabour = APP_DATA.labourList.filter(item => {
    if (state.labourFilters.skill !== "all" && item.skillKey !== state.labourFilters.skill) return false;
    if (item.dailyWage > state.labourFilters.maxWage) return false;
    if (item.distanceKm > state.labourFilters.maxDist) return false;
    return true;
  });

  appContainer.innerHTML = `
    <div style="margin-bottom: 1.5rem;">
      <h2 class="section-title">${t("findLabourCard")} (${state.currentLocation.name[state.currentLang] || 'Kopargaon'})</h2>
      <p style="color: var(--text-muted); font-size: 0.95rem;">Hire verified local farm workers for harvesting, tilling, sowing &amp; spraying.</p>
    </div>

    <!-- Filter Bar -->
    <div class="filter-bar">
      <div>
        <label style="font-size: 0.8rem; font-weight: 600; display: block; margin-bottom: 0.2rem;">Skill</label>
        <select class="filter-select" onchange="state.labourFilters.skill = this.value; renderLabourSearch();">
          <option value="all">All Skills</option>
          <option value="harvesting" ${state.labourFilters.skill === 'harvesting' ? 'selected' : ''}>Harvesting</option>
          <option value="tilling" ${state.labourFilters.skill === 'tilling' ? 'selected' : ''}>Tilling</option>
          <option value="sowing" ${state.labourFilters.skill === 'sowing' ? 'selected' : ''}>Sowing</option>
          <option value="spraying" ${state.labourFilters.skill === 'spraying' ? 'selected' : ''}>Spraying</option>
        </select>
      </div>

      <div>
        <label style="font-size: 0.8rem; font-weight: 600; display: block; margin-bottom: 0.2rem;">Max Wage: ₹${state.labourFilters.maxWage}</label>
        <input type="range" min="400" max="1200" step="50" value="${state.labourFilters.maxWage}" 
               oninput="state.labourFilters.maxWage = parseInt(this.value); renderLabourSearch();" style="accent-color: var(--leaf-green);">
      </div>

      <div>
        <label style="font-size: 0.8rem; font-weight: 600; display: block; margin-bottom: 0.2rem;">Max Distance: ${state.labourFilters.maxDist} km</label>
        <input type="range" min="1" max="25" step="1" value="${state.labourFilters.maxDist}" 
               oninput="state.labourFilters.maxDist = parseInt(this.value); renderLabourSearch();" style="accent-color: var(--leaf-green);">
      </div>
    </div>

    <!-- Labour Grid -->
    <div class="cards-grid">
      ${filteredLabour.map(labour => {
        const isFav = state.savedFavorites.includes(labour.id);
        const skillText = labour.skillName[state.currentLang] || labour.skillName.en;
        return `
          <div class="item-card">
            <div class="item-body">
              <div class="labour-card-header">
                <img src="${labour.avatar}" class="avatar-img" alt="${getLocalizedValue(labour.name)}">
                <div style="flex: 1;">
                  <h4 class="item-title">${getLocalizedValue(labour.name)}</h4>
                  <span style="font-size: 0.85rem; color: var(--leaf-green); font-weight: 600;">${skillText}</span>
                  <div style="font-size: 0.8rem; color: var(--text-muted);">⭐ ${labour.rating} (${labour.reviewCount} reviews)</div>
                </div>
                <button style="background: none; border: none; font-size: 1.2rem; cursor: pointer;" onclick="toggleFavorite('${labour.id}')" title="Save Favorite">
                  ${isFav ? '❤️' : '🤍'}
                </button>
              </div>
              <div class="item-meta">
                <span>📍 ${labour.village} (${labour.distanceKm} km • ~${labour.etaMins} mins ETA)</span>
                <span>Experience: ${labour.experienceYears} Years</span>
                <span>Availability: <strong style="color: var(--status-confirmed);">${labour.availability}</strong></span>
              </div>
              <div class="item-price">₹${labour.dailyWage} / day</div>
              <button class="btn-primary" onclick="openLabourModal('${labour.id}')">${t("viewProfile")} &amp; ${t("hireLabour")}</button>
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

function openLabourModal(labourId) {
  const labour = APP_DATA.labourList.find(l => l.id === labourId);
  if (!labour) return;

  const skillText = labour.skillName[state.currentLang] || labour.skillName.en;

  modalBody.innerHTML = `
    <div class="modal-header">
      <h3 class="modal-title">${getLocalizedValue(labour.name)} — Profile</h3>
      <button class="close-btn" onclick="closeModal()">✕</button>
    </div>
    <div style="display: flex; gap: 1rem; margin-bottom: 1.25rem; align-items: center;">
      <img src="${labour.avatar}" style="width: 75px; height: 75px; border-radius: 50%; object-fit: cover;">
      <div>
        <h4 style="font-size: 1.2rem; font-weight: 700;">${getLocalizedValue(labour.name)}</h4>
        <p style="color: var(--leaf-green); font-weight: 600;">${skillText}</p>
        <p style="font-size: 0.85rem; color: var(--text-muted);">📍 ${labour.village} • ${labour.distanceKm} km (~${labour.etaMins} mins ETA)</p>
      </div>
    </div>
    <p style="font-size: 0.95rem; color: var(--text-dark); margin-bottom: 1rem;">${labour.bio}</p>

    <!-- Wage Estimator Box -->
    <div class="price-breakdown-box">
      <div class="price-row">
        <span>Daily Agricultural Wage</span>
        <span>₹${labour.dailyWage} / day</span>
      </div>
      <div class="price-row">
        <span>ETA / Distance</span>
        <span>${labour.distanceKm} km (~${labour.etaMins} mins)</span>
      </div>
      <div class="price-row total-row">
        <span>Estimated 1-Day Wage</span>
        <span>₹${labour.dailyWage}</span>
      </div>
    </div>

    <div style="margin-top: 1.5rem; text-align: right;">
      <button class="btn-secondary" onclick="closeModal()">Cancel</button>
      <button class="btn-primary" onclick="confirmLabourHire('${labour.id}')">${t("confirm")}</button>
    </div>
  `;
  modalOverlay.style.display = "flex";
  lucide.createIcons();
}

function confirmLabourHire(labourId) {
  const labour = APP_DATA.labourList.find(l => l.id === labourId);
  if (!labour) return;
  const labourName = getLocalizedValue(labour.name);
  const newBooking = {
    id: "book-" + Date.now(),
    resourceType: "labour",
    title: labourName + " (" + (labour.skillName[state.currentLang] || labour.skillName.en) + ")",
    providerName: labourName,
    date: labour.availability,
    village: labour.village,
    rate: "₹" + labour.dailyWage + "/day",
    totalAmount: labour.dailyWage,
    paymentStatus: "Pending (Demo)",
    status: "Confirmed",
    unlockedPhone: labour.phone,
    createdAt: new Date().toISOString()
  };

  state.bookings.unshift(newBooking);
  state.notifications.unshift({
    id: "n-" + Date.now(),
    role: "farmer",
    textKey: "notificationLabourBookingConfirmed",
    params: { name: labour.name, date: labour.availability },
    time: "Just now",
    read: false
  });

  persistState();
  closeModal();
  updateNotificationBadge();
  alert(t("labourBookingConfirmed", { name: labourName }));
  navigateTo("farmer-bookings");
}

// ==========================================
// 3. LABOUR COMMUNITY REQUESTS (ATOMIC FILLING)
// ==========================================
function renderFarmerCommunity() {
  appContainer.innerHTML = `
    <div style="margin-bottom: 1.5rem; display: flex; justify-content: space-between; align-items: flex-end; flex-wrap: wrap; gap: 1rem;">
      <div>
        <span class="verified-badge"><i data-lucide="zap" style="width: 12px;"></i> Atomic Fill Protection</span>
        <h2 class="section-title" style="margin-bottom: 0.2rem;">${t("communityRequestsTitle")}</h2>
        <p style="color: var(--text-muted); font-size: 0.95rem;">Post group work requirements. Labourers tap Interested to fill seats atomically.</p>
      </div>
      <button class="btn-primary" onclick="openPostCommunityModal()">${t("postCommunityBtn")}</button>
    </div>

    <div style="display: flex; flex-direction: column; gap: 1.5rem;">
      ${state.communityRequests.map(req => {
        const fillPercent = Math.round((req.joinedWorkers / req.requiredWorkers) * 100);
        return `
          <div class="community-card">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 1rem; margin-bottom: 0.75rem;">
              <div>
                <h3 style="font-size: 1.2rem; font-weight: 700; color: var(--forest-deep);">${req.cropType}</h3>
                <p style="font-size: 0.88rem; color: var(--text-muted);">Farmer: ${getLocalizedValue(req.farmerName)} • 📍 ${req.village} • Date: ${req.workDate}</p>
              </div>
              <div style="text-align: right;">
                <span class="payment-badge ${req.status === 'open' ? 'pending' : 'paid'}">
                  ${req.status === 'open' ? 'SEATS OPEN' : 'FILLED ✓'}
                </span>
                <div style="font-size: 1.1rem; font-weight: 700; color: var(--leaf-green); margin-top: 0.25rem;">₹${req.dailyWage} / day</div>
              </div>
            </div>

            <p style="font-size: 0.92rem; color: var(--text-dark); margin-bottom: 0.85rem;">${req.description}</p>

            <!-- Atomic Fill Progress Bar -->
            <div style="display: flex; justify-content: space-between; font-size: 0.85rem; font-weight: 700;">
              <span>${t("joinedWorkers")}: ${req.joinedWorkers}/${req.requiredWorkers}</span>
              <span>${fillPercent}% Filled</span>
            </div>
            <div class="fill-progress-track">
              <div class="fill-progress-bar" style="width: ${fillPercent}%;"></div>
            </div>

            <!-- Group Chat Thread Preview -->
            <div style="margin-top: 1rem; border-top: 1px dashed var(--border-subtle); padding-top: 0.85rem;">
              <h4 style="font-size: 0.88rem; font-weight: 700; color: var(--forest-deep); margin-bottom: 0.4rem;">💬 ${t("communityChatTitle")} (${req.chatMessages.length})</h4>
              <div class="chat-box">
                ${req.chatMessages.map(m => `
                  <div class="chat-msg">
                    <strong style="color: var(--leaf-green);">${m.sender}:</strong> ${m.text}
                    <span style="font-size: 0.7rem; color: var(--text-muted); margin-left: 0.5rem;">${m.time}</span>
                  </div>
                `).join("")}
              </div>
            </div>

            <div style="display: flex; gap: 0.75rem; margin-top: 1rem; justify-content: flex-end; flex-wrap: wrap;">
              <button class="btn-secondary btn-sm" onclick="repeatCommunityRequest('${req.id}')">${t("repeatRequest")}</button>
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

function openPostCommunityModal() {
  modalBody.innerHTML = `
    <div class="modal-header">
      <h3 class="modal-title">Post New Community Labour Request</h3>
      <button class="close-btn" onclick="closeModal()">✕</button>
    </div>

    <form onsubmit="handlePostCommunitySubmit(event)">
      <div style="margin-bottom: 0.85rem;">
        <label style="display: block; font-size: 0.85rem; font-weight: 600; margin-bottom: 0.2rem;">Crop Task / Work Type</label>
        <input type="text" id="comm-crop" required placeholder="${t("exampleCrop")}" class="filter-input" style="width: 100%;">
      </div>

      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.85rem; margin-bottom: 0.85rem;">
        <div>
          <label style="display: block; font-size: 0.85rem; font-weight: 600; margin-bottom: 0.2rem;">Workers Needed</label>
          <input type="number" id="comm-workers" min="1" max="50" value="8" required class="filter-input" style="width: 100%;">
        </div>
        <div>
          <label style="display: block; font-size: 0.85rem; font-weight: 600; margin-bottom: 0.2rem;">Daily Wage Offered (₹)</label>
          <input type="number" id="comm-wage" min="300" max="2000" value="650" required class="filter-input" style="width: 100%;">
        </div>
      </div>

      <div style="margin-bottom: 0.85rem;">
        <label style="display: block; font-size: 0.85rem; font-weight: 600; margin-bottom: 0.2rem;">Scheduled Work Date &amp; Shift</label>
        <input type="text" id="comm-date" required placeholder="${t("exampleDate")}" class="filter-input" style="width: 100%;">
      </div>

      <div style="margin-bottom: 1.25rem;">
        <label style="display: block; font-size: 0.85rem; font-weight: 600; margin-bottom: 0.2rem;">Description &amp; Perks</label>
        <textarea id="comm-desc" required placeholder="${t("farmDetailsPlaceholder")}" class="filter-input" style="width: 100%; height: 75px;"></textarea>
      </div>

      <div style="text-align: right;">
        <button type="button" class="btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn-primary">Post Request</button>
      </div>
    </form>
  `;
  modalOverlay.style.display = "flex";
}

function handlePostCommunitySubmit(e) {
  e.preventDefault();
  const crop = document.getElementById("comm-crop").value;
  const workers = document.getElementById("comm-workers").value;
  const wage = document.getElementById("comm-wage").value;
  const date = document.getElementById("comm-date").value;
  const desc = document.getElementById("comm-desc").value;

  krushiBackend.postCommunityRequest({ cropType: crop, requiredWorkers: workers, dailyWage: wage, workDate: date, description: desc });
  closeModal();
  alert(t("communityRequestPosted"));
  renderFarmerCommunity();
}

function repeatCommunityRequest(reqId) {
  const req = state.communityRequests.find(r => r.id === reqId);
  if (!req) return;

  krushiBackend.postCommunityRequest({
    cropType: req.cropType + " (Repeated)",
    requiredWorkers: req.requiredWorkers,
    dailyWage: req.dailyWage,
    workDate: "Next Week, 8:00 AM",
    description: req.description
  });

  alert(t("requestRepeated"));
  renderFarmerCommunity();
}

// ==========================================
// 4. EQUIPMENT MARKETPLACE & FARE ESTIMATOR
// ==========================================
function renderEquipmentSearch() {
  const filteredEquip = APP_DATA.equipmentList.filter(item => {
    if (state.equipFilters.type !== "all" && item.typeKey !== state.equipFilters.type) return false;
    if (item.hourlyRate > state.equipFilters.maxRate) return false;
    if (item.distanceKm > state.equipFilters.maxDist) return false;
    return true;
  });

  appContainer.innerHTML = `
    <div style="margin-bottom: 1.5rem; display: flex; justify-content: space-between; align-items: flex-end; flex-wrap: wrap; gap: 1rem;">
      <div>
        <h2 class="section-title">${t("findEquipmentCard")} (${state.currentLocation.name[state.currentLang] || 'Kopargaon'})</h2>
        <p style="color: var(--text-muted); font-size: 0.95rem;">Rent verified tractors, harvesters &amp; rotavators with 100% price transparency.</p>
      </div>
      <button class="btn-secondary" onclick="navigateTo('farmer-equip-compare')">
        <i data-lucide="columns" style="width: 16px;"></i> ${t("compareEquipmentBtn")} (${state.comparisonQueue.length})
      </button>
    </div>

    <!-- Filter Bar -->
    <div class="filter-bar">
      <div>
        <label style="font-size: 0.8rem; font-weight: 600; display: block; margin-bottom: 0.2rem;">Equipment Type</label>
        <select class="filter-select" onchange="state.equipFilters.type = this.value; renderEquipmentSearch();">
          <option value="all">All Types</option>
          <option value="tractor" ${state.equipFilters.type === 'tractor' ? 'selected' : ''}>Tractor</option>
          <option value="harvester" ${state.equipFilters.type === 'harvester' ? 'selected' : ''}>Harvester</option>
          <option value="rotavator" ${state.equipFilters.type === 'rotavator' ? 'selected' : ''}>Rotavator</option>
          <option value="sprayer" ${state.equipFilters.type === 'sprayer' ? 'selected' : ''}>Power Sprayer</option>
        </select>
      </div>

      <div>
        <label style="font-size: 0.8rem; font-weight: 600; display: block; margin-bottom: 0.2rem;">Hourly Rate: ₹${state.equipFilters.maxRate}</label>
        <input type="range" min="300" max="2000" step="50" value="${state.equipFilters.maxRate}" 
               oninput="state.equipFilters.maxRate = parseInt(this.value); renderEquipmentSearch();" style="accent-color: var(--leaf-green);">
      </div>

      <div>
        <label style="font-size: 0.8rem; font-weight: 600; display: block; margin-bottom: 0.2rem;">Max Distance: ${state.equipFilters.maxDist} km</label>
        <input type="range" min="1" max="25" step="1" value="${state.equipFilters.maxDist}" 
               oninput="state.equipFilters.maxDist = parseInt(this.value); renderEquipmentSearch();" style="accent-color: var(--leaf-green);">
      </div>
    </div>

    <!-- Cards Grid -->
    <div class="cards-grid">
      ${filteredEquip.map(equip => `
        <div class="item-card">
          <img src="${equip.image}" class="item-img" alt="${equip.name}">
          <div class="item-body">
            <span class="verified-badge"><i data-lucide="shield-check" style="width: 12px;"></i> RTO Record (Demo Data)</span>
            <h4 class="item-title">${equip.name}</h4>
            <div class="item-meta">
              <span>📍 ${equip.village} (${equip.distanceKm} km • ~${equip.etaMins} mins ETA)</span>
              <span>⭐ ${equip.rating} (${equip.reviewCount} reviews) • Owner: ${equip.ownerName}</span>
              <span>Specs: ${equip.specifications}</span>
            </div>
            <div class="item-price">₹${equip.hourlyRate} / hour</div>
            <button class="btn-primary" onclick="openEquipmentDetailsModal('${equip.id}')">${t("rentEquipment")}</button>
          </div>
        </div>
      `).join("")}
    </div>
  `;
}

function openEquipmentDetailsModal(equipId) {
  const equip = APP_DATA.equipmentList.find(e => e.id === equipId);
  if (!equip) return;

  const defaultHours = 4;
  const initialTotal = (equip.hourlyRate * defaultHours) + equip.transportFee;

  modalBody.innerHTML = `
    <div class="modal-header">
      <h3 class="modal-title">${equip.name}</h3>
      <button class="close-btn" onclick="closeModal()">✕</button>
    </div>

    <img src="${equip.image}" style="width: 100%; height: 180px; object-fit: cover; border-radius: var(--radius-md); margin-bottom: 1rem;">

    <!-- Visual Equipment Verification WebRTC Placeholder -->
    <div style="background: #FEF3C7; border: 1px solid #F59E0B; border-radius: var(--radius-md); padding: 0.85rem; margin-bottom: 1.25rem; display: flex; justify-content: space-between; align-items: center;">
      <div>
        <strong style="color: #92400E; font-size: 0.9rem;">📹 Visual Equipment Verification (WebRTC Ready)</strong>
        <p style="font-size: 0.8rem; color: #B45309;">Verify engine condition &amp; attachments live before rental dispatch.</p>
      </div>
      <button class="btn-secondary btn-sm" style="border-color: #D97706; color: #92400E;" onclick="openLiveVideoModal('${equip.id}')">
        Request Live Inspection
      </button>
    </div>

    <!-- RTO Vehicle Specs Badge (Demo Data) -->
    <div class="rto-badge-box">
      <div class="rto-title">📋 RTO &amp; Vehicle Verification (${t("demoDataBadge")})</div>
      <div class="rto-grid">
        <div><strong>Reg No:</strong> ${equip.rtoData.regNo}</div>
        <div><strong>Fitness:</strong> <span style="color: var(--status-confirmed);">${equip.rtoData.fitnessStatus}</span></div>
        <div><strong>Model:</strong> ${equip.rtoData.model}</div>
        <div><strong>Insurance:</strong> ${equip.rtoData.insuranceValidUntil}</div>
      </div>
    </div>

    <!-- Fare Estimator -->
    <h4 style="font-size: 1rem; font-weight: 700; margin-bottom: 0.5rem;">${t("fareEstimatorTitle")}</h4>
    <div class="price-breakdown-box">
      <div class="price-row">
        <span>${t("hourlyRate")}</span>
        <span>₹${equip.hourlyRate} / hour</span>
      </div>
      <div class="price-row" style="align-items: center;">
        <span>Estimated Duration (Hours)</span>
        <input type="number" id="calc-hours" value="${defaultHours}" min="1" max="24" 
               onchange="updatePriceCalc(${equip.hourlyRate}, ${equip.transportFee})" 
               style="width: 70px; padding: 0.25rem; border: 1px solid var(--border-subtle); border-radius: 4px; text-align: center;">
      </div>
      <div class="price-row">
        <span>${t("transportFee")} (${equip.distanceKm} km • ~${equip.etaMins} mins ETA)</span>
        <span>₹${equip.transportFee}</span>
      </div>
      <div class="price-row total-row">
        <span>${t("estimatedTotal")}</span>
        <span id="calc-total-text">₹${initialTotal}</span>
      </div>
    </div>

    <div style="text-align: right;">
      <button class="btn-secondary" onclick="closeModal()">Cancel</button>
      <button class="btn-primary" onclick="confirmEquipmentBooking('${equip.id}')">Confirm Booking Request</button>
    </div>
  `;
  modalOverlay.style.display = "flex";
  lucide.createIcons();
}

function updatePriceCalc(hourlyRate, transportFee) {
  const hours = parseInt(document.getElementById("calc-hours").value) || 1;
  const total = (hourlyRate * hours) + transportFee;
  document.getElementById("calc-total-text").textContent = "₹" + total;
}

function confirmEquipmentBooking(equipId) {
  const equip = APP_DATA.equipmentList.find(e => e.id === equipId);
  if (!equip) return;
  const hours = parseInt(document.getElementById("calc-hours").value) || 4;
  const total = (equip.hourlyRate * hours) + equip.transportFee;

  const newBooking = {
    id: "book-" + Date.now(),
    resourceType: "equipment",
    title: equip.name,
    providerName: equip.ownerName,
    date: equip.availability,
    village: equip.village,
    rate: "₹" + equip.hourlyRate + "/hr",
    hours: hours,
    transportFee: equip.transportFee,
    totalAmount: total,
    paymentStatus: "Pending (Demo)",
    status: "Confirmed",
    unlockedPhone: "+91 98220 11223",
    createdAt: new Date().toISOString()
  };

  state.bookings.unshift(newBooking);
  state.notifications.unshift({
    id: "n-" + Date.now(),
    role: "farmer",
    textKey: "notificationEquipmentConfirmed",
    params: { name: equip.name, date: equip.availability },
    time: "Just now",
    read: false
  });

  persistState();
  closeModal();
  updateNotificationBadge();
  alert(t("equipmentRentalConfirmed", { owner: equip.ownerName }));
  navigateTo("farmer-bookings");
}

function openLiveVideoModal(equipId) {
  const equip = APP_DATA.equipmentList.find(e => e.id === equipId);
  if (!equip) return;

  modalBody.innerHTML = `
    <div class="modal-header">
      <h3 class="modal-title">Live Machinery Visual Inspection</h3>
      <button class="close-btn" onclick="closeModal()">✕</button>
    </div>

    <div class="video-sim-container">
      <div class="live-indicator">● LIVE INSPECTION FEED</div>
      <div style="text-align: center; padding: 1rem;">
        <i data-lucide="video" style="width: 48px; height: 48px; margin-bottom: 0.5rem; color: #4ADE80;"></i>
        <h4 style="font-size: 1.1rem; color: white;">Connecting WebRTC video stream to ${equip.ownerName}'s farm...</h4>
        <p style="font-size: 0.85rem; color: #94A3B8;">Chassis Verification: ${equip.rtoData.chassisNo}</p>
      </div>
    </div>

    <p style="font-size: 0.8rem; color: var(--text-muted); margin-bottom: 1.25rem;">
      ℹ️ Note: Visual verification prior to rental dispatch — not a mechanical guarantee.
    </p>

    <div style="text-align: right;">
      <button class="btn-primary" onclick="openEquipmentDetailsModal('${equip.id}')">Return to Booking</button>
    </div>
  `;
  modalOverlay.style.display = "flex";
  lucide.createIcons();
}

// ==========================================
// 5. FARMER: DEALERS, BOOKINGS & FAVORITES
// ==========================================
function renderDealersSection() {
  appContainer.innerHTML = `
    <div style="margin-bottom: 1.5rem;">
      <h2 class="section-title">${t("dealersTitle")}</h2>
      <p style="color: var(--text-muted); font-size: 0.95rem;">Connect with authorized machinery dealers in Kopargaon for new tractor purchases &amp; farm tools.</p>
    </div>

    <div style="display: flex; flex-direction: column; gap: 2rem;">
      ${APP_DATA.dealers.map(dealer => `
        <div style="background: white; border: 1px solid var(--border-subtle); border-radius: var(--radius-lg); padding: 1.75rem; box-shadow: var(--shadow-sm);">
          <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 1.25rem; flex-wrap: wrap; gap: 1rem;">
            <div>
            <h3 style="font-size: 1.25rem; font-weight: 700; color: var(--forest-deep);">${getLocalizedValue(dealer.name)}</h3>
            <p style="color: var(--text-muted); font-size: 0.9rem;">📍 ${dealer.location} • Contact: ${getLocalizedValue(dealer.contactPerson)}</p>
            </div>
          <button class="btn-primary btn-sm" onclick="alert(t('callingDealerName', { name: '${getLocalizedValue(dealer.name)}', phone: '${dealer.phone}' }))">
              <i data-lucide="phone" style="width: 14px;"></i> ${dealer.phone}
            </button>
          </div>

          <h4 style="font-size: 0.95rem; font-weight: 700; color: var(--text-dark); margin-bottom: 0.85rem;">Available Models</h4>
          
          <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 1rem;">
            ${dealer.models.map(model => `
              <div style="border: 1px solid var(--border-subtle); border-radius: var(--radius-md); padding: 1rem; display: flex; flex-direction: column;">
                <img src="${model.image}" style="width: 100%; height: 130px; object-fit: cover; border-radius: 4px; margin-bottom: 0.5rem;">
                <strong style="font-size: 1rem; color: var(--forest-deep);">${model.name}</strong>
                <span style="font-size: 0.85rem; color: var(--text-muted); margin-bottom: 0.5rem;">Engine: ${model.power}</span>
                <span style="font-size: 1.15rem; font-weight: 700; color: var(--leaf-green); margin-top: auto; margin-bottom: 0.75rem;">${model.price}</span>
                <button class="btn-secondary btn-sm" onclick="alert('${t("callbackSubmitted")}')">${t("requestCallback")}</button>
              </div>
            `).join("")}
          </div>
        </div>
      `).join("")}
    </div>
  `;
}

function renderFarmerBookings() {
  appContainer.innerHTML = `
    <div style="margin-bottom: 1.5rem;">
      <h2 class="section-title">${t("myBookingsHistory")}</h2>
      <p style="color: var(--text-muted); font-size: 0.95rem;">${t("permanentHistory")}</p>
    </div>

    ${state.bookings.length === 0 ? `
      <div style="background: white; border: 1px solid var(--border-subtle); border-radius: var(--radius-lg); padding: 3rem; text-align: center;">
        <p style="color: var(--text-muted);">${t("noBookingsFound")}</p>
      </div>
    ` : `
      <div style="display: flex; flex-direction: column; gap: 1rem;">
        ${state.bookings.map(b => `
          <div class="booking-widget" style="margin-bottom: 0;">
            <div class="booking-widget-header">
              <div>
                <h4 style="font-size: 1.05rem; font-weight: 700; color: var(--forest-deep);">${b.title}</h4>
                <p style="font-size: 0.85rem; color: var(--text-muted);">${b.date} • ${b.village}</p>
              </div>
              <span class="payment-badge pending">${t("paymentPending")}</span>
            </div>
            <div class="booking-detail-row">
              <div>Provider: <strong>${b.providerName}</strong></div>
              <div style="color: var(--leaf-green); font-weight: 700;">Rate: ${b.rate}</div>
              <div>Total: ₹${b.totalAmount || 3500}</div>
            </div>
            <div class="contact-action-bar">
              <button class="btn-primary btn-sm" onclick="alert(t('callingProvider', { name: '${b.providerName}' }))">${t("callPhone")}</button>
              <button class="btn-secondary btn-sm" onclick="openRatingModal('${b.id}', '${b.title}')">${t("rateAndReview")}</button>
              <button class="btn-secondary btn-sm" style="color: #DC2626;" onclick="alert(t('disputeReported'))">${t("reportIssue")}</button>
            </div>
          </div>
        `).join("")}
      </div>
    `}
  `;
}

function renderFarmerFavorites() {
  const favItems = APP_DATA.labourList.filter(l => state.savedFavorites.includes(l.id));

  appContainer.innerHTML = `
    <div style="margin-bottom: 1.5rem;">
      <h2 class="section-title">${t("savedFavoritesTitle")}</h2>
      <p style="color: var(--text-muted); font-size: 0.95rem;">Your bookmarked labour contacts &amp; trusted dealers.</p>
    </div>

    ${favItems.length === 0 ? `
      <div style="background: white; border: 1px solid var(--border-subtle); border-radius: var(--radius-lg); padding: 3rem; text-align: center;">
        <p style="color: var(--text-muted);">${t("noSavedContacts")}</p>
      </div>
    ` : `
      <div class="cards-grid">
        ${favItems.map(l => `
          <div class="item-card">
            <div class="item-body">
              <h4 class="item-title">${l.name}</h4>
              <p style="font-size: 0.85rem; color: var(--leaf-green);">${l.skillName[state.currentLang] || l.skillName.en}</p>
              <div class="item-price">₹${l.dailyWage} / day</div>
              <button class="btn-primary btn-sm" onclick="openLabourModal('${l.id}')">${t("hireLabour")}</button>
            </div>
          </div>
        `).join("")}
      </div>
    `}
  `;
}

function toggleFavorite(id) {
  if (state.savedFavorites.includes(id)) {
    state.savedFavorites = state.savedFavorites.filter(item => item !== id);
  } else {
    state.savedFavorites.push(id);
  }
  persistState();
  renderCurrentView();
}

// ==========================================
// 6. LABOUR WORKFLOW DASHBOARD & COMMUNITY
// ==========================================
function renderLabourDashboard() {
  appContainer.innerHTML = `
    <div class="dashboard-top">
      <div>
        <h2 class="greeting-text">${t("greeting")}, ${state.currentUser.name} 🌾</h2>
        <p style="color: var(--text-muted); font-size: 0.88rem; margin-top: 0.2rem;">📍 ${t("villageLabel")}: ${state.currentUser.village || 'Kopargaon'} • ${t("roleLabour")}</p>
      </div>
      <div style="display: flex; align-items: center; gap: 0.5rem; background: white; padding: 0.5rem 1rem; border-radius: var(--radius-full); border: 1px solid var(--border-subtle);">
        <span style="width: 10px; height: 10px; background: #22C55E; border-radius: 50%;"></span>
        <span style="font-size: 0.85rem; font-weight: 700; color: var(--status-confirmed);">${t("availableForWork")}</span>
      </div>
    </div>

    <div class="stats-grid">
      <div class="stat-card">
        <div class="stat-card-label">Upcoming Jobs</div>
        <div class="stat-card-value" style="color: var(--forest-deep);">3 Jobs</div>
      </div>
      <div class="stat-card">
        <div class="stat-card-label">Community Groups</div>
        <div class="stat-card-value" style="color: var(--sun-gold);">2 Joined</div>
      </div>
      <div class="stat-card">
        <div class="stat-card-label">Total Earnings</div>
        <div class="stat-card-value" style="color: var(--leaf-green);">₹4,200</div>
      </div>
    </div>

    <div style="background: var(--leaf-light); border: 1px solid rgba(42, 123, 76, 0.2); border-radius: var(--radius-md); padding: 0.85rem 1.25rem; margin-bottom: 2rem;">
      <p style="font-size: 0.85rem; color: var(--forest-deep); font-weight: 600;">
        ${t("smsWhatsAppNotice")}
      </p>
    </div>

    <h3 class="section-title">${t("quickActions")}</h3>
    <div class="options-grid">
      <div class="option-card" onclick="navigateTo('labour-community')">
        <div class="option-icon" style="background: #FEF3C7; color: var(--sun-gold);"><i data-lucide="users-round"></i></div>
        <div>
          <h4 class="option-title">${t("browseCommunityRequests")}</h4>
          <p class="option-sub">Join group labour hiring requests in your village and earn daily wage.</p>
        </div>
        <div class="option-link">${t("browseRequests")} <i data-lucide="arrow-right" style="width: 16px;"></i></div>
      </div>

      <div class="option-card" onclick="navigateTo('labour-jobs')">
        <div class="option-icon"><i data-lucide="briefcase"></i></div>
        <div>
          <h4 class="option-title">${t("incomingIndividualJobs")}</h4>
          <p class="option-sub">Review direct farmer requests sent to your profile.</p>
        </div>
        <div class="option-link">${t("viewJobs")} <i data-lucide="arrow-right" style="width: 16px;"></i></div>
      </div>
    </div>
  `;
}

function renderLabourCommunity() {
  appContainer.innerHTML = `
    <div style="margin-bottom: 1.5rem;">
      <h2 class="section-title">${t("communityGroupsInVillage")} ${state.currentUser.village || 'Kopargaon'}</h2>
      <p style="color: var(--text-muted); font-size: 0.95rem;">${t("tapMarkInterested")}</p>
    </div>

    <div style="display: flex; flex-direction: column; gap: 1.5rem;">
      ${state.communityRequests.map(req => {
        const isJoined = req.joinedUserEmails.includes(state.currentUser.email);
        const fillPercent = Math.round((req.joinedWorkers / req.requiredWorkers) * 100);

        return `
          <div class="community-card">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 1rem; margin-bottom: 0.75rem;">
              <div>
                <h3 style="font-size: 1.2rem; font-weight: 700; color: var(--forest-deep);">${req.cropType}</h3>
                <p style="font-size: 0.88rem; color: var(--text-muted);">Farmer: ${getLocalizedValue(req.farmerName)} • 📍 ${req.village} • Date: ${req.workDate}</p>
              </div>
              <div style="text-align: right;">
                <span class="payment-badge ${req.status === 'open' ? 'pending' : 'paid'}">
                  ${req.status === 'open' ? t('openStatus') : t('filledStatus')}
                </span>
                <div style="font-size: 1.1rem; font-weight: 700; color: var(--leaf-green); margin-top: 0.25rem;">₹${req.dailyWage} / day</div>
              </div>
            </div>

            <p style="font-size: 0.92rem; color: var(--text-dark); margin-bottom: 0.85rem;">${req.description}</p>

            <div style="display: flex; justify-content: space-between; font-size: 0.85rem; font-weight: 700;">
              <span>${t("joinedWorkers")}: ${req.joinedWorkers}/${req.requiredWorkers}</span>
              <span>${fillPercent}% Filled</span>
            </div>
            <div class="fill-progress-track">
              <div class="fill-progress-bar" style="width: ${fillPercent}%;"></div>
            </div>

            ${isJoined ? `
              <div style="margin-top: 1rem; border-top: 1px dashed var(--border-subtle); padding-top: 0.85rem;">
                <h4 style="font-size: 0.88rem; font-weight: 700; color: var(--forest-deep); margin-bottom: 0.4rem;">💬 ${t("communityChatTitle")}</h4>
                <div class="chat-box">
                  ${req.chatMessages.map(m => `
                    <div class="chat-msg">
                      <strong style="color: var(--leaf-green);">${m.sender}:</strong> ${m.text}
                      <span style="font-size: 0.7rem; color: var(--text-muted); margin-left: 0.5rem;">${m.time}</span>
                    </div>
                  `).join("")}
                </div>

                <div style="display: flex; gap: 0.5rem; margin-top: 0.75rem;">
                  <input type="text" id="chat-input-${req.id}" placeholder="${t('typeMessagePlaceholder')}" class="filter-input" style="flex: 1;">
                  <button class="btn-primary btn-sm" onclick="sendCommunityChatMessage('${req.id}')">${t("send")}</button>
                </div>
              </div>
            ` : ''}

            <div style="display: flex; gap: 0.75rem; margin-top: 1rem; justify-content: flex-end; flex-wrap: wrap;">
              ${isJoined ? `
                <button class="btn-secondary btn-sm" disabled style="color: var(--status-confirmed); font-weight: 700;">
                  ${t("alreadyInterested")}
                </button>
              ` : req.status === 'filled' ? `
                <button class="btn-secondary btn-sm" disabled style="color: var(--text-muted);">
                  ${t("requestFilled")}
                </button>
              ` : `
                <button class="btn-primary btn-sm" onclick="handleAtomicCommunityJoin('${req.id}')">
                  ${t("markInterested")}
                </button>
              `}
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

async function handleAtomicCommunityJoin(reqId) {
  const result = await krushiBackend.joinCommunityRequestAtomic(reqId, state.currentUser.email, state.currentUser.name);
  if (result.success) {
    alert(`✅ ${result.message}`);
    renderLabourCommunity();
  } else {
    alert(`⚠️ ${result.message}`);
    renderLabourCommunity();
  }
}

function sendCommunityChatMessage(reqId) {
  const input = document.getElementById(`chat-input-${reqId}`);
  if (!input || !input.value.trim()) return;

  const req = state.communityRequests.find(r => r.id === reqId);
  if (req) {
    req.chatMessages.push({
      sender: state.currentUser.name,
      text: input.value.trim(),
      time: "Just now"
    });
    persistState();
    renderLabourCommunity();
  }
}

function renderLabourJobs() {
  appContainer.innerHTML = `
    <div style="margin-bottom: 1.5rem;">
      <h2 class="section-title">${t("incomingIndividualJobs")}</h2>
      <p style="color: var(--text-muted); font-size: 0.95rem;">Farmers requesting individual hiring.</p>
    </div>
    <div style="background: white; border: 1px solid var(--border-subtle); border-radius: var(--radius-md); padding: 1.5rem;">
      <p style="color: var(--text-muted);">${t("noPendingJobs")}</p>
    </div>
  `;
}

function renderLabourProfilePage() {
  appContainer.innerHTML = `
    <div style="margin-bottom: 1.5rem;">
      <h2 class="section-title">${t("myWorkerProfile")}</h2>
    </div>
    <div style="background: white; border: 1px solid var(--border-subtle); border-radius: var(--radius-lg); padding: 2rem; max-width: 600px;">
      <h3 style="color: var(--forest-deep);">${state.currentUser.name}</h3>
      <p style="color: var(--text-muted);">${t("skillLabel")}: ${state.currentUser.skill || 'Harvesting Specialist'}</p>
      <p style="color: var(--text-muted);">${t("villageLabel")}: ${state.currentUser.village || 'Kopargaon'}</p>
    </div>
  `;
}

function renderLabourEarnings() {
  appContainer.innerHTML = `
    <div style="margin-bottom: 1.5rem;">
      <h2 class="section-title">${t("myEarningsReport")}</h2>
    </div>
    <div class="stats-grid">
      <div class="stat-card">
        <div class="stat-card-label">${t("thisMonth")}</div>
        <div class="stat-card-value" style="color: var(--leaf-green);">₹10,800</div>
      </div>
      <div class="stat-card">
        <div class="stat-card-label">${t("lifetimeTotal")}</div>
        <div class="stat-card-value" style="color: var(--sun-gold);">₹25,800</div>
      </div>
    </div>
  `;
}

// ==========================================
// 7. EQUIPMENT DEALER WORKFLOW DASHBOARD
// ==========================================
function renderDealerDashboard() {
  appContainer.innerHTML = `
    <div class="dashboard-top">
      <div>
        <h2 class="greeting-text">${t("greeting")}, ${state.currentUser.name} 🚜</h2>
        <p style="color: var(--text-muted); font-size: 0.88rem; margin-top: 0.2rem;">📍 ${state.currentUser.businessName || 'Equipment Owner & Dealer'}</p>
      </div>
    </div>

    <div class="stats-grid">
      <div class="stat-card" style="border-top: 3px solid var(--forest-deep);">
        <div class="stat-card-label">${t("activeMachineryListings")}</div>
        <div class="stat-card-value" style="color: var(--forest-deep);">4 Units</div>
      </div>
      <div class="stat-card" style="border-top: 3px solid var(--sun-gold);">
        <div class="stat-card-label">${t("bookingsThisMonth")}</div>
        <div class="stat-card-value" style="color: var(--sun-gold);">18 Bookings</div>
      </div>
      <div class="stat-card" style="border-top: 3px solid var(--leaf-green);">
        <div class="stat-card-label">${t("monthlyRevenue")}</div>
        <div class="stat-card-value" style="color: var(--leaf-green);">₹1,44,000</div>
      </div>
    </div>

    <h3 class="section-title">${t("quickActions")}</h3>
    <div class="options-grid">
      <div class="option-card" onclick="navigateTo('dealer-fleet')">
        <div class="option-icon"><i data-lucide="tractor"></i></div>
        <div>
          <h4 class="option-title">${t("myEquipmentFleet")}</h4>
          <p class="option-sub">Manage tractors, harvesters, hourly rates &amp; availability.</p>
        </div>
        <div class="option-link">Manage Fleet <i data-lucide="arrow-right" style="width: 16px;"></i></div>
      </div>
      <div class="option-card" onclick="navigateTo('dealer-analytics')">
        <div class="option-icon" style="background: #DCFCE7; color: var(--status-confirmed);"><i data-lucide="bar-chart-2"></i></div>
        <div>
          <h4 class="option-title">${t("analyticsRevenue")}</h4>
          <p class="option-sub">Track monthly bookings and most-requested equipment performance.</p>
        </div>
        <div class="option-link">View Analytics <i data-lucide="arrow-right" style="width: 16px;"></i></div>
      </div>
    </div>
  `;
}

function renderDealerFleet() {
  appContainer.innerHTML = `
    <div style="margin-bottom: 1.5rem; display: flex; justify-content: space-between; align-items: center;">
      <h2 class="section-title">${t("myEquipmentFleet")}</h2>
      <button class="btn-primary" onclick="alert('${t("addEquipmentSimulator")}')">${t("addMachine")}</button>
    </div>
    <div class="cards-grid">
      ${APP_DATA.equipmentList.slice(0, 2).map(eq => `
        <div class="item-card">
          <img src="${eq.image}" class="item-img">
          <div class="item-body">
            <h4 class="item-title">${eq.name}</h4>
            <div class="item-price">₹${eq.hourlyRate} / hour</div>
            <button class="btn-secondary btn-sm" onclick="alert('${t("ratesUpdated")}')">${t("editRate")}</button>
          </div>
        </div>
      `).join("")}
    </div>
  `;
}

function renderDealerRequests() {
  appContainer.innerHTML = `
    <div style="margin-bottom: 1.5rem;">
      <h2 class="section-title">${t("incomingRentalRequests")}</h2>
    </div>
    <div style="background: white; border: 1px solid var(--border-subtle); border-radius: var(--radius-md); padding: 1.5rem;">
      <p style="color: var(--text-muted);">${t("noPendingRequests")}</p>
    </div>
  `;
}

function renderDealerAnalytics() {
  appContainer.innerHTML = `
    <div style="margin-bottom: 1.5rem;">
      <h2 class="section-title">${t("dealerAnalyticsTitle")}</h2>
    </div>
    <div class="stats-grid">
      <div class="stat-card">
        <div class="stat-card-label">Monthly Bookings</div>
        <div class="stat-card-value">18</div>
      </div>
      <div class="stat-card">
        <div class="stat-card-label">Top Requested Machine</div>
        <div class="stat-card-value" style="font-size: 1.1rem; color: var(--forest-deep);">Mahindra 575 DI</div>
      </div>
    </div>
  `;
}

// ==========================================
// RATING & REVIEW MODALS
// ==========================================
function openRatingModal(bookingId, title) {
  modalBody.innerHTML = `
    <div class="modal-header">
      <h3 class="modal-title">${t("rateExperience")}</h3>
      <button class="close-btn" onclick="closeModal()">✕</button>
    </div>

    <p style="font-size: 0.95rem; color: var(--text-dark); margin-bottom: 1rem;">
      Service: <strong>${title}</strong>
    </p>

    <div style="display: flex; justify-content: center; gap: 0.5rem; margin-bottom: 1.5rem;">
      ${[1, 2, 3, 4, 5].map(s => `
        <button style="background: none; border: none; font-size: 2rem; cursor: pointer; color: #F59E0B;" onclick="this.style.transform='scale(1.2)'">★</button>
      `).join("")}
    </div>

    <textarea placeholder="${t("writeReviewPlaceholder") || 'Write review comments...'}" class="filter-input" style="width: 100%; height: 75px; margin-bottom: 1.25rem;"></textarea>

    <div style="text-align: right;">
      <button class="btn-secondary" onclick="closeModal()">${t("cancel")}</button>
      <button class="btn-primary" onclick="submitRating('${bookingId}')">${t("submitReview")}</button>
    </div>
  `;
  modalOverlay.style.display = "flex";
}

function submitRating(bookingId) {
  closeModal();
  alert(t("ratingSubmitted"));
  renderCurrentView();
}

function openLocationModal() {
  modalBody.innerHTML = `
    <div class="modal-header">
      <h3 class="modal-title">${t("changeLocation")}</h3>
      <button class="close-btn" onclick="closeModal()">✕</button>
    </div>
    <div style="display: flex; flex-direction: column; gap: 0.75rem;">
      ${APP_DATA.locations.map(loc => `
        <button style="display: flex; justify-content: space-between; padding: 0.85rem; border-radius: var(--radius-md); border: 1px solid var(--border-subtle); cursor: pointer;"
                onclick="selectLocation('${loc.id}')">
          <span>📍 ${loc.name[state.currentLang] || loc.name.en} (${loc.district})</span>
        </button>
      `).join("")}
    </div>
  `;
  modalOverlay.style.display = "flex";
}

function selectLocation(locId) {
  const loc = APP_DATA.locations.find(l => l.id === locId);
  if (loc) state.currentLocation = loc;
  closeModal();
  renderCurrentView();
}

function openHowItWorksModal() {
  modalBody.innerHTML = `
    <div class="modal-header">
      <h3 class="modal-title">How Krushiजोड Works</h3>
      <button class="close-btn" onclick="closeModal()">✕</button>
    </div>
    <div style="font-size: 0.95rem; line-height: 1.6; color: var(--text-dark);">
      <p style="margin-bottom: 1rem;"><strong>1. Discover:</strong> Browse nearby farm labour &amp; equipment filtered by village &amp; ETA.</p>
      <p style="margin-bottom: 1rem;"><strong>2. Group Labour Community:</strong> Post or join team hiring requests with atomic seat protection.</p>
      <p style="margin-bottom: 1rem;"><strong>3. Transparent Pricing:</strong> Estimate exact hourly rates, transport fees, and payment status.</p>
      <p style="margin-bottom: 1rem;"><strong>4. Permanent Reviews:</strong> Rate workers and machinery owners after completion.</p>
    </div>
    <div style="text-align: right; margin-top: 1.5rem;">
      <button class="btn-primary" onclick="closeModal()">Got it!</button>
    </div>
  `;
  modalOverlay.style.display = "flex";
}

function closeModal() {
  modalOverlay.style.display = "none";
}
