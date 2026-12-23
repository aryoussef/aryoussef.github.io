// Firebase Configuration (public identifiers — protected by Security Rules + App Check)
const firebaseConfig = {
  apiKey: "AIzaSyBfgVJX-iLptIEAXWPFYwJT5AZb1kfgk4c",
  authDomain: "ayway-1042.firebaseapp.com",
  projectId: "ayway-1042",
  storageBucket: "ayway-1042.firebasestorage.app",
  messagingSenderId: "34065139414",
  appId: "1:34065139414:web:5b80dda58ddf581425eb77",
  measurementId: "YOUR_MEASUREMENT_ID" // Optional (Analytics)
};

// Public reCAPTCHA v3 site key for Firebase App Check (safe to expose in client code).
const appCheckSiteKey = "6Lfygk8uAAAAABshfL9AhlIu7h40BN8_YtIRoHTQ";
const SITE_VISITS_COUNTER_PATH = "counters/siteVisits";

import { initializeApp } from 'https://www.gstatic.com/firebasejs/9.6.0/firebase-app.js';
import { initializeAppCheck, ReCaptchaV3Provider } from 'https://www.gstatic.com/firebasejs/9.6.0/firebase-app-check.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/9.6.0/firebase-auth.js';
import { getFirestore, collection, doc, addDoc, setDoc, increment, serverTimestamp, onSnapshot } from 'https://www.gstatic.com/firebasejs/9.6.0/firebase-firestore.js';

let app;
let db;
let auth;
let firebaseReady = false;

function isFirebaseConfigured() {
  // appId is recommended for Firebase Web apps, but Firestore can initialize with the core fields.
  // We require apiKey + projectId; appId is warned about if missing.
  return (
    firebaseConfig.apiKey &&
    !firebaseConfig.apiKey.startsWith("YOUR_") &&
    firebaseConfig.projectId &&
    !firebaseConfig.projectId.startsWith("YOUR_")
  );
}

function initFirebase() {
  if (!isFirebaseConfigured()) {
    const missing = [];
    if (!firebaseConfig.apiKey || firebaseConfig.apiKey.startsWith("YOUR_")) missing.push("apiKey");
    if (!firebaseConfig.projectId || firebaseConfig.projectId.startsWith("YOUR_")) missing.push("projectId");
    console.info("Firebase not configured; running in local-only mode. Missing:", missing.join(", "));
    return;
  }
  const recommendedMissing = [];
  if (!firebaseConfig.appId || firebaseConfig.appId.startsWith("YOUR_")) recommendedMissing.push("appId");
  if (recommendedMissing.length) {
    console.warn("Firebase config is missing recommended fields:", recommendedMissing.join(", "), "(continuing with core config).");
  }
  try {
    app = initializeApp(firebaseConfig);

    // Initialize App Check before any Firestore requests so attestation tokens
    // are attached. Enforce App Check for Cloud Firestore in Firebase Console.
    initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(appCheckSiteKey),
      isTokenAutoRefreshEnabled: true
    });

    db = getFirestore(app);
    auth = getAuth(app);
    firebaseReady = true;
    console.info("Firebase initialized for project:", firebaseConfig.projectId);
  } catch (error) {
    console.warn("Firebase init failed; running in local-only mode.", error);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  initFirebase();
  initNavigation();
  initVisitorCounter();
  initQRCode();
  initContactForm();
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
    if (typeof window.QRCode === "undefined") {
      showQRMessage("QR code library could not be loaded.");
      return;
    }
    qrContainer.innerHTML = "";
    window.qrcode = new window.QRCode(qrContainer, {
      text: value,
      width: 220,
      height: 220,
      colorDark: "#1e293b",
      colorLight: "#ffffff",
      correctLevel: window.QRCode.CorrectLevel.H
    });
    showQRMessage("QR code generated.");
    saveVisitorInfo(value);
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

// Contact form (static-site friendly)
function initContactForm() {
  const form = document.getElementById('contactForm');
  const status = document.getElementById('formStatus');
  if (!form) return;

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = (document.getElementById('name')?.value || '').trim();
    const email = (document.getElementById('email')?.value || '').trim();
    const message = (document.getElementById('message')?.value || '').trim();

    if (!name || !email || !message) {
      if (status) {
        status.textContent = 'Please fill in all fields.';
        status.className = 'form-status is-error';
      }
      return;
    }

    const subject = encodeURIComponent(`Website contact from ${name}`);
    const body = encodeURIComponent(`Name: ${name}\nEmail: ${email}\n\n${message}`);
    const mailto = `mailto:arahou.y@gmail.com?subject=${subject}&body=${body}`;

    if (status) {
      status.textContent = 'Opening your email app to send the message...';
      status.className = 'form-status is-success';
    }
    window.location.href = mailto;
    form.reset();
  });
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
