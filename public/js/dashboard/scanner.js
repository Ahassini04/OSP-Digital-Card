"use strict";

// ──────────────────────────────────────────────────────────
// Scanner panel — QR camera, scan flow, add/redeem actions.
// ──────────────────────────────────────────────────────────

let scanner = null;
let scannedMemberId = null;

function startScanner() {
  const btn = document.getElementById("btn-scan");
  const resultEl = document.getElementById("scan-result");
  const memberInfo = document.getElementById("scan-member-info");
  resultEl.className = "scan-result";
  resultEl.style.display = "none";
  memberInfo.style.display = "none";

  if (scanner) {
    scanner.stop().then(() => { scanner = null; });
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
          } else if (res.status === 410) {
            resultEl.className = "scan-result deactivated";
            resultEl.style.display = "block";
            resultEl.innerHTML = `
              <h3>Wallet Deactivated</h3>
              <p>This member's loyalty card has been deactivated.</p>
              <p style="margin-top:8px; font-size:12px;">To reactivate, go to <strong>Members → Deactivated</strong> and click the reactivate button. If the member deleted the pass from their phone, they will need to re-download it by logging in with their email.</p>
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
