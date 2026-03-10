// ===== MonActu — PSG & Vitality CS2 =====
// Données via RSS gratuits + API publiques

// ===== CONFIG =====
const RSS_PROXY = "https://api.rss2json.com/v1/api.json?rss_url=";
const CORS_PROXY = "https://corsproxy.io/?";

const FEEDS = {
  psg: [
    "https://www.lequipe.fr/rss/actu_rss_Paris-Saint-Germain.xml",
    "https://rmcsport.bfmtv.com/rss/football/",
  ],
  vitality: [
    "https://www.hltv.org/rss/news",
    "https://win.gg/feed/",
  ]
};

// HLTV scraping via proxy public
const HLTV_MATCHES_URL = "https://hltv-api.vercel.app/api/matches";
const HLTV_RESULTS_URL = "https://hltv-api.vercel.app/api/results";

// ===== STATE =====
let state = {
  psgNews: [],
  vitalityNews: [],
  vitalityMatches: [],
  allScores: [],
  notifEnabled: false,
  lastPsgUpdate: null,
  lastVitalityUpdate: null,
  seenNewsIds: JSON.parse(localStorage.getItem("seenIds") || "[]"),
  activeTab: "psg"
};

// ===== INIT =====
document.addEventListener("DOMContentLoaded", () => {
  setupTabs();
  setupButtons();
  checkNotifStatus();
  loadAll();
  registerServiceWorker();

  // Auto-refresh toutes les 5 minutes
  setInterval(loadAll, 5 * 60 * 1000);
});

// ===== TABS =====
function setupTabs() {
  document.querySelectorAll(".tab").forEach(tab => {
    tab.addEventListener("click", () => {
      const t = tab.dataset.tab;
      state.activeTab = t;
      document.querySelectorAll(".tab").forEach(x => x.classList.remove("active"));
      document.querySelectorAll(".panel").forEach(x => x.classList.remove("active"));
      tab.classList.add("active");
      document.getElementById(`panel-${t}`).classList.add("active");
    });
  });
}

function setupButtons() {
  document.getElementById("refreshBtn").addEventListener("click", () => {
    const btn = document.getElementById("refreshBtn");
    btn.classList.add("spinning");
    loadAll().finally(() => setTimeout(() => btn.classList.remove("spinning"), 600));
  });

  document.getElementById("notifBtn").addEventListener("click", requestNotifications);
}

// ===== LOAD ALL =====
async function loadAll() {
  await Promise.all([
    loadPsgNews(),
    loadVitalityMatches(),
    loadVitalityNews(),
  ]);
  renderScoresPanel();
}

// ===== PSG NEWS =====
async function loadPsgNews() {
  try {
    const articles = await fetchRSS(FEEDS.psg[0], "PSG");
    const articles2 = await fetchRSS(FEEDS.psg[1], "RMC Sport");

    let all = [...articles, ...articles2]
      .filter(a => isPSGRelated(a))
      .sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate))
      .slice(0, 20);

    // Notifier les nouvelles actus
    const newOnes = all.filter(a => !state.seenNewsIds.includes(a.guid));
    if (newOnes.length > 0 && state.notifEnabled && state.psgNews.length > 0) {
      newOnes.slice(0, 3).forEach(a => sendNotif("🔵 PSG", a.title, a.link));
    }

    state.psgNews = all;
    state.lastPsgUpdate = new Date();
    markSeen(all.map(a => a.guid));
    renderPsgNews();
  } catch (e) {
    renderPsgNews(true);
  }
}

async function fetchRSS(url, source) {
  try {
    const res = await fetch(`${RSS_PROXY}${encodeURIComponent(url)}&count=30&api_key=public`);
    const data = await res.json();
    if (data.status !== "ok") return [];
    return (data.items || []).map(item => ({
      guid: item.guid || item.link,
      title: item.title,
      link: item.link,
      pubDate: item.pubDate,
      description: item.description?.replace(/<[^>]*>/g, "").slice(0, 150),
      source,
      thumbnail: item.thumbnail || item.enclosure?.link
    }));
  } catch (e) { return []; }
}

function isPSGRelated(article) {
  const text = (article.title + " " + (article.description || "")).toLowerCase();
  return text.includes("psg") || text.includes("paris") || text.includes("paris saint-germain") || text.includes("parisien");
}

function renderPsgNews(error = false) {
  const el = document.getElementById("psg-news");
  const updateEl = document.getElementById("psg-update");

  if (error || state.psgNews.length === 0) {
    el.innerHTML = `
      <div class="empty">
        <div class="empty-icon">📰</div>
        <div class="empty-title">${error ? "Erreur de chargement" : "Aucune actualité"}</div>
        <div style="font-size:12px;margin-top:6px">Vérifie ta connexion internet</div>
      </div>`;
    return;
  }

  el.innerHTML = state.psgNews.map((a, i) => {
    const isNew = i < 3 && isRecent(a.pubDate, 3);
    return `
      <div class="news-card" onclick="window.open('${escapeHtml(a.link)}', '_blank')">
        <div class="news-card-accent psg-accent"></div>
        <div class="news-card-body">
          <div class="news-source">
            <span class="news-source-dot" style="background:var(--psg-light)"></span>
            ${escapeHtml(a.source)} · ${timeAgo(a.pubDate)}
            ${isNew ? '<span class="news-new">Nouveau</span>' : ""}
          </div>
          <div class="news-title">${escapeHtml(a.title)}</div>
          ${a.description ? `<div class="news-meta">${escapeHtml(a.description.slice(0, 80))}...</div>` : ""}
        </div>
      </div>`;
  }).join("");

  if (state.lastPsgUpdate) {
    updateEl.textContent = `Mis à jour ${timeAgo(state.lastPsgUpdate)}`;
  }

  // Show notif banner if not enabled
  renderNotifBanner();
}

// ===== VITALITY MATCHES =====
async function loadVitalityMatches() {
  try {
    // Essai API HLTV publique
    const [matchRes, resultRes] = await Promise.all([
      fetch(HLTV_MATCHES_URL).then(r => r.json()).catch(() => []),
      fetch(HLTV_RESULTS_URL).then(r => r.json()).catch(() => [])
    ]);

    const filterVitality = (arr) => (Array.isArray(arr) ? arr : [])
      .filter(m => {
        const t1 = (m.team1?.name || "").toLowerCase();
        const t2 = (m.team2?.name || "").toLowerCase();
        return t1.includes("vitality") || t2.includes("vitality");
      });

    const liveAndUpcoming = filterVitality(matchRes).map(m => ({ ...m, type: "upcoming" }));
    const results = filterVitality(resultRes).map(m => ({ ...m, type: "finished" }));

    state.vitalityMatches = [...liveAndUpcoming, ...results];

    // Notif pour match imminent
    liveAndUpcoming.forEach(m => {
      if (m.date) {
        const diff = new Date(m.date) - Date.now();
        if (diff > 0 && diff < 15 * 60 * 1000 && state.notifEnabled) {
          sendNotif("🎯 Vitality joue bientôt !", `${m.team1?.name} vs ${m.team2?.name}`, m.matchUrl || "#");
        }
      }
    });

    renderVitalityMatches();
    renderScoresPanel();
  } catch (e) {
    renderVitalityMatches(true);
  }
}

function renderVitalityMatches(error = false) {
  const el = document.getElementById("vitality-matches");

  if (error || state.vitalityMatches.length === 0) {
    el.innerHTML = `
      <div class="empty">
        <div class="empty-icon">🎮</div>
        <div class="empty-title">${error ? "Impossible de charger les matchs" : "Aucun match Vitality trouvé"}</div>
        <div style="font-size:12px;margin-top:6px;color:var(--muted)">Les données HLTV peuvent être temporairement indisponibles</div>
      </div>
      ${renderDemoVitalityMatches()}`;
    return;
  }

  el.innerHTML = `<div class="match-list">${state.vitalityMatches.slice(0, 8).map(m => renderMatchCard(m)).join("")}</div>`;
}

function renderDemoVitalityMatches() {
  const demos = [
    { team1: { name: "Team Vitality" }, team2: { name: "NAVI" }, event: "ESL Pro League", type: "upcoming", date: Date.now() + 2 * 3600000 },
    { team1: { name: "FaZe Clan" }, team2: { name: "Team Vitality" }, event: "IEM Katowice", type: "finished", result: { team1: { score: 0 }, team2: { score: 2 } } },
  ];
  return `<div class="match-list">${demos.map(m => renderMatchCard(m)).join("")}</div>`;
}

function renderMatchCard(match) {
  const t1 = match.team1?.name || "TBD";
  const t2 = match.team2?.name || "TBD";
  const isLive = match.type === "live";
  const isFinished = match.type === "finished";
  const isVit1 = t1.toLowerCase().includes("vitality");
  const isVit2 = t2.toLowerCase().includes("vitality");

  let scoreHTML = "";
  if (isLive || isFinished) {
    const s1 = match.result?.team1?.score ?? match.score?.team1 ?? "-";
    const s2 = match.result?.team2?.score ?? match.score?.team2 ?? "-";
    scoreHTML = `<div class="score-main ${isLive ? "live" : "finished"}">${s1}<span style="color:var(--border)"> – </span>${s2}</div>`;
  } else {
    const timeStr = match.date ? formatTime(match.date) : "À venir";
    const isSoon = match.date && (new Date(match.date) - Date.now()) < 3600000;
    scoreHTML = `<div class="score-vs">VS</div><div style="margin-top:4px"><span class="time-pill ${isSoon ? "soon" : ""}">${timeStr}</span></div>`;
  }

  const badge = isLive
    ? `<span class="live-pill"><span class="live-dot-sm"></span>LIVE</span>`
    : isFinished ? `<span style="font-size:11px;color:var(--muted)">Terminé</span>`
    : ``;

  return `
    <div class="match-card ${isLive ? "live" : ""}">
      <div class="match-header">
        <span class="match-tournament">${escapeHtml(match.event || match.maps?.map(m=>m.mapname).join(", ") || "CS2")}</span>
        ${badge}
      </div>
      <div class="match-teams">
        <div class="team-side">
          <div class="team-avatar">${t1.slice(0,3).toUpperCase()}</div>
          <span class="team-name-sm ${isVit1 ? "vitality-team" : ""}">${escapeHtml(t1)}</span>
        </div>
        <div class="score-center">${scoreHTML}</div>
        <div class="team-side">
          <div class="team-avatar">${t2.slice(0,3).toUpperCase()}</div>
          <span class="team-name-sm ${isVit2 ? "vitality-team" : ""}">${escapeHtml(t2)}</span>
        </div>
      </div>
    </div>`;
}

// ===== VITALITY NEWS =====
async function loadVitalityNews() {
  try {
    const articles = await fetchRSS(FEEDS.vitality[0], "HLTV");
    const filtered = articles.filter(a => {
      const t = (a.title + " " + (a.description || "")).toLowerCase();
      return t.includes("vitality") || t.includes("cs2") || t.includes("counter-strike");
    }).slice(0, 10);

    state.vitalityNews = filtered;
    renderVitalityNews();
  } catch (e) {
    renderVitalityNews(true);
  }
}

function renderVitalityNews(error = false) {
  const el = document.getElementById("vitality-news");
  if (!el) return;

  if (error || state.vitalityNews.length === 0) {
    el.innerHTML = `<div class="empty"><div class="empty-icon">📋</div><div class="empty-title">Aucune actu CS2</div></div>`;
    return;
  }

  el.innerHTML = state.vitalityNews.map(a => `
    <div class="news-card" onclick="window.open('${escapeHtml(a.link)}', '_blank')">
      <div class="news-card-accent vitality-accent"></div>
      <div class="news-card-body">
        <div class="news-source">
          <span class="news-source-dot" style="background:var(--vitality)"></span>
          ${escapeHtml(a.source)} · ${timeAgo(a.pubDate)}
        </div>
        <div class="news-title">${escapeHtml(a.title)}</div>
      </div>
    </div>`).join("");

  const updateEl = document.getElementById("vitality-update");
  if (updateEl && state.lastVitalityUpdate) {
    updateEl.textContent = `Mis à jour ${timeAgo(state.lastVitalityUpdate)}`;
  }
}

// ===== SCORES PANEL =====
function renderScoresPanel() {
  const el = document.getElementById("all-scores");
  const all = [...state.vitalityMatches];

  if (all.length === 0) {
    el.innerHTML = `<div class="empty"><div class="empty-icon">📊</div><div class="empty-title">Aucun score disponible</div><div style="font-size:12px;color:var(--muted);margin-top:6px">Les données se chargent...</div></div>`;
    return;
  }

  el.innerHTML = all.slice(0, 10).map(m => renderMatchCard(m)).join("");
}

// ===== NOTIFICATIONS =====
function checkNotifStatus() {
  if ("Notification" in window) {
    state.notifEnabled = Notification.permission === "granted";
    updateNotifBtn();
  }
}

function updateNotifBtn() {
  const btn = document.getElementById("notifBtn");
  if (state.notifEnabled) {
    btn.textContent = "🔔";
    btn.classList.add("active");
    btn.title = "Notifications activées";
  } else {
    btn.textContent = "🔕";
    btn.classList.remove("active");
    btn.title = "Activer les notifications";
  }
}

async function requestNotifications() {
  if (!("Notification" in window)) {
    alert("Les notifications ne sont pas supportées sur ce navigateur.");
    return;
  }

  if (Notification.permission === "granted") {
    state.notifEnabled = true;
    updateNotifBtn();
    sendNotif("✅ Notifications activées !", "Tu recevras les actus PSG et les matchs Vitality.", "#");
    renderNotifBanner();
    return;
  }

  if (Notification.permission === "denied") {
    alert("Les notifications sont bloquées.\n\nSur iPhone : Réglages → Safari → Notifications → Autoriser pour ce site.");
    return;
  }

  const perm = await Notification.requestPermission();
  state.notifEnabled = perm === "granted";
  updateNotifBtn();
  renderNotifBanner();

  if (perm === "granted") {
    sendNotif("✅ Super !", "Tu recevras toutes les actus PSG et les scores Vitality.", "#");
  }
}

function sendNotif(title, body, url = "#") {
  if (!state.notifEnabled || Notification.permission !== "granted") return;

  if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
    navigator.serviceWorker.controller.postMessage({
      type: "SHOW_NOTIF",
      title,
      body,
      url
    });
  } else {
    new Notification(title, {
      body,
      icon: "icons/icon192.png",
      badge: "icons/icon72.png"
    });
  }
}

function renderNotifBanner() {
  const area = document.getElementById("psg-notif-area");
  if (!area) return;

  if (state.notifEnabled) {
    area.innerHTML = ""; // Masquer si déjà activé
    return;
  }

  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const isPWA = window.navigator.standalone === true;

  if (isIOS && !isPWA) {
    area.innerHTML = `
      <div class="install-banner">
        <div class="notif-banner-title">📲 Installe l'app pour les notifications</div>
        <div style="font-size:12px;color:var(--muted);margin-top:4px;line-height:1.5">Sur iPhone, les notifications nécessitent d'installer l'app depuis Safari.</div>
        <div class="install-steps">
          <div class="install-step"><div class="step-num">1</div>Appuie sur <strong>⎋ Partager</strong> en bas de Safari</div>
          <div class="install-step"><div class="step-num">2</div>Sélectionne <strong>"Sur l'écran d'accueil"</strong></div>
          <div class="install-step"><div class="step-num">3</div>Ouvre l'app depuis ton écran d'accueil</div>
          <div class="install-step"><div class="step-num">4</div>Accepte les notifications quand demandé</div>
        </div>
      </div>`;
  } else {
    area.innerHTML = `
      <div class="notif-banner">
        <div class="notif-banner-icon">🔔</div>
        <div class="notif-banner-text">
          <div class="notif-banner-title">Active les notifications</div>
          <div class="notif-banner-sub">Reçois les actus PSG et les alertes matchs Vitality en temps réel.</div>
          <button class="notif-banner-btn" onclick="requestNotifications()">Activer les notifications</button>
        </div>
      </div>`;
  }
}

// ===== SERVICE WORKER =====
async function registerServiceWorker() {
  if ("serviceWorker" in navigator) {
    try {
      const reg = await navigator.serviceWorker.register("sw.js");
      console.log("SW registered:", reg.scope);

      // Écouter les messages du SW
      navigator.serviceWorker.addEventListener("message", (e) => {
        if (e.data?.type === "REFRESH") loadAll();
      });
    } catch (e) {
      console.warn("SW registration failed:", e);
    }
  }
}

// ===== UTILS =====
function timeAgo(dateStr) {
  if (!dateStr) return "";
  const diff = Date.now() - new Date(dateStr).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "à l'instant";
  if (m < 60) return `il y a ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `il y a ${h}h`;
  const d = Math.floor(h / 24);
  return `il y a ${d}j`;
}

function formatTime(timestamp) {
  const d = new Date(timestamp);
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  const isTomorrow = d.toDateString() === new Date(now.getTime() + 86400000).toDateString();
  const time = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  if (isToday) return `Aujourd'hui ${time}`;
  if (isTomorrow) return `Demain ${time}`;
  return d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric" }) + ` ${time}`;
}

function isRecent(dateStr, hours) {
  return Date.now() - new Date(dateStr).getTime() < hours * 3600000;
}

function markSeen(ids) {
  const all = [...new Set([...state.seenNewsIds, ...ids])].slice(-200);
  state.seenNewsIds = all;
  try { localStorage.setItem("seenIds", JSON.stringify(all)); } catch (e) {}
}

function escapeHtml(str) {
  if (!str) return "";
  return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
