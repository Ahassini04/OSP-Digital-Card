"use strict";

let allMembers = [];
let scanner = null;
let scannedMemberId = null;
let currentFilter = "active";

// ── Utilities ──

function esc(str) {
  if (!str) return "";
  const d = document.createElement("div");
  d.textContent = str;
  return d.innerHTML;
}

function timeAgo(date) {
  const diff = (Date.now() - date.getTime()) / 1000;
  if (diff < 60) return "Just now";
  if (diff < 3600) return Math.floor(diff / 60) + "m ago";
  if (diff < 86400) return Math.floor(diff / 3600) + "h ago";
  if (diff < 604800) return Math.floor(diff / 86400) + "d ago";
  return date.toLocaleDateString();
}

function showToast(message, type = "success") {
  const container = document.getElementById("toast-container");
  const toast = document.createElement("div");
  toast.className = "toast " + type;
  toast.textContent = message;
  container.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add("show"));
  setTimeout(() => {
    toast.classList.remove("show");
    setTimeout(() => toast.remove(), 400);
  }, 4000);
}

// ── Session-aware fetch wrapper ──
// Handles 401 (expired session) by redirecting to login smoothly.

async function apiFetch(url, options) {
  const res = await fetch(url, options);
  if (res.status === 401) {
    window.location.href = "/admin/login";
    throw new Error("Session expired");
  }
  return res;
}

// ── Visibility change: reload data when user returns to tab ──
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    loadMembers();
  }
});

// ── Tab Switching ──

// ── Sliding tab indicator ──
const tabsContainer = document.querySelector(".tabs");
const tabIndicator = document.createElement("div");
tabIndicator.className = "tab-indicator";
tabsContainer.appendChild(tabIndicator);

function moveTabIndicator(tab) {
  tabIndicator.style.left = tab.offsetLeft + "px";
  tabIndicator.style.width = tab.offsetWidth + "px";
}

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
    document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
    tab.classList.add("active");
    document.getElementById("panel-" + tab.dataset.panel).classList.add("active");
    moveTabIndicator(tab);
  });
});

// Set initial position
moveTabIndicator(document.querySelector(".tab.active"));

// ── Members ──

async function loadMembers() {
  const url = currentFilter === "deactivated" ? "/admin/api/members?voided=1" : "/admin/api/members";
  const tbody = document.getElementById("members-table");
  tbody.innerHTML = `<tr><td colspan="8" class="loading-cell"><div class="spinner"></div></td></tr>`;
  try {
    const res = await apiFetch(url);
    var raw = await res.json();
  } catch {
    tbody.innerHTML = "";
    return;
  }

  // Filter based on current view
  if (currentFilter === "deactivated") {
    allMembers = raw.filter((m) => m.voided);
  } else {
    allMembers = raw.filter((m) => !m.voided);
  }

  const active = raw.filter((m) => !m.voided);
  document.getElementById("stat-members").textContent = active.length;
  document.getElementById("stat-points-earned").textContent = active.reduce(
    (s, m) => s + m.total_points_earned, 0
  );
  document.getElementById("stat-points-active").textContent = active.reduce(
    (s, m) => s + m.points_balance, 0
  );
  document.getElementById("stat-points-redeemed").textContent = active.reduce(
    (s, m) => s + m.total_points_redeemed, 0
  );

  renderMembers(allMembers);
}

// ── Sliding toggle indicator ──
const toggleContainer = document.querySelector(".status-toggle");
const toggleIndicator = document.createElement("div");
toggleIndicator.className = "toggle-indicator";
toggleContainer.appendChild(toggleIndicator);

function moveToggleIndicator(btn) {
  toggleIndicator.style.left = btn.offsetLeft + "px";
  toggleIndicator.style.width = btn.offsetWidth + "px";
}

// Set initial position
moveToggleIndicator(toggleContainer.querySelector("button.active"));

function setFilter(filter) {
  currentFilter = filter;
  document.getElementById("members-title").textContent =
    filter === "deactivated" ? "Deactivated Members" : "Active Members";

  document.querySelectorAll(".status-toggle button").forEach((btn) => {
    const isActive = btn.textContent.trim().toLowerCase() === filter;
    btn.classList.toggle("active", isActive);
    if (isActive) moveToggleIndicator(btn);
  });

  loadMembers();
}

function filterMembers() {
  const q = document.getElementById("search-input").value.toLowerCase().trim();
  if (!q) return renderMembers(allMembers);
  renderMembers(
    allMembers.filter(
      (m) =>
        (m.name || "").toLowerCase().includes(q) ||
        (m.email || "").toLowerCase().includes(q)
    )
  );
}

function renderMembers(members) {
  const tbody = document.getElementById("members-table");
  tbody.innerHTML = members
    .map((m) => {
      const rowClass = m.voided ? "voided-row" : "";
      return `
      <tr class="${rowClass}">
        <td>
          ${esc(m.name)}
          ${m.voided ? '<span class="voided-badge">Deactivated</span>' : ""}
        </td>
        <td>${esc(m.email || m.phone || "\u2014")}</td>
        <td><span class="points-value">${m.points_balance}</span></td>
        <td>${m.total_points_earned}</td>
        <td>${m.total_points_redeemed}</td>
        <td>${m.created_at ? new Date(m.created_at).toLocaleDateString() : "\u2014"}</td>
        <td>${m.last_scan ? timeAgo(new Date(m.last_scan)) : "Never"}</td>
        <td>
          ${m.voided ? "" : `
          <div class="actions-cell">
            <button class="btn-icon" title="Edit Points" onclick='openPointsModal("${m.id}", ${JSON.stringify(esc(m.name))}, ${m.points_balance})'>
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 6v12M6 12h12"/></svg>
            </button>
            <button class="btn-icon" title="Edit" onclick='openEditModal("${m.id}", ${JSON.stringify(esc(m.name))}, ${JSON.stringify(esc(m.email || ""))})'>
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
            <button class="btn-icon danger" title="Delete" onclick='openDeleteModal("${m.id}", ${JSON.stringify(esc(m.name))})'>
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
            </button>
          </div>
          `}
        </td>
      </tr>`;
    })
    .join("");
}

// ── Edit Modal ──

function openEditModal(id, name, email) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.id = "modal-overlay";
  overlay.innerHTML = `
    <div class="modal">
      <h3>Edit Member</h3>
      <div class="dashboard-form">
        <div class="form-group">
          <label>Name</label>
          <input type="text" class="form-input" id="edit-name" value="${name}">
        </div>
        <div class="form-group">
          <label>Email</label>
          <input type="email" class="form-input" id="edit-email" value="${email}">
        </div>
      </div>
      <div class="modal-actions">
        <button class="btn-cancel" onclick="closeModal()">Cancel</button>
        <button class="btn-save" onclick="saveMember('${id}')">Save Changes</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeModal();
  });
}

async function saveMember(id) {
  const name = document.getElementById("edit-name").value;
  const email = document.getElementById("edit-email").value;
  try {
    const res = await apiFetch("/admin/api/members/" + id, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email }),
    });
    const data = await res.json();
    if (!res.ok) return showToast(data.error, "error");
    closeModal();
    showToast("Member updated", "success");
    loadMembers();
  } catch {
    showToast("Failed to update member", "error");
  }
}

// ── Points Modal ──

function openPointsModal(id, name, currentPoints) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.id = "modal-overlay";
  overlay.innerHTML = `
    <div class="modal">
      <h3>Edit Points</h3>
      <p style="color: var(--text-dim); font-size: 14px; margin-bottom: 16px;">
        Adjust points for <strong style="color: var(--text);">${name}</strong>
      </p>
      <div class="dashboard-form">
        <div class="form-group">
          <label>Current Balance</label>
          <div class="current-points-display">${currentPoints}</div>
        </div>
        <div class="form-group">
          <label>New Balance</label>
          <input type="number" class="form-input" id="edit-points" min="0" value="${currentPoints}" placeholder="Enter new points balance" oninput="toggleRedemptionCheckbox(${currentPoints})">
        </div>
        <div class="form-group redemption-check" id="redemption-check" style="display:none;">
          <label class="checkbox-label">
            <input type="checkbox" id="is-redemption">
            <span style="display:flex;align-items:center;gap:6px;">This is a redemption
              <span class="info-trigger">
                <span class="info-icon">i</span>
                <span class="info-tooltip">If checked, points will be added to the redeemed total. If unchecked, points will be removed from total earned instead.</span>
              </span>
            </span>
          </label>
        </div>
        <div class="form-group">
          <label>Password</label>
          <input type="password" class="form-input" id="edit-points-password" placeholder="Enter password to confirm">
        </div>
        <div id="points-modal-error" class="points-modal-error" style="display:none;"></div>
      </div>
      <div class="modal-actions">
        <button class="btn-cancel" onclick="closeModal()">Cancel</button>
        <button class="btn-save" onclick="savePoints('${id}')">Update Points</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeModal();
  });
  document.getElementById("edit-points").focus();
}

function toggleRedemptionCheckbox(currentPoints) {
  const newVal = parseInt(document.getElementById("edit-points").value, 10);
  const checkDiv = document.getElementById("redemption-check");
  if (!isNaN(newVal) && newVal < currentPoints) {
    checkDiv.style.display = "block";
  } else {
    checkDiv.style.display = "none";
  }
}

function showModalError(msg) {
  const errorEl = document.getElementById("points-modal-error");
  // Clear any pending timers so a new error resets instantly
  clearTimeout(errorEl._fadeTimeout);
  clearTimeout(errorEl._hideTimeout);
  // Reset state immediately
  errorEl.classList.remove("fading", "shake");
  errorEl.style.display = "none";
  errorEl.textContent = msg;
  void errorEl.offsetWidth;
  errorEl.style.display = "block";
  void errorEl.offsetWidth;
  errorEl.classList.add("shake");
  // Fade out after 3s, then hide
  errorEl._fadeTimeout = setTimeout(() => {
    errorEl.classList.add("fading");
    errorEl._hideTimeout = setTimeout(() => {
      errorEl.style.display = "none";
      errorEl.classList.remove("fading");
    }, 400);
  }, 3000);
}

async function savePoints(id) {
  const points = document.getElementById("edit-points").value;
  const password = document.getElementById("edit-points-password").value;
  const isRedemptionEl = document.getElementById("is-redemption");
  const isRedemption = isRedemptionEl ? isRedemptionEl.checked : false;

  const pointsVal = parseInt(points, 10);
  if (isNaN(pointsVal) || pointsVal < 0) {
    showModalError("Points cannot be negative");
    return;
  }

  if (!password) {
    showModalError("Password is required");
    return;
  }

  const saveBtn = document.querySelector("#modal-overlay .btn-save");
  saveBtn.disabled = true;
  saveBtn.textContent = "Updating...";

  try {
    const res = await apiFetch("/admin/api/members/" + id + "/set-points", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ points, password, isRedemption }),
    });
    const data = await res.json();
    if (!res.ok) {
      showModalError(data.error);
      saveBtn.disabled = false;
      saveBtn.textContent = "Update Points";
      return;
    }
    closeModal();
    const diff = data.diff;
    const diffStr = diff > 0 ? `+${diff}` : `${diff}`;
    showToast(`Points updated for ${data.memberName} (${diffStr})`, "success");
    loadMembers();
  } catch {
    showToast("Failed to update points", "error");
    closeModal();
  }
}

// ── Delete Modal ──

function openDeleteModal(id, name) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.id = "modal-overlay";
  overlay.innerHTML = `
    <div class="modal">
      <h3>Delete Member</h3>
      <p style="color: var(--text-dim); font-size: 14px; margin-bottom: 8px;">
        Are you sure you want to deactivate <strong style="color: var(--text);">${name}</strong>?
      </p>
      <p style="color: var(--text-dim); font-size: 13px;">Their wallet pass will be voided and they will no longer be able to earn or redeem points.</p>
      <div class="modal-actions">
        <button class="btn-cancel" onclick="closeModal()">Cancel</button>
        <button class="btn-danger" onclick="deleteMember('${id}')">Deactivate</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeModal();
  });
}

async function deleteMember(id) {
  try {
    const res = await apiFetch("/admin/api/members/" + id, { method: "DELETE" });
    if (!res.ok) {
      const d = await res.json();
      return showToast(d.error, "error");
    }
    closeModal();
    showToast("Member deactivated", "success");
    loadMembers();
  } catch {
    showToast("Failed to deactivate member", "error");
  }
}

function closeModal() {
  const m = document.getElementById("modal-overlay");
  if (m) m.remove();
}

// ── QR Scanner ──

function startScanner() {
  const btn = document.getElementById("btn-scan");
  const resultEl = document.getElementById("scan-result");
  const memberInfo = document.getElementById("scan-member-info");
  resultEl.className = "scan-result";
  resultEl.style.display = "none";
  memberInfo.style.display = "none";

  if (scanner) {
    scanner.stop().then(() => {
      scanner = null;
    });
    btn.textContent = "Start Scanner";
    return;
  }

  btn.textContent = "Stop Scanner";
  scanner = new Html5Qrcode("scanner-container");

  scanner
    .start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 250, height: 250 } },
      async (decodedText) => {
        await scanner.stop();
        scanner = null;
        btn.textContent = "Start Scanner";

        try {
          const res = await apiFetch("/admin/api/scan", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ qrData: decodedText }),
          });
          const data = await res.json();

          if (res.ok) {
            scannedMemberId = data.id;
            memberInfo.style.display = "block";
            memberInfo.className = "scan-member-info";
            memberInfo.innerHTML = `
              <h3>${esc(data.name)}</h3>
              <div class="email">${esc(data.email || "")}</div>
              <div class="points-summary">
                <div class="points-stat">
                  <span class="points-num">${data.pointsBalance}</span>
                  <span class="points-label">Balance</span>
                </div>
                <div class="points-stat">
                  <span class="points-num">${data.totalEarned}</span>
                  <span class="points-label">Earned</span>
                </div>
                <div class="points-stat">
                  <span class="points-num">${data.totalRedeemed}</span>
                  <span class="points-label">Redeemed</span>
                </div>
              </div>
              <div class="scan-point-input">
                <label>Points</label>
                <input type="number" id="point-amount" min="1" placeholder="Enter amount" class="form-input">
              </div>
              <div class="scan-actions">
                <button class="btn-stamp" onclick="doAddPoints()">Add Points</button>
                <button class="btn-redeem" onclick="doRedeemPoints()" ${data.pointsBalance <= 0 ? "disabled" : ""}>
                  Redeem Points
                </button>
              </div>
            `;
          } else {
            resultEl.className = "scan-result error";
            resultEl.style.display = "block";
            resultEl.innerHTML = `<h3>Error</h3><p>${esc(data.error)}</p>`;
          }
        } catch {
          resultEl.className = "scan-result error";
          resultEl.style.display = "block";
          resultEl.innerHTML = `<h3>Error</h3><p>Could not process scan</p>`;
        }
      },
      () => {}
    )
    .catch(() => {
      btn.textContent = "Start Scanner";
      resultEl.className = "scan-result error";
      resultEl.style.display = "block";
      resultEl.innerHTML = `<h3>Camera Error</h3><p>Could not access camera. Check permissions.</p>`;
      scanner = null;
    });
}

async function doAddPoints() {
  if (!scannedMemberId) return;
  const pointsInput = document.getElementById("point-amount");
  const points = parseInt(pointsInput.value, 10);
  if (!points || points <= 0) {
    return showToast("Enter a valid point amount", "error");
  }

  const resultEl = document.getElementById("scan-result");
  const memberInfo = document.getElementById("scan-member-info");
  memberInfo.querySelectorAll("button").forEach((b) => (b.disabled = true));

  try {
    const res = await apiFetch("/admin/api/members/" + scannedMemberId + "/add-points", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ points }),
    });
    const data = await res.json();

    memberInfo.style.display = "none";

    if (res.ok) {
      showToast(`${data.pointsAdded} points added!`, "success");
      resultEl.className = "scan-result success";
      resultEl.style.display = "block";
      resultEl.innerHTML = `
        <h3>Points Added!</h3>
        <p>${esc(data.memberName)}</p>
        <div class="points-summary">
          <div class="points-stat">
            <span class="points-num highlight">+${data.pointsAdded}</span>
            <span class="points-label">Added</span>
          </div>
          <div class="points-stat">
            <span class="points-num">${data.newBalance}</span>
            <span class="points-label">New Balance</span>
          </div>
        </div>
      `;
    } else {
      resultEl.className = "scan-result error";
      resultEl.style.display = "block";
      resultEl.innerHTML = `<h3>Error</h3><p>${esc(data.error)}</p>`;
    }
  } catch {
    resultEl.className = "scan-result error";
    resultEl.style.display = "block";
    resultEl.innerHTML = `<h3>Error</h3><p>Could not add points</p>`;
  }
  loadMembers();
}

async function doRedeemPoints() {
  if (!scannedMemberId) return;
  const pointsInput = document.getElementById("point-amount");
  const points = parseInt(pointsInput.value, 10);
  if (!points || points <= 0) {
    return showToast("Enter a valid point amount", "error");
  }

  const resultEl = document.getElementById("scan-result");
  const memberInfo = document.getElementById("scan-member-info");
  memberInfo.querySelectorAll("button").forEach((b) => (b.disabled = true));

  try {
    const res = await apiFetch("/admin/api/members/" + scannedMemberId + "/redeem-points", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ points }),
    });
    const data = await res.json();

    memberInfo.style.display = "none";

    if (res.ok) {
      showToast(`${data.pointsRedeemed} points redeemed!`, "success");
      resultEl.className = "scan-result success";
      resultEl.style.display = "block";
      resultEl.innerHTML = `
        <h3>Points Redeemed!</h3>
        <p>${esc(data.memberName)}</p>
        <div class="points-summary">
          <div class="points-stat">
            <span class="points-num highlight">-${data.pointsRedeemed}</span>
            <span class="points-label">Redeemed</span>
          </div>
          <div class="points-stat">
            <span class="points-num">${data.newBalance}</span>
            <span class="points-label">New Balance</span>
          </div>
        </div>
      `;
    } else {
      resultEl.className = "scan-result error";
      resultEl.style.display = "block";
      resultEl.innerHTML = `<h3>Error</h3><p>${esc(data.error)}</p>`;
    }
  } catch {
    resultEl.className = "scan-result error";
    resultEl.style.display = "block";
    resultEl.innerHTML = `<h3>Error</h3><p>Could not redeem points</p>`;
  }
  loadMembers();
}

// ── Invite QR Code ──

function generateInviteQR() {
  const baseUrl = window.location.origin;
  const joinUrl = `${baseUrl}/join`;

  const container = document.getElementById("invite-qr");
  container.innerHTML = "";

  const img = document.createElement("img");
  img.src = `${baseUrl}/api/invite-qr`;
  img.alt = "Join QR Code";
  img.width = 240;
  img.height = 240;
  img.style.borderRadius = "16px";

  container.appendChild(img);

  document.getElementById("invite-url").textContent = joinUrl;
}

// ── Logout ──

async function logout() {
  await fetch("/admin/api/logout", { method: "POST" });
  window.location.href = "/admin/login";
}

// ── Init ──

loadMembers();
generateInviteQR();
