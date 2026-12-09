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

// Auto-cycling & swipeable Role Explorer
(function initRoleAutoExplorer() {
  const tabs = Array.from(document.querySelectorAll("[data-role]"));
  const panels = Array.from(document.querySelectorAll(".role-detail-card"));
  const showcase = document.getElementById("roleShowcase");
  const prevBtn = document.getElementById("rolePrevBtn");
  const nextBtn = document.getElementById("roleNextBtn");
  const autoBtn = document.getElementById("roleAutoToggle");
  const counterEl = document.getElementById("roleCounter");
  const progressBar = document.getElementById("roleProgressBar");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (!tabs.length || !panels.length) return;

  let activeIdx = 0;
  let autoPlay = !reducedMotion;
  let isHovering = false;
  let elapsed = 0;
  const CYCLE_MS = 4500;

  function showRole(idx, scrollTab) {
    activeIdx = (idx + tabs.length) % tabs.length;
    const targetId = tabs[activeIdx].getAttribute("data-role");
    tabs.forEach((t, i) => {
      const sel = i === activeIdx;
      t.setAttribute("aria-selected", String(sel));
      if (sel && scrollTab && window.innerWidth < 720) {
        t.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
      }
    });
    panels.forEach((p) => {
      p.hidden = p.id !== targetId;
    });
    if (counterEl) {
      counterEl.textContent = `${activeIdx + 1} / ${tabs.length}`;
    }
    elapsed = 0;
    if (progressBar) progressBar.style.width = "0%";
  }

  function updateAutoBtn() {
    if (!autoBtn) return;
    autoBtn.setAttribute("aria-pressed", String(autoPlay));
    autoBtn.textContent = autoPlay ? "Auto-Cycle: On" : "Auto-Cycle: Paused";
  }

  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => {
      showRole(i, true);
    });
  });

  if (prevBtn) prevBtn.addEventListener("click", () => showRole(activeIdx - 1, true));
  if (nextBtn) nextBtn.addEventListener("click", () => showRole(activeIdx + 1, true));

  if (autoBtn) {
    autoBtn.addEventListener("click", () => {
      autoPlay = !autoPlay;
      elapsed = 0;
      if (progressBar && !autoPlay) progressBar.style.width = "0%";
      updateAutoBtn();
    });
  }

  if (showcase) {
    showcase.addEventListener("pointerenter", () => { isHovering = true; });
    showcase.addEventListener("pointerleave", () => { isHovering = false; });

    let swipeX = 0;
    showcase.addEventListener("touchstart", (e) => {
      if (e.touches[0]) swipeX = e.touches[0].clientX;
    }, { passive: true });
    showcase.addEventListener("touchend", (e) => {
      if (!e.changedTouches[0]) return;
      const dx = e.changedTouches[0].clientX - swipeX;
      if (Math.abs(dx) > 45) {
        showRole(dx < 0 ? activeIdx + 1 : activeIdx - 1, true);
      }
    }, { passive: true });
  }

  let visible = true;
  if ("IntersectionObserver" in window && showcase) {
    const obs = new IntersectionObserver((entries) => {
      visible = entries[0]?.isIntersecting ?? true;
    }, { threshold: 0.2 });
    obs.observe(showcase);
  }

  let lastT = performance.now();
  function tick(now) {
    requestAnimationFrame(tick);
    const dt = Math.min(100, now - lastT);
    lastT = now;
    if (!autoPlay || isHovering || !visible || document.hidden) return;
    elapsed += dt;
    if (progressBar) {
      progressBar.style.width = `${Math.min(100, (elapsed / CYCLE_MS) * 100).toFixed(1)}%`;
    }
    if (elapsed >= CYCLE_MS) {
      showRole(activeIdx + 1, false);
    }
  }

  updateAutoBtn();
  showRole(0, false);
  if (!reducedMotion) requestAnimationFrame(tick);
})();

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
    subject: `SadanCloud Demo Request — ${apt || "Apartment Association"}`,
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
    const mailtoUrl = `mailto:support@sadan.cloud?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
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

// 2. Full-Page Fixed 3D Perspective Grid, Rotating Cubes & Skyline Cityscape
(function initGlobal3DBackground() {
  const canvas = document.getElementById("scene3dBg");
  if (!canvas || prefersReducedMotion) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  let width = 0;
  let height = 0;
  let maxScroll = 1;
  let scrollY = window.scrollY || 0;
  let dpr = 1;
  let targetMx = 0;
  let targetMy = 0;
  let mx = 0;
  let my = 0;

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = width < 768 ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    maxScroll = Math.max(1, document.documentElement.scrollHeight - height);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
  }
  resize();
  window.addEventListener("resize", resize, { passive: true });
  window.addEventListener("scroll", () => {
    scrollY = window.scrollY || 0;
  }, { passive: true });

  if (finePointer) {
    window.addEventListener("pointermove", (e) => {
      targetMx = (e.clientX / Math.max(1, width) - 0.5) * 2;
      targetMy = (e.clientY / Math.max(1, height) - 0.5) * 2;
    });
  }

  // Unit cube edges & quads
  const cubeVerts = [
    [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
    [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1],
  ];
  const cubeEdges = [
    [0, 1], [1, 2], [2, 3], [3, 0],
    [4, 5], [5, 6], [6, 7], [7, 4],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  const cubeFaces = [
    [0, 1, 2, 3],
    [4, 5, 6, 7],
    [0, 1, 5, 4],
    [2, 3, 7, 6],
  ];

  // Distributed 3D architectural prisms & glass cubes across screen margins and depths
  const solids = [
    { bx: -0.44, by: -0.22, bz: 4.1, sx: 0.24, sy: 0.44, sz: 0.24, rx: 0.35, ry: 0.4, speedY: 0.28, speedX: 0.08, hue: "sky" },
    { bx: 0.46, by: -0.26, bz: 4.5, sx: 0.22, sy: 0.5, sz: 0.22, rx: 0.28, ry: 1.1, speedY: -0.24, speedX: 0.06, hue: "navy" },
    { bx: -0.38, by: 0.28, bz: 3.7, sx: 0.16, sy: 0.16, sz: 0.16, rx: 0.5, ry: 0.2, speedY: 0.48, speedX: 0.32, hue: "emerald" },
    { bx: 0.42, by: 0.25, bz: 3.9, sx: 0.18, sy: 0.32, sz: 0.18, rx: 0.32, ry: 2.0, speedY: -0.35, speedX: 0.18, hue: "sky" },
    { bx: -0.18, by: -0.35, bz: 6.2, sx: 0.26, sy: 0.58, sz: 0.26, rx: 0.22, ry: 0.8, speedY: 0.18, speedX: 0.05, hue: "navy" },
    { bx: 0.22, by: 0.34, bz: 5.8, sx: 0.15, sy: 0.15, sz: 0.15, rx: 0.65, ry: 1.5, speedY: 0.42, speedX: -0.28, hue: "emerald" },
    { bx: 0.02, by: -0.1, bz: 7.4, sx: 0.3, sy: 0.68, sz: 0.3, rx: 0.26, ry: 0.3, speedY: -0.15, speedX: 0.04, hue: "sky" },
  ];

  // Ambient 3D depth particles
  const particles = Array.from({ length: 28 }, (_, i) => ({
    x: (((i * 73) % 100) / 100 - 0.5) * 2.1,
    y: (((i * 41) % 100) / 100 - 0.5) * 1.5,
    z: 2.5 + ((i * 29) % 55) / 10,
    phase: i * 0.7,
    emerald: i % 4 === 0,
  }));

  function projectPoint(x, y, z, fov, cx, cy) {
    const scale = fov / Math.max(0.8, z);
    return {
      sx: cx + x * scale,
      sy: cy + y * scale,
      scale,
    };
  }

  let lastT = performance.now();
  let lastDraw = 0;
  function render(now) {
    requestAnimationFrame(render);
    if (document.hidden || now - lastDraw < 32) return;
    lastDraw = now;
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    const t = now * 0.001;

    mx += (targetMx - mx) * 0.06;
    my += (targetMy - my) * 0.06;

    const scrollRatio = Math.min(1, scrollY / maxScroll);
    const fov = Math.min(width, height) * 0.92;
    const cx = width * 0.5 - mx * 26;
    const cy = height * 0.5 - my * 18;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    // A) Infinite 3D Perspective Floor Grid traveling forward as user scrolls
    const floorY = 1.05 + my * 0.08;
    const zNear = 1.8;
    const zFar = 9.5;
    const gridScroll = (t * 0.22 + scrollRatio * 4.5) % 0.8;

    ctx.lineWidth = 1;
    // Perspective depth rays
    for (let gx = -5; gx <= 5; gx++) {
      const worldX = gx * 0.55 - mx * 0.18;
      const p1 = projectPoint(worldX, floorY, zNear, fov, cx, cy);
      const p2 = projectPoint(worldX, floorY, zFar, fov, cx, cy);
      const grad = ctx.createLinearGradient(p1.sx, p1.sy, p2.sx, p2.sy);
      grad.addColorStop(0, "rgba(2, 132, 199, 0.14)");
      grad.addColorStop(1, "rgba(2, 132, 199, 0.0)");
      ctx.strokeStyle = grad;
      ctx.beginPath();
      ctx.moveTo(p1.sx, p1.sy);
      ctx.lineTo(p2.sx, p2.sy);
      ctx.stroke();
    }

    // Horizontal receding grid lines
    for (let gz = 0; gz < 11; gz++) {
      const z = zNear + gz * 0.8 - gridScroll;
      if (z < zNear || z > zFar) continue;
      const alpha = Math.max(0, (1 - (z - zNear) / (zFar - zNear)) * 0.14);
      const left = projectPoint(-2.8 - mx * 0.18, floorY, z, fov, cx, cy);
      const right = projectPoint(2.8 - mx * 0.18, floorY, z, fov, cx, cy);
      ctx.strokeStyle = `rgba(2, 132, 199, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(left.sx, left.sy);
      ctx.lineTo(right.sx, right.sy);
      ctx.stroke();
    }

    // B) Rotating 3D Glass Architectural Prisms & Cubes
    solids.forEach((s, idx) => {
      const ay = s.ry + t * s.speedY + scrollRatio * (idx % 2 === 0 ? 1.4 : -1.1) + mx * 0.25;
      const ax = s.rx + Math.sin(t * 0.4 + idx) * 0.12 + t * s.speedX * 0.35;
      const sinY = Math.sin(ay);
      const cosY = Math.cos(ay);
      const sinX = Math.sin(ax);
      const cosX = Math.cos(ax);

      const floatY = Math.sin(t * 0.85 + idx * 1.3) * 0.045 + (scrollRatio - 0.5) * (idx % 2 === 0 ? -0.35 : 0.35);
      const worldCenter = {
        x: s.bx * (width < 720 ? 0.62 : 1.35) - mx * (0.28 / s.bz),
        y: s.by * 1.15 + floatY - my * (0.2 / s.bz),
        z: s.bz,
      };

      const projected = cubeVerts.map(([vx, vy, vz]) => {
        const px = vx * s.sx;
        const py = vy * s.sy;
        const pz = vz * s.sz;
        const rx = px * cosY - pz * sinY;
        const rz1 = px * sinY + pz * cosY;
        const ry = py * cosX - rz1 * sinX;
        const rz = py * sinX + rz1 * cosX;
        return projectPoint(worldCenter.x + rx, worldCenter.y + ry, worldCenter.z + rz, fov, cx, cy);
      });

      const fillTint =
        s.hue === "emerald"
          ? "rgba(16, 185, 129, 0.05)"
          : s.hue === "navy"
            ? "rgba(19, 35, 74, 0.045)"
            : "rgba(56, 189, 248, 0.065)";
      const strokeTint =
        s.hue === "emerald"
          ? "rgba(5, 150, 105, 0.2)"
          : s.hue === "navy"
            ? "rgba(19, 35, 74, 0.15)"
            : "rgba(2, 132, 199, 0.21)";

      ctx.fillStyle = fillTint;
      cubeFaces.forEach(([a, b, c, d]) => {
        ctx.beginPath();
        ctx.moveTo(projected[a].sx, projected[a].sy);
        ctx.lineTo(projected[b].sx, projected[b].sy);
        ctx.lineTo(projected[c].sx, projected[c].sy);
        ctx.lineTo(projected[d].sx, projected[d].sy);
        ctx.closePath();
        ctx.fill();
      });

      ctx.lineWidth = 1.15;
      ctx.strokeStyle = strokeTint;
      cubeEdges.forEach(([a, b]) => {
        ctx.beginPath();
        ctx.moveTo(projected[a].sx, projected[a].sy);
        ctx.lineTo(projected[b].sx, projected[b].sy);
        ctx.stroke();
      });

      // Corner glowing nodes
      ctx.fillStyle = strokeTint;
      projected.forEach((pt) => {
        ctx.beginPath();
        ctx.arc(pt.sx, pt.sy, 1.9, 0, Math.PI * 2);
        ctx.fill();
      });
    });

    // C) Connected 3D Floating Constellation Nodes
    const projNodes = particles.map((p) => {
      const py = p.y + Math.sin(t * 0.7 + p.phase) * 0.06 - (scrollRatio - 0.5) * (1.2 / p.z);
      const px = p.x * (width < 720 ? 0.75 : 1.15) - mx * (0.45 / p.z);
      return {
        ...projectPoint(px, py, p.z, fov, cx, cy),
        emerald: p.emerald,
      };
    });

    projNodes.forEach((p, idx) => {
      ctx.fillStyle = p.emerald ? "rgba(5, 150, 105, 0.28)" : "rgba(2, 132, 199, 0.24)";
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, 2.2, 0, Math.PI * 2);
      ctx.fill();

      for (let j = idx + 1; j < projNodes.length; j++) {
        const q = projNodes[j];
        const dist = Math.hypot(p.sx - q.sx, p.sy - q.sy);
        if (dist < 140) {
          const lineAlpha = (1 - dist / 140) * 0.11;
          ctx.strokeStyle = `rgba(2, 132, 199, ${lineAlpha.toFixed(3)})`;
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.moveTo(p.sx, p.sy);
          ctx.lineTo(q.sx, q.sy);
          ctx.stroke();
        }
      }
    });
  }

  requestAnimationFrame(render);
})();

// 3. Hero 3D Architectural Wireframe Canvas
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
    width = Math.max(300, rect.width);
    height = Math.max(300, rect.height);
    dpr = width < 768 ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
  }

  resize();
  window.addEventListener("resize", resize, { passive: true });

  let heroVisible = true;
  if ("IntersectionObserver" in window && canvas.parentElement) {
    new IntersectionObserver((entries) => {
      heroVisible = entries[0]?.isIntersecting ?? true;
    }, { threshold: 0.05 }).observe(canvas.parentElement);
  }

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
  let lastDraw = 0;

  function tick(now) {
    raf = requestAnimationFrame(tick);
    if (document.hidden || !heroVisible || now - lastDraw < 32) return;
    lastDraw = now;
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

    ctx.lineWidth = 1.35;
    edges.forEach(([a, b]) => {
      const p1 = pts[a];
      const p2 = pts[b];
      ctx.strokeStyle = "rgba(2, 132, 199, 0.24)";
      ctx.beginPath();
      ctx.moveTo(p1.sx, p1.sy);
      ctx.lineTo(p2.sx, p2.sy);
      ctx.stroke();
    });

    pts.forEach((p, i) => {
      ctx.fillStyle = i % 5 === 0 ? "rgba(5, 150, 105, 0.38)" : "rgba(2, 132, 199, 0.32)";
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, 2.8, 0, Math.PI * 2);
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

// 3. Interactive 20s Society Walkthrough Video Player
(function initWalkthroughVideo() {
  const video = document.getElementById("walkthroughVideo");
  const playBtn = document.getElementById("vidPlayBtn");
  const soundBtn = document.getElementById("vidSoundBtn");
  const kickerEl = document.getElementById("vidSceneKicker");
  const captionEl = document.getElementById("vidSceneCaption");
  const timeEl = document.getElementById("vidTimeLabel");
  const barEl = document.getElementById("vidProgressBar");
  const chaps = Array.from(document.querySelectorAll(".v-chap"));

  if (!video) return;

  const chapters = [
    { start: 0, kicker: "Scene 1 · Society Overview", caption: "Calm, Paperless Apartment Living." },
    { start: 5, kicker: "Scene 2 · Billing & Receipts", caption: "Clear Dues & Instant Official Receipts." },
    { start: 10, kicker: "Scene 3 · Resident Life", caption: "One Private Home for Owners & Families." },
    { start: 15, kicker: "Scene 4 · Care & Audits", caption: "Equipment Care, Repairs & Clean Audits." },
  ];

  function fmt(sec) {
    const s = Math.max(0, Math.floor(sec));
    return `0:${s < 10 ? "0" : ""}${s}`;
  }

  function syncUI() {
    const cur = video.currentTime || 0;
    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 20;
    if (barEl) barEl.style.width = `${Math.min(100, (cur / dur) * 100).toFixed(1)}%`;
    if (timeEl) timeEl.textContent = `${fmt(cur)} / ${fmt(dur)}`;

    let idx = 0;
    for (let i = chapters.length - 1; i >= 0; i--) {
      if (cur >= chapters[i].start) {
        idx = i;
        break;
      }
    }
    if (kickerEl) kickerEl.textContent = chapters[idx].kicker;
    if (captionEl) captionEl.textContent = chapters[idx].caption;
    chaps.forEach((btn, i) => {
      const active = i === idx;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
  }

  let userPaused = false;

  function syncPlayBtn() {
    if (playBtn) playBtn.textContent = video.paused ? "▶ Play" : "⏸ Pause";
  }

  function safePlay() {
    userPaused = false;
    const p = video.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => {
        syncPlayBtn();
      });
    }
  }

  video.addEventListener("timeupdate", syncUI);
  video.addEventListener("loadedmetadata", syncUI);
  video.addEventListener("play", syncPlayBtn);
  video.addEventListener("pause", syncPlayBtn);
  video.addEventListener("ended", syncPlayBtn);

  if (playBtn) {
    playBtn.addEventListener("click", () => {
      if (video.paused) {
        safePlay();
      } else {
        userPaused = true;
        video.pause();
      }
      syncPlayBtn();
    });
  }

  if (soundBtn) {
    soundBtn.addEventListener("click", () => {
      video.muted = !video.muted;
      if (video.paused) safePlay();
      soundBtn.setAttribute("aria-pressed", String(!video.muted));
      soundBtn.textContent = video.muted ? "🔇 Tap for Voice" : "🔊 Voice On";
      syncPlayBtn();
    });
  }

  chaps.forEach((btn) => {
    btn.addEventListener("click", () => {
      const t = Number(btn.getAttribute("data-time") || 0);
      video.currentTime = t;
      if (video.paused) safePlay();
      syncUI();
      syncPlayBtn();
    });
  });

  const showcaseEl = document.getElementById("videoShowcase") || video;
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) {
            if (!video.paused) video.pause();
          } else if (!userPaused && !document.hidden && video.paused) {
            safePlay();
          }
        });
      },
      { threshold: 0.25 }
    );
    observer.observe(showcaseEl);
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && !video.paused) {
      video.pause();
    }
  });

  syncUI();
  syncPlayBtn();
})();

// 3B. Auto-Flipping 3D Comparison Tiles (tap/hover/auto-wave)
(function initFlipTiles() {
  const tiles = Array.from(document.querySelectorAll("[data-flip-tile]"));
  const toggleAllBtn = document.getElementById("flipToggleAllBtn");
  const grid = document.getElementById("flipGrid");
  if (!tiles.length) return;

  let manualMode = false;
  let allFlipped = false;
  let visible = false;
  let hovering = false;
  let step = 0;

  tiles.forEach((tile) => {
    tile.addEventListener("click", () => {
      manualMode = true;
      const flipped = tile.classList.toggle("is-flipped");
      tile.setAttribute("aria-pressed", String(flipped));
    });
  });

  if (toggleAllBtn) {
    toggleAllBtn.addEventListener("click", () => {
      manualMode = true;
      allFlipped = !allFlipped;
      tiles.forEach((tile) => {
        tile.classList.toggle("is-flipped", allFlipped);
        tile.setAttribute("aria-pressed", String(allFlipped));
      });
      toggleAllBtn.textContent = allFlipped ? "Show Old Problems ↻" : "Show All Solutions ↻";
    });
  }

  if (grid) {
    grid.addEventListener("pointerenter", () => { hovering = true; });
    grid.addEventListener("pointerleave", () => { hovering = false; });
    if ("IntersectionObserver" in window) {
      new IntersectionObserver((entries) => {
        visible = entries[0]?.isIntersecting ?? false;
      }, { threshold: 0.2 }).observe(grid);
    }
  }

  if (!prefersReducedMotion) {
    setInterval(() => {
      if (manualMode || !visible || hovering || document.hidden) return;
      const targetIdx = step % tiles.length;
      tiles.forEach((t, i) => {
        const flip = i === targetIdx;
        t.classList.toggle("is-flipped", flip);
        t.setAttribute("aria-pressed", String(flip));
      });
      step++;
    }, 2200);
  }
})();

// 3C. Interactive House Roof Blueprint ("Under One Roof")
(function initRoofBlueprint() {
  const blueprint = document.getElementById("roofBlueprint");
  const tiles = Array.from(document.querySelectorAll(".room-tile"));
  const tagEl = document.getElementById("roomTag");
  const headEl = document.getElementById("roomHead");
  const pillEl = document.getElementById("roomPill");
  const progressBar = document.getElementById("roofProgressBar");
  if (!blueprint || !tiles.length) return;

  const rooms = [
    ["Room 1 · Maintenance & UPI", "Scan UPI Screenshot → Auto UTR & Instant PDF Receipt", "Zero Gateway Fee"],
    ["Room 2 · Corpus & Audits", "Live Corpus Balance + 1-Click Locked PDF & CSV Audit Reports", "CA Audit Ready"],
    ["Room 3 · Governance", "Secretary Proposes → President Approves + Full Recycle Bin", "Maker–Checker"],
    ["Room 4 · Fast Setup", "Bulk Import Flats via Excel or Share WhatsApp Onboarding Link", "Same-Day Live"],
    ["Room 5 · Equipment & Alerts", "Equipment Logs, Photo Complaints, Polls & OS Screen Pop-Ups", "Instant Push"],
    ["Room 6 · Naina Voice AI", "Ask Dues or Raise Complaints by Voice in EN, हिंदी & తెలుగు", "Voice + Chat"],
  ];

  let active = 0;
  let hovering = false;
  let visible = false;
  let elapsed = 0;
  const CYCLE_MS = 3200;

  function showRoom(idx) {
    active = (idx + rooms.length) % rooms.length;
    tiles.forEach((t, i) => {
      const match = i === active;
      t.classList.toggle("is-active", match);
      t.setAttribute("aria-selected", String(match));
    });
    if (tagEl) tagEl.textContent = rooms[active][0];
    if (headEl) headEl.textContent = rooms[active][1];
    if (pillEl) pillEl.textContent = rooms[active][2];
    elapsed = 0;
    if (progressBar) progressBar.style.width = "0%";
  }

  tiles.forEach((t) => {
    t.addEventListener("click", () => showRoom(Number(t.getAttribute("data-room"))));
  });

  blueprint.addEventListener("pointerenter", () => { hovering = true; });
  blueprint.addEventListener("pointerleave", () => { hovering = false; });

  if ("IntersectionObserver" in window) {
    new IntersectionObserver((entries) => {
      visible = entries[0]?.isIntersecting ?? false;
    }, { threshold: 0.2 }).observe(blueprint);
  }

  let lastT = performance.now();
  function tick(now) {
    requestAnimationFrame(tick);
    const dt = Math.min(100, now - lastT);
    lastT = now;
    if (hovering || !visible || document.hidden || prefersReducedMotion) return;
    elapsed += dt;
    if (progressBar) progressBar.style.width = `${Math.min(100, (elapsed / CYCLE_MS) * 100).toFixed(1)}%`;
    if (elapsed >= CYCLE_MS) showRoom(active + 1);
  }

  showRoom(0);
  if (!prefersReducedMotion) requestAnimationFrame(tick);
})();

// 4. 3D Scroll Reveal
(function initScrollReveal() {
  const targets = document.querySelectorAll(
    ".trust-pillar-card, .community-photo-card, .privacy-glass-card, .committee-note-box, .video-showcase, .demo-form-card"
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
