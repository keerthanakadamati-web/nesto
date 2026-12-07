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

const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

// 1. Tactile 3D Card Tilt + Glare (Desktop fine pointer only)
if (finePointer && !prefersReducedMotion) {
  document.querySelectorAll("[data-tilt-3d]").forEach((card) => {
    const isHero = card.getAttribute("data-tilt-3d") === "hero";
    const maxDeg = isHero ? 7 : 5;
    let frameId = 0;

    card.addEventListener("pointermove", (e) => {
      const rect = card.getBoundingClientRect();
      const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      const rx = (0.5 - py) * maxDeg * 2;
      const ry = (px - 0.5) * maxDeg * 2;

      cancelAnimationFrame(frameId);
      frameId = requestAnimationFrame(() => {
        card.classList.add("is-tilting");
        card.style.setProperty("--glare-x", `${(px * 100).toFixed(1)}%`);
        card.style.setProperty("--glare-y", `${(py * 100).toFixed(1)}%`);
        card.style.transform = `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateY(-3px)`;
      });
    });

    card.addEventListener("pointerleave", () => {
      cancelAnimationFrame(frameId);
      card.classList.remove("is-tilting");
      card.style.transform = "";
    });
  });
}

// 2. Hero 3D Architectural Wireframe Canvas
(function initHero3DCanvas() {
  const canvas = document.getElementById("hero3dCanvas");
  if (!canvas || prefersReducedMotion) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  let width = 0;
  let height = 0;
  let dpr = 1;
  let yaw = 0.45;
  let targetTilt = 0;
  let currentTilt = 0;

  // Build 3D wireframe apartment prism + orbiting smart nodes
  const nodes = [];
  const edges = [];
  const levels = [-1.2, -0.6, 0, 0.6, 1.2];
  const half = 0.72;

  levels.forEach((y, li) => {
    const idx = nodes.length;
    nodes.push(
      { x: -half, y, z: -half },
      { x: half, y, z: -half },
      { x: half, y, z: half },
      { x: -half, y, z: half }
    );
    // Horizontal ring
    edges.push([idx, idx + 1], [idx + 1, idx + 2], [idx + 2, idx + 3], [idx + 3, idx]);
    // Vertical pillars
    if (li > 0) {
      const prev = idx - 4;
      edges.push([prev, idx], [prev + 1, idx + 1], [prev + 2, idx + 2], [prev + 3, idx + 3]);
    }
  });

  // Orbiting satellites (UPI, Alerts, Vault, Polls)
  const satellites = [
    { r: 1.38, y: -0.65, phase: 0.4, speed: 0.55, color: "rgba(5, 150, 105, 0.55)" },
    { r: 1.52, y: 0.1, phase: 2.3, speed: -0.42, color: "rgba(2, 132, 199, 0.58)" },
    { r: 1.3, y: 0.75, phase: 4.1, speed: 0.48, color: "rgba(19, 35, 74, 0.45)" },
  ];

  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(300, rect.width);
    height = Math.max(300, rect.height);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
  }

  resize();
  window.addEventListener("resize", resize);

  if (finePointer) {
    canvas.parentElement.addEventListener("pointermove", (e) => {
      const rect = canvas.parentElement.getBoundingClientRect();
      targetTilt = ((e.clientY - rect.top) / rect.height - 0.5) * 0.28;
    });
  }

  function project(p, cy, cx, sinY, cosY, sinX, cosX, scale, ox, oy) {
    const rx = p.x * cosY - p.z * sinY;
    const rz = p.x * sinY + p.z * cosY;
    const ry = p.y * cosX - rz * sinX;
    const finalZ = p.y * sinX + rz * cosX;
    const persp = 4.2 / (4.2 + finalZ + 1.2);
    return {
      sx: ox + rx * scale * persp,
      sy: oy + ry * scale * persp,
      z: finalZ,
    };
  }

  let raf = 0;
  let lastT = performance.now();

  function tick(now) {
    raf = requestAnimationFrame(tick);
    if (document.hidden) return;
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;

    yaw += dt * 0.22;
    currentTilt += (targetTilt - currentTilt) * 0.06;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const isWide = width >= 960;
    const ox = isWide ? width * 0.74 : width * 0.78;
    const oy = isWide ? height * 0.52 : height * 0.34;
    const scale = Math.min(width, height) * (isWide ? 0.28 : 0.22);

    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const pitch = 0.28 + currentTilt;
    const sinX = Math.sin(pitch);
    const cosX = Math.cos(pitch);

    const pts = nodes.map((n) => project(n, yaw, pitch, sinY, cosY, sinX, cosX, scale, ox, oy));

    ctx.lineWidth = 1.15;
    edges.forEach(([a, b]) => {
      const p1 = pts[a];
      const p2 = pts[b];
      ctx.strokeStyle = "rgba(2, 132, 199, 0.14)";
      ctx.beginPath();
      ctx.moveTo(p1.sx, p1.sy);
      ctx.lineTo(p2.sx, p2.sy);
      ctx.stroke();
    });

    pts.forEach((p, i) => {
      ctx.fillStyle = i % 5 === 0 ? "rgba(5, 150, 105, 0.28)" : "rgba(2, 132, 199, 0.24)";
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, 2.4, 0, Math.PI * 2);
      ctx.fill();
    });

    const tSec = now * 0.001;
    satellites.forEach((sat) => {
      const ang = sat.phase + tSec * sat.speed;
      const sp = project(
        { x: Math.cos(ang) * sat.r, y: sat.y, z: Math.sin(ang) * sat.r },
        yaw,
        pitch,
        sinY,
        cosY,
        sinX,
        cosX,
        scale,
        ox,
        oy
      );
      ctx.strokeStyle = "rgba(19, 35, 74, 0.08)";
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(sp.sx, sp.sy);
      ctx.stroke();

      ctx.fillStyle = sat.color;
      ctx.beginPath();
      ctx.arc(sp.sx, sp.sy, 4.2, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  raf = requestAnimationFrame(tick);
})();

// 3. Interactive 3D Smart Apartment Building Explorer
(function init3DApartmentExplorer() {
  const stage = document.getElementById("apartment3dStage");
  const tower = document.getElementById("apartment3dTower");
  const spinToggle = document.getElementById("towerSpinToggle");
  const resetBtn = document.getElementById("towerResetBtn");
  const floorBlocks = document.querySelectorAll("[data-floor]");
  const floorBtns = document.querySelectorAll("[data-floor-btn]");
  const floorPanels = document.querySelectorAll(".floor-panel");

  if (!stage || !tower) return;

  let rotX = -20;
  let rotY = -34;
  let autoSpin = !prefersReducedMotion;
  let isDragging = false;
  let dragDistance = 0;
  let startX = 0;
  let startY = 0;
  let startRotX = rotX;
  let startRotY = rotY;

  function applyTransform() {
    const mobileScale = window.innerWidth <= 520 ? "scale(0.84) " : "";
    tower.style.transform = `${mobileScale}rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg)`;
  }

  function updateSpinButton() {
    if (!spinToggle) return;
    spinToggle.setAttribute("aria-pressed", String(autoSpin));
    spinToggle.textContent = autoSpin ? "Auto-Spin: On" : "Auto-Spin: Off";
  }

  function selectFloor(floorKey) {
    floorBlocks.forEach((el) => {
      el.classList.toggle("is-active", el.getAttribute("data-floor") === floorKey);
    });
    floorBtns.forEach((btn) => {
      btn.setAttribute("aria-selected", String(btn.getAttribute("data-floor-btn") === floorKey));
    });
    floorPanels.forEach((panel) => {
      panel.hidden = panel.id !== `floor-${floorKey}`;
    });
  }

  floorBlocks.forEach((el) => {
    el.addEventListener("click", () => {
      if (dragDistance > 6) return;
      selectFloor(el.getAttribute("data-floor"));
    });
  });

  floorBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      selectFloor(btn.getAttribute("data-floor-btn"));
    });
  });

  stage.addEventListener("pointerdown", (e) => {
    isDragging = true;
    dragDistance = 0;
    startX = e.clientX;
    startY = e.clientY;
    startRotX = rotX;
    startRotY = rotY;
    tower.style.transition = "none";
  });

  window.addEventListener("pointermove", (e) => {
    if (!isDragging) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    dragDistance = Math.hypot(dx, dy);
    if (dragDistance > 4 && autoSpin) {
      autoSpin = false;
      updateSpinButton();
    }
    rotY = startRotY + dx * 0.45;
    rotX = Math.max(-38, Math.min(-8, startRotX - dy * 0.25));
    applyTransform();
  });

  window.addEventListener("pointerup", () => {
    if (!isDragging) return;
    isDragging = false;
    tower.style.transition = "transform 0.08s linear";
  });

  if (spinToggle) {
    spinToggle.addEventListener("click", () => {
      autoSpin = !autoSpin;
      updateSpinButton();
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      rotX = -20;
      rotY = -34;
      autoSpin = !prefersReducedMotion;
      updateSpinButton();
      applyTransform();
    });
  }

  window.addEventListener("resize", applyTransform);
  updateSpinButton();
  applyTransform();

  let lastFrame = performance.now();
  function orbitTick(now) {
    requestAnimationFrame(orbitTick);
    const dt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;
    if (autoSpin && !isDragging && !document.hidden) {
      rotY += dt * 16;
      applyTransform();
    }
  }
  if (!prefersReducedMotion) requestAnimationFrame(orbitTick);
})();

// 4. 3D Scroll Reveal
(function initScrollReveal() {
  const targets = document.querySelectorAll(
    ".compare-card, .feature-card, .step-card, .tower-viewport, .tower-inspector, .pilot-card, .demo-form-card"
  );
  if (!targets.length) return;

  targets.forEach((el) => el.classList.add("reveal-3d"));

  if (prefersReducedMotion || !("IntersectionObserver" in window)) {
    targets.forEach((el) => el.classList.add("is-visible"));
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.12, rootMargin: "0px 0px -30px 0px" }
  );

  targets.forEach((el) => observer.observe(el));
})();
