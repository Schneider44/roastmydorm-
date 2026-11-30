/**
 * RoastMyDorm Admin Dashboard JavaScript
 * Handles all admin dashboard functionality including:
 * - Authentication & session management
 * - Data fetching & display
 * - Charts & analytics
 * - CRUD operations
 * - Modals & notifications
 */

// ============================================
// Configuration
// ============================================

const hostname = window.location.hostname;
const API_BASE_URL = ['localhost', '127.0.0.1'].includes(hostname)
  ? 'http://localhost:5000/api'
  : 'https://www.roastmydorm.com/api';

// Warn if opened as a local file (file:// protocol — CORS will block API calls)
if (hostname === '') {
  document.addEventListener('DOMContentLoaded', () => {
    const overlay = document.getElementById('login-overlay');
    if (overlay) {
      const warning = document.createElement('div');
      warning.style.cssText = 'background:#ff4444;color:#fff;padding:12px 20px;text-align:center;font-size:14px;font-weight:500;';
      warning.innerHTML = '⚠️ Open this page via <a href="https://www.roastmydorm.com/admin-dashboard.html" style="color:#fff;font-weight:700;">www.roastmydorm.com/admin-dashboard.html</a> — file:// protocol blocks API connections.';
      document.body.prepend(warning);
    }
  });
}

const REFRESH_INTERVAL = 5 * 60 * 1000; // 5 minutes

// ============================================
// State Management
// ============================================

const prState = { status: 'pending', page: 1, total: 0, limit: 10 };
let prPendingDecision = null;

const state = {
  user: null,
  accessToken: null,
  refreshToken: null,
  currentPage: 'dashboard',
  charts: {},
  pagination: {
    users: { page: 1, limit: 20, total: 0 },
    dorms: { page: 1, limit: 20, total: 0 },
    reviews: { page: 1, limit: 20, total: 0 },
    roommates: { page: 1, limit: 20, total: 0 },
    reports: { page: 1, limit: 20, total: 0 },
    housingRequests: { page: 1, limit: 25, total: 0 }
  },
  filters: {
    users: {},
    dorms: {},
    reviews: {},
    roommates: {},
    reports: { status: 'pending' },
    housingRequests: { status: 'all', city: '', search: '' }
  },
  selectedItems: {
    users: [],
    dorms: [],
    reviews: []
  }
};

// ============================================
// Initialization
// ============================================

document.addEventListener('DOMContentLoaded', () => {
  initializeApp();
});

async function initializeApp() {
  // Check for stored auth
  const storedToken = localStorage.getItem('adminAccessToken');
  const storedUser = localStorage.getItem('adminUser');
  
  if (storedToken && storedUser) {
    state.accessToken = storedToken;
    state.refreshToken = localStorage.getItem('adminRefreshToken');
    state.user = JSON.parse(storedUser);
    
    // Verify token is still valid
    const isValid = await verifyToken();
    if (isValid) {
      showAdminApp();
      return;
    }
  }
  
  showLoginScreen();
}

// ============================================
// Authentication
// ============================================

async function verifyToken() {
  try {
    const response = await apiRequest('/admin/dashboard', 'GET');
    return response.success;
  } catch (error) {
    return false;
  }
}

function showLoginScreen() {
  document.getElementById('login-overlay').classList.remove('hidden');
  document.getElementById('admin-app').classList.add('hidden');
  
  // Setup login form
  document.getElementById('admin-login-form').addEventListener('submit', handleLogin);
}

async function handleLogin(e) {
  e.preventDefault();
  
  const email = document.getElementById('email').value;
  const password = document.getElementById('password').value;
  const errorEl = document.getElementById('login-error');
  const btn = document.getElementById('login-btn');
  
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Signing in...';
  errorEl.textContent = '';
  
  try {
    const response = await fetch(`${API_BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    
    // Check if response has content
    const text = await response.text();
    if (!text) {
      throw new Error('Server returned empty response. Is the backend running?');
    }
    
    let data;
    try {
      data = JSON.parse(text);
    } catch (parseError) {
      throw new Error('Invalid response from server. Check if backend is running on port 5000.');
    }
    
    if (!response.ok || !data.success) {
      throw new Error(data.message || 'Login failed');
    }
    
    // Check if user is admin
    if (data.data.user.role !== 'admin') {
      throw new Error('Access denied. Admin privileges required.');
    }
    
    // Store auth data
    state.accessToken = data.data.accessToken;
    state.refreshToken = data.data.refreshToken;
    state.user = data.data.user;
    
    localStorage.setItem('adminAccessToken', state.accessToken);
    localStorage.setItem('adminRefreshToken', state.refreshToken);
    localStorage.setItem('adminUser', JSON.stringify(state.user));
    
    showAdminApp();
    
  } catch (error) {
    // Better error messages for common issues
    let errorMessage = error.message;
    if (error.name === 'TypeError' && error.message.includes('fetch')) {
      errorMessage = 'Cannot connect to server. Make sure the backend is running.';
    }
    errorEl.textContent = errorMessage;
    btn.disabled = false;
    btn.innerHTML = '<span>Sign In</span><i class="fas fa-arrow-right"></i>';
  }
}

function logout() {
  state.accessToken = null;
  state.refreshToken = null;
  state.user = null;
  
  localStorage.removeItem('adminAccessToken');
  localStorage.removeItem('adminRefreshToken');
  localStorage.removeItem('adminUser');
  
  showLoginScreen();
}

// ============================================
// App Initialization
// ============================================

function showAdminApp() {
  document.getElementById('login-overlay').classList.add('hidden');
  document.getElementById('admin-app').classList.remove('hidden');
  
  // Update admin profile
  updateAdminProfile();
  
  // Setup event listeners
  setupEventListeners();
  
  // Load dashboard data
  loadDashboard();

  // Load property request badge
  setTimeout(fetchPrBadge, 500);

  // Setup auto-refresh
  setInterval(refreshCurrentPage, REFRESH_INTERVAL);
}

function updateAdminProfile() {
  const nameEl = document.getElementById('admin-name');
  const avatarEl = document.getElementById('admin-avatar');
  
  const name = `${state.user.firstName || ''} ${state.user.lastName || ''}`.trim() || 'Admin';
  nameEl.textContent = name;
  
  if (state.user.profilePicture) {
    avatarEl.innerHTML = `<img src="${state.user.profilePicture}" alt="${name}">`;
  } else {
    avatarEl.textContent = name.charAt(0).toUpperCase();
  }
}

// ============================================
// Event Listeners
// ============================================

function setupEventListeners() {
  // Sidebar navigation
  document.querySelectorAll('.nav-item').forEach(item => {
    item.addEventListener('click', (e) => {
      e.preventDefault();
      const page = item.dataset.page;
      navigateToPage(page);
    });
  });
  
  // Sidebar toggle
  document.getElementById('sidebar-toggle').addEventListener('click', () => {
    document.getElementById('sidebar').classList.toggle('collapsed');
  });
  
  // Mobile menu
  document.getElementById('mobile-menu-btn').addEventListener('click', () => {
    document.getElementById('sidebar').classList.toggle('mobile-open');
  });
  
  // Logout
  document.getElementById('logout-btn').addEventListener('click', logout);
  
  // Refresh button
  document.getElementById('refresh-btn').addEventListener('click', refreshCurrentPage);
  
  // Analytics tabs
  document.querySelectorAll('.analytics-tabs .tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchAnalyticsTab(btn.dataset.tab));
  });
  
  // Settings tabs
  document.querySelectorAll('.settings-tabs .tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchSettingsTab(btn.dataset.settingsTab));
  });
  
  // Modal close buttons
  document.querySelectorAll('[data-close-modal]').forEach(btn => {
    btn.addEventListener('click', () => closeAllModals());
  });
  
  // Close modal on backdrop click
  document.querySelectorAll('.modal').forEach(modal => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeAllModals();
    });
  });
  
  // Chart period selects
  document.getElementById('growth-period')?.addEventListener('change', (e) => {
    loadUserGrowthChart(parseInt(e.target.value));
  });
  
  document.getElementById('reviews-period')?.addEventListener('change', (e) => {
    loadReviewsChart(parseInt(e.target.value));
  });
  
  // Users page filters
  setupUsersPageListeners();
  setupDormsPageListeners();
  setupReviewsPageListeners();
  setupRoommatesPageListeners();
  setupReportsPageListeners();
  setupSettingsPageListeners();
  setupHousingRequestsPageListeners();
}

// ============================================
// Navigation
// ============================================

function navigateToPage(page) {
  state.currentPage = page;
  
  // Update nav items
  document.querySelectorAll('.nav-item').forEach(item => {
    item.classList.toggle('active', item.dataset.page === page);
  });
  
  // Update page visibility
  document.querySelectorAll('.page').forEach(pageEl => {
    pageEl.classList.toggle('active', pageEl.id === `${page}-page`);
  });
  
  // Update page title
  const titles = {
    dashboard: 'Dashboard',
    users: 'User Management',
    dorms: 'Dorm Management',
    reviews: 'Review Moderation',
    roommates: 'Roommate Profiles',
    analytics: 'Analytics',
    reports: 'Reports & Moderation',
    'property-requests': 'Property Requests',
    'housing-requests': 'Demandes de logement',
    settings: 'Settings'
  };
  document.getElementById('page-title').textContent = titles[page] || 'Dashboard';
  
  // Close mobile menu
  document.getElementById('sidebar').classList.remove('mobile-open');
  
  // Load page data
  loadPageData(page);
}

function loadPageData(page) {
  switch (page) {
    case 'dashboard':
      loadDashboard();
      break;
    case 'users':
      loadUsers();
      break;
    case 'dorms':
      loadDorms();
      break;
    case 'reviews':
      loadReviews();
      break;
    case 'roommates':
      loadRoommates();
      break;
    case 'analytics':
      loadAnalytics();
      break;
    case 'reports':
      loadReports();
      break;
    case 'property-requests':
      loadPropertyRequests();
      break;
    case 'housing-requests':
      loadHousingRequests();
      loadHousingRequestsStats();
      break;
    case 'settings':
      loadSettings();
      break;
    case 'beyond':
      if (window.AdminBeyond) window.AdminBeyond.load();
      break;
  }
}

function refreshCurrentPage() {
  loadPageData(state.currentPage);
}

// ============================================
// API Helper
// ============================================

async function apiRequest(endpoint, method = 'GET', body = null) {
  const headers = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${state.accessToken}`
  };
  
  const options = { method, headers };
  
  if (body && method !== 'GET') {
    options.body = JSON.stringify(body);
  }
  
  const response = await fetch(`${API_BASE_URL}${endpoint}`, options);
  const data = await response.json();
  
  if (response.status === 401) {
    // Token expired, try refresh
    const refreshed = await refreshAuthToken();
    if (refreshed) {
      return apiRequest(endpoint, method, body);
    } else {
      logout();
      throw new Error('Session expired');
    }
  }
  
  if (!response.ok) {
    throw new Error(data.message || 'API request failed');
  }
  
  return data;
}

async function refreshAuthToken() {
  try {
    const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: state.refreshToken })
    });
    
    const data = await response.json();
    
    if (response.ok && data.success) {
      state.accessToken = data.data.accessToken;
      localStorage.setItem('adminAccessToken', state.accessToken);
      return true;
    }
    
    return false;
  } catch (error) {
    return false;
  }
}

// ============================================
// Dashboard
// ============================================

async function loadDashboard() {
  try {
    const data = await apiRequest('/admin/dashboard');
    
    if (data.success) {
      updateDashboardStats(data.data);
      updateRecentActivity(data.data);
      loadUserGrowthChart(30);
      loadReviewsChart(30);
      updateReportsBadge();
    }
  } catch (error) {
    showToast('Failed to load dashboard', 'error');
  }
}

function updateDashboardStats(data) {
  const { overview } = data;
  
  document.getElementById('stat-total-users').textContent = formatNumber(overview.totalUsers);
  document.getElementById('stat-total-dorms').textContent = formatNumber(overview.totalDorms);
  document.getElementById('stat-total-reviews').textContent = formatNumber(overview.totalReviews);
  document.getElementById('stat-pending-reports').textContent = formatNumber(overview.pendingReports);
  
  // Update changes
  const usersChange = document.getElementById('stat-users-change');
  usersChange.innerHTML = `<i class="fas fa-arrow-${overview.userGrowthRate >= 0 ? 'up' : 'down'}"></i><span>${overview.userGrowthRate}%</span>`;
  usersChange.className = `stat-change ${overview.userGrowthRate >= 0 ? 'positive' : 'negative'}`;
  
  document.getElementById('stat-reviews-change').innerHTML = `<i class="fas fa-arrow-up"></i><span>+${overview.reviewsThisWeek} this week</span>`;
  document.getElementById('stat-pending-dorms').innerHTML = `<span>${overview.pendingDorms} pending</span>`;
  
  // Update urgent badge visibility
  const urgentBadge = document.getElementById('stat-reports-urgent');
  urgentBadge.style.display = overview.pendingReports > 0 ? 'block' : 'none';
}

function updateRecentActivity(data) {
  // Recent signups
  const signupsEl = document.getElementById('recent-signups');
  if (data.recentActivity.signups.length > 0) {
    signupsEl.innerHTML = data.recentActivity.signups.map(user => `
      <div class="activity-item">
        <div class="avatar">
          ${user.profilePicture 
            ? `<img src="${user.profilePicture}" alt="${user.firstName}">` 
            : (user.firstName?.charAt(0) || 'U')}
        </div>
        <div class="activity-item-info">
          <div class="activity-item-name">${user.firstName} ${user.lastName || ''}</div>
          <div class="activity-item-meta">${user.university?.name || 'No university'}</div>
        </div>
        <span class="activity-item-badge ${user.isVerified ? 'status-badge verified' : ''}">${user.isVerified ? 'Verified' : ''}</span>
      </div>
    `).join('');
  } else {
    signupsEl.innerHTML = '<div class="loading-placeholder">No recent signups</div>';
  }
  
  // Recent reviews
  const reviewsEl = document.getElementById('recent-reviews');
  if (data.recentActivity.reviews.length > 0) {
    reviewsEl.innerHTML = data.recentActivity.reviews.map(review => `
      <div class="activity-item">
        <div class="avatar">
          ${review.user?.profilePicture 
            ? `<img src="${review.user.profilePicture}" alt="${review.user.firstName}">` 
            : (review.user?.firstName?.charAt(0) || 'U')}
        </div>
        <div class="activity-item-info">
          <div class="activity-item-name">${review.dorm?.name || 'Unknown Dorm'}</div>
          <div class="activity-item-meta">by ${review.user?.firstName || 'Anonymous'}</div>
        </div>
        <span class="activity-item-badge">${'★'.repeat(Math.round(review.overallRating))}</span>
      </div>
    `).join('');
  } else {
    reviewsEl.innerHTML = '<div class="loading-placeholder">No recent reviews</div>';
  }
  
  // Top dorms
  const dormsEl = document.getElementById('top-dorms');
  if (data.topDorms.length > 0) {
    dormsEl.innerHTML = data.topDorms.map((dorm, index) => `
      <div class="activity-item">
        <div class="avatar" style="background: var(--success)">${index + 1}</div>
        <div class="activity-item-info">
          <div class="activity-item-name">${dorm.name}</div>
          <div class="activity-item-meta">${dorm.location?.address?.city || 'Unknown'}</div>
        </div>
        <span class="activity-item-badge">${dorm.reviewCount} reviews</span>
      </div>
    `).join('');
  } else {
    dormsEl.innerHTML = '<div class="loading-placeholder">No dorm data</div>';
  }
}

async function loadUserGrowthChart(days) {
  try {
    const data = await apiRequest(`/admin/analytics/growth?period=${days}d&metric=users`);
    
    if (data.success) {
      renderLineChart('user-growth-chart', data.data.values, 'New Users', '#6366f1');
    }
  } catch (error) {
    console.error('Failed to load user growth chart:', error);
  }
}

async function loadReviewsChart(days) {
  try {
    const data = await apiRequest(`/admin/analytics/growth?period=${days}d&metric=reviews`);
    
    if (data.success) {
      renderLineChart('reviews-chart', data.data.values, 'Reviews', '#f59e0b');
    }
  } catch (error) {
    console.error('Failed to load reviews chart:', error);
  }
}

// ============================================
// Chart Rendering
// ============================================

function renderLineChart(canvasId, data, label, color) {
  const ctx = document.getElementById(canvasId);
  if (!ctx) return;
  
  // Destroy existing chart
  if (state.charts[canvasId]) {
    state.charts[canvasId].destroy();
  }
  
  state.charts[canvasId] = new Chart(ctx, {
    type: 'line',
    data: {
      labels: data.map(d => formatShortDate(d.date)),
      datasets: [{
        label: label,
        data: data.map(d => d.count),
        borderColor: color,
        backgroundColor: color + '20',
        fill: true,
        tension: 0.4,
        pointRadius: 0,
        pointHoverRadius: 5
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false }
      },
      scales: {
        x: {
          grid: { display: false }
        },
        y: {
          beginAtZero: true,
          grid: { color: '#e2e8f0' }
        }
      }
    }
  });
}

function renderDoughnutChart(canvasId, labels, data, colors) {
  const ctx = document.getElementById(canvasId);
  if (!ctx) return;
  
  if (state.charts[canvasId]) {
    state.charts[canvasId].destroy();
  }
  
  state.charts[canvasId] = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: labels,
      datasets: [{
        data: data,
        backgroundColor: colors,
        borderWidth: 0
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'bottom',
          labels: { padding: 20 }
        }
      }
    }
  });
}

function renderBarChart(canvasId, labels, data, color) {
  const ctx = document.getElementById(canvasId);
  if (!ctx) return;
  
  if (state.charts[canvasId]) {
    state.charts[canvasId].destroy();
  }
  
  state.charts[canvasId] = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: labels,
      datasets: [{
        data: data,
        backgroundColor: color,
        borderRadius: 4
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false }
      },
      scales: {
        x: { grid: { display: false } },
        y: { beginAtZero: true }
      }
    }
  });
}

// ============================================
// Users Page
// ============================================

function setupUsersPageListeners() {
  // Search
  document.getElementById('users-search')?.addEventListener('input', debounce((e) => {
    state.filters.users.search = e.target.value;
    state.pagination.users.page = 1;
    loadUsers();
  }, 300));
  
  // Type filter
  document.getElementById('users-type-filter')?.addEventListener('change', (e) => {
    state.filters.users.userType = e.target.value;
    state.pagination.users.page = 1;
    loadUsers();
  });
  
  // Status filter
  document.getElementById('users-status-filter')?.addEventListener('change', (e) => {
    state.filters.users.status = e.target.value;
    state.pagination.users.page = 1;
    loadUsers();
  });
  
  // Pagination
  document.getElementById('users-prev')?.addEventListener('click', () => {
    if (state.pagination.users.page > 1) {
      state.pagination.users.page--;
      loadUsers();
    }
  });
  
  document.getElementById('users-next')?.addEventListener('click', () => {
    const totalPages = Math.ceil(state.pagination.users.total / state.pagination.users.limit);
    if (state.pagination.users.page < totalPages) {
      state.pagination.users.page++;
      loadUsers();
    }
  });
  
  // Select all
  document.getElementById('select-all-users')?.addEventListener('change', (e) => {
    const checkboxes = document.querySelectorAll('#users-table-body input[type="checkbox"]');
    checkboxes.forEach(cb => cb.checked = e.target.checked);
    updateSelectedUsers();
  });
}

async function loadUsers() {
  const tbody = document.getElementById('users-table-body');
  tbody.innerHTML = `<tr class="loading-row"><td colspan="8"><div class="loading-placeholder"><i class="fas fa-spinner fa-spin"></i><span>Loading users...</span></div></td></tr>`;
  
  try {
    const params = new URLSearchParams({
      page: state.pagination.users.page,
      limit: state.pagination.users.limit,
      ...state.filters.users
    });
    
    const data = await apiRequest(`/admin/users?${params}`);
    
    if (data.success) {
      state.pagination.users.total = data.data.pagination.total;
      renderUsersTable(data.data.users);
      updateUsersPagination(data.data.pagination);
    }
  } catch (error) {
    tbody.innerHTML = `<tr><td colspan="8"><div class="loading-placeholder">Failed to load users</div></td></tr>`;
    showToast('Failed to load users', 'error');
  }
}

function renderUsersTable(users) {
  const tbody = document.getElementById('users-table-body');
  
  if (users.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8"><div class="loading-placeholder">No users found</div></td></tr>`;
    return;
  }
  
  tbody.innerHTML = users.map(user => `
    <tr data-id="${user._id}">
      <td><input type="checkbox" value="${user._id}" onchange="updateSelectedUsers()"></td>
      <td>
        <div class="user-cell">
          <div class="avatar">
            ${user.profilePicture 
              ? `<img src="${user.profilePicture}" alt="${user.firstName}">` 
              : (user.firstName?.charAt(0) || 'U')}
          </div>
          <span>${user.firstName || ''} ${user.lastName || ''}</span>
        </div>
      </td>
      <td>${user.email}</td>
      <td><span class="status-badge">${user.userType}</span></td>
      <td>${user.university?.name || '-'}</td>
      <td>${formatDate(user.createdAt)}</td>
      <td>
        <span class="status-badge ${getUserStatusClass(user)}">
          ${getUserStatus(user)}
        </span>
      </td>
      <td class="actions-cell">
        <button class="btn-icon" onclick="viewUser('${user._id}')" title="View">
          <i class="fas fa-eye"></i>
        </button>
        <button class="btn-icon success" onclick="verifyUser('${user._id}')" title="Verify">
          <i class="fas fa-check"></i>
        </button>
        <button class="btn-icon danger" onclick="confirmAction('ban', 'user', '${user._id}')" title="Ban">
          <i class="fas fa-ban"></i>
        </button>
      </td>
    </tr>
  `).join('');
}

function getUserStatus(user) {
  if (user.isBanned) return 'Banned';
  if (!user.isActive) return 'Inactive';
  if (user.isVerified) return 'Verified';
  return 'Active';
}

function getUserStatusClass(user) {
  if (user.isBanned) return 'banned';
  if (!user.isActive) return 'inactive';
  if (user.isVerified) return 'verified';
  return 'active';
}

function updateUsersPagination(pagination) {
  document.getElementById('users-current-page').textContent = pagination.current;
  document.getElementById('users-total-pages').textContent = pagination.pages;
  document.getElementById('users-prev').disabled = pagination.current <= 1;
  document.getElementById('users-next').disabled = pagination.current >= pagination.pages;
}

async function viewUser(id) {
  try {
    const data = await apiRequest(`/admin/users/${id}`);
    
    if (data.success) {
      const user = data.data;
      const modalBody = document.getElementById('user-modal-body');
      
      modalBody.innerHTML = `
        <div class="modal-user-header">
          <div class="avatar" style="width: 64px; height: 64px; font-size: 24px;">
            ${user.profilePicture 
              ? `<img src="${user.profilePicture}" alt="${user.firstName}" style="width: 100%; height: 100%; border-radius: 50%;">` 
              : (user.firstName?.charAt(0) || 'U')}
          </div>
          <div>
            <h3>${user.firstName || ''} ${user.lastName || ''}</h3>
            <p>${user.email}</p>
          </div>
        </div>
        <div style="margin-top: 20px;">
          <p><strong>Type:</strong> ${user.userType}</p>
          <p><strong>University:</strong> ${user.university?.name || '-'}</p>
          <p><strong>Joined:</strong> ${formatDate(user.createdAt)}</p>
          <p><strong>Last Login:</strong> ${user.lastLogin ? formatDate(user.lastLogin) : 'Never'}</p>
          <p><strong>Reviews:</strong> ${user.reviewCount || 0}</p>
          <p><strong>Status:</strong> <span class="status-badge ${getUserStatusClass(user)}">${getUserStatus(user)}</span></p>
        </div>
      `;
      
      // Update modal buttons
      document.getElementById('user-ban-btn').onclick = () => confirmAction('ban', 'user', id);
      
      openModal('user-modal');
    }
  } catch (error) {
    showToast('Failed to load user details', 'error');
  }
}

async function verifyUser(id) {
  try {
    await apiRequest(`/admin/users/${id}/verify`, 'POST');
    showToast('User verified successfully', 'success');
    loadUsers();
  } catch (error) {
    showToast('Failed to verify user', 'error');
  }
}

async function banUser(id, reason) {
  try {
    await apiRequest(`/admin/users/${id}/ban`, 'POST', { reason });
    showToast('User banned successfully', 'success');
    loadUsers();
    closeAllModals();
  } catch (error) {
    showToast('Failed to ban user', 'error');
  }
}

// ============================================
// Dorms Page (Similar pattern)
// ============================================

function setupDormsPageListeners() {
  document.getElementById('dorms-search')?.addEventListener('input', debounce((e) => {
    state.filters.dorms.search = e.target.value;
    state.pagination.dorms.page = 1;
    loadDorms();
  }, 300));
  
  document.getElementById('dorms-city-filter')?.addEventListener('change', (e) => {
    state.filters.dorms.city = e.target.value;
    state.pagination.dorms.page = 1;
    loadDorms();
  });
  
  document.getElementById('dorms-status-filter')?.addEventListener('change', (e) => {
    state.filters.dorms.status = e.target.value;
    state.pagination.dorms.page = 1;
    loadDorms();
  });
  
  document.getElementById('dorms-prev')?.addEventListener('click', () => {
    if (state.pagination.dorms.page > 1) {
      state.pagination.dorms.page--;
      loadDorms();
    }
  });
  
  document.getElementById('dorms-next')?.addEventListener('click', () => {
    const totalPages = Math.ceil(state.pagination.dorms.total / state.pagination.dorms.limit);
    if (state.pagination.dorms.page < totalPages) {
      state.pagination.dorms.page++;
      loadDorms();
    }
  });
}

async function loadDorms() {
  const tbody = document.getElementById('dorms-table-body');
  tbody.innerHTML = `<tr class="loading-row"><td colspan="8"><div class="loading-placeholder"><i class="fas fa-spinner fa-spin"></i><span>Loading dorms...</span></div></td></tr>`;
  
  try {
    const params = new URLSearchParams({
      page: state.pagination.dorms.page,
      limit: state.pagination.dorms.limit,
      ...state.filters.dorms
    });
    
    const data = await apiRequest(`/admin/dorms?${params}`);
    
    if (data.success) {
      state.pagination.dorms.total = data.data.pagination.total;
      renderDormsTable(data.data.dorms);
      updateDormsPagination(data.data.pagination);
      
      // Check for pending dorms
      const pendingCount = data.data.dorms.filter(d => d.status === 'pending').length;
      const alertEl = document.getElementById('pending-dorms-alert');
      if (pendingCount > 0) {
        document.getElementById('pending-count').textContent = pendingCount;
        alertEl.style.display = 'flex';
      } else {
        alertEl.style.display = 'none';
      }
    }
  } catch (error) {
    tbody.innerHTML = `<tr><td colspan="8"><div class="loading-placeholder">Failed to load dorms</div></td></tr>`;
    showToast('Failed to load dorms', 'error');
  }
}

function renderDormsTable(dorms) {
  const tbody = document.getElementById('dorms-table-body');
  
  if (dorms.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8"><div class="loading-placeholder">No dorms found</div></td></tr>`;
    return;
  }
  
  tbody.innerHTML = dorms.map(dorm => `
    <tr data-id="${dorm._id}">
      <td><input type="checkbox" value="${dorm._id}"></td>
      <td>${dorm.name}</td>
      <td>${dorm.location?.address?.city || '-'}</td>
      <td>${dorm.pricing?.baseRent ? formatCurrency(dorm.pricing.baseRent) : '-'}</td>
      <td>${dorm.averageRating ? `${dorm.averageRating.toFixed(1)} ★` : '-'}</td>
      <td>${dorm.reviewCount || 0}</td>
      <td><span class="status-badge ${dorm.status}">${dorm.status}</span></td>
      <td class="actions-cell">
        <button class="btn-icon" onclick="viewDorm('${dorm._id}')" title="View">
          <i class="fas fa-eye"></i>
        </button>
        ${dorm.status === 'pending' ? `
          <button class="btn-icon success" onclick="approveDorm('${dorm._id}')" title="Approve">
            <i class="fas fa-check"></i>
          </button>
          <button class="btn-icon danger" onclick="confirmAction('reject', 'dorm', '${dorm._id}')" title="Reject">
            <i class="fas fa-times"></i>
          </button>
        ` : `
          <button class="btn-icon danger" onclick="confirmAction('delete', 'dorm', '${dorm._id}')" title="Delete">
            <i class="fas fa-trash"></i>
          </button>
        `}
      </td>
    </tr>
  `).join('');
}

function updateDormsPagination(pagination) {
  document.getElementById('dorms-current-page').textContent = pagination.current;
  document.getElementById('dorms-total-pages').textContent = pagination.pages;
  document.getElementById('dorms-prev').disabled = pagination.current <= 1;
  document.getElementById('dorms-next').disabled = pagination.current >= pagination.pages;
}

async function viewDorm(id) {
  try {
    const data = await apiRequest(`/admin/dorms/${id}`);

    if (data.success) {
      const { dorm, reviews, adminHistory } = data.data;
      const modalBody = document.getElementById('dorm-modal-body');
      const address = dorm.location?.address || {};
      const landlord = dorm.landlord;

      modalBody.innerHTML = `
        <div>
          <h3>${escapeHtml(dorm.name || 'Unnamed dorm')}</h3>
          <p>${escapeHtml([address.street, address.city, address.postalCode].filter(Boolean).join(', ') || '-')}</p>
          <p><strong>Status:</strong> <span class="status-badge ${escapeHtml(dorm.status || '')}">${escapeHtml(dorm.status || '-')}</span></p>
          <p><strong>Rent:</strong> ${dorm.pricing?.baseRent ? formatCurrency(dorm.pricing.baseRent) : '-'}</p>
          <p><strong>Landlord:</strong> ${escapeHtml(landlord ? `${landlord.firstName || ''} ${landlord.lastName || ''}`.trim() : '-')}</p>
          <p><strong>Landlord email:</strong> ${escapeHtml(landlord?.email || '-')}</p>
          <p><strong>Reviews:</strong> ${reviews?.length || 0}</p>
          <p><strong>Created:</strong> ${formatDate(dorm.createdAt)}</p>
          <hr style="margin: 16px 0;">
          <p><strong>Recent admin actions:</strong> ${adminHistory?.length || 0}</p>
        </div>
      `;

      openModal('dorm-modal');
    }
  } catch (error) {
    showToast('Failed to load dorm details', 'error');
  }
}

async function approveDorm(id) {
  try {
    await apiRequest(`/admin/dorms/${id}/approve`, 'POST');
    showToast('Dorm approved successfully', 'success');
    loadDorms();
  } catch (error) {
    showToast('Failed to approve dorm', 'error');
  }
}

// ============================================
// Reviews Page
// ============================================

function setupReviewsPageListeners() {
  document.getElementById('reviews-search')?.addEventListener('input', debounce((e) => {
    state.filters.reviews.search = e.target.value;
    state.pagination.reviews.page = 1;
    loadReviews();
  }, 300));
  
  document.getElementById('reviews-status-filter')?.addEventListener('change', (e) => {
    state.filters.reviews.status = e.target.value;
    state.pagination.reviews.page = 1;
    loadReviews();
  });
  
  document.getElementById('reviews-rating-filter')?.addEventListener('change', (e) => {
    state.filters.reviews.minRating = e.target.value;
    state.filters.reviews.maxRating = e.target.value;
    state.pagination.reviews.page = 1;
    loadReviews();
  });
  
  document.getElementById('reviews-prev')?.addEventListener('click', () => {
    if (state.pagination.reviews.page > 1) {
      state.pagination.reviews.page--;
      loadReviews();
    }
  });
  
  document.getElementById('reviews-next')?.addEventListener('click', () => {
    const totalPages = Math.ceil(state.pagination.reviews.total / state.pagination.reviews.limit);
    if (state.pagination.reviews.page < totalPages) {
      state.pagination.reviews.page++;
      loadReviews();
    }
  });
}

async function loadReviews() {
  const tbody = document.getElementById('reviews-table-body');
  tbody.innerHTML = `<tr class="loading-row"><td colspan="8"><div class="loading-placeholder"><i class="fas fa-spinner fa-spin"></i><span>Loading reviews...</span></div></td></tr>`;
  
  try {
    const params = new URLSearchParams({
      page: state.pagination.reviews.page,
      limit: state.pagination.reviews.limit,
      ...state.filters.reviews
    });
    
    const data = await apiRequest(`/admin/reviews?${params}`);
    
    if (data.success) {
      state.pagination.reviews.total = data.data.pagination.total;
      renderReviewsTable(data.data.reviews);
      updateReviewsPagination(data.data.pagination);
    }
  } catch (error) {
    tbody.innerHTML = `<tr><td colspan="8"><div class="loading-placeholder">Failed to load reviews</div></td></tr>`;
    showToast('Failed to load reviews', 'error');
  }
}

function renderReviewsTable(reviews) {
  const tbody = document.getElementById('reviews-table-body');
  
  if (reviews.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8"><div class="loading-placeholder">No reviews found</div></td></tr>`;
    return;
  }
  
  tbody.innerHTML = reviews.map(review => `
    <tr data-id="${review._id}">
      <td><input type="checkbox" value="${review._id}"></td>
      <td>
        <div style="max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
          ${review.title || review.pros?.substring(0, 50) || 'No title'}
        </div>
      </td>
      <td>${review.dorm?.name || 'Unknown'}</td>
      <td>${'★'.repeat(Math.round(review.overallRating))}</td>
      <td>${review.user?.firstName || 'Anonymous'}</td>
      <td>${formatDate(review.createdAt)}</td>
      <td>
        <span class="status-badge ${review.isFlagged ? 'flagged' : review.isVerified ? 'verified' : 'active'}">
          ${review.isFlagged ? 'Flagged' : review.isVerified ? 'Verified' : 'Active'}
        </span>
      </td>
      <td class="actions-cell">
        <button class="btn-icon" onclick="viewReview('${review._id}')" title="View">
          <i class="fas fa-eye"></i>
        </button>
        <button class="btn-icon success" onclick="approveReview('${review._id}')" title="Approve">
          <i class="fas fa-check"></i>
        </button>
        <button class="btn-icon danger" onclick="confirmAction('delete', 'review', '${review._id}')" title="Delete">
          <i class="fas fa-trash"></i>
        </button>
      </td>
    </tr>
  `).join('');
}

function updateReviewsPagination(pagination) {
  document.getElementById('reviews-current-page').textContent = pagination.current;
  document.getElementById('reviews-total-pages').textContent = pagination.pages;
  document.getElementById('reviews-prev').disabled = pagination.current <= 1;
  document.getElementById('reviews-next').disabled = pagination.current >= pagination.pages;
}

async function viewReview(id) {
  try {
    const data = await apiRequest(`/admin/reviews/${id}`);

    if (data.success) {
      const review = data.data.review || data.data;
      const modalBody = document.getElementById('review-modal-body');

      modalBody.innerHTML = `
        <div>
          <h3>${escapeHtml(review.title || 'Review')}</h3>
          <p><strong>Dorm:</strong> ${escapeHtml(review.dorm?.name || '-')}</p>
          <p><strong>Student:</strong> ${escapeHtml(`${review.user?.firstName || ''} ${review.user?.lastName || ''}`.trim() || 'Anonymous')}</p>
          <p><strong>Rating:</strong> ${escapeHtml(String(review.overallRating ?? '-'))}</p>
          <p><strong>Status:</strong> ${review.isFlagged ? 'Flagged' : review.isVerified ? 'Verified' : 'Active'}</p>
          <p><strong>Pros:</strong> ${escapeHtml(review.pros || '-')}</p>
          <p><strong>Cons:</strong> ${escapeHtml(review.cons || '-')}</p>
          <p><strong>Created:</strong> ${formatDate(review.createdAt)}</p>
        </div>
      `;

      document.getElementById('review-approve-btn').onclick = () => approveReview(id);
      document.getElementById('review-delete-btn').onclick = () => confirmAction('delete', 'review', id);
      openModal('review-modal');
    }
  } catch (error) {
    showToast('Failed to load review details', 'error');
  }
}

async function approveReview(id) {
  try {
    await apiRequest(`/admin/reviews/${id}/approve`, 'POST');
    showToast('Review approved successfully', 'success');
    loadReviews();
  } catch (error) {
    showToast('Failed to approve review', 'error');
  }
}

// ============================================
// Roommates Page
// ============================================

function setupRoommatesPageListeners() {
  document.getElementById('roommates-search')?.addEventListener('input', debounce((e) => {
    state.filters.roommates.search = e.target.value;
    state.pagination.roommates.page = 1;
    loadRoommates();
  }, 300));
  
  document.getElementById('roommates-city-filter')?.addEventListener('change', (e) => {
    state.filters.roommates.city = e.target.value;
    state.pagination.roommates.page = 1;
    loadRoommates();
  });
}

async function loadRoommates() {
  const tbody = document.getElementById('roommates-table-body');
  tbody.innerHTML = `<tr class="loading-row"><td colspan="7"><div class="loading-placeholder"><i class="fas fa-spinner fa-spin"></i><span>Loading profiles...</span></div></td></tr>`;
  
  try {
    const params = new URLSearchParams({
      page: state.pagination.roommates.page,
      limit: state.pagination.roommates.limit,
      ...state.filters.roommates
    });
    
    const data = await apiRequest(`/admin/roommates?${params}`);
    
    if (data.success) {
      state.pagination.roommates.total = data.data.pagination.total;
      renderRoommatesTable(data.data.profiles);
      updateRoommatesPagination(data.data.pagination);
      
      // Update stats
      const stats = await apiRequest('/admin/roommates/stats');
      if (stats.success) {
        document.getElementById('roommates-total').textContent = stats.data.total;
        document.getElementById('roommates-active').textContent = stats.data.active;
        document.getElementById('roommates-matches').textContent = stats.data.totalMatches;
      }
    }
  } catch (error) {
    tbody.innerHTML = `<tr><td colspan="7"><div class="loading-placeholder">Failed to load profiles</div></td></tr>`;
    showToast('Failed to load roommate profiles', 'error');
  }
}

function renderRoommatesTable(profiles) {
  const tbody = document.getElementById('roommates-table-body');
  
  if (profiles.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7"><div class="loading-placeholder">No profiles found</div></td></tr>`;
    return;
  }
  
  tbody.innerHTML = profiles.map(profile => `
    <tr data-id="${profile._id}">
      <td>
        <div class="user-cell">
          <div class="avatar">
            ${profile.user?.firstName?.charAt(0) || 'U'}
          </div>
          <span>${profile.user?.firstName || ''} ${profile.user?.lastName || ''}</span>
        </div>
      </td>
      <td>${profile.preferredCities?.join(', ') || '-'}</td>
      <td>${profile.user?.university?.name || '-'}</td>
      <td>${profile.budget?.max ? formatCurrency(profile.budget.max) : '-'}</td>
      <td>${profile.matchCount || 0}</td>
      <td>
        <span class="status-badge ${profile.isActive ? 'active' : 'inactive'}">
          ${profile.isActive ? 'Active' : 'Inactive'}
        </span>
      </td>
      <td class="actions-cell">
        <button class="btn-icon" onclick="viewRoommateProfile('${profile._id}')" title="View">
          <i class="fas fa-eye"></i>
        </button>
        <button class="btn-icon danger" onclick="confirmAction('delete', 'roommate', '${profile._id}')" title="Delete">
          <i class="fas fa-trash"></i>
        </button>
      </td>
    </tr>
  `).join('');
}

function updateRoommatesPagination(pagination) {
  document.getElementById('roommates-current-page').textContent = pagination.current;
  document.getElementById('roommates-total-pages').textContent = pagination.pages;
  document.getElementById('roommates-prev').disabled = pagination.current <= 1;
  document.getElementById('roommates-next').disabled = pagination.current >= pagination.pages;
}

// ============================================
// Analytics Page
// ============================================

async function loadAnalytics() {
  await loadAnalyticsOverview();
}

async function loadAnalyticsOverview() {
  try {
    const [overviewData, retentionData] = await Promise.all([
      apiRequest('/admin/analytics/overview?period=30d'),
      apiRequest('/admin/analytics/retention')
    ]);
    
    if (overviewData.success) {
      const metrics = overviewData.data.metrics;
      document.getElementById('analytics-pageviews').textContent = formatNumber(metrics.pageViews.value);
      document.getElementById('analytics-visitors').textContent = formatNumber(metrics.uniqueVisitors.value);
      document.getElementById('analytics-new-users').textContent = formatNumber(metrics.newUsers.value);
      
      if (metrics.pageViews.change) {
        document.getElementById('analytics-pageviews-change').textContent = `${metrics.pageViews.change > 0 ? '+' : ''}${metrics.pageViews.change}%`;
      }
      if (metrics.newUsers.change) {
        document.getElementById('analytics-users-change').textContent = `${metrics.newUsers.change > 0 ? '+' : ''}${metrics.newUsers.change}%`;
      }
    }
    
    if (retentionData.success) {
      document.getElementById('analytics-retention').textContent = `${retentionData.data.retentionRate}%`;
    }
    
    // Load traffic chart
    const trafficData = await apiRequest('/admin/analytics/growth?period=30d&metric=pageViews');
    if (trafficData.success) {
      renderLineChart('traffic-chart', trafficData.data.values, 'Page Views', '#3b82f6');
    }
  } catch (error) {
    console.error('Failed to load analytics overview:', error);
  }
}

function switchAnalyticsTab(tab) {
  document.querySelectorAll('.analytics-tabs .tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  
  document.querySelectorAll('.tab-panel').forEach(panel => {
    panel.classList.toggle('active', panel.id === `${tab}-tab`);
  });
  
  // Load tab-specific data
  switch (tab) {
    case 'traffic':
      loadTrafficAnalytics();
      break;
    case 'engagement':
      loadEngagementAnalytics();
      break;
    case 'market':
      loadMarketAnalytics();
      break;
  }
}

async function loadTrafficAnalytics() {
  try {
    const data = await apiRequest('/admin/analytics/traffic?period=30d');
    
    if (data.success) {
      // Render top pages
      const topPagesEl = document.getElementById('top-pages-list');
      if (data.data.topPages.length > 0) {
        topPagesEl.innerHTML = data.data.topPages.map((page, i) => `
          <div class="top-list-item">
            <span class="rank">${i + 1}</span>
            <div class="info">
              <div class="name">${page._id || 'Unknown'}</div>
            </div>
            <span class="value">${formatNumber(page.views)}</span>
          </div>
        `).join('');
      }
      
      // Render device breakdown
      if (data.data.deviceBreakdown.length > 0) {
        const labels = data.data.deviceBreakdown.map(d => d._id);
        const values = data.data.deviceBreakdown.map(d => d.count);
        renderDoughnutChart('device-chart', labels, values, ['#6366f1', '#10b981', '#f59e0b', '#ef4444']);
      }
      
      // Render traffic sources
      const sourcesEl = document.getElementById('traffic-sources-list');
      if (data.data.trafficSources.length > 0) {
        sourcesEl.innerHTML = data.data.trafficSources.map((source, i) => `
          <div class="top-list-item">
            <span class="rank">${i + 1}</span>
            <div class="info">
              <div class="name">${source._id.source}</div>
              <div class="meta">${source._id.medium || 'Direct'}</div>
            </div>
            <span class="value">${formatNumber(source.count)}</span>
          </div>
        `).join('');
      }
      
      // Render top cities
      const citiesEl = document.getElementById('top-cities-list');
      if (data.data.topCities.length > 0) {
        citiesEl.innerHTML = data.data.topCities.map((city, i) => `
          <div class="top-list-item">
            <span class="rank">${i + 1}</span>
            <div class="info">
              <div class="name">${city._id || 'Unknown'}</div>
            </div>
            <span class="value">${formatNumber(city.count)}</span>
          </div>
        `).join('');
      }
    }
  } catch (error) {
    console.error('Failed to load traffic analytics:', error);
  }
}

async function loadEngagementAnalytics() {
  try {
    const data = await apiRequest('/admin/analytics/engagement?period=30d');
    
    if (data.success) {
      // Reviews activity chart
      if (data.data.reviewsPerDay.length > 0) {
        const chartData = data.data.reviewsPerDay.map(d => ({
          date: d._id,
          count: d.count
        }));
        renderLineChart('engagement-reviews-chart', chartData, 'Reviews', '#f59e0b');
      }
      
      // Rating trend chart
      if (data.data.avgRatingTrend.length > 0) {
        const chartData = data.data.avgRatingTrend.map(d => ({
          date: d._id,
          count: d.avgRating
        }));
        renderLineChart('rating-trend-chart', chartData, 'Avg Rating', '#10b981');
      }
    }
    
    // Load cohort retention
    const retentionData = await apiRequest('/admin/analytics/retention');
    if (retentionData.success && retentionData.data.cohorts.length > 0) {
      const cohortEl = document.getElementById('cohort-table');
      cohortEl.innerHTML = `
        <table>
          <thead>
            <tr>
              <th>Cohort</th>
              <th>Users</th>
              <th>Returned</th>
              <th>Rate</th>
            </tr>
          </thead>
          <tbody>
            ${retentionData.data.cohorts.map(cohort => {
              const rate = cohort.total > 0 ? ((cohort.returned / cohort.total) * 100).toFixed(1) : 0;
              return `
                <tr>
                  <td>${cohort._id}</td>
                  <td>${cohort.total}</td>
                  <td>${cohort.returned}</td>
                  <td class="cohort-cell ${rate >= 50 ? 'high' : rate >= 25 ? 'medium' : 'low'}">${rate}%</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      `;
    }
  } catch (error) {
    console.error('Failed to load engagement analytics:', error);
  }
}

async function loadMarketAnalytics() {
  try {
    const data = await apiRequest('/admin/analytics/market');
    
    if (data.success) {
      // Rent by city chart
      if (data.data.pricesByCity.length > 0) {
        const labels = data.data.pricesByCity.map(c => c._id);
        const values = data.data.pricesByCity.map(c => c.avgRent);
        renderBarChart('rent-by-city-chart', labels, values, '#6366f1');
      }
      
      // Demand chart
      if (data.data.demandByCity.length > 0) {
        const labels = data.data.demandByCity.map(c => c._id);
        const values = data.data.demandByCity.map(c => c.views);
        renderBarChart('demand-chart', labels, values, '#10b981');
      }
      
      // Top universities
      const unisEl = document.getElementById('top-universities-list');
      if (data.data.topUniversities.length > 0) {
        unisEl.innerHTML = data.data.topUniversities.map((uni, i) => `
          <div class="top-list-item">
            <span class="rank">${i + 1}</span>
            <div class="info">
              <div class="name">${uni._id}</div>
            </div>
            <span class="value">${uni.count} students</span>
          </div>
        `).join('');
      }
      
      // Top rated dorms
      const dormsEl = document.getElementById('top-rated-list');
      if (data.data.topRatedDorms.length > 0) {
        dormsEl.innerHTML = data.data.topRatedDorms.map((dorm, i) => `
          <div class="top-list-item">
            <span class="rank">${i + 1}</span>
            <div class="info">
              <div class="name">${dorm.name}</div>
              <div class="meta">${dorm.location?.address?.city || ''}</div>
            </div>
            <span class="value">${dorm.averageRating?.toFixed(1)} ★</span>
          </div>
        `).join('');
      }
    }
  } catch (error) {
    console.error('Failed to load market analytics:', error);
  }
}

// ============================================
// Reports Page
// ============================================

function setupReportsPageListeners() {
  document.getElementById('reports-status-filter')?.addEventListener('change', (e) => {
    state.filters.reports.status = e.target.value;
    state.pagination.reports.page = 1;
    loadReports();
  });
  
  document.getElementById('reports-type-filter')?.addEventListener('change', (e) => {
    state.filters.reports.targetType = e.target.value;
    state.pagination.reports.page = 1;
    loadReports();
  });
  
  document.getElementById('reports-priority-filter')?.addEventListener('change', (e) => {
    state.filters.reports.priority = e.target.value;
    state.pagination.reports.page = 1;
    loadReports();
  });
}

async function loadReports() {
  const listEl = document.getElementById('reports-list');
  listEl.innerHTML = '<div class="loading-placeholder"><i class="fas fa-spinner fa-spin"></i><span>Loading reports...</span></div>';
  
  try {
    const params = new URLSearchParams({
      page: state.pagination.reports.page,
      limit: state.pagination.reports.limit,
      ...state.filters.reports
    });
    
    const data = await apiRequest(`/admin/reports?${params}`);
    
    if (data.success) {
      state.pagination.reports.total = data.data.pagination.total;
      renderReportsList(data.data.reports);
      updateReportsPagination(data.data.pagination);
      
      // Update stats
      const stats = await apiRequest('/admin/reports/stats');
      if (stats.success) {
        document.getElementById('reports-pending-count').textContent = stats.data.byStatus?.pending || 0;
        document.getElementById('reports-review-count').textContent = stats.data.byStatus?.under_review || 0;
        document.getElementById('reports-resolved-count').textContent = stats.data.byStatus?.resolved || 0;
      }
    }
  } catch (error) {
    listEl.innerHTML = '<div class="loading-placeholder">Failed to load reports</div>';
    showToast('Failed to load reports', 'error');
  }
}

function renderReportsList(reports) {
  const listEl = document.getElementById('reports-list');
  
  if (reports.length === 0) {
    listEl.innerHTML = '<div class="loading-placeholder">No reports found</div>';
    return;
  }
  
  listEl.innerHTML = reports.map(report => `
    <div class="report-item priority-${report.priority}" data-id="${report._id}">
      <div class="report-item-header">
        <div>
          <div class="report-item-title">
            <span class="status-badge ${report.status}">${report.status}</span>
            ${report.reason.replace(/_/g, ' ')}
          </div>
          <div class="report-item-meta">
            Reported by ${report.reporter?.name || 'Anonymous'} · ${formatDate(report.createdAt)}
          </div>
        </div>
        <span class="status-badge ${report.priority}">${report.priority}</span>
      </div>
      <div class="report-item-body">${report.description || 'No description provided'}</div>
      <div class="report-item-footer">
        <span class="report-item-target">
          <i class="fas fa-${report.targetType === 'review' ? 'star' : report.targetType === 'dorm' ? 'building' : 'user'}"></i>
          ${report.targetType}: ${report.target?.name || report.target?.title || report.targetId}
        </span>
        <div class="report-item-actions">
          <button class="btn-small" onclick="viewReport('${report._id}')">View</button>
          ${report.status === 'pending' ? `
            <button class="btn-small" onclick="resolveReport('${report._id}')">Resolve</button>
            <button class="btn-small" onclick="dismissReport('${report._id}')">Dismiss</button>
          ` : ''}
        </div>
      </div>
    </div>
  `).join('');
}

function updateReportsPagination(pagination) {
  document.getElementById('reports-current-page').textContent = pagination.current;
  document.getElementById('reports-total-pages').textContent = pagination.pages;
  document.getElementById('reports-prev').disabled = pagination.current <= 1;
  document.getElementById('reports-next').disabled = pagination.current >= pagination.pages;
}

async function viewReport(id) {
  try {
    const data = await apiRequest(`/admin/reports/${id}`);
    
    if (data.success) {
      const report = data.data;
      const modalBody = document.getElementById('report-modal-body');
      
      modalBody.innerHTML = `
        <div>
          <p><strong>Reason:</strong> ${report.reason.replace(/_/g, ' ')}</p>
          <p><strong>Description:</strong> ${report.description || 'No description'}</p>
          <p><strong>Reporter:</strong> ${report.reporter?.name || 'Anonymous'}</p>
          <p><strong>Target Type:</strong> ${report.targetType}</p>
          <p><strong>Status:</strong> <span class="status-badge ${report.status}">${report.status}</span></p>
          <p><strong>Priority:</strong> <span class="status-badge ${report.priority}">${report.priority}</span></p>
          <p><strong>Created:</strong> ${formatDate(report.createdAt)}</p>
          ${report.resolution ? `
            <hr style="margin: 16px 0;">
            <p><strong>Resolution:</strong> ${report.resolution.action}</p>
            <p><strong>Notes:</strong> ${report.resolution.notes || '-'}</p>
            <p><strong>Resolved by:</strong> ${report.resolution.resolvedBy?.name || 'Unknown'}</p>
            <p><strong>Resolved at:</strong> ${formatDate(report.resolution.resolvedAt)}</p>
          ` : ''}
        </div>
      `;
      
      document.getElementById('report-dismiss-btn').onclick = () => dismissReport(id);
      document.getElementById('report-resolve-btn').onclick = () => confirmResolveReport(id);
      
      openModal('report-modal');
    }
  } catch (error) {
    showToast('Failed to load report details', 'error');
  }
}

async function dismissReport(id) {
  try {
    await apiRequest(`/admin/reports/${id}/dismiss`, 'POST', { reason: 'Dismissed by admin' });
    showToast('Report dismissed', 'success');
    loadReports();
    closeAllModals();
  } catch (error) {
    showToast('Failed to dismiss report', 'error');
  }
}

async function resolveReport(id) {
  confirmResolveReport(id);
}

function confirmResolveReport(id) {
  const confirmInput = document.getElementById('confirm-input');
  document.getElementById('confirm-title').textContent = 'Resolve Report';
  document.getElementById('confirm-message').textContent = 'How do you want to resolve this report?';
  document.getElementById('confirm-input-group').style.display = 'block';
  document.getElementById('confirm-input-label').textContent = 'Resolution Notes';
  confirmInput.value = '';
  
  document.getElementById('confirm-action-btn').onclick = async () => {
    try {
      await apiRequest(`/admin/reports/${id}/resolve`, 'POST', {
        action: 'resolved',
        notes: confirmInput.value
      });
      showToast('Report resolved successfully', 'success');
      loadReports();
      closeAllModals();
    } catch (error) {
      showToast('Failed to resolve report', 'error');
    }
  };
  
  openModal('confirm-modal');
}

// ============================================
// Settings Page
// ============================================

function setupSettingsPageListeners() {
  // Save buttons
  document.getElementById('save-general-settings')?.addEventListener('click', saveGeneralSettings);
  document.getElementById('save-moderation-settings')?.addEventListener('click', saveModerationSettings);
  document.getElementById('save-features-settings')?.addEventListener('click', saveFeaturesSettings);
  document.getElementById('save-security-settings')?.addEventListener('click', saveSecuritySettings);
  
  // Clear cache
  document.getElementById('clear-cache-btn')?.addEventListener('click', clearCache);
}

async function loadSettings() {
  try {
    const data = await apiRequest('/admin/settings');
    
    if (data.success) {
      const settings = data.data;
      
      // General
      document.getElementById('setting-site-name').value = settings.general.siteName || '';
      document.getElementById('setting-support-email').value = settings.general.supportEmail || '';
      document.getElementById('setting-timezone').value = settings.general.timezone || 'UTC';
      document.getElementById('setting-maintenance-mode').checked = settings.general.maintenanceMode || false;
      document.getElementById('setting-maintenance-message').value = settings.general.maintenanceMessage || '';
      
      // Moderation
      document.getElementById('setting-auto-approve-reviews').checked = settings.moderation.autoApproveReviews || false;
      document.getElementById('setting-require-photo').checked = settings.moderation.requirePhotoForReview || false;
      document.getElementById('setting-min-review-length').value = settings.moderation.minReviewLength || 50;
      document.getElementById('setting-max-reviews-per-day').value = settings.moderation.maxReviewsPerUserPerDay || 5;
      document.getElementById('setting-profanity-filter').checked = settings.moderation.profanityFilterEnabled !== false;
      document.getElementById('setting-spam-filter').checked = settings.moderation.spamFilterEnabled !== false;
      
      // Features
      document.getElementById('feature-roommate-matching').checked = settings.features.roommateMatchingEnabled !== false;
      document.getElementById('feature-landlord-chat').checked = settings.features.landlordChatEnabled !== false;
      document.getElementById('feature-qna').checked = settings.features.qnaEnabled !== false;
      document.getElementById('feature-blog').checked = settings.features.blogEnabled !== false;
      document.getElementById('feature-compare-dorms').checked = settings.features.compareDormsEnabled !== false;
      document.getElementById('feature-price-alerts').checked = settings.features.priceAlertsEnabled !== false;
      
      // Security
      document.getElementById('setting-max-login-attempts').value = settings.security.maxLoginAttempts || 5;
      document.getElementById('setting-lockout-duration').value = settings.security.lockoutDurationMinutes || 30;
      document.getElementById('setting-session-timeout').value = settings.security.sessionTimeoutMinutes || 60;
      document.getElementById('setting-require-email-verification').checked = settings.security.requireEmailVerification !== false;
      document.getElementById('setting-social-login').checked = settings.security.allowSocialLogin !== false;
    }
  } catch (error) {
    showToast('Failed to load settings', 'error');
  }
}

function switchSettingsTab(tab) {
  document.querySelectorAll('.settings-tabs .tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.settingsTab === tab);
  });
  
  document.querySelectorAll('.settings-panel').forEach(panel => {
    panel.classList.toggle('active', panel.id === `${tab}-settings`);
  });
}

async function saveGeneralSettings() {
  try {
    await apiRequest('/admin/settings/general', 'PUT', {
      siteName: document.getElementById('setting-site-name').value,
      supportEmail: document.getElementById('setting-support-email').value,
      timezone: document.getElementById('setting-timezone').value,
      maintenanceMode: document.getElementById('setting-maintenance-mode').checked,
      maintenanceMessage: document.getElementById('setting-maintenance-message').value
    });
    showToast('General settings saved', 'success');
  } catch (error) {
    showToast('Failed to save settings', 'error');
  }
}

async function saveModerationSettings() {
  try {
    await apiRequest('/admin/settings/moderation', 'PUT', {
      autoApproveReviews: document.getElementById('setting-auto-approve-reviews').checked,
      requirePhotoForReview: document.getElementById('setting-require-photo').checked,
      minReviewLength: parseInt(document.getElementById('setting-min-review-length').value),
      maxReviewsPerUserPerDay: parseInt(document.getElementById('setting-max-reviews-per-day').value),
      profanityFilterEnabled: document.getElementById('setting-profanity-filter').checked,
      spamFilterEnabled: document.getElementById('setting-spam-filter').checked
    });
    showToast('Moderation settings saved', 'success');
  } catch (error) {
    showToast('Failed to save settings', 'error');
  }
}

async function saveFeaturesSettings() {
  try {
    await apiRequest('/admin/settings/features', 'PUT', {
      roommateMatchingEnabled: document.getElementById('feature-roommate-matching').checked,
      landlordChatEnabled: document.getElementById('feature-landlord-chat').checked,
      qnaEnabled: document.getElementById('feature-qna').checked,
      blogEnabled: document.getElementById('feature-blog').checked,
      compareDormsEnabled: document.getElementById('feature-compare-dorms').checked,
      priceAlertsEnabled: document.getElementById('feature-price-alerts').checked
    });
    showToast('Feature settings saved', 'success');
  } catch (error) {
    showToast('Failed to save settings', 'error');
  }
}

async function saveSecuritySettings() {
  try {
    await apiRequest('/admin/settings/security', 'PUT', {
      maxLoginAttempts: parseInt(document.getElementById('setting-max-login-attempts').value),
      lockoutDurationMinutes: parseInt(document.getElementById('setting-lockout-duration').value),
      sessionTimeoutMinutes: parseInt(document.getElementById('setting-session-timeout').value),
      requireEmailVerification: document.getElementById('setting-require-email-verification').checked,
      allowSocialLogin: document.getElementById('setting-social-login').checked
    });
    showToast('Security settings saved', 'success');
  } catch (error) {
    showToast('Failed to save settings', 'error');
  }
}

async function clearCache() {
  try {
    await apiRequest('/admin/settings/cache/clear', 'POST');
    showToast('Cache cleared successfully', 'success');
  } catch (error) {
    showToast('Failed to clear cache', 'error');
  }
}

// ============================================
// Confirmation Modal
// ============================================

function confirmAction(action, type, id) {
  const titles = {
    ban: 'Ban User',
    delete: `Delete ${type}`,
    reject: 'Reject Dorm'
  };
  
  const messages = {
    ban: 'Are you sure you want to ban this user? They will not be able to access the platform.',
    delete: `Are you sure you want to delete this ${type}? This action cannot be undone.`,
    reject: 'Are you sure you want to reject this dorm? The owner will be notified.'
  };
  
  document.getElementById('confirm-title').textContent = titles[action] || 'Confirm Action';
  document.getElementById('confirm-message').textContent = messages[action] || 'Are you sure?';
  document.getElementById('confirm-input-group').style.display = action === 'ban' || action === 'reject' ? 'block' : 'none';
  document.getElementById('confirm-input-label').textContent = 'Reason (optional)';
  document.getElementById('confirm-input').value = '';
  
  document.getElementById('confirm-action-btn').onclick = () => {
    const reason = document.getElementById('confirm-input').value;
    executeAction(action, type, id, reason);
  };
  
  openModal('confirm-modal');
}

async function executeAction(action, type, id, reason) {
  try {
    switch (action) {
      case 'ban':
        await banUser(id, reason);
        break;
      case 'delete':
        await apiRequest(`/admin/${type}s/${id}`, 'DELETE', { reason });
        showToast(`${type} deleted successfully`, 'success');
        refreshCurrentPage();
        break;
      case 'reject':
        await apiRequest(`/admin/dorms/${id}/reject`, 'POST', { reason });
        showToast('Dorm rejected', 'success');
        loadDorms();
        break;
    }
    closeAllModals();
  } catch (error) {
    showToast(`Failed to ${action} ${type}`, 'error');
  }
}

// ============================================
// Modals
// ============================================

function openModal(modalId) {
  document.getElementById(modalId).classList.add('active');
}

function closeAllModals() {
  document.querySelectorAll('.modal').forEach(modal => {
    modal.classList.remove('active');
  });
}

// ============================================
// Toast Notifications
// ============================================

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  
  const icons = {
    success: 'fa-check-circle',
    error: 'fa-times-circle',
    warning: 'fa-exclamation-triangle',
    info: 'fa-info-circle'
  };
  
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.innerHTML = `
    <i class="fas ${icons[type]} toast-icon"></i>
    <span class="toast-message">${message}</span>
    <button class="toast-close" onclick="this.parentElement.remove()">
      <i class="fas fa-times"></i>
    </button>
  `;
  
  container.appendChild(toast);
  
  // Auto-remove after 5 seconds
  setTimeout(() => {
    toast.remove();
  }, 5000);
}

// ============================================
// Reports Badge
// ============================================

async function updateReportsBadge() {
  try {
    const data = await apiRequest('/admin/reports/stats');
    if (data.success) {
      const pending = data.data.byStatus?.pending || 0;
      const badge = document.getElementById('reports-badge');
      badge.textContent = pending;
      badge.style.display = pending > 0 ? 'inline-block' : 'none';
    }
  } catch (error) {
    console.error('Failed to update reports badge:', error);
  }
}

// ============================================
// Utility Functions
// ============================================

function formatNumber(num) {
  if (num >= 1000000) {
    return (num / 1000000).toFixed(1) + 'M';
  }
  if (num >= 1000) {
    return (num / 1000).toFixed(1) + 'K';
  }
  return num?.toString() || '0';
}

function formatCurrency(amount) {
  return new Intl.NumberFormat('fr-MA', {
    style: 'currency',
    currency: 'MAD',
    minimumFractionDigits: 0
  }).format(amount);
}

function formatDate(dateStr) {
  if (!dateStr) return '-';
  const date = new Date(dateStr);
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  }).format(date);
}

function formatShortDate(dateStr) {
  if (!dateStr) return '';
  const date = new Date(dateStr);
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric'
  }).format(date);
}

function debounce(func, wait) {
  let timeout;
  return function executedFunction(...args) {
    const later = () => {
      clearTimeout(timeout);
      func(...args);
    };
    clearTimeout(timeout);
    timeout = setTimeout(later, wait);
  };
}

function updateSelectedUsers() {
  const checkboxes = document.querySelectorAll('#users-table-body input[type="checkbox"]:checked');
  state.selectedItems.users = Array.from(checkboxes).map(cb => cb.value);
}

// Make functions globally available
window.viewUser = viewUser;
window.verifyUser = verifyUser;
window.viewDorm = viewDorm;
window.approveDorm = approveDorm;
window.viewReview = viewReview;
window.approveReview = approveReview;
window.viewRoommateProfile = async (id) => {
  showToast('Profile viewer not implemented yet', 'info');
};
window.viewReport = viewReport;
window.resolveReport = resolveReport;
window.dismissReport = dismissReport;
window.confirmAction = confirmAction;
window.updateSelectedUsers = updateSelectedUsers;
window.navigateTo = navigateToPage;

// ============================================
// Property Requests
// ============================================


async function loadPropertyRequests() {
  const listEl = document.getElementById('pr-list');
  const paginationEl = document.getElementById('pr-pagination');
  listEl.innerHTML = '<div class="loading-placeholder"><i class="fas fa-spinner fa-spin"></i><span>Loading...</span></div>';

  try {
    const params = new URLSearchParams({ status: prState.status, page: prState.page, limit: prState.limit });
    const data = await apiRequest(`/property-requests?${params}`);

    prState.total = data.total || 0;
    renderPropertyRequests(data.data || []);

    // Update badge count with pending total
    if (prState.status === 'pending') {
      const badge = document.getElementById('property-requests-badge');
      badge.textContent = prState.total;
      badge.style.display = prState.total > 0 ? '' : 'none';
    }

    // Pagination
    const totalPages = Math.ceil(prState.total / prState.limit);
    document.getElementById('pr-page-info').textContent = `Page ${prState.page} of ${totalPages || 1}`;
    document.getElementById('pr-prev').disabled = prState.page <= 1;
    document.getElementById('pr-next').disabled = prState.page >= totalPages;
    paginationEl.style.display = prState.total > prState.limit ? 'flex' : 'none';
  } catch (err) {
    console.error('Property requests error:', err);
    listEl.innerHTML = `<div class="loading-placeholder">Failed to load property requests: ${err.message}</div>`;
    showToast('Failed to load property requests: ' + err.message, 'error');
  }
}

function renderPropertyRequests(submissions) {
  const listEl = document.getElementById('pr-list');
  if (!submissions.length) {
    listEl.innerHTML = `<div class="loading-placeholder">No ${prState.status} submissions</div>`;
    return;
  }

  const amenityLabels = { wifi:'Wi-Fi', gym:'Fitness Center', laundry:'In-unit Laundry', security:'24/7 Security', ac:'Air Conditioning', parking:'Parking', tv:'Smart TV', kitchen:'Equipped Kitchen', supermarket:'Supermarket', tram:'Tram Station' };

  listEl.innerHTML = submissions.map(s => {
    const date = new Date(s.createdAt).toLocaleDateString('en-GB', { day:'2-digit', month:'short', year:'numeric' });
    const statusColor = { pending: '#f59e0b', approved: '#10b981', rejected: '#ef4444' }[s.status] || '#6b7280';
    const amenityTags = (s.amenities || []).map(a => `<span style="background:#eff6ff;color:#2563eb;padding:2px 8px;border-radius:12px;font-size:.72rem;font-weight:500">${amenityLabels[a] || a}</span>`).join('');
    const images = s.images || [];
    const bedroomLabel = s.bedrooms === 0 ? 'Studio' : `${s.bedrooms} Bed${s.bedrooms > 1 ? 's' : ''}`;
    const moveIn = s.availableFrom ? new Date(s.availableFrom).toLocaleDateString('en-GB', { day:'2-digit', month:'short', year:'numeric' }) : '—';

    return `
    <div style="background:#fff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden">
      ${images.length ? `
      <div style="display:flex;gap:4px;padding:12px 12px 0;overflow-x:auto">
        ${images.slice(0,6).map((img,i) => `<img src="${img}" alt="Photo ${i+1}" style="height:110px;min-width:150px;object-fit:cover;border-radius:8px;flex-shrink:0" onerror="this.style.display='none'">`).join('')}
      </div>` : ''}
      <div style="padding:20px">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px">
          <div style="flex:1;min-width:0">
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;flex-wrap:wrap">
              <h3 style="margin:0;font-size:1rem;font-weight:600">${s.title}</h3>
              <span style="background:${statusColor}20;color:${statusColor};padding:2px 10px;border-radius:20px;font-size:.75rem;font-weight:600;white-space:nowrap">${s.status.toUpperCase()}</span>
            </div>

            <!-- Key Specs row -->
            <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px">
              <span style="display:flex;align-items:center;gap:5px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:4px 10px;font-size:.8rem"><strong>🛏</strong> ${bedroomLabel}</span>
              <span style="display:flex;align-items:center;gap:5px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:4px 10px;font-size:.8rem"><strong>🚿</strong> ${s.bathrooms || 1} Bath</span>
              ${s.squareFootage ? `<span style="display:flex;align-items:center;gap:5px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:4px 10px;font-size:.8rem"><strong>📐</strong> ${s.squareFootage} m²</span>` : ''}
              <span style="display:flex;align-items:center;gap:5px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:4px 10px;font-size:.8rem"><strong>💰</strong> ${s.price.toLocaleString()} MAD/mo</span>
              <span style="display:flex;align-items:center;gap:5px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:4px 10px;font-size:.8rem"><strong>🏠</strong> ${s.furnished ? 'Furnished' : 'Unfurnished'}</span>
              ${s.leaseDuration ? `<span style="display:flex;align-items:center;gap:5px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:4px 10px;font-size:.8rem"><strong>📋</strong> ${s.leaseDuration}</span>` : ''}
              ${s.availableFrom ? `<span style="display:flex;align-items:center;gap:5px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:4px 10px;font-size:.8rem"><strong>📅</strong> From ${moveIn}</span>` : ''}
            </div>

            <!-- Contact info -->
            <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:6px 20px;font-size:.8rem;color:#6b7280;margin-bottom:10px">
              <span><strong>Landlord:</strong> ${s.landlordName}</span>
              <span><strong>Email:</strong> ${s.landlordEmail}</span>
              ${s.landlordPhone ? `<span><strong>Phone:</strong> ${s.landlordPhone}</span>` : ''}
              <span><strong>Type:</strong> ${s.landlordType || 'individual'}</span>
              <span><strong>City:</strong> ${s.city}${s.neighborhood ? ', ' + s.neighborhood : ''}</span>
              <span><strong>Submitted:</strong> ${date}</span>
            </div>

            <p style="margin:0 0 10px;font-size:.85rem;color:#374151;line-height:1.5">${s.description}</p>

            ${amenityTags ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">${amenityTags}</div>` : ''}
            ${s.adminNote ? `<p style="margin:10px 0 0;font-size:.8rem;background:#f3f4f6;padding:8px 12px;border-radius:6px"><strong>Admin note:</strong> ${s.adminNote}</p>` : ''}
          </div>
          ${s.status !== 'rejected' ? `
          <div style="display:flex;flex-direction:column;gap:8px;flex-shrink:0">
            ${s.status === 'pending' ? `
            <button onclick="openPrModal('${s._id}','approve')"
              style="padding:8px 16px;background:#10b981;color:#fff;border:none;border-radius:8px;cursor:pointer;font-weight:600;font-size:.875rem">
              ✓ Approve
            </button>` : ''}
            <button onclick="openPrModal('${s._id}','reject')"
              style="padding:8px 16px;background:#ef4444;color:#fff;border:none;border-radius:8px;cursor:pointer;font-weight:600;font-size:.875rem">
              ✗ Reject
            </button>
          </div>` : ''}
        </div>
      </div>
    </div>`;
  }).join('');
}

function filterPropRequests(status) {
  prState.status = status;
  prState.page = 1;
  ['pending','approved','rejected','all'].forEach(s => {
    document.getElementById(`pr-filter-${s}`)?.classList.toggle('active', s === status);
  });
  loadPropertyRequests();
}

function changePrPage(dir) {
  prState.page += dir;
  loadPropertyRequests();
}

function openPrModal(id, action) {
  prPendingDecision = { id, action };
  const modal = document.getElementById('pr-modal');
  const title = document.getElementById('pr-modal-title');
  const desc = document.getElementById('pr-modal-desc');
  const confirmBtn = document.getElementById('pr-modal-confirm');
  document.getElementById('pr-modal-note').value = '';

  if (action === 'approve') {
    title.textContent = 'Approve Submission';
    desc.textContent = 'The landlord will receive an email confirming approval.';
    confirmBtn.style.background = '#10b981';
    confirmBtn.textContent = 'Approve';
  } else {
    title.textContent = 'Reject Submission';
    desc.textContent = 'The landlord will receive an email with your reason.';
    confirmBtn.style.background = '#ef4444';
    confirmBtn.textContent = 'Reject';
  }

  modal.style.display = 'flex';
  confirmBtn.onclick = confirmPrDecision;
}

function closePrModal() {
  document.getElementById('pr-modal').style.display = 'none';
  prPendingDecision = null;
}

async function confirmPrDecision() {
  if (!prPendingDecision) return;
  const { id, action } = prPendingDecision;
  const note = document.getElementById('pr-modal-note').value.trim();
  const btn = document.getElementById('pr-modal-confirm');

  btn.disabled = true;
  btn.textContent = 'Saving...';
  try {
    await apiRequest(`/property-requests/${id}`, 'PATCH', {
      status: action === 'approve' ? 'approved' : 'rejected',
      adminNote: note
    });
    showToast(`Submission ${action === 'approve' ? 'approved' : 'rejected'} successfully`, 'success');
    closePrModal();
    loadPropertyRequests();
  } catch (err) {
    showToast('Failed to update submission', 'error');
    btn.disabled = false;
    btn.textContent = action === 'approve' ? 'Approve' : 'Reject';
  }
}

// Also load pending badge on dashboard load
const _origLoadDashboard = typeof loadDashboard === 'function' ? loadDashboard : null;

async function fetchPrBadge() {
  try {
    const data = await apiRequest('/property-requests/stats');
    const pending = data.data?.pending || 0;
    const badge = document.getElementById('property-requests-badge');
    if (badge) { badge.textContent = pending; badge.style.display = pending > 0 ? '' : 'none'; }
  } catch (_) {}
}

// Expose globals
window.filterPropRequests = filterPropRequests;
window.changePrPage = changePrPage;
window.openPrModal = openPrModal;
window.closePrModal = closePrModal;

// --- Admin-mediated housing-request flow (isolated deploy addition) ---
function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const HR_STATUS_LABELS = {
  new: 'Nouvelle',
  reviewing: 'En cours de vérification',
  checking_availability: 'Vérification disponibilité',
  available: 'Disponible',
  awaiting_student_consent: 'En attente de consentement',
  handoff_sent: 'Mise en relation faite',
  reserved: 'Réservé',
  unavailable: 'Indisponible',
  landlord_unreachable: 'Propriétaire injoignable',
  closed: 'Clôturée',
};
const HR_STATUS_BADGE_CLASS = {
  new: 'pending',
  reviewing: 'pending',
  checking_availability: 'pending',
  available: 'verified',
  awaiting_student_consent: 'verified',
  handoff_sent: 'active',
  reserved: 'inactive',
  unavailable: 'banned',
  landlord_unreachable: 'banned',
  closed: 'inactive',
};
// Only these are reachable via the day-to-day admin pipeline route
// (PATCH /:id/mediation-status) - 'closed' and 'handoff_sent' are
// deliberately excluded, matching the backend's own ADMIN_ALLOWED list.
const HR_ADMIN_ALLOWED_STATUSES = ['reviewing', 'checking_availability', 'available', 'unavailable', 'reserved', 'landlord_unreachable'];
const HR_CLOSURE_REASON_LABELS = {
  fulfilled: 'Demande satisfaite',
  student_declined: "L'étudiant(e) a refusé",
  consent_expired: 'Consentement expiré',
  student_withdrew: "L'étudiant(e) s'est désisté(e)",
  listing_permanently_unavailable: 'Logement définitivement indisponible',
  other: 'Autre',
};
// Matches CORRECTION_ALLOWED_TARGETS in models/DormInquiry.js exactly -
// 'available'/'awaiting_student_consent'/'handoff_sent' are deliberately
// unreachable via correction (see that file's comment on why).
const HR_CORRECTION_TARGETS = ['reviewing', 'checking_availability', 'closed'];

function setupHousingRequestsPageListeners() {
  document.getElementById('hr-search')?.addEventListener('input', debounce((e) => {
    state.filters.housingRequests.search = e.target.value;
    state.pagination.housingRequests.page = 1;
    loadHousingRequests();
  }, 300));

  document.getElementById('hr-status-filter')?.addEventListener('change', (e) => {
    state.filters.housingRequests.status = e.target.value;
    state.pagination.housingRequests.page = 1;
    loadHousingRequests();
  });

  document.getElementById('hr-city-filter')?.addEventListener('change', (e) => {
    state.filters.housingRequests.city = e.target.value;
    state.pagination.housingRequests.page = 1;
    loadHousingRequests();
  });

  document.getElementById('hr-prev')?.addEventListener('click', () => {
    if (state.pagination.housingRequests.page > 1) {
      state.pagination.housingRequests.page--;
      loadHousingRequests();
    }
  });

  document.getElementById('hr-next')?.addEventListener('click', () => {
    const totalPages = Math.ceil(state.pagination.housingRequests.total / state.pagination.housingRequests.limit);
    if (state.pagination.housingRequests.page < totalPages) {
      state.pagination.housingRequests.page++;
      loadHousingRequests();
    }
  });
}

async function loadHousingRequestsStats() {
  try {
    const data = await apiRequest('/admin/housing-requests/stats');
    if (!data.success) return;
    const counts = data.data.byStatus || {};
    document.getElementById('hr-stat-total').textContent = data.data.total;
    document.getElementById('hr-stat-new').textContent = counts.new || 0;
    document.getElementById('hr-stat-reviewing').textContent = (counts.reviewing || 0) + (counts.checking_availability || 0);
    document.getElementById('hr-stat-handoff').textContent = counts.handoff_sent || 0;
    document.getElementById('hr-stat-failed').textContent = data.data.notificationsFailed;
  } catch (error) {
    // Non-fatal - the table itself is the primary content of this page.
  }
}

async function loadHousingRequests() {
  const tbody = document.getElementById('hr-table-body');
  tbody.innerHTML = `<tr class="loading-row"><td colspan="8"><div class="loading-placeholder"><i class="fas fa-spinner fa-spin"></i><span>Chargement des demandes...</span></div></td></tr>`;

  try {
    const { status, city, search } = state.filters.housingRequests;
    const params = new URLSearchParams({
      page: state.pagination.housingRequests.page,
      limit: state.pagination.housingRequests.limit,
    });
    if (status && status !== 'all') params.set('mediationStatus', status);
    if (city) params.set('city', city);
    if (search) params.set('search', search);

    const data = await apiRequest(`/admin/housing-requests?${params}`);

    if (data.success) {
      state.pagination.housingRequests.total = data.data.pagination.total;
      renderHousingRequestsTable(data.data.items);
      updateHousingRequestsPagination(data.data.pagination);
      window.renderHousingRequestsCardsMobile?.(data);
    }
  } catch (error) {
    tbody.innerHTML = `<tr><td colspan="8"><div class="loading-placeholder">Échec du chargement des demandes</div></td></tr>`;
    showToast('Échec du chargement des demandes', 'error');
  }
}

function renderHousingRequestsTable(items) {
  const tbody = document.getElementById('hr-table-body');

  if (!items || items.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8"><div class="loading-placeholder">Aucune demande trouvée</div></td></tr>`;
    return;
  }

  tbody.innerHTML = items.map(hr => {
    // requester.name is always captured at submission time regardless of
    // auth state - hr.student is just a raw ObjectId (toAdminMediationView
    // never populates it), so it must never gate which name is shown.
    const studentName = hr.requester?.name || '—';
    const notifBadges = [
      hr.mediationNotification?.adminNotifyFailed ? '<span class="status-badge banned" title="Échec de la notification admin">Admin échoué</span>' : '',
      hr.mediationNotification?.studentNotifyFailed ? '<span class="status-badge banned" title="Échec de la notification étudiant(e)">Étudiant échoué</span>' : '',
      (!hr.mediationNotification?.adminNotifyFailed && !hr.mediationNotification?.studentNotifyFailed) ? '<span class="status-badge active">OK</span>' : '',
    ].join(' ');

    return `
    <tr data-id="${hr.id}">
      <td><code>${hr.reference}</code></td>
      <td>${formatDate(hr.createdAt)}</td>
      <td>${escapeHtml(studentName)}${hr.requester?.isGuest ? ' <span class="status-badge inactive">invité</span>' : ''}</td>
      <td>${escapeHtml(hr.listing?.title || '-')}</td>
      <td>${escapeHtml(hr.listing?.city || '-')}</td>
      <td><span class="status-badge ${HR_STATUS_BADGE_CLASS[hr.mediationStatus] || ''}">${HR_STATUS_LABELS[hr.mediationStatus] || hr.mediationStatus}</span></td>
      <td>${notifBadges}</td>
      <td class="actions-cell">
        <button type="button" class="btn-icon hr-view-btn" data-id="${hr.id}" title="Détails"><i class="fas fa-eye"></i></button>
      </td>
    </tr>
  `;
  }).join('');
}

// CSP here is script-src-attr:'none' (Helmet's default, applied sitewide)
// which silently blocks onclick="" string attributes - unlike the rest of
// this file's older onclick="fn(...)" convention (pre-existing elsewhere,
// out of scope to change here), this table's row action is wired via a
// single delegated listener instead, attached once rather than re-added on
// every render.
document.getElementById('hr-table-body')?.addEventListener('click', (e) => {
  const btn = e.target.closest('.hr-view-btn');
  if (btn) viewHousingRequest(btn.dataset.id);
});

function updateHousingRequestsPagination(pagination) {
  document.getElementById('hr-current-page').textContent = pagination.page;
  document.getElementById('hr-total-pages').textContent = pagination.pages;
  document.getElementById('hr-prev').disabled = pagination.page <= 1;
  document.getElementById('hr-next').disabled = pagination.page >= pagination.pages;
}

// Renders the read-only detail + all admin actions for one request, inside
// the shared #hr-modal. Re-fetches fresh data every time it's opened (an
// action never mutates the in-memory `items` array from the list load) so
// the modal always reflects the true current mediationStatus/history.
async function viewHousingRequest(id) {
  try {
    const data = await apiRequest(`/admin/housing-requests/${id}`);
    if (!data.success) throw new Error(data.message || 'Échec du chargement');
    renderHousingRequestModal(data.data);
    openModal('hr-modal');
  } catch (error) {
    showToast('Échec du chargement de la demande', 'error');
  }
}
window.viewHousingRequest = viewHousingRequest;

function renderHousingRequestModal(hr) {
  const body = document.getElementById('hr-modal-body');
  const statusButtons = HR_ADMIN_ALLOWED_STATUSES.map(s => `
    <button type="button" class="btn-sm hr-status-btn ${s === hr.mediationStatus ? 'btn-secondary' : 'btn-primary'}"
      data-status="${s}" ${s === hr.mediationStatus ? 'disabled' : ''}>${HR_STATUS_LABELS[s]}</button>
  `).join('');

  const closureOptions = Object.keys(HR_CLOSURE_REASON_LABELS).map(k => `<option value="${k}">${HR_CLOSURE_REASON_LABELS[k]}</option>`).join('');
  const correctionTargetOptions = HR_CORRECTION_TARGETS.map(s => `<option value="${s}">${HR_STATUS_LABELS[s]}</option>`).join('');

  const historyRows = (hr.mediationHistory || []).slice().reverse().map(h => `
    <tr><td>${formatDate(h.createdAt)}</td><td>${escapeHtml(h.event)}</td><td>${escapeHtml(h.actor)}</td></tr>
  `).join('') || '<tr><td colspan="3">Aucun historique</td></tr>';

  const notesRows = (hr.adminNotes || []).slice().reverse().map(n => `
    <div class="hr-note"><p>${escapeHtml(n.text)}</p><small>${formatDate(n.createdAt)}</small></div>
  `).join('') || '<p class="hr-empty-note">Aucune note</p>';

  const retryBtn = (hr.mediationNotification?.adminNotifyFailed || hr.mediationNotification?.studentNotifyFailed)
    ? `<button type="button" class="btn-sm btn-secondary" id="hr-retry-btn"><i class="fas fa-rotate"></i> Réessayer les notifications échouées</button>`
    : '';

  body.innerHTML = `
    <div class="hr-detail-grid">
      <div><strong>Référence</strong><br>${hr.reference}</div>
      <div><strong>Statut</strong><br><span class="status-badge ${HR_STATUS_BADGE_CLASS[hr.mediationStatus] || ''}">${HR_STATUS_LABELS[hr.mediationStatus] || hr.mediationStatus}</span></div>
      <div><strong>Logement</strong><br>${escapeHtml(hr.listing?.title || '-')} — ${escapeHtml(hr.listing?.city || '-')}</div>
      <div><strong>Étudiant(e)</strong><br>${escapeHtml(hr.requester?.name || '-')} (${hr.requester?.isGuest ? 'invité' : 'compte'})</div>
      <div><strong>Email</strong><br>${escapeHtml(hr.requester?.email || '-')}</div>
      <div><strong>Téléphone</strong><br>${escapeHtml((hr.requester?.phoneCountryCode || '') + (hr.requester?.phone || '') || '-')}</div>
      <div><strong>Université</strong><br>${escapeHtml(hr.requester?.university || '-')}</div>
      <div><strong>Méthode préférée</strong><br>${escapeHtml(hr.requester?.preferredContactMethod || '-')}</div>
    </div>
    ${hr.requester?.message ? `<div class="hr-message"><strong>Message</strong><p>${escapeHtml(hr.requester.message)}</p></div>` : ''}
    <div class="hr-consent-row">
      <strong>Consentement</strong>
      <span class="status-badge ${hr.consent?.processingConsentAt ? 'active' : 'inactive'}">Traitement: ${hr.consent?.processingConsentAt ? 'oui' : 'non'}</span>
      <span class="status-badge ${hr.consent?.sharingConsentAt ? 'active' : 'inactive'}">Partage propriétaire: ${hr.consent?.sharingConsentAt ? 'oui' : 'non'}</span>
      <span class="status-badge ${hr.handoff?.success ? 'active' : 'inactive'}">Mise en relation envoyée: ${hr.handoff?.success ? 'oui' : 'non'}</span>
    </div>

    <div class="hr-actions-block">
      <strong>Pipeline (vérification / disponibilité)</strong>
      <div class="hr-status-buttons">${statusButtons}</div>
      <p class="hr-hint">Marquer "Disponible" envoie automatiquement une demande de consentement de partage à l'étudiant(e) — aucune coordonnée du propriétaire n'est communiquée avant que ce consentement ne soit donné.</p>
    </div>

    <div class="hr-actions-block">
      <strong>Clôturer la demande</strong>
      <div class="hr-inline-form">
        <select id="hr-close-reason"><option value="">Motif...</option>${closureOptions}</select>
        <button type="button" class="btn-sm btn-danger" id="hr-close-btn">Clôturer</button>
      </div>
    </div>

    <div class="hr-actions-block">
      <strong>Correction (statuts restreints)</strong>
      <div class="hr-inline-form">
        <select id="hr-correct-target">${correctionTargetOptions}</select>
        <input type="text" id="hr-correct-reason" placeholder="Motif de la correction (obligatoire)">
        <select id="hr-correct-closure-reason"><option value="">Motif de clôture (si applicable)</option>${closureOptions}</select>
        <button type="button" class="btn-sm btn-secondary" id="hr-correct-btn">Corriger</button>
      </div>
    </div>

    <div class="hr-actions-block">
      <strong>Notifications</strong>
      <p>Admin: ${hr.mediationNotification?.adminNotified ? 'envoyée' : (hr.mediationNotification?.adminNotifyFailed ? 'échouée' : 'en attente')} — Étudiant(e): ${hr.mediationNotification?.studentNotified ? 'envoyée' : (hr.mediationNotification?.studentNotifyFailed ? 'échouée' : 'en attente')}</p>
      ${retryBtn}
    </div>

    <div class="hr-actions-block">
      <strong>Notes internes</strong>
      <div class="hr-inline-form">
        <input type="text" id="hr-note-text" placeholder="Ajouter une note interne...">
        <button type="button" class="btn-sm btn-primary" id="hr-note-add-btn">Ajouter</button>
      </div>
      <div class="hr-notes-list">${notesRows}</div>
    </div>

    <div class="hr-actions-block">
      <strong>Historique</strong>
      <table class="data-table hr-history-table"><tbody>${historyRows}</tbody></table>
    </div>
  `;

  // CSP is script-src-attr:'none' (Helmet's default) - inline onclick=""
  // attributes are silently blocked, so every action here is wired via
  // addEventListener instead, re-attached each render since body.innerHTML
  // was just replaced.
  body.querySelectorAll('.hr-status-btn').forEach((btn) => {
    btn.addEventListener('click', () => setHousingRequestMediationStatus(hr.id, btn.dataset.status));
  });
  document.getElementById('hr-close-btn')?.addEventListener('click', () => closeHousingRequest(hr.id));
  document.getElementById('hr-correct-btn')?.addEventListener('click', () => correctHousingRequestStatus(hr.id));
  document.getElementById('hr-note-add-btn')?.addEventListener('click', () => addHousingRequestNote(hr.id));
  document.getElementById('hr-retry-btn')?.addEventListener('click', () => retryHousingRequestNotification(hr.id));
}

async function setHousingRequestMediationStatus(id, mediationStatus) {
  try {
    const data = await apiRequest(`/admin/housing-requests/${id}/mediation-status`, 'PATCH', { mediationStatus });
    if (!data.success) throw new Error(data.message || 'Échec de la mise à jour');
    showToast('Statut mis à jour', 'success');
    renderHousingRequestModal(data.data);
    loadHousingRequests();
    loadHousingRequestsStats();
  } catch (error) {
    showToast(error.message || 'Échec de la mise à jour du statut', 'error');
  }
}
window.setHousingRequestMediationStatus = setHousingRequestMediationStatus;

async function closeHousingRequest(id) {
  const closureReason = document.getElementById('hr-close-reason')?.value;
  if (!closureReason) { showToast('Un motif de clôture est requis.', 'error'); return; }
  try {
    const data = await apiRequest(`/admin/housing-requests/${id}/close`, 'PATCH', { closureReason });
    if (!data.success) throw new Error(data.message || 'Échec de la clôture');
    showToast('Demande clôturée', 'success');
    renderHousingRequestModal(data.data);
    loadHousingRequests();
    loadHousingRequestsStats();
  } catch (error) {
    showToast(error.message || 'Échec de la clôture', 'error');
  }
}
window.closeHousingRequest = closeHousingRequest;

async function correctHousingRequestStatus(id) {
  const mediationStatus = document.getElementById('hr-correct-target')?.value;
  const reason = document.getElementById('hr-correct-reason')?.value?.trim();
  const closureReason = document.getElementById('hr-correct-closure-reason')?.value || undefined;
  if (!reason) { showToast('Un motif est requis pour toute correction.', 'error'); return; }
  try {
    const data = await apiRequest(`/admin/housing-requests/${id}/correct`, 'PATCH', { mediationStatus, reason, closureReason });
    if (!data.success) throw new Error(data.message || 'Échec de la correction');
    showToast('Statut corrigé', 'success');
    renderHousingRequestModal(data.data);
    loadHousingRequests();
    loadHousingRequestsStats();
  } catch (error) {
    showToast(error.message || 'Échec de la correction', 'error');
  }
}
window.correctHousingRequestStatus = correctHousingRequestStatus;

async function addHousingRequestNote(id) {
  const input = document.getElementById('hr-note-text');
  const text = input?.value?.trim();
  if (!text) return;
  try {
    const data = await apiRequest(`/admin/housing-requests/${id}/notes`, 'POST', { text });
    if (!data.success) throw new Error(data.message || "Échec de l'ajout de la note");
    renderHousingRequestModal(data.data);
  } catch (error) {
    showToast(error.message || "Échec de l'ajout de la note", 'error');
  }
}
window.addHousingRequestNote = addHousingRequestNote;

async function retryHousingRequestNotification(id) {
  try {
    const data = await apiRequest(`/admin/housing-requests/${id}/retry-notification`, 'POST');
    if (!data.success) throw new Error(data.message || 'Échec de la réinitialisation');
    showToast('Nouvel essai effectué', 'success');
    renderHousingRequestModal(data.data);
    loadHousingRequests();
    loadHousingRequestsStats();
  } catch (error) {
    showToast(error.message || "Échec de la réinitialisation de l'envoi", 'error');
  }
}
window.retryHousingRequestNotification = retryHousingRequestNotification;
