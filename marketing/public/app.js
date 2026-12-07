// Mobile navigation drawer
const menuBtn = document.getElementById("mobileMenuBtn");
const drawer = document.getElementById("mobileDrawer");

if (menuBtn && drawer) {
  menuBtn.addEventListener("click", () => {
    const open = menuBtn.getAttribute("aria-expanded") === "true";
    menuBtn.setAttribute("aria-expanded", String(!open));
    menuBtn.textContent = open ? "☰" : "✕";
    drawer.hidden = open;
  });

  drawer.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => {
      menuBtn.setAttribute("aria-expanded", "false");
      menuBtn.textContent = "☰";
      drawer.hidden = true;
    });
  });
}

// Generic tab switcher for preview cards and role explorer
function bindTabGroup(tabSelector, panelSelector, dataAttr) {
  const tabs = document.querySelectorAll(tabSelector);
  const panels = document.querySelectorAll(panelSelector);
  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const targetId = tab.getAttribute(dataAttr);
      tabs.forEach((t) => t.setAttribute("aria-selected", String(t === tab)));
      panels.forEach((p) => {
        p.hidden = p.id !== targetId;
      });
    });
  });
}

bindTabGroup("[data-preview]", ".preview-panel", "data-preview");
bindTabGroup("[data-role]", ".role-detail-card", "data-role");

// FAQ accordion
document.querySelectorAll(".faq-trigger").forEach((btn) => {
  btn.addEventListener("click", () => {
    const expanded = btn.getAttribute("aria-expanded") === "true";
    const panelId = btn.getAttribute("aria-controls");
    const panel = panelId ? document.getElementById(panelId) : null;
    const icon = btn.querySelector("span[aria-hidden]");
    btn.setAttribute("aria-expanded", String(!expanded));
    if (panel) panel.hidden = expanded;
    if (icon) icon.textContent = expanded ? "+" : "−";
  });
});

// Demo request builder (opens mailto + copies clean summary)
const demoForm = document.getElementById("demoForm");
const copyDemoBtn = document.getElementById("copyDemoBtn");
const demoFeedback = document.getElementById("demoFeedback");

function buildDemoSummary() {
  const apt = document.getElementById("aptName")?.value.trim() || "";
  const city = document.getElementById("aptCity")?.value.trim() || "";
  const flats = document.getElementById("flatCount")?.value.trim() || "";
  const role = document.getElementById("senderRole")?.value.trim() || "";
  const name = document.getElementById("contactName")?.value.trim() || "";
  const contact = document.getElementById("contactPhone")?.value.trim() || "";
  return {
    apt,
    subject: `SadanCloud Pilot / Demo Request — ${apt || "Apartment Association"}`,
    body: [
      `Apartment / Society: ${apt}`,
      `City: ${city}`,
      `Total Flats: ${flats}`,
      `Role: ${role}`,
      `Contact Name: ${name}`,
      `Phone / Email: ${contact}`,
    ].join("\n"),
  };
}

function showFeedback(text) {
  if (!demoFeedback) return;
  demoFeedback.textContent = text;
  demoFeedback.hidden = false;
}

if (demoForm) {
  demoForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const { subject, body } = buildDemoSummary();
    const mailtoUrl = `mailto:notify@sadan.cloud?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    window.location.href = mailtoUrl;
    showFeedback("Opening your email app with your SadanCloud demo request details.");
  });
}

if (copyDemoBtn) {
  copyDemoBtn.addEventListener("click", async () => {
    const { body } = buildDemoSummary();
    try {
      await navigator.clipboard.writeText(body);
      showFeedback("Request summary copied! You can paste and send it on WhatsApp or email anytime.");
    } catch {
      showFeedback("Summary ready — please use 'Send Demo Request via Email' above.");
    }
  });
}
