"use strict";

// ──────────────────────────────────────────────────────────
// Stats panel — Chart.js charts + activity feed.
// Also owns the small Invite QR panel (single function).
// ──────────────────────────────────────────────────────────

let statsCharts = {};
let statsLoaded = false;

const chartColors = {
  teal: "rgba(48, 200, 208, 1)",
  tealFade: "rgba(48, 200, 208, 0.15)",
  blue: "rgba(26, 120, 160, 1)",
  blueFade: "rgba(26, 120, 160, 0.15)",
  yellow: "rgba(241, 196, 15, 1)",
  yellowFade: "rgba(241, 196, 15, 0.15)",
  purple: "rgba(167, 139, 250, 1)",
  purpleFade: "rgba(167, 139, 250, 0.15)",
  green: "rgba(52, 211, 153, 1)",
  greenFade: "rgba(52, 211, 153, 0.15)",
  red: "rgba(255, 107, 107, 1)",
  redFade: "rgba(255, 107, 107, 0.15)",
  grid: "rgba(255, 255, 255, 0.06)",
  textDim: "rgba(255, 255, 255, 0.45)",
};

const chartDefaults = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: {
    legend: {
      labels: { color: chartColors.textDim, font: { size: 11 }, boxWidth: 12, padding: 16 }
    },
    tooltip: {
      backgroundColor: "#1a2a44",
      borderColor: "rgba(255, 255, 255, 0.08)",
      borderWidth: 1,
      titleColor: "#e8edf4",
      bodyColor: "rgba(255, 255, 255, 0.7)",
      padding: 10,
      cornerRadius: 10,
      titleFont: { size: 13, weight: "600" },
      bodyFont: { size: 12 },
    }
  },
  scales: {
    x: {
      ticks: { color: chartColors.textDim, font: { size: 11 } },
      grid: { color: chartColors.grid },
      border: { color: chartColors.grid }
    },
    y: {
      ticks: { color: chartColors.textDim, font: { size: 11 }, precision: 0 },
      grid: { color: chartColors.grid },
      border: { color: chartColors.grid },
      beginAtZero: true
    }
  }
};

function destroyCharts() {
  Object.values(statsCharts).forEach(c => c.destroy());
  statsCharts = {};
}

function getMonthLabel(dateStr) {
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

function getDayLabel(dateStr) {
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

async function loadStats() {
  const grids = document.querySelectorAll("#panel-stats .stats-grid");
  if (!statsLoaded) {
    grids.forEach(g => g.style.opacity = "0");
    const loader = document.getElementById("stats-loader");
    if (loader) loader.style.display = "flex";
  }
  try {
    const res = await apiFetch("/admin/api/stats");
    const { members, events } = await res.json();

    if (!members.length && !events.length) {
      document.querySelector("#panel-stats .stats-grid").innerHTML =
        '<div class="card stats-card" style="grid-column:1/-1"><div class="stats-empty">No data yet. Add members and start earning points to see stats.</div></div>';
      grids.forEach(g => g.style.opacity = "1");
      const loader = document.getElementById("stats-loader");
      if (loader) loader.style.display = "none";
      return;
    }

    destroyCharts();
    renderGrowthChart(members);
    renderPointsOverview(members);
    renderActivityChart(events);
    renderTopMembers(members);
    renderActivityFeed(members, events);
    statsLoaded = true;
    grids.forEach(g => { g.style.opacity = "1"; g.style.transition = "opacity 0.3s"; });
    const loader = document.getElementById("stats-loader");
    if (loader) loader.style.display = "none";
  } catch (e) {
    console.error("Stats load error:", e);
    grids.forEach(g => g.style.opacity = "1");
    const loader = document.getElementById("stats-loader");
    if (loader) loader.style.display = "none";
  }
}

function renderGrowthChart(members) {
  // Build last 12 months as the fixed x-axis.
  const now = new Date();
  const last12 = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    last12.push({
      key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
      label: d.toLocaleDateString("en-US", { month: "short" }),
    });
  }

  const membersByMonth = {};
  members.forEach(m => {
    const d = new Date(m.created_at);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    membersByMonth[key] = (membersByMonth[key] || 0) + 1;
  });

  // Members who joined before the 12-month window.
  const windowStart = last12[0].key;
  let priorCount = 0;
  members.forEach(m => {
    const d = new Date(m.created_at);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    if (key < windowStart) priorCount++;
  });

  const labels = last12.map(m => m.label);
  const cumulative = [];
  let running = priorCount;
  last12.forEach((m, i) => {
    running += membersByMonth[m.key] || 0;
    cumulative[i] = running;
  });

  statsCharts.growth = new Chart(document.getElementById("chart-growth"), {
    type: "line",
    data: {
      labels,
      datasets: [{
        label: "Total Members",
        data: cumulative,
        borderColor: chartColors.teal,
        backgroundColor: chartColors.tealFade,
        fill: true,
        tension: 0.4,
        pointBackgroundColor: chartColors.teal,
        pointRadius: 4,
        pointHoverRadius: 6,
        borderWidth: 2,
      }]
    },
    options: {
      ...chartDefaults,
      plugins: { ...chartDefaults.plugins, legend: { display: false } }
    }
  });
}

function renderPointsOverview(members) {
  const totalRedeemed = members.reduce((s, m) => s + m.total_points_redeemed, 0);
  const totalActive = members.reduce((s, m) => s + m.points_balance, 0);

  statsCharts.points = new Chart(document.getElementById("chart-points"), {
    type: "doughnut",
    data: {
      labels: ["Active Points", "Redeemed Points"],
      datasets: [{
        data: [totalActive, totalRedeemed],
        backgroundColor: [chartColors.teal, chartColors.yellow],
        borderColor: ["rgba(48, 200, 208, 0.3)", "rgba(241, 196, 15, 0.3)"],
        borderWidth: 2,
        hoverOffset: 8,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "65%",
      plugins: {
        ...chartDefaults.plugins,
        legend: {
          position: "bottom",
          labels: { color: chartColors.textDim, font: { size: 12 }, padding: 20, boxWidth: 12 }
        },
        tooltip: chartDefaults.plugins.tooltip
      }
    }
  });
}

function renderActivityChart(events) {
  // Group events by day for the last 30 days.
  const now = new Date();
  const days = {};
  for (let i = 29; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    days[d.toISOString().slice(0, 10)] = { earned: 0, redeemed: 0 };
  }

  events.forEach(e => {
    const day = e.created_at.slice(0, 10);
    if (days[day]) {
      if (e.event_type === "earn" || e.event_type === "admin_adjust_add") {
        days[day].earned += e.points;
      } else {
        days[day].redeemed += e.points;
      }
    }
  });

  const labels = Object.keys(days).map(d => getDayLabel(d));
  const earned = Object.values(days).map(d => d.earned);
  const redeemed = Object.values(days).map(d => d.redeemed);

  statsCharts.activity = new Chart(document.getElementById("chart-activity"), {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: "Earned",
          data: earned,
          backgroundColor: chartColors.tealFade,
          borderColor: chartColors.teal,
          borderWidth: 1,
          borderRadius: 4,
        },
        {
          label: "Redeemed",
          data: redeemed,
          backgroundColor: chartColors.yellowFade,
          borderColor: chartColors.yellow,
          borderWidth: 1,
          borderRadius: 4,
        }
      ]
    },
    options: {
      ...chartDefaults,
      scales: {
        ...chartDefaults.scales,
        x: {
          ...chartDefaults.scales.x,
          ticks: { ...chartDefaults.scales.x.ticks, maxTicksLimit: 10, maxRotation: 0 }
        }
      }
    }
  });
}

function renderTopMembers(members) {
  const sorted = [...members].sort((a, b) => b.total_points_earned - a.total_points_earned).slice(0, 5);
  const labelColors = sorted.map(m => m.voided ? "#ff6b6b" : chartColors.textDim);

  statsCharts.topMembers = new Chart(document.getElementById("chart-top-members"), {
    type: "bar",
    data: {
      labels: sorted.map(m => m.name.split(" ")[0]),
      datasets: [
        {
          label: "Earned",
          data: sorted.map(m => m.total_points_earned),
          backgroundColor: chartColors.tealFade,
          borderColor: chartColors.teal,
          borderWidth: 1,
          borderRadius: 4,
        },
        {
          label: "Redeemed",
          data: sorted.map(m => m.total_points_redeemed),
          backgroundColor: chartColors.yellowFade,
          borderColor: chartColors.yellow,
          borderWidth: 1,
          borderRadius: 4,
        }
      ]
    },
    options: {
      ...chartDefaults,
      indexAxis: "y",
      scales: {
        x: { ...chartDefaults.scales.x, beginAtZero: true },
        y: {
          ...chartDefaults.scales.y,
          grid: { display: false },
          ticks: { color: labelColors, font: { size: 11 } }
        }
      }
    }
  });
}

function renderActivityFeed(members, events) {
  const feed = document.getElementById("activity-feed");

  const memberMap = {};
  members.forEach(m => { memberMap[m.id] = m; });

  function memberLabel(id) {
    const m = memberMap[id];
    if (!m) return '<strong>Unknown</strong>';
    const name = esc(m.name);
    if (m.voided) return `<strong class="deactivated-name">${name}</strong>`;
    return `<strong>${name}</strong>`;
  }

  const items = [];

  members.forEach(m => {
    const label = m.voided
      ? `<strong class="deactivated-name">${esc(m.name)}</strong>`
      : `<strong>${esc(m.name)}</strong>`;
    items.push({
      type: "join",
      text: `${label} joined the loyalty program`,
      time: new Date(m.created_at),
    });
  });

  events.forEach(e => {
    const name = memberLabel(e.customer_id);
    let type, text;
    if (e.event_type === "earn") {
      type = "earn";
      text = `${name} earned <strong>+${e.points}</strong> points`;
    } else if (e.event_type === "redeem") {
      type = "redeem";
      text = `${name} redeemed <strong>${e.points}</strong> points`;
    } else if (e.event_type === "admin_adjust_add") {
      type = "adjust";
      text = `${name} — admin added <strong>+${e.points}</strong> points`;
    } else if (e.event_type === "admin_adjust_subtract") {
      type = "adjust";
      text = `${name} — admin removed <strong>${e.points}</strong> points`;
    } else if (e.event_type === "deactivate") {
      type = "deactivate";
      text = `${name} was deactivated`;
    } else if (e.event_type === "reactivate") {
      type = "join";
      text = `${name} was reactivated`;
    } else {
      type = "adjust";
      text = `${name} — <strong>${e.points}</strong> points adjusted`;
    }
    items.push({ type, text, time: new Date(e.created_at) });
  });

  items.sort((a, b) => b.time - a.time);

  if (!items.length) {
    feed.innerHTML = '<div class="stats-empty">No activity yet.</div>';
    return;
  }

  feed.innerHTML = items.slice(0, 30).map(item => `
    <div class="activity-item">
      <div class="activity-dot ${item.type}"></div>
      <div class="activity-text">${item.text}</div>
      <div class="activity-time">${timeAgo(item.time)}</div>
    </div>
  `).join("");
}

// ── Invite QR (sits in the Invite tab) ──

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
