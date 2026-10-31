"use strict";

// ──────────────────────────────────────────────────────────
// Members panel — list, filter, search, edit/delete/reactivate,
// points modal.
// ──────────────────────────────────────────────────────────

let allMembers = [];
let currentFilter = "active";

async function loadMembers() {
  const tbody = document.getElementById("members-table");
  tbody.innerHTML = `<tr><td colspan="8" class="loading-cell"><div class="spinner"></div></td></tr>`;
  let activeMembers, voidedMembers, everyone;
  try {
    const [activeRes, allRes] = await Promise.all([
      apiFetch("/admin/api/members"),
      apiFetch("/admin/api/members?voided=1"),
    ]);
    activeMembers = await activeRes.json();
    voidedMembers = (await allRes.json()).filter((m) => m.voided);
    everyone = [...activeMembers, ...voidedMembers];
  } catch {
    tbody.innerHTML = "";
    return;
  }

  allMembers = currentFilter === "deactivated" ? voidedMembers : activeMembers;

  const active = activeMembers.filter((m) => !m.voided);
  document.getElementById("stat-members").textContent = active.length;
  document.getElementById("stat-points-earned").textContent = everyone.reduce(
    (s, m) => s + m.total_points_earned, 0
  );
  document.getElementById("stat-points-active").textContent = active.reduce(
    (s, m) => s + m.points_balance, 0
  );
  document.getElementById("stat-points-redeemed").textContent = everyone.reduce(
    (s, m) => s + m.total_points_redeemed, 0
  );

  renderMembers(allMembers);
}

// ── Sliding status toggle (Active / Deactivated) ──
const toggleContainer = document.querySelector(".status-toggle");
const toggleIndicator = document.createElement("div");
toggleIndicator.className = "toggle-indicator";
toggleContainer.appendChild(toggleIndicator);

function moveToggleIndicator(btn) {
  toggleIndicator.style.left = btn.offsetLeft + "px";
  toggleIndicator.style.width = btn.offsetWidth + "px";
}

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

// Names and emails come from the public sign-up form, so the row buttons only
// carry the member's ID. Modals look the rest up here and escape it themselves.
function findMember(id) {
  return allMembers.find((m) => m.id === id);
}

function renderMembers(members) {
  const tbody = document.getElementById("members-table");
  tbody.innerHTML = members
    .map((m) => {
      const rowClass = m.voided ? "voided-row" : (!m.has_wallet ? "pending-row" : "");
      return `
      <tr class="${rowClass}">
        <td>
          ${!m.voided && !m.has_wallet ? `<span class="pending-name">${esc(m.name)}</span>` : esc(m.name)}
          ${m.voided ? '<span class="voided-badge">Deactivated</span>' : ""}
          ${!m.voided && !m.has_wallet ? '<span class="pending-trigger"><span class="pending-icon">i</span><span class="pending-tooltip">This member has been reactivated but hasn\'t downloaded their wallet yet. They need to visit the join page and enter their email to re-download.</span></span>' : ""}
        </td>
        <td>${esc(m.email || m.phone || "—")}</td>
        <td><span class="points-value">${m.points_balance}</span></td>
        <td>${m.total_points_earned}</td>
        <td>${m.total_points_redeemed}</td>
        <td>${m.created_at ? new Date(m.created_at).toLocaleDateString() : "—"}</td>
        <td>${m.last_scan ? timeAgo(new Date(m.last_scan)) : "Never"}</td>
        <td>
          ${m.voided ? `
          <div class="actions-cell">
            <button class="btn-icon reactivate" title="Reactivate" onclick="reactivateMember('${m.id}')">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path d="M1 4v6h6"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>
            </button>
          </div>
          ` : `
          <div class="actions-cell">
            <button class="btn-icon" title="Edit Points" onclick="openPointsModal('${m.id}')">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 6v12M6 12h12"/></svg>
            </button>
            <button class="btn-icon" title="Edit" onclick="openEditModal('${m.id}')">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
            <button class="btn-icon danger" title="Delete" onclick="openDeleteModal('${m.id}')">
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

function openEditModal(id) {
  const { name, email } = findMember(id);
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.id = "modal-overlay";
  overlay.innerHTML = `
    <div class="modal">
      <h3>Edit Member</h3>
      <div class="dashboard-form">
        <div class="form-group">
          <label>Name</label>
          <input type="text" class="form-input" id="edit-name" value="${esc(name)}">
        </div>
        <div class="form-group">
          <label>Email</label>
          <input type="email" class="form-input" id="edit-email" value="${esc(email)}">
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

function openPointsModal(id) {
  const { name, points_balance: currentPoints } = findMember(id);
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.id = "modal-overlay";
  overlay.innerHTML = `
    <div class="modal">
      <h3>Edit Points</h3>
      <p style="color: var(--text-dim); font-size: 14px; margin-bottom: 16px;">
        Adjust points for <strong style="color: var(--text);">${esc(name)}</strong>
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
            <span>This is a redemption <span class="info-trigger"><span class="info-icon">i</span><span class="info-tooltip">If checked, points will be added to the redeemed total. If unchecked, points will be removed from total earned instead.</span></span></span>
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
  // Clear pending timers so a fresh error resets instantly.
  clearTimeout(errorEl._fadeTimeout);
  clearTimeout(errorEl._hideTimeout);
  errorEl.classList.remove("fading", "shake");
  errorEl.style.display = "none";
  errorEl.textContent = msg;
  void errorEl.offsetWidth;
  errorEl.style.display = "block";
  void errorEl.offsetWidth;
  errorEl.classList.add("shake");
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

function openDeleteModal(id) {
  const { name } = findMember(id);
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.id = "modal-overlay";
  overlay.innerHTML = `
    <div class="modal">
      <h3>Delete Member</h3>
      <p style="color: var(--text-dim); font-size: 14px; margin-bottom: 8px;">
        Are you sure you want to deactivate <strong style="color: var(--text);">${esc(name)}</strong>?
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

function reactivateMember(id) {
  const { name } = findMember(id);
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.id = "modal-overlay";
  overlay.innerHTML = `
    <div class="modal">
      <h3>Reactivate Member</h3>
      <p style="color: var(--text-dim); font-size: 14px; margin-bottom: 8px;">
        Reactivate <strong style="color: var(--text);">${esc(name)}</strong>?
      </p>
      <p style="color: var(--text-dim); font-size: 13px;">Their wallet pass will be restored. If they deleted the pass from their phone, they will need to re-download it by logging in with their email.</p>
      <div class="modal-actions">
        <button class="btn-cancel" onclick="closeModal()">Cancel</button>
        <button class="btn-save" onclick="confirmReactivate('${id}')">Reactivate</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeModal();
  });
}

async function confirmReactivate(id) {
  try {
    const res = await apiFetch("/admin/api/members/" + id + "/reactivate", { method: "POST" });
    if (!res.ok) {
      const d = await res.json();
      return showToast(d.error, "error");
    }
    closeModal();
    showToast("Member reactivated", "success");
    loadMembers();
  } catch {
    showToast("Failed to reactivate member", "error");
  }
}
