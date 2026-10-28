"use strict";

// ──────────────────────────────────────────────────────────
// Wallet Design panel — gate, editor form, dynamic fields,
// image upload/removal, wallet preview rendering, secondary
// field fit-to-row, save & push.
//
// Loaded last; runs the dashboard's bootstrap calls
// (loadMembers + generateInviteQR) at the bottom.
// ──────────────────────────────────────────────────────────

let designPassword = "";
let designData = {};
let currentImageType = "strip";
let showingBack = false;

// Images staged locally; uploaded to the server only when "Save & Push" is clicked.
const pendingImages = { logo: null, icon: null, strip: null };

// Image types staged for deletion; applied on "Save & Push".
const pendingDeletes = new Set();

// Apple Wallet field limits for storeCard.
const FIELD_LIMITS = { header: 2, secondary: 4, back: 10 };

// Sample data for preview template resolution.
const sampleMember = {
  name: "Mohamed Ahmed",
  email: "mohamed@example.com",
  points_balance: "42",
  total_points_earned: "120",
  total_points_redeemed: "78",
};

function resolvePreviewTemplate(tpl) {
  if (!tpl) return "";
  return tpl
    .replace(/\{\{name\}\}/g, sampleMember.name)
    .replace(/\{\{email\}\}/g, sampleMember.email)
    .replace(/\{\{points_balance\}\}/g, sampleMember.points_balance)
    .replace(/\{\{total_points_earned\}\}/g, sampleMember.total_points_earned)
    .replace(/\{\{total_points_redeemed\}\}/g, sampleMember.total_points_redeemed);
}

// ── Gate ──

function unlockDesign() {
  const pwd = document.getElementById("design-password").value;
  if (!pwd) return showDesignGateError("Password is required");
  designPassword = pwd;
  loadDesignEditor(pwd);
}

function showDesignGateError(msg) {
  const el = document.getElementById("design-gate-error");
  el.textContent = msg;
  el.style.display = "block";
  el.classList.remove("shake");
  void el.offsetWidth;
  el.classList.add("shake");
  setTimeout(() => { el.style.display = "none"; }, 3000);
}

async function loadDesignEditor(pwd) {
  try {
    const check = await apiFetch("/admin/api/wallet-design/verify-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: pwd }),
    });
    if (!check.ok) return showDesignGateError("Incorrect password");

    const res = await apiFetch("/admin/api/wallet-design");
    if (!res.ok) return showDesignGateError("Failed to load design");
    const design = await res.json();

    designData = design;
    document.getElementById("design-gate").style.display = "none";
    document.getElementById("design-editor").style.display = "block";

    // Colors
    const bgHex = rgbToHex(design.background_color);
    const fgHex = rgbToHex(design.foreground_color);
    const labelHex = rgbToHex(design.label_color);
    setColorField("design-bg-color", "design-bg-hex", bgHex);
    setColorField("design-fg-color", "design-fg-hex", fgHex);
    setColorField("design-label-color", "design-label-hex", labelHex);

    // Card info
    document.getElementById("design-org-name").value = design.organization_name || "";
    document.getElementById("design-description").value = design.description || "";
    document.getElementById("design-logo-text").value = design.logo_text || "";

    // Push notification message — derived from any header field's changeMessage
    const existingPushMsg = (design.header_fields || []).find(f => f.changeMessage)?.changeMessage || "";
    document.getElementById("design-push-message").value = existingPushMsg;

    // Dynamic fields
    renderFieldsList("header", design.header_fields || []);
    renderFieldsList("secondary", design.secondary_fields || []);
    renderFieldsList("back", design.back_fields || []);
    updateAddFieldButtons();

    currentImageType = "strip";
    setImageType("strip", true);

    setupImageDragDrop();
    updateDesignPreview();
  } catch {
    showDesignGateError("Failed to load design");
  }
}

// ── Color helpers ──

function rgbToHex(rgbStr) {
  if (!rgbStr) return "#000000";
  if (rgbStr.startsWith("#")) return rgbStr;
  const m = rgbStr.match(/(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (!m) return "#000000";
  return "#" + [m[1], m[2], m[3]].map(c => parseInt(c).toString(16).padStart(2, "0")).join("");
}

function hexToRgb(hex) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgb(${r}, ${g}, ${b})`;
}

// ── Dynamic field rendering ──

function renderFieldsList(type, fields) {
  const list = document.getElementById(type + "-fields-list");
  list.innerHTML = "";
  fields.forEach((f, i) => list.appendChild(createFieldCard(type, f, i)));
}

function createFieldCard(type, field, idx) {
  const card = document.createElement("div");
  card.className = "dynamic-field-card";
  card.dataset.type = type;
  card.dataset.idx = idx;

  const isBack = type === "back";

  card.innerHTML = `
    <button class="btn-remove-field" onclick="removeField('${type}', ${idx})" title="Remove">&times;</button>
    <div class="field-row">
      <div class="form-group">
        <label>Key</label>
        <input type="text" class="form-input field-key" value="${esc(field.key || "")}" placeholder="unique_key" oninput="updateDesignPreview()">
      </div>
      <div class="form-group">
        <label>Label</label>
        <input type="text" class="form-input field-label" value="${esc(field.label || "")}" placeholder="LABEL" oninput="updateDesignPreview()">
      </div>
    </div>
    <div class="field-row full">
      <div class="form-group">
        <label>Value ${!isBack ? '<span class="field-hint">(use {{template}} vars)</span>' : ""}</label>
        ${isBack
          ? `<textarea class="form-input field-value" rows="3" oninput="updateDesignPreview()">${esc(field.value || "")}</textarea>`
          : `<input type="text" class="form-input field-value" value="${esc(field.value || "")}" placeholder="{{points_balance}}" oninput="updateDesignPreview()">`
        }
      </div>
    </div>
  `;
  return card;
}

function addField(type) {
  const list = document.getElementById(type + "-fields-list");
  const max = FIELD_LIMITS[type] || 10;
  if (list.children.length >= max) return;
  const idx = list.children.length;
  const defaults = { key: "field_" + idx, label: "", value: "" };
  list.appendChild(createFieldCard(type, defaults, idx));
  updateAddFieldButtons();
  updateDesignPreview();
}

function removeField(type, idx) {
  const list = document.getElementById(type + "-fields-list");
  if (list.children[idx]) {
    list.children[idx].remove();
    Array.from(list.children).forEach((card, i) => { card.dataset.idx = i; });
  }
  updateAddFieldButtons();
  updateDesignPreview();
}

function updateAddFieldButtons() {
  ["header", "secondary", "back"].forEach(type => {
    const list = document.getElementById(type + "-fields-list");
    const btn = document.getElementById("btn-add-" + type);
    if (!btn || !list) return;
    const max = FIELD_LIMITS[type] || 10;
    const atLimit = list.children.length >= max;
    btn.disabled = atLimit;
    btn.style.opacity = atLimit ? "0.4" : "1";
    btn.style.pointerEvents = atLimit ? "none" : "auto";
    btn.textContent = atLimit ? `Max ${max} reached` : `+ Add ${type.charAt(0).toUpperCase() + type.slice(1)} Field`;
  });
}

function collectFields(type) {
  const list = document.getElementById(type + "-fields-list");
  return Array.from(list.children).map(card => ({
    key: card.querySelector(".field-key").value.trim() || "field_" + card.dataset.idx,
    label: card.querySelector(".field-label").value,
    value: card.querySelector(".field-value").value,
  }));
}

// ── Image upload ──

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = e => resolve(e.target.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// Convert any image (jpg/webp/gif/png) to a PNG data URL via canvas.
// Apple Wallet only accepts PNG, so we always normalize before upload.
async function fileToPngDataUrl(file) {
  const dataUrl = await readFileAsDataURL(file);
  if (file.type === "image/png") return dataUrl;
  const img = await new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = dataUrl;
  });
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  canvas.getContext("2d").drawImage(img, 0, 0);
  return canvas.toDataURL("image/png");
}

async function processImageFile(imageType, file) {
  if (!file || !file.type.startsWith("image/")) {
    showToast("Please drop an image file", "error");
    return;
  }
  let pngDataUrl;
  try {
    pngDataUrl = await fileToPngDataUrl(file);
  } catch {
    showToast("Could not read image", "error");
    return;
  }

  pendingImages[imageType] = pngDataUrl;

  // Cancel any staged deletion for this type
  if (pendingDeletes.has(imageType)) {
    pendingDeletes.delete(imageType);
    const removeBtn = document.getElementById("btn-remove-" + imageType);
    if (removeBtn) {
      removeBtn.innerHTML = REMOVE_BTN_REMOVE_HTML;
      removeBtn.classList.remove("undo");
      removeBtn.setAttribute("onclick", `stageImageRemoval('${imageType}')`);
    }
  }

  // Update local preview immediately.
  const previewEl = document.getElementById("img-preview-" + imageType);
  if (previewEl) { previewEl.src = pngDataUrl; previewEl.style.display = ""; }
  if (imageType === "logo") {
    const walletLogo = document.getElementById("preview-logo-img");
    if (walletLogo) { walletLogo.src = pngDataUrl; walletLogo.style.display = ""; }
  }
  if (imageType === "strip") {
    document.getElementById("img-preview-main").src = pngDataUrl;
    document.getElementById("img-preview-main").style.display = "";
    document.getElementById("main-image-placeholder").style.display = "none";
    document.getElementById("main-image-hint").style.display = "";
    const stripImg = document.getElementById("preview-strip-img");
    stripImg.src = pngDataUrl;
    stripImg.style.display = "";
    document.getElementById("preview-strip-area").className = "wallet-strip-area visible";
  }

  // Show the clear button so the user can undo before saving.
  const clearBtn = document.getElementById("btn-clear-" + imageType);
  if (clearBtn) clearBtn.classList.add("visible");

  markTestQRStale();
}

function clearPendingImage(imageType) {
  pendingImages[imageType] = null;
  const clearBtn = document.getElementById("btn-clear-" + imageType);
  if (clearBtn) clearBtn.classList.remove("visible");

  // Revert the local preview to what's on the server (cache-bust to force reload).
  const bust = "?t=" + Date.now();
  if (imageType === "strip") {
    setImageType("strip", false);
  } else {
    const src = `/assets/pass/${imageType}@2x.png${bust}`;
    const previewEl = document.getElementById("img-preview-" + imageType);
    if (previewEl) { previewEl.src = src; previewEl.style.display = ""; }
    if (imageType === "logo") {
      const walletLogo = document.getElementById("preview-logo-img");
      if (walletLogo) { walletLogo.src = src; walletLogo.style.display = ""; }
    }
  }
  markTestQRStale();
}

// Material Symbols glyphs swapped into the Remove ↔ Undo button on toggle.
const REMOVE_BTN_REMOVE_HTML =
  '<span class="material-symbols-outlined" aria-hidden="true">delete</span>' +
  '<span>Remove</span>';

const REMOVE_BTN_UNDO_HTML =
  '<span class="material-symbols-outlined" aria-hidden="true">undo</span>' +
  '<span>Undo</span>';

function stageImageRemoval(imageType) {
  // Cancel any pending upload for this type.
  if (pendingImages[imageType]) {
    pendingImages[imageType] = null;
    const clearBtn = document.getElementById("btn-clear-" + imageType);
    if (clearBtn) clearBtn.classList.remove("visible");
  }
  pendingDeletes.add(imageType);

  if (imageType === "logo") {
    const previewEl = document.getElementById("img-preview-logo");
    if (previewEl) previewEl.style.display = "none";
    const walletLogo = document.getElementById("preview-logo-img");
    if (walletLogo) walletLogo.style.display = "none";
  } else if (imageType === "icon") {
    const previewEl = document.getElementById("img-preview-icon");
    if (previewEl) previewEl.style.display = "none";
  } else if (imageType === "strip") {
    document.getElementById("img-preview-main").style.display = "none";
    document.getElementById("main-image-placeholder").style.display = "flex";
    document.getElementById("main-image-hint").style.display = "none";
    document.getElementById("preview-strip-area").className = "wallet-strip-area";
  }

  const removeBtn = document.getElementById("btn-remove-" + imageType);
  if (removeBtn) {
    removeBtn.innerHTML = REMOVE_BTN_UNDO_HTML;
    removeBtn.classList.add("undo");
    removeBtn.setAttribute("onclick", `unstageImageRemoval('${imageType}')`);
  }
  markTestQRStale();
}

function unstageImageRemoval(imageType) {
  pendingDeletes.delete(imageType);
  const bust = "?t=" + Date.now();

  if (imageType === "logo") {
    const src = `/assets/pass/logo@2x.png${bust}`;
    const previewEl = document.getElementById("img-preview-logo");
    if (previewEl) { previewEl.src = src; previewEl.style.display = ""; }
    const walletLogo = document.getElementById("preview-logo-img");
    if (walletLogo) { walletLogo.src = src; walletLogo.style.display = ""; }
  } else if (imageType === "icon") {
    const src = `/assets/pass/icon@2x.png${bust}`;
    const previewEl = document.getElementById("img-preview-icon");
    if (previewEl) { previewEl.src = src; previewEl.style.display = ""; }
  } else if (imageType === "strip") {
    setImageType("strip", false);
  }

  const removeBtn = document.getElementById("btn-remove-" + imageType);
  if (removeBtn) {
    removeBtn.innerHTML = REMOVE_BTN_REMOVE_HTML;
    removeBtn.classList.remove("undo");
    removeBtn.setAttribute("onclick", `stageImageRemoval('${imageType}')`);
  }
  markTestQRStale();
}

function handleImageUpload(imageType, input) {
  const file = input.files[0];
  if (!file) return;
  processImageFile(imageType, file);
  input.value = "";
}

function handleMainImageUpload(input) {
  handleImageUpload("strip", input);
}

// Drag & drop wiring — attached once when the editor first opens.
function setupImageDragDrop() {
  const targets = [
    { boxId: "upload-logo", imageType: "logo" },
    { boxId: "upload-icon", imageType: "icon" },
    { boxId: "upload-main-image", imageType: "strip" },
  ];
  targets.forEach(({ boxId, imageType }) => {
    const box = document.getElementById(boxId);
    if (!box || box.dataset.dragWired) return;
    box.dataset.dragWired = "1";
    box.addEventListener("dragover", e => {
      e.preventDefault();
      box.classList.add("drag-over");
    });
    box.addEventListener("dragleave", () => {
      box.classList.remove("drag-over");
    });
    box.addEventListener("drop", e => {
      e.preventDefault();
      box.classList.remove("drag-over");
      const file = e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) processImageFile(imageType, file);
    });
  });
}

function setImageType(_type, skipPreview) {
  currentImageType = "strip";

  const stripArea = document.getElementById("preview-strip-area");
  const stripImg = document.getElementById("preview-strip-img");
  const uploadImg = document.getElementById("img-preview-main");
  const placeholder = document.getElementById("main-image-placeholder");
  const hint = document.getElementById("main-image-hint");

  const imgSrc = "/assets/pass/strip@2x.png";

  // Probe for the image with a temp Image; show or hide based on availability.
  const testImg = new Image();
  testImg.onload = function() {
    uploadImg.src = imgSrc;
    uploadImg.style.display = "";
    placeholder.style.display = "none";
    hint.style.display = "";
    stripImg.src = imgSrc;
    stripImg.style.display = "";
    stripArea.className = "wallet-strip-area visible";
  };
  testImg.onerror = function() {
    uploadImg.style.display = "none";
    placeholder.style.display = "flex";
    hint.style.display = "none";
    stripArea.className = "wallet-strip-area";
  };
  testImg.src = imgSrc;

  if (!skipPreview) updateDesignPreview();
}

// ── Preview side toggle ──

function togglePreviewSide() {
  showingBack = !showingBack;
  document.getElementById("wallet-preview").style.display = showingBack ? "none" : "block";
  document.getElementById("wallet-preview-back").style.display = showingBack ? "block" : "none";
}

// ── Test pass QR ──

let testQRGenerated = false;
let testPlatform = "apple";

const TEST_PLATFORM_TEXT = {
  apple: {
    desc: "Scan with your iPhone to download a test pass with the current editor design.",
    hint: "Scan to download test pass to your phone",
  },
  google: {
    desc: "Scan with an Android phone to add a sample Google Wallet card with the current editor design.",
    hint: "Scan with an Android phone to add the test card",
  },
};

// Switching phone type invalidates the current QR, which points at the
// other platform's test card.
function setTestPlatform(platform) {
  if (platform === testPlatform) return;
  testPlatform = platform;
  document.querySelectorAll(".test-pass-platform button").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.platform === platform);
  });
  document.getElementById("test-pass-desc").textContent = TEST_PLATFORM_TEXT[platform].desc;
  document.getElementById("test-pass-qr").innerHTML = "";
  document.getElementById("test-pass-hint").style.display = "none";
  const btn = document.getElementById("btn-test-pass");
  btn.textContent = "Generate Test QR";
  btn.classList.remove("stale");
  testQRGenerated = false;
}

function markTestQRStale() {
  if (!testQRGenerated) return;
  const btn = document.getElementById("btn-test-pass");
  btn.textContent = "Regenerate Test QR";
  btn.classList.add("stale");
  const hint = document.getElementById("test-pass-hint");
  hint.textContent = "Design changed — regenerate to test latest version";
  hint.style.display = "";
}

async function generateTestPassQR() {
  const container = document.getElementById("test-pass-qr");
  const hint = document.getElementById("test-pass-hint");
  const btn = document.getElementById("btn-test-pass");
  container.innerHTML = '<p style="color: var(--text-dim); font-size: 12px;">Generating...</p>';

  try {
    const res = await apiFetch("/admin/api/wallet-design/test-pass-qr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: designPassword, design: getCurrentDesign(), platform: testPlatform }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || "Failed to generate QR.");
    }

    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    container.innerHTML = "";
    const img = document.createElement("img");
    img.src = url;
    img.alt = "Test Pass QR Code";
    img.width = 180;
    img.height = 180;
    img.style.borderRadius = "10px";
    container.appendChild(img);

    hint.textContent = TEST_PLATFORM_TEXT[testPlatform].hint;
    hint.style.display = "";
    btn.textContent = "Generate Test QR";
    btn.classList.remove("stale");
    testQRGenerated = true;
  } catch (err) {
    container.innerHTML = "";
    const msg = document.createElement("p");
    msg.style.cssText = "color: var(--text-dim); font-size: 12px;";
    msg.textContent = err.message;
    container.appendChild(msg);
    hint.style.display = "none";
  }
}

// ──────────────────────────────────────────────────────────
// Secondary-row fit-to-width (Apple Wallet style).
//
// Layout priority (CSS + JS together):
//   1. Values at maxCqw, fields naturally sized.
//   2. CSS `justify-content: space-between` distributes leftover
//      space as inter-field padding when the row is narrower than
//      the container.
//   3. Inter-field padding never drops below `minGapCqw` (CSS `gap`
//      is the floor).
//   4. If even at the min gap the row would overflow, binary-search
//      the largest value font-size where the row fits.
//
// JS only owns step 4 — CSS handles steps 1–3 natively.
// ──────────────────────────────────────────────────────────

function fitSecondaryRow(container, maxCqw, minCqw, minGapCqw) {
  const fields = container.querySelectorAll(".wallet-field");
  const values = container.querySelectorAll(".wallet-field-value");
  if (!fields.length || !values.length) return;

  const containerW = container.clientWidth;
  if (containerW === 0) return;

  // Pin the min gap (CSS already sets it; explicit assignment guards against drift).
  container.style.gap = minGapCqw + "cqw";
  const minGapPx =
    parseFloat(getComputedStyle(container).columnGap || "0") || 0;
  const totalMinGap = minGapPx * (fields.length - 1);

  // getBoundingClientRect gives sub-pixel precision; offsetWidth rounds to
  // int and was causing Phase A to false-positive on close-fit cases.
  const naturalAt = (sizeCqw) => {
    for (const v of values) v.style.fontSize = sizeCqw + "cqw";
    let total = 0;
    for (const f of fields) total += f.getBoundingClientRect().width;
    return total;
  };

  // Phase A: max font + min_gap floor fits → done.
  if (naturalAt(maxCqw) + totalMinGap <= containerW) return;

  // Phase B: shrink font until natural + min_gap*(N-1) <= container.
  let lo = minCqw, hi = maxCqw;
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    if (naturalAt(mid) + totalMinGap <= containerW) lo = mid; else hi = mid;
  }
  for (const v of values) v.style.fontSize = lo + "cqw";
}

function fitAllPassFields(previewCard) {
  if (!previewCard) return;
  if (previewCard.clientWidth === 0) return; // panel still hidden — observer will retry
  const secContainer = previewCard.querySelector("#preview-secondary-fields");
  if (!secContainer) return;
  fitSecondaryRow(secContainer, 6.5, 3.75, 2.17);
}

// The design tab is hidden on initial load, so cqw resolves to 0 and the
// first fit pass measures nothing. ResizeObserver re-runs the fit the
// moment the card actually has a width (and on any later resize).
let __cardResizeObserver = null;
function observeCardForFit() {
  if (__cardResizeObserver || !window.ResizeObserver) return;
  const card = document.getElementById("wallet-preview");
  if (!card) return;
  __cardResizeObserver = new ResizeObserver(() => fitAllPassFields(card));
  __cardResizeObserver.observe(card);
}
observeCardForFit();

// ── Main preview updater ──

// Sync helpers for the color hex inputs and swatches (used by updateDesignPreview).

function syncHexInput(id, hex) {
  const el = document.getElementById(id);
  if (!el || el === document.activeElement) return;
  const upper = hex.toUpperCase();
  if (el.value.toUpperCase() !== upper) el.value = upper;
  el.classList.remove("invalid");
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

// Programmatically apply a hex value to all three places: the hidden color
// input (source of truth for save/load), the visible hex text input, and the
// trigger swatch's CSS color var. Used by loadDesign and the typed-hex-input
// listener below.
function setColorField(colorInputId, hexInputId, hex) {
  const colorInput = document.getElementById(colorInputId);
  const hexInput = document.getElementById(hexInputId);
  if (colorInput) colorInput.value = hex.toLowerCase();
  if (hexInput && hexInput !== document.activeElement) hexInput.value = hex.toUpperCase();
  const swatch = document.querySelector(
    `.cp-swatch[data-color-input="${colorInputId}"]`
  );
  if (swatch && window.ColorPicker) window.ColorPicker.setSwatchColor(swatch, hex);
}

function wireHexInput(colorInputId, hexInputId) {
  const hexInput = document.getElementById(hexInputId);
  const colorInput = document.getElementById(colorInputId);
  if (!hexInput || !colorInput) return;

  // Typed hex → validate, propagate to hidden color input + swatch +
  // open picker if any. Also refreshes the wallet preview.
  hexInput.addEventListener("input", () => {
    let v = hexInput.value.trim();
    if (v && !v.startsWith("#")) v = "#" + v;
    if (HEX_RE.test(v)) {
      hexInput.classList.remove("invalid");
      colorInput.value = v.toLowerCase();
      const swatch = document.querySelector(
        `.cp-swatch[data-color-input="${colorInputId}"]`
      );
      if (swatch && window.ColorPicker) window.ColorPicker.setSwatchColor(swatch, v);
      updateDesignPreview();
    } else {
      hexInput.classList.add("invalid");
    }
  });

  // On blur, snap-back to a valid value if the user left junk.
  hexInput.addEventListener("blur", () => {
    if (!HEX_RE.test(hexInput.value.trim())) {
      hexInput.value = colorInput.value.toUpperCase();
      hexInput.classList.remove("invalid");
    }
  });
}

wireHexInput("design-bg-color", "design-bg-hex");
wireHexInput("design-fg-color", "design-fg-hex");
wireHexInput("design-label-color", "design-label-hex");

function updateDesignPreview() {
  markTestQRStale();
  const bgColor = document.getElementById("design-bg-color").value;
  const fgColor = document.getElementById("design-fg-color").value;
  const labelColor = document.getElementById("design-label-color").value;

  // Sync hex text inputs (skip when the input is currently focused so the
  // user's typing isn't overwritten mid-edit). Pickr's swatch updates itself.
  syncHexInput("design-bg-hex", bgColor);
  syncHexInput("design-fg-hex", fgColor);
  syncHexInput("design-label-hex", labelColor);

  // Front of card colors
  const preview = document.getElementById("wallet-preview");
  preview.style.backgroundColor = bgColor;
  preview.style.color = fgColor;

  // Back of card colors
  const backPreview = document.getElementById("wallet-preview-back");
  backPreview.style.backgroundColor = bgColor;
  backPreview.style.color = fgColor;

  // Logo text
  document.getElementById("preview-logo-text").textContent =
    document.getElementById("design-logo-text").value;

  // Header fields
  const headerFields = collectFields("header");
  const headerContainer = document.getElementById("preview-header-fields");
  headerContainer.innerHTML = headerFields.map(f => `
    <div class="wallet-header-field">
      <span class="wallet-label" style="color:${labelColor}">${esc(f.label)}</span>
      <span class="wallet-header-value">${esc(resolvePreviewTemplate(f.value))}</span>
    </div>
  `).join("");

  // Secondary fields
  const secFields = collectFields("secondary");
  const secContainer = document.getElementById("preview-secondary-fields");
  secContainer.innerHTML = secFields.map(f => `
    <div class="wallet-field">
      <span class="wallet-label" style="color:${labelColor}">${esc(f.label)}</span>
      <span class="wallet-field-value">${esc(resolvePreviewTemplate(f.value))}</span>
    </div>
  `).join("");
  secContainer.style.display = secFields.length ? "flex" : "none";

  // Run fit-to-row after both sections render.
  const previewCard = document.getElementById("wallet-preview");
  requestAnimationFrame(() => fitAllPassFields(previewCard));

  // Back fields
  const backFields = collectFields("back");
  const backContainer = document.getElementById("preview-back-fields");
  backContainer.innerHTML = backFields.map(f => `
    <div class="wallet-back-field">
      <div class="wallet-back-field-label" style="color:${labelColor}">${esc(f.label)}</div>
      <div class="wallet-back-field-value">${esc(resolvePreviewTemplate(f.value))}</div>
    </div>
  `).join("");

  // Barcode (always QR)
  const barcodeInner = document.getElementById("preview-barcode-inner");
  barcodeInner.innerHTML = `<div class="barcode-shape-qr"></div>`;
}

// ── Save & Push ──

function confirmSaveDesign() {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.id = "modal-overlay";
  overlay.innerHTML = `
    <div class="modal">
      <h3>Update Wallet Design</h3>
      <p style="color: var(--text-dim); font-size: 14px; margin-bottom: 8px;">
        Are you sure you want to save these changes?
      </p>
      <p style="color: var(--text-dim); font-size: 13px;">
        This will push the new design to <strong style="color: var(--text);">all users</strong> with the wallet installed. Their passes will update automatically.
      </p>
      <div class="modal-actions">
        <button class="btn-cancel" onclick="closeModal()">Cancel</button>
        <button class="btn-save" onclick="saveDesign()">Confirm & Push</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  overlay.addEventListener("click", (e) => { if (e.target === overlay) closeModal(); });
}

function getCurrentDesign() {
  const pushMsg = document.getElementById("design-push-message").value.trim();
  const headerFields = collectFields("header").map(f => pushMsg ? { ...f, changeMessage: pushMsg } : f);
  return {
    foreground_color: hexToRgb(document.getElementById("design-fg-color").value),
    background_color: hexToRgb(document.getElementById("design-bg-color").value),
    label_color: hexToRgb(document.getElementById("design-label-color").value),
    organization_name: document.getElementById("design-org-name").value,
    description: document.getElementById("design-description").value,
    logo_text: document.getElementById("design-logo-text").value,
    header_fields: headerFields,
    secondary_fields: collectFields("secondary"),
    auxiliary_fields: [],
    back_fields: collectFields("back"),
    barcode_format: "PKBarcodeFormatQR",
    image_type: currentImageType,
  };
}

async function saveDesign() {
  closeModal();
  const btn = document.getElementById("btn-save-design");
  btn.disabled = true;
  btn.textContent = "Saving...";

  // Upload any staged images first.
  for (const [imageType, pngDataUrl] of Object.entries(pendingImages)) {
    if (!pngDataUrl) continue;
    try {
      const res = await apiFetch("/admin/api/wallet-design/image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: designPassword, imageType, imageData: pngDataUrl }),
      });
      if (res.ok) {
        pendingImages[imageType] = null;
        const clearBtn = document.getElementById("btn-clear-" + imageType);
        if (clearBtn) clearBtn.classList.remove("visible");
      } else {
        const d = await res.json();
        showToast(`Image upload failed: ${d.error}`, "error");
        btn.disabled = false;
        btn.textContent = "Save & Push to All Users";
        return;
      }
    } catch {
      showToast("Failed to upload image", "error");
      btn.disabled = false;
      btn.textContent = "Save & Push to All Users";
      return;
    }
  }

  // Apply staged image deletions.
  for (const imageType of Array.from(pendingDeletes)) {
    try {
      const res = await apiFetch("/admin/api/wallet-design/image", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: designPassword, imageType }),
      });
      if (res.ok) {
        pendingDeletes.delete(imageType);
        const removeBtn = document.getElementById("btn-remove-" + imageType);
        if (removeBtn) {
          removeBtn.innerHTML = REMOVE_BTN_REMOVE_HTML;
          removeBtn.classList.remove("undo");
          removeBtn.setAttribute("onclick", `stageImageRemoval('${imageType}')`);
        }
      } else {
        const d = await res.json();
        showToast(`Image removal failed: ${d.error}`, "error");
        btn.disabled = false;
        btn.textContent = "Save & Push to All Users";
        return;
      }
    } catch {
      showToast("Failed to remove image", "error");
      btn.disabled = false;
      btn.textContent = "Save & Push to All Users";
      return;
    }
  }

  const body = { password: designPassword, ...getCurrentDesign() };

  try {
    const res = await apiFetch("/admin/api/wallet-design", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error, "error");
    } else {
      showToast(`Design saved! Pushed to ${data.devicesPushed} device${data.devicesPushed === 1 ? "" : "s"}.`, "success");
    }
  } catch {
    showToast("Failed to save design", "error");
  }

  btn.disabled = false;
  btn.textContent = "Save & Push to All Users";
}

// ──────────────────────────────────────────────────────────
// Bootstrap — runs after every other script has defined its
// functions, since this is the last script loaded.
// ──────────────────────────────────────────────────────────

loadMembers();
generateInviteQR();
