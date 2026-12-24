import { db, auth, firebaseReady } from './firebase.js';
import {
  collection, getDocs, query, orderBy, limit, where, startAfter,
  doc, setDoc, deleteDoc
} from 'https://www.gstatic.com/firebasejs/12.15.0/firebase-firestore.js';
import {
  onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signOut
} from 'https://www.gstatic.com/firebasejs/12.15.0/firebase-auth.js';

const PAGE_SIZE = 12;
const $ = (id) => document.getElementById(id);

let articles = [];
let lastVisible = null;
let hasMore = true;
let loading = false;
let selectedCategory = 'all';
let selectedTechnology = null;
let searchTerm = '';
let sortDirection = 'desc';
let currentUser = null;
let savedBookmarks = new Set();
let allTechnologies = [];

const escapeHTML = (value = "") => String(value).replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));

const safeURL = (value) => {
  try {
    const u = new URL(value);
    return ["http:", "https:"].includes(u.protocol) ? escapeHTML(u.href) : "#";
  } catch { return "#"; }
};

const asDate = (value) => {
  if (!value) return null;
  if (typeof value.toDate === "function") return value.toDate();
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

const dateLabel = (value) => {
  const d = asDate(value);
  return d ? d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "Date unavailable";
};

const taxonomy = () => {
  try {
    return JSON.parse($("radar-taxonomy")?.textContent || "{}");
  } catch { return {}; }
};

function setFeedback(message) {
  const el = $("radar-feedback");
  if (el) el.textContent = message || "";
}

function showMessage(message, targetId = "news-grid") {
  const host = $(targetId);
  if (host) host.innerHTML = `<div class="radar-status">${escapeHTML(message)}</div>`;
}

function buildArticlesQuery() {
  const constraints = [orderBy("publishedAt", sortDirection)];
  if (selectedCategory !== "all") constraints.push(where("category", "==", selectedCategory));
  if (selectedTechnology) constraints.push(where("technologies", "array-contains", selectedTechnology));
  if (lastVisible) constraints.push(startAfter(lastVisible));
  constraints.push(limit(PAGE_SIZE));
  return query(collection(db, "articles"), ...constraints);
}

async function loadArticles({ reset = true } = {}) {
  if (!$("news-grid")) return;
  if (!db) {
    showMessage("Firebase is not configured yet. Add your Firebase Web App configuration to assets/js/firebase.js.");
    return;
  }
  if (loading) return;
  if (reset) {
    articles = [];
    lastVisible = null;
    hasMore = true;
  }
  loading = true;
  try {
    const snap = await getDocs(buildArticlesQuery());
    const docs = snap.docs;
    articles.push(...docs.map(d => ({ id: d.id, ...d.data() })));
    lastVisible = docs.length ? docs[docs.length - 1] : null;
    hasMore = docs.length === PAGE_SIZE;
    setFeedback("");
    renderArticles();
  } catch (error) {
    console.error("Article loading failed:", error);
    showMessage("Could not load articles. Check Firestore rules and composite indexes for category/technology filters.");
    setFeedback(error?.message || "Query failed.");
  } finally {
    loading = false;
  }
}

function renderArticles() {
  const grid = $("news-grid");
  if (!grid) return;

  const filtered = articles.filter(a => {
    const category = a.category || "other";
    const haystack = [a.title, a.description, a.sourceName,
      (a.technologies || []).join(" "), category].join(" ").toLowerCase();
    return (selectedCategory === "all" || category === selectedCategory)
      && haystack.includes(searchTerm);
  });

  const countEl = $("article-count");
  if (countEl) {
    countEl.textContent = `${filtered.length} loaded${hasMore ? " (more available)" : ""}`;
  }
  const emptyEl = $("empty-state");
  if (emptyEl) emptyEl.hidden = filtered.length !== 0;
  const moreBtn = $("load-more");
  if (moreBtn) moreBtn.hidden = !hasMore || filtered.length === 0;

  grid.innerHTML = filtered.map(a => {
    const saved = savedBookmarks.has(a.id);
    return `<article class="radar-card card-surface article-card">
      <div class="radar-card-meta">
        <span class="radar-card-category">${escapeHTML((a.category || "technology").replaceAll("-", " "))}</span>
        <time>${dateLabel(a.publishedAt)}</time>
      </div>
      <h3>${escapeHTML(a.title || "Untitled article")}</h3>
      <p>${escapeHTML(a.description || "Open the original source to read more.")}</p>
      <div class="radar-card-footer">
        <span>${escapeHTML(a.sourceName || "External source")}</span>
        <span class="radar-card-actions">
          <button class="radar-bookmark" type="button" data-bookmark="${escapeHTML(a.id)}" aria-pressed="${saved}" title="${saved ? "Remove bookmark" : "Save article"}">${saved ? "★ Saved" : "☆ Save"}</button>
          <a href="${safeURL(a.url)}" target="_blank" rel="noopener noreferrer">Read source ↗</a>
        </span>
      </div>
    </article>`;
  }).join("");

  if (selectedTechnology && !searchTerm) {
    setFeedback(`Filtered by technology: ${selectedTechnology} (select the chip again to clear)`);
  }
}

function renderTechnologies() {
  const chipHost = $("technology-list");
  const directory = $("technology-directory");
  const data = allTechnologies.length ? allTechnologies : (taxonomy().technologies || []);

  if (chipHost) {
    chipHost.innerHTML = data.length
      ? data.slice(0, 12).map(t => {
          const active = selectedTechnology === t.name;
          return `<button type="button" class="radar-topic-chip${active ? " active" : ""}" data-technology="${escapeHTML(t.name)}" aria-pressed="${active}">${escapeHTML(t.name)}${active ? " ×" : " ↗"}</button>`;
        }).join("")
      : `<div class="radar-status">No technologies available yet.</div>`;
  }
  if (directory) {
    directory.innerHTML = data.length
      ? data.map(t => `<article class="radar-card card-surface radar-tech-card">
          <div class="eyebrow">${escapeHTML((t.category || "technology").replaceAll("-", " "))}</div>
          <h3>${escapeHTML(t.name)}</h3>
          <p>${escapeHTML(t.description || "Follow developments and news related to this technology.")}</p>
          <div class="radar-card-footer">
            <a href="/radar/?tech=${encodeURIComponent(t.name)}">View articles <span aria-hidden="true">→</span></a>
          </div>
        </article>`).join("")
      : `<div class="radar-status">No technologies available yet.</div>`;
  }
}

async function loadTechnologies() {
  if (!db) { renderTechnologies(); return; }
  try {
    const snap = await getDocs(query(collection(db, "technologies"), orderBy("name"), limit(100)));
    allTechnologies = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch (error) {
    console.warn("Technology directory unavailable:", error);
  }
  renderTechnologies();
}

function velocityLabel(signal) {
  const delta = Number(signal.velocity ?? ((signal.mentionCount7d || 0) - (signal.previous7dCount || 0)));
  if (!Number.isFinite(delta) || delta === 0) return { text: "Steady week-over-week", cls: "" };
  return {
    text: `${delta > 0 ? "+" : ""}${delta} vs prior week`,
    cls: delta > 0 ? "is-up" : "is-down"
  };
}

function renderTrending(signals = []) {
  const host = $("trending-list");
  if (!host) return;
  if (!signals.length) {
    showMessage("Trend signals will appear after the collector writes computed signals to Firestore.", "trending-list");
    const asOf = $("trending-asof");
    if (asOf) asOf.textContent = "";
    return;
  }
  host.innerHTML = signals.map((s, i) => {
    const velocity = velocityLabel(s);
    const count = Number(s.mentionCount30d || 0);
    return `<article class="radar-card card-surface radar-trend-card">
      <div class="radar-trend-rank">${String(i + 1).padStart(2, "0")}</div>
      <div class="radar-trend-body">
        <h3>${escapeHTML(s.name || s.id)}</h3>
        <p>${escapeHTML(s.description || "Mentions in collected articles")}</p>
      </div>
      <div class="radar-trend-metrics">
        <span class="radar-trend-count">${count} ${count === 1 ? "mention" : "mentions"} / 30d</span>
        <span class="radar-trend-velocity ${velocity.cls}">${escapeHTML(velocity.text)}</span>
      </div>
    </article>`;
  }).join("");

  const asOfEl = $("trending-asof");
  if (asOfEl) {
    const updated = asDate(signals[0].updatedAt);
    asOfEl.textContent = updated ? `Signals calculated ${dateLabel(updated)} from collected RSS coverage.` : "";
  }
}

async function loadTrending() {
  const host = $("trending-list");
  if (!host) return;
  if (!db) { renderTrending(); return; }
  try {
    const snap = await getDocs(query(collection(db, "trendSignals"), orderBy("mentionCount30d", "desc"), limit(20)));
    renderTrending(snap.docs.map(d => ({ id: d.id, ...d.data() })));
  } catch (error) {
    console.warn("Trend signals unavailable:", error);
    showMessage("Could not load trend signals. Check Firestore rules and indexes.", "trending-list");
  }
}

async function toggleBookmark(articleId, button) {
  if (!currentUser || !db) {
    setFeedback("Sign in with Google to save articles.");
    return;
  }
  const ref = doc(db, "users", currentUser.uid, "bookmarks", articleId);
  const wasSaved = savedBookmarks.has(articleId);
  try {
    if (wasSaved) {
      await deleteDoc(ref);
      savedBookmarks.delete(articleId);
    } else {
      await setDoc(ref, { articleId, createdAt: new Date() });
      savedBookmarks.add(articleId);
    }
    const saved = savedBookmarks.has(articleId);
    button.setAttribute("aria-pressed", String(saved));
    button.textContent = saved ? "★ Saved" : "☆ Save";
    button.title = saved ? "Remove bookmark" : "Save article";
    setFeedback(saved ? "Saved to your bookmarks." : "Removed from your bookmarks.");
  } catch (error) {
    console.error("Bookmark update failed:", error);
    setFeedback("Could not update bookmark. Check Firestore rules.");
  }
}

function setupAuth() {
  const status = $("auth-status");
  const button = $("auth-button");
  if (!status || !button) return;
  if (!auth) {
    button.disabled = true;
    return;
  }
  onAuthStateChanged(auth, async (user) => {
    currentUser = user;
    status.textContent = user ? (user.displayName || user.email || "Signed in") : "Guest";
    button.textContent = user ? "Sign out" : "Sign in to save";
    savedBookmarks.clear();
    if (user && db) {
      try {
        const snap = await getDocs(collection(db, "users", user.uid, "bookmarks"));
        snap.docs.forEach(d => savedBookmarks.add(d.id));
      } catch (error) {
        console.warn("Bookmarks load unavailable:", error);
      }
    }
    renderArticles();
  });
  button.addEventListener("click", async () => {
    try {
      if (currentUser) await signOut(auth);
      else await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (error) {
      console.error("Authentication failed:", error);
      setFeedback("Authentication failed: " + (error?.message || "unknown error"));
    }
  });
}

function setupControls() {
  let searchTimer = null;
  $("search-input")?.addEventListener("input", e => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchTerm = e.target.value.toLowerCase().trim();
      renderArticles();
    }, 180);
  });
  $("clear-search")?.addEventListener("click", () => {
    const input = $("search-input");
    if (input) input.value = "";
    searchTerm = "";
    selectedTechnology = null;
    renderTechnologies();
    loadArticles();
  });
  $("sort-select")?.addEventListener("change", e => {
    sortDirection = e.target.value === "oldest" ? "asc" : "desc";
    loadArticles();
  });
  $("category-filters")?.addEventListener("click", e => {
    const btn = e.target.closest("[data-category]");
    if (!btn) return;
    selectedCategory = btn.dataset.category;
    document.querySelectorAll("#category-filters .radar-filter").forEach(b => {
      const active = b === btn;
      b.classList.toggle("active", active);
      b.setAttribute("aria-pressed", String(active));
    });
    loadArticles();
  });
  $("load-more")?.addEventListener("click", () => loadArticles({ reset: false }));
  $("news-grid")?.addEventListener("click", e => {
    const btn = e.target.closest("[data-bookmark]");
    if (btn) toggleBookmark(btn.dataset.bookmark, btn);
  });
  $("technology-list")?.addEventListener("click", e => {
    const btn = e.target.closest("[data-technology]");
    if (!btn) return;
    selectedTechnology = selectedTechnology === btn.dataset.technology ? null : btn.dataset.technology;
    searchTerm = "";
    const input = $("search-input");
    if (input) input.value = "";
    renderTechnologies();
    loadArticles();
    const grid = $("news-grid");
    if (grid) window.scrollTo({ top: grid.offsetTop - 120, behavior: "smooth" });
  });
}

async function init() {
  const params = new URLSearchParams(window.location.search);
  selectedTechnology = params.get("tech") || null;

  setupControls();
  setupAuth();

  if (!firebaseReady || !db) {
    showMessage("Firebase is not configured yet. Add your Firebase Web App configuration to assets/js/firebase.js.");
    renderTechnologies();
    renderTrending();
    return;
  }
  const tasks = [];
  if ($("technology-list") || $("technology-directory")) tasks.push(loadTechnologies());
  if ($("news-grid")) tasks.push(loadArticles());
  if ($("trending-list")) tasks.push(loadTrending());
  await Promise.all(tasks);
}

init();
