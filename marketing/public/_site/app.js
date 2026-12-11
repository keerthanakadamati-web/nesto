// PWA Service Worker & Direct-to-Login Install Button
(function initPwaInstall() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/push-sw.js", { scope: "/" }).catch(() => {});
  }

  let deferredPrompt = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    window.location.href = "https://sadan.cloud/auth";
  });

  document.querySelectorAll("[data-install-app]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (deferredPrompt) {
        await deferredPrompt.prompt();
        await deferredPrompt.userChoice.catch(() => null);
        deferredPrompt = null;
        window.location.href = "https://sadan.cloud/auth";
        return;
      }
      window.location.href = "https://sadan.cloud/auth?install=1";
    });
  });
})();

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

// 2. Full-Page Fixed Option 2: House & Cloud 3D Daylight Skyline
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

  function drawCloud(x, y, s, alpha) {
    ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
    ctx.strokeStyle = "rgba(56, 189, 248, 0.22)";
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.arc(x, y, 22 * s, Math.PI * 0.5, Math.PI * 1.5);
    ctx.arc(x + 24 * s, y - 16 * s, 26 * s, Math.PI, Math.PI * 1.9);
    ctx.arc(x + 56 * s, y - 8 * s, 22 * s, Math.PI * 1.2, Math.PI * 0.3);
    ctx.arc(x + 68 * s, y + 6 * s, 16 * s, Math.PI * 1.5, Math.PI * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  const clouds = [
    { rx: 0.14, ry: 0.18, s: 0.9, speed: 6, depth: 8, alpha: 0.72 },
    { rx: 0.45, ry: 0.13, s: 0.72, speed: 4.5, depth: 6, alpha: 0.58 },
    { rx: 0.76, ry: 0.22, s: 1.08, speed: 7.5, depth: 12, alpha: 0.76 },
    { rx: 0.9, ry: 0.34, s: 0.82, speed: 5.2, depth: 10, alpha: 0.62 },
  ];

  const residences = [
    { rx: 0.04, w: 68, h: 120, roof: 22, depth: 6 },
    { rx: 0.13, w: 84, h: 168, roof: 26, depth: 10 },
    { rx: 0.73, w: 78, h: 145, roof: 24, depth: 8 },
    { rx: 0.82, w: 94, h: 192, roof: 28, depth: 12 },
    { rx: 0.91, w: 76, h: 156, roof: 24, depth: 9 },
  ];

  const trees = [0.02, 0.1, 0.22, 0.7, 0.8, 0.89, 0.97];

  let lastDraw = 0;
  function render(now) {
    requestAnimationFrame(render);
    if (document.hidden || now - lastDraw < 32) return;
    lastDraw = now;
    const t = now * 0.001;

    mx += (targetMx - mx) * 0.06;
    my += (targetMy - my) * 0.06;

    const scrollRatio = Math.min(1, scrollY / maxScroll);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    // Subtle sunlit sky halo
    const sun = ctx.createRadialGradient(width * 0.84, height * 0.18, 20, width * 0.84, height * 0.18, 360);
    sun.addColorStop(0, "rgba(253, 224, 71, 0.18)");
    sun.addColorStop(1, "rgba(253, 224, 71, 0)");
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, width, height);

    // Drifting 3D clouds (echoing SadanCloud mark)
    clouds.forEach((c) => {
      const span = width + 180;
      const x = ((width * c.rx + t * c.speed) % span) - 90 - mx * c.depth;
      const y = height * c.ry - my * (c.depth * 0.5) - scrollRatio * 18;
      drawCloud(x, y, c.s, c.alpha);
    });

    // Soft residential apartment homes & pitched roofs along bottom skyline
    const isNarrow = width < 760;
    residences.forEach((b, i) => {
      if (isNarrow && (i === 1 || i === 4)) return;
      const px = width * b.rx - mx * b.depth;
      const py = height + 8 - my * (b.depth * 0.35) + (1 - scrollRatio) * 10;
      const bw = isNarrow ? b.w * 0.78 : b.w;
      const bh = isNarrow ? b.h * 0.75 : b.h;
      const side = Math.round(bw * 0.22);

      // Front facade
      ctx.fillStyle = "rgba(19, 35, 74, 0.045)";
      ctx.strokeStyle = "rgba(19, 35, 74, 0.12)";
      ctx.lineWidth = 1;
      ctx.fillRect(px, py - bh, bw, bh);
      ctx.strokeRect(px, py - bh, bw, bh);

      // 3D depth side wall
      ctx.fillStyle = "rgba(2, 132, 199, 0.065)";
      ctx.beginPath();
      ctx.moveTo(px + bw, py - bh);
      ctx.lineTo(px + bw + side, py - bh - 10);
      ctx.lineTo(px + bw + side, py - 10);
      ctx.lineTo(px + bw, py);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Pitched house roof
      ctx.fillStyle = "rgba(2, 132, 199, 0.11)";
      ctx.beginPath();
      ctx.moveTo(px - 5, py - bh);
      ctx.lineTo(px + bw * 0.5, py - bh - b.roof);
      ctx.lineTo(px + bw + 5, py - bh);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Warm lit apartment windows
      const rows = Math.max(2, Math.floor(bh / 42));
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < 2; c++) {
          const lit = (r + c + i) % 3 !== 0;
          ctx.fillStyle = lit ? "rgba(245, 158, 11, 0.22)" : "rgba(56, 189, 248, 0.14)";
          ctx.fillRect(px + 12 + c * (bw * 0.4), py - bh + 14 + r * 30, bw * 0.24, 14);
        }
      }
    });

    // Leafy emerald courtyard trees
    trees.forEach((rx, i) => {
      if (isNarrow && i % 2 === 1) return;
      ctx.fillStyle = "rgba(16, 185, 129, 0.13)";
      ctx.beginPath();
      ctx.arc(width * rx - mx * 11, height - 12 - (i % 2) * 10 - my * 4, isNarrow ? 20 : 28, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  requestAnimationFrame(render);
})();

// 3. Hero Daylight Clouds & Apartment Silhouette Canvas
(function initHero3DCanvas() {
  const canvas = document.getElementById("hero3dCanvas");
  if (!canvas || prefersReducedMotion) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  let width = 0;
  let height = 0;
  let dpr = 1;
  let heroRect = null;
  let targetTiltX = 0;
  let targetTiltY = 0;
  let tiltX = 0;
  let tiltY = 0;

  function resize() {
    heroRect = canvas.parentElement.getBoundingClientRect();
    width = Math.max(300, heroRect.width);
    height = Math.max(300, heroRect.height);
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
      if (!heroRect) return;
      targetTiltX = ((e.clientX - heroRect.left) / Math.max(1, heroRect.width) - 0.5) * 2;
      targetTiltY = ((e.clientY - heroRect.top) / Math.max(1, heroRect.height) - 0.5) * 2;
    });
  }

  function drawHeroCloud(x, y, s, alpha) {
    ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
    ctx.strokeStyle = "rgba(14, 165, 233, 0.2)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x, y, 18 * s, Math.PI * 0.5, Math.PI * 1.5);
    ctx.arc(x + 20 * s, y - 13 * s, 21 * s, Math.PI, Math.PI * 1.9);
    ctx.arc(x + 46 * s, y - 6 * s, 18 * s, Math.PI * 1.2, Math.PI * 0.3);
    ctx.arc(x + 56 * s, y + 5 * s, 13 * s, Math.PI * 1.5, Math.PI * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  let lastDraw = 0;
  function tick(now) {
    requestAnimationFrame(tick);
    if (document.hidden || !heroVisible || now - lastDraw < 32) return;
    lastDraw = now;
    const t = now * 0.001;

    tiltX += (targetTiltX - tiltX) * 0.06;
    tiltY += (targetTiltY - tiltY) * 0.06;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const drift1 = Math.sin(t * 0.35) * 16;
    const drift2 = Math.cos(t * 0.28) * 14;
    drawHeroCloud(width * 0.56 + drift1 - tiltX * 14, height * 0.16 - tiltY * 8, 1.05, 0.72);
    drawHeroCloud(width * 0.8 + drift2 - tiltX * 20, height * 0.24 - tiltY * 12, 0.9, 0.62);
    drawHeroCloud(width * 0.44 - drift2 - tiltX * 9, height * 0.12 - tiltY * 5, 0.7, 0.52);
  }

  requestAnimationFrame(tick);
})();

// 3. Interactive 30s Live-Action Society Ad Video Player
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
    { start: 0, kicker: "Scene 1 · Committee Alignment", caption: "Bringing Everything Together With SadanCloud." },
    { start: 7.5, kicker: "Scene 2 · Financial Transparency", caption: "Clear Records & Society-Wide Accountability." },
    { start: 16, kicker: "Scene 3 · Resident Communication", caption: "Every Family Informed Without Chat Chaos." },
    { start: 24, kicker: "Scene 4 · Your Society's Digital Home", caption: "Visit sadan.cloud Today." },
  ];

  function fmt(sec) {
    const s = Math.max(0, Math.floor(sec));
    return `0:${s < 10 ? "0" : ""}${s}`;
  }

  function syncUI() {
    const cur = video.currentTime || 0;
    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 30;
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
