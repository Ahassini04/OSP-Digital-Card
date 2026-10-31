"use strict";

// ──────────────────────────────────────────────────────────
// Core utilities + tab switching, shared by every panel.
// All other dashboard scripts depend on this, so it loads first.
// ──────────────────────────────────────────────────────────

// ── Utilities ──

function esc(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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

// 401 → bounce to login. Used everywhere instead of bare fetch().
async function apiFetch(url, options) {
  const res = await fetch(url, options);
  if (res.status === 401) {
    window.location.href = "/admin/login";
    throw new Error("Session expired");
  }
  return res;
}

function closeModal() {
  const m = document.getElementById("modal-overlay");
  if (m) m.remove();
}

function copyVar(el) {
  navigator.clipboard.writeText(el.textContent).then(() => {
    showToast("Copied " + el.textContent, "success");
  });
}

async function logout() {
  await fetch("/admin/api/logout", { method: "POST" });
  window.location.href = "/admin/login";
}

// Reload member data when the user comes back to the tab.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    loadMembers();
  }
});

// Position .pending-tooltip / .info-tooltip with position: fixed so they
// escape clipping by .table-wrap's overflow. Flip below the trigger when
// there isn't enough room above.
function positionTooltip(trigger) {
  const tip = trigger.querySelector(".pending-tooltip, .info-tooltip");
  if (!tip) return;
  // Reset so measurement is accurate.
  tip.style.top = "0px";
  tip.style.left = "0px";
  const tRect = trigger.getBoundingClientRect();
  const tipRect = tip.getBoundingClientRect();
  const margin = 8;
  const vw = window.innerWidth;

  let top = tRect.top - tipRect.height - margin;
  if (top < margin) top = tRect.bottom + margin;

  let left = tRect.left + tRect.width / 2 - tipRect.width / 2;
  if (left < margin) left = margin;
  if (left + tipRect.width > vw - margin) left = vw - margin - tipRect.width;

  tip.style.top = top + "px";
  tip.style.left = left + "px";
}

document.addEventListener(
  "mouseover",
  (e) => {
    const trigger = e.target.closest(".pending-trigger, .info-trigger");
    if (trigger) positionTooltip(trigger);
  },
  true
);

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
    // Stop scanner when leaving the scanner tab
    if (typeof scanner !== "undefined" && scanner) {
      scanner.stop().then(() => { scanner = null; });
      const btn = document.getElementById("btn-scan");
      if (btn) btn.textContent = "Start Scanner";
    }
    if (tab.dataset.panel === "stats") loadStats();
  });
});

moveTabIndicator(document.querySelector(".tab.active"));
