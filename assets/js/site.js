import { db, firebaseReady } from './firebase.js';
import {
  collection, doc, addDoc, setDoc, increment, serverTimestamp,
  onSnapshot, query, orderBy, limit, startAfter, getDocs
} from 'https://www.gstatic.com/firebasejs/12.15.0/firebase-firestore.js';

const SITE_VISITS_COUNTER_PATH = "counters/siteVisits";
const GUESTBOOK_COLLECTION = 'guestbookMessages';
const GUESTBOOK_PAGE_SIZE = 6;
const GUESTBOOK_MAX_NAME = 60;
const GUESTBOOK_MAX_MESSAGE = 1000;

document.addEventListener('DOMContentLoaded', () => {
  initNavigation();
  initVisitorCounter();
  initQRCode();
  initGuestbook();
  initStatsAnimation();
});

function initNavigation() {
  const nav = document.querySelector('.main-nav');
  if (!nav) return;
  const toggle = nav.querySelector('.nav-toggle');
  const links = nav.querySelector('.nav-links');
  if (!toggle || !links) return;

  const close = () => {
    nav.classList.remove('is-open');
    toggle.setAttribute('aria-expanded', 'false');
  };

  toggle.addEventListener('click', () => {
    const open = nav.classList.toggle('is-open');
    toggle.setAttribute('aria-expanded', String(open));
  });

  links.querySelectorAll('a').forEach((a) => a.addEventListener('click', close));
  document.addEventListener('click', (e) => {
    if (!nav.contains(e.target)) close();
  });
  window.addEventListener('resize', () => {
    if (window.innerWidth > 900) close();
  });
}

function trackVisit() {
  if (!firebaseReady || !db) return;
  const payload = {
    page: window.location.pathname,
    href: window.location.href,
    referrer: document.referrer || null,
    timestamp: new Date().toISOString(),
    userAgent: navigator.userAgent || null,
    language: navigator.language || null,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || null,
    screen: (window.screen && window.screen.width) ? `${window.screen.width}x${window.screen.height}` : null,
    visitorCounter: 1
  };
  // Detailed visit log (write-only in Security Rules; never read by the browser).
  addDoc(collection(db, "siteVisitors"), payload)
    .then((docRef) => {
      console.log("Visit saved to Firebase (siteVisitors):", docRef.id);
    })
    .catch((error) => {
      console.warn("Visit tracking unavailable:", error?.message || error);
    });

  // Atomic counter document: one read per client instead of the whole collection.
  setDoc(doc(db, SITE_VISITS_COUNTER_PATH), {
    total: increment(1),
    updatedAt: serverTimestamp()
  }, { merge: true })
    .catch((error) => {
      console.warn("Visit counter update unavailable:", error?.message || error);
    });
}

function initVisitorCounter() {
  // Always show a local count so the UI feels alive even without Firebase.
  const localKey = 'siteVisitCount';
  const localCount = Number(localStorage.getItem(localKey) || 0) + 1;
  localStorage.setItem(localKey, String(localCount));
  setVisitorCount(localCount);

  if (!firebaseReady || !db) return;

  trackVisit();
  onSnapshot(doc(db, SITE_VISITS_COUNTER_PATH), (snapshot) => {
    const total = Number(snapshot.data()?.total || 0);
    if (total > 0) setVisitorCount(total);
  }, (error) => {
    console.warn("Visitor counter snapshot unavailable:", error?.message || error);
  });
}

function setVisitorCount(total) {
  const ids = ['site-visitors', 'blog-visitors'];
  ids.forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(total);
  });
}

// QR Code
function initQRCode() {
  const qrContainer = document.getElementById("qrcode");
  const input = document.getElementById("urlinput");
  const button = document.getElementById("generate-qr-btn");
  if (!qrContainer) return;

  const defaultUrl = (input && input.value.trim()) || "https://aryoussef.github.io/";
  if (input && !input.value.trim()) input.value = defaultUrl;

  const render = (url) => {
    const value = (url || "").trim();
    if (!value) {
      showQRMessage("Please enter a URL to generate a QR code.");
      return;
    }
    if (typeof window.QRCode === "undefined" || typeof window.QRCode.toString !== "function") {
      showQRMessage("QR code library could not be loaded.");
      return;
    }
    window.QRCode.toString(value, {
      type: "svg",
      width: 220,
      margin: 1,
      color: { dark: "#1e293b", light: "#ffffff" },
      errorCorrectionLevel: "H"
    }, (err, svg) => {
      if (err) {
        console.warn("QR generation failed:", err);
        showQRMessage("QR code could not be generated.");
        return;
      }
      qrContainer.innerHTML = svg;
      const svgEl = qrContainer.querySelector("svg");
      if (svgEl) {
        svgEl.setAttribute("role", "img");
        svgEl.setAttribute("aria-label", "QR code");
        svgEl.style.display = "block";
        svgEl.style.maxWidth = "100%";
        svgEl.style.height = "auto";
      }
      showQRMessage("QR code generated.");
      saveVisitorInfo(value);
    });
  };

  window.generateQRCode = (url) => {
    render(url);
    return true;
  };

  if (button) {
    button.addEventListener("click", () => render(input ? input.value : defaultUrl));
  }
  if (input) {
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        render(input.value);
      }
    });
  }

  // Generate an initial QR code so the box is never empty.
  render(defaultUrl);
}

function showQRMessage(message) {
  const el = document.getElementById("qr-message");
  if (el) el.textContent = message;
}

function saveVisitorInfo(url) {
  const visitorCounter = Number(localStorage.getItem('qrGenerationCount') || 0) + 1;
  localStorage.setItem('qrGenerationCount', String(visitorCounter));
  const visitorLabel = document.getElementById('visitor-num');
  if (visitorLabel) visitorLabel.textContent = String(visitorCounter);

  if (!firebaseReady || !db) return;
  const payload = {
    url: url,
    page: window.location.pathname,
    timestamp: new Date().toISOString(),
    referrer: document.referrer || null,
    userAgent: navigator.userAgent || null,
    visitorCounter: visitorCounter
  };
  addDoc(collection(db, "websiteVisitors"), payload)
    .then((docRef) => {
      console.log("QR visitor data saved to Firebase (websiteVisitors):", docRef.id);
    })
    .catch((error) => {
      console.warn("Visitor data save unavailable:", error?.message || error);
    });
}

// Guestbook ("Livre d'or") backed by the Firestore `guestbookMessages` collection
function initGuestbook() {
  const form = document.getElementById('guestbookForm');
  const list = document.getElementById('guestbook-list');
  if (!form || !list) return;

  const nameInput = document.getElementById('guestbook-name');
  const messageInput = document.getElementById('guestbook-message');
  const charCount = document.getElementById('guestbook-char-count');
  const submitBtn = document.getElementById('guestbook-submit');
  const status = document.getElementById('guestbookFormStatus');
  const pagination = document.getElementById('guestbook-pagination');
  const prevBtn = document.getElementById('guestbook-prev');
  const nextBtn = document.getElementById('guestbook-next');
  const pageInfo = document.getElementById('guestbook-page-info');
  const refreshBtn = document.getElementById('guestbook-refresh');

  // Cached pages of messages plus the Firestore cursor at the end of each page.
  let pages = [];
  let cursors = [];
  let pageHasNext = [];
  let pageIndex = 0;
  let loading = false;

  const setStatus = (text, type = '') => {
    if (!status) return;
    status.textContent = text;
    status.className = type ? `form-status is-${type}` : 'form-status';
  };

  const updateCharCount = () => {
    if (charCount && messageInput) charCount.textContent = String(messageInput.value.length);
  };

  const setPlaceholder = (text, isError = false) => {
    list.replaceChildren();
    const p = document.createElement('p');
    p.className = isError ? 'guestbook-placeholder is-error' : 'guestbook-placeholder';
    p.textContent = text;
    list.appendChild(p);
    if (pagination) pagination.hidden = true;
  };

  const formatDate = (value) => {
    if (!value) return '';
    try {
      const date = typeof value.toDate === 'function' ? value.toDate() : new Date(value);
      if (Number.isNaN(date.getTime())) return '';
      return new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short'
      }).format(date);
    } catch (error) {
      return '';
    }
  };

  const createEntry = (data) => {
    const name = String(data.name || 'Anonymous').slice(0, GUESTBOOK_MAX_NAME);
    const message = String(data.message || '').slice(0, GUESTBOOK_MAX_MESSAGE);
    const dateText = formatDate(data.createdAt);

    const article = document.createElement('article');
    article.className = 'guestbook-entry';

    const header = document.createElement('div');
    header.className = 'guestbook-entry-header';

    const avatar = document.createElement('span');
    avatar.className = 'guestbook-avatar';
    avatar.setAttribute('aria-hidden', 'true');
    avatar.textContent = name.charAt(0).toUpperCase() || '?';

    const identity = document.createElement('div');
    identity.className = 'guestbook-identity';

    const author = document.createElement('p');
    author.className = 'guestbook-author';
    author.textContent = name;
    identity.appendChild(author);

    if (dateText) {
      const time = document.createElement('time');
      time.className = 'guestbook-date';
      time.textContent = dateText;
      identity.appendChild(time);
    }

    header.append(avatar, identity);

    const body = document.createElement('p');
    body.className = 'guestbook-entry-text';
    body.textContent = message;

    article.append(header, body);
    return article;
  };

  const renderPage = () => {
    const entries = pages[pageIndex] || [];
    list.replaceChildren();

    if (!entries.length) {
      setPlaceholder('No messages yet. Be the first to sign the guestbook!');
      return;
    }

    const fragment = document.createDocumentFragment();
    entries.forEach((data) => fragment.appendChild(createEntry(data)));
    list.appendChild(fragment);

    if (pagination) {
      const showPagination = pages.length > 1 || pageHasNext[0];
      pagination.hidden = !showPagination;
      if (prevBtn) prevBtn.disabled = pageIndex === 0 || loading;
      if (nextBtn) nextBtn.disabled = (!pageHasNext[pageIndex] && pageIndex === pages.length - 1) || loading;
      if (pageInfo) pageInfo.textContent = `Page ${pageIndex + 1}`;
    }
  };

  const fetchPage = async (cursor = null) => {
    const constraints = [orderBy('createdAt', 'desc'), limit(GUESTBOOK_PAGE_SIZE + 1)];
    if (cursor) constraints.push(startAfter(cursor));
    const snapshot = await getDocs(query(collection(db, GUESTBOOK_COLLECTION), ...constraints));
    const docs = snapshot.docs;
    const visible = docs.slice(0, GUESTBOOK_PAGE_SIZE);
    return {
      entries: visible.map((d) => d.data()),
      cursor: visible.length ? visible[visible.length - 1] : null,
      hasMore: docs.length > GUESTBOOK_PAGE_SIZE
    };
  };

  const loadInitialPage = async () => {
    if (!firebaseReady || !db) {
      setPlaceholder('The guestbook is currently unavailable. You can still reach me by email.', true);
      return;
    }
    loading = true;
    setPlaceholder('Loading messages…');
    try {
      const result = await fetchPage();
      pages = [result.entries];
      cursors = [result.cursor];
      pageHasNext = [result.hasMore];
      pageIndex = 0;
    } catch (error) {
      console.warn('Guestbook load unavailable:', error?.message || error);
      setPlaceholder('Could not load guestbook messages. Please try again later.', true);
      return;
    } finally {
      loading = false;
    }
    renderPage();
  };

  const goNext = async () => {
    if (loading || !firebaseReady || !db) return;
    if (pageIndex + 1 < pages.length) {
      pageIndex += 1;
      renderPage();
      return;
    }
    if (!pageHasNext[pageIndex] || !cursors[pageIndex]) return;

    loading = true;
    renderPage();
    try {
      const result = await fetchPage(cursors[pageIndex]);
      pages.push(result.entries);
      cursors.push(result.cursor);
      pageHasNext.push(result.hasMore);
      pageIndex += 1;
    } catch (error) {
      console.warn('Guestbook next page unavailable:', error?.message || error);
      setStatus('Could not load more messages. Please try again.', 'error');
    } finally {
      loading = false;
      renderPage();
    }
  };

  const goPrev = () => {
    if (loading || pageIndex === 0) return;
    pageIndex -= 1;
    renderPage();
  };

  if (messageInput) messageInput.addEventListener('input', updateCharCount);
  if (prevBtn) prevBtn.addEventListener('click', goPrev);
  if (nextBtn) nextBtn.addEventListener('click', goNext);
  if (refreshBtn) refreshBtn.addEventListener('click', loadInitialPage);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = (nameInput?.value || '').trim();
    const message = (messageInput?.value || '').trim();

    if (!name || !message) {
      setStatus('Please enter both your name and your message.', 'error');
      return;
    }
    if (name.length > GUESTBOOK_MAX_NAME || message.length > GUESTBOOK_MAX_MESSAGE) {
      setStatus('Your name or message is too long.', 'error');
      return;
    }
    if (!firebaseReady || !db) {
      setStatus('The guestbook is currently unavailable. Please try again later.', 'error');
      return;
    }

    if (submitBtn) submitBtn.disabled = true;
    setStatus('Saving your message…');
    try {
      await addDoc(collection(db, GUESTBOOK_COLLECTION), {
        name,
        message,
        createdAt: serverTimestamp()
      });
      form.reset();
      updateCharCount();
      setStatus('Thank you! Your message has been added to the guestbook.', 'success');
      await loadInitialPage();
    } catch (error) {
      console.warn('Guestbook save unavailable:', error?.message || error);
      setStatus('Could not save your message. Please try again later.', 'error');
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  loadInitialPage();
}

// Subtle stat count-up when visible
function initStatsAnimation() {
  const stats = Array.from(document.querySelectorAll('.stat-number[data-target]'));
  if (!stats.length) return;

  const animate = (el) => {
    if (el.dataset.animated === 'true') return;
    el.dataset.animated = 'true';
    const target = Number(el.dataset.target || 0);
    const suffix = el.textContent.replace(/[0-9]/g, '').trim();
    const duration = 900;
    const start = performance.now();

    const tick = (now) => {
      const p = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - p, 3);
      const value = Math.round(target * eased);
      el.textContent = `${value}${suffix}`;
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };

  if (!('IntersectionObserver' in window)) {
    stats.forEach(animate);
    return;
  }

  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        animate(entry.target);
        io.unobserve(entry.target);
      }
    });
  }, { threshold: 0.4 });

  stats.forEach((el) => io.observe(el));
}
