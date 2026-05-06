"use strict";

// ──────────────────────────────────────────────────────────
// Custom HSV color picker — single shared popup, attaches to
// any <button class="cp-swatch" data-color-input data-hex-input>.
// On change writes hex to:
//   - the hidden <input type="color"> referenced by data-color-input
//   - the visible hex text input referenced by data-hex-input
//   - the swatch's --cp-color CSS var (so the trigger preview updates)
// then calls window.updateDesignPreview() so the wallet preview repaints.
// Exposes window.ColorPicker.setSwatchColor(swatch, hex) for loadDesign.
// ──────────────────────────────────────────────────────────

(function () {
  const popup = document.getElementById("cp-popup");
  if (!popup) return;

  const sl = popup.querySelector('[data-cp-role="sl"]');
  const slCursor = popup.querySelector(".cp-sl-cursor");
  const hueBar = popup.querySelector('[data-cp-role="hue"]');
  const hueCursor = popup.querySelector(".cp-hue-cursor");
  const previewEl = popup.querySelector(".cp-preview");
  const hexInput = popup.querySelector(".cp-hex-input");

  // State
  let active = null; // { swatch, colorInput, hexInputEl }
  let h = 0, s = 0, v = 100; // HSV: hue 0–360, saturation/value 0–100

  // ── Color math ──

  function clamp(n, lo, hi) { return n < lo ? lo : n > hi ? hi : n; }

  function hsvToRgb(h, s, v) {
    s /= 100; v /= 100;
    const c = v * s;
    const hp = h / 60;
    const x = c * (1 - Math.abs((hp % 2) - 1));
    let r = 0, g = 0, b = 0;
    if (0 <= hp && hp < 1) [r, g, b] = [c, x, 0];
    else if (hp < 2) [r, g, b] = [x, c, 0];
    else if (hp < 3) [r, g, b] = [0, c, x];
    else if (hp < 4) [r, g, b] = [0, x, c];
    else if (hp < 5) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    const m = v - c;
    return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
  }

  function rgbToHex(r, g, b) {
    const h = (n) => n.toString(16).padStart(2, "0");
    return "#" + h(r) + h(g) + h(b);
  }

  function hexToRgb(hex) {
    const m = /^#?([a-f\d]{6})$/i.exec(hex.trim());
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d !== 0) {
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
      if (h < 0) h += 360;
    }
    const s = max === 0 ? 0 : (d / max) * 100;
    return [h, s, max * 100];
  }

  function currentHex() {
    const [r, g, b] = hsvToRgb(h, s, v);
    return rgbToHex(r, g, b);
  }

  // ── UI sync ──

  function paintUI() {
    sl.style.setProperty("--cp-hue", h);
    slCursor.style.left = s + "%";
    slCursor.style.top = (100 - v) + "%";
    hueCursor.style.left = (h / 360 * 100) + "%";
    const hex = currentHex();
    previewEl.style.setProperty("--cp-color", hex);
    if (hexInput !== document.activeElement) {
      hexInput.value = hex.toUpperCase();
    }
  }

  function emitChange() {
    if (!active) return;
    const hex = currentHex();
    active.colorInput.value = hex.toLowerCase();
    if (active.hexInputEl !== document.activeElement) {
      active.hexInputEl.value = hex.toUpperCase();
    }
    active.hexInputEl.classList.remove("invalid");
    active.swatch.style.setProperty("--cp-color", hex);
    if (typeof window.updateDesignPreview === "function") {
      window.updateDesignPreview();
    }
  }

  function loadFromHex(hex) {
    const rgb = hexToRgb(hex);
    if (!rgb) return;
    [h, s, v] = rgbToHsv(...rgb);
    paintUI();
  }

  // ── Open/close ──

  function open(swatch) {
    const colorInput = document.getElementById(swatch.dataset.colorInput);
    const hexInputEl = document.getElementById(swatch.dataset.hexInput);
    if (!colorInput || !hexInputEl) return;
    active = { swatch, colorInput, hexInputEl };
    swatch.classList.add("cp-active");
    loadFromHex(colorInput.value);

    // Position: below the swatch by default, flip above if no room.
    popup.hidden = false;
    const rect = swatch.getBoundingClientRect();
    const popRect = popup.getBoundingClientRect();
    const margin = 8;
    let top = rect.bottom + margin;
    if (top + popRect.height > window.innerHeight - margin) {
      top = rect.top - popRect.height - margin;
    }
    let left = rect.left + rect.width / 2 - popRect.width / 2;
    left = clamp(left, margin, window.innerWidth - popRect.width - margin);
    popup.style.top = top + "px";
    popup.style.left = left + "px";
  }

  function close() {
    if (active) active.swatch.classList.remove("cp-active");
    active = null;
    popup.hidden = true;
  }

  // ── Drag helpers ──

  function bindDrag(el, onMove) {
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      onMove(e);
      const move = (ev) => onMove(ev);
      const up = (ev) => {
        el.releasePointerCapture(ev.pointerId);
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        el.removeEventListener("pointercancel", up);
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
      el.addEventListener("pointercancel", up);
    });
  }

  bindDrag(sl, (e) => {
    const r = sl.getBoundingClientRect();
    s = clamp((e.clientX - r.left) / r.width, 0, 1) * 100;
    v = (1 - clamp((e.clientY - r.top) / r.height, 0, 1)) * 100;
    paintUI();
    emitChange();
  });

  bindDrag(hueBar, (e) => {
    const r = hueBar.getBoundingClientRect();
    h = clamp((e.clientX - r.left) / r.width, 0, 1) * 360;
    paintUI();
    emitChange();
  });

  // Hex input inside the popup
  const HEX_RE = /^#[0-9a-fA-F]{6}$/;
  hexInput.addEventListener("input", () => {
    let val = hexInput.value.trim();
    if (val && !val.startsWith("#")) val = "#" + val;
    if (HEX_RE.test(val)) {
      loadFromHex(val);
      emitChange();
    }
  });
  hexInput.addEventListener("blur", () => {
    if (!HEX_RE.test(hexInput.value.trim())) hexInput.value = currentHex().toUpperCase();
  });

  // Swatch click → open / toggle
  document.addEventListener("click", (e) => {
    const swatch = e.target.closest(".cp-swatch");
    if (swatch) {
      e.stopPropagation();
      if (active && active.swatch === swatch) close();
      else open(swatch);
      return;
    }
    if (active && !popup.contains(e.target)) close();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && active) close();
  });

  window.addEventListener("resize", () => { if (active) close(); });
  window.addEventListener("scroll", () => { if (active) close(); }, true);

  // Public API for code that needs to programmatically set a swatch color
  // (e.g. design.js loadDesign / typed hex input syncing back).
  window.ColorPicker = {
    setSwatchColor(swatch, hex) {
      if (!swatch || !HEX_RE.test(hex)) return;
      swatch.style.setProperty("--cp-color", hex);
      if (active && active.swatch === swatch) {
        loadFromHex(hex);
      }
    },
  };

  // Initial swatch paint from the hidden color inputs' current values.
  document.querySelectorAll(".cp-swatch").forEach((sw) => {
    const ci = document.getElementById(sw.dataset.colorInput);
    if (ci) sw.style.setProperty("--cp-color", ci.value);
  });
})();
