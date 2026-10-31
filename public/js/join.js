"use strict";

const isAndroid = /Android/i.test(navigator.userAgent);

function showToast(message, type) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.className = "toast " + type;
  requestAnimationFrame(() => toast.classList.add("show"));
  setTimeout(() => toast.classList.remove("show"), 4000);
}

document.getElementById("joinForm").addEventListener("submit", async (e) => {
  e.preventDefault();

  const btn = document.getElementById("btn-join");
  const name = document.getElementById("name").value.trim();
  const email = document.getElementById("email").value.trim();

  if (!name || !email) {
    return showToast("Please fill in all fields", "error");
  }

  btn.disabled = true;
  btn.textContent = "Creating your card...";

  try {
    const res = await fetch("/api/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email }),
    });

    if (res.status === 409) {
      btn.disabled = false;
      btn.textContent = "Get My Loyalty Card";
      return showToast(
        "A loyalty card has already been created with this email address",
        "warning"
      );
    }

    const data = await res.json();

    if (!res.ok) {
      btn.disabled = false;
      btn.textContent = "Get My Loyalty Card";
      return showToast(data.error || "Something went wrong", "error");
    }

    // Android gets a Google Wallet card; everyone else the Apple .pkpass,
    // which Safari handles natively on a direct navigation.
    // Already a member: the card goes to their inbox, not this browser.
    if (data.emailSent) {
      document.getElementById("success-title").textContent = "Check your email";
      document.getElementById("success-message").textContent =
        "This email already has a loyalty card. We've sent a link to it. Open the link on your phone to get your card.";
      document.getElementById("form-state").classList.add("hide");
      document.getElementById("success-state").classList.add("show");
      return;
    }

    const query = "?token=" + encodeURIComponent(data.token);
    if (isAndroid) {
      window.location.href = "/api/join/google/" + data.id + query;
      document.getElementById("success-message").textContent =
        "Opening Google Wallet now. Tap Save to add your loyalty card.";
    } else {
      window.location.href = "/api/join/pass/" + data.id + query;
    }

    showToast("Loyalty card created successfully!", "success");
    document.getElementById("form-state").classList.add("hide");
    document.getElementById("success-state").classList.add("show");
  } catch {
    btn.disabled = false;
    btn.textContent = "Get My Loyalty Card";
    showToast("Something went wrong. Please try again.", "error");
  }
});
