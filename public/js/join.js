"use strict";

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

    if (!res.ok) {
      const data = await res.json();
      btn.disabled = false;
      btn.textContent = "Get My Loyalty Card";
      return showToast(data.error || "Something went wrong", "error");
    }

    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "osp-coffee-card.pkpass";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showToast("Loyalty card created successfully!", "success");
    document.getElementById("form-state").classList.add("hide");
    document.getElementById("success-state").classList.add("show");
  } catch {
    btn.disabled = false;
    btn.textContent = "Get My Loyalty Card";
    showToast("Something went wrong. Please try again.", "error");
  }
});
