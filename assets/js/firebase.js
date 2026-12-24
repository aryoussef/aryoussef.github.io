// Shared Firebase configuration and initialization for both sections of this site:
// Personal website and Tech radar. These identifiers are public by design;
// data is protected by Firestore Security Rules and Firebase App Check.
export const firebaseConfig = {
  apiKey: "AIzaSyBfgVJX-iLptIEAXWPFYwJT5AZb1kfgk4c",
  authDomain: "ayway-1042.firebaseapp.com",
  projectId: "ayway-1042",
  storageBucket: "ayway-1042.firebasestorage.app",
  messagingSenderId: "34065139414",
  appId: "1:34065139414:web:5b80dda58ddf581425eb77",
  measurementId: "YOUR_MEASUREMENT_ID" // Optional (Analytics)
};

// Public Fraud Defense (reCAPTCHA Enterprise) Web site key for Firebase App Check.
export const appCheckSiteKey = "6Lfygk8uAAAAABshfL9AhlIu7h40BN8_YtIRoHTQ";

import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.15.0/firebase-app.js';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'https://www.gstatic.com/firebasejs/12.15.0/firebase-app-check.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/12.15.0/firebase-auth.js';
import { getFirestore } from 'https://www.gstatic.com/firebasejs/12.15.0/firebase-firestore.js';

export let app = null;
export let db = null;
export let auth = null;
export let firebaseReady = false;

export function isFirebaseConfigured() {
  return Boolean(
    firebaseConfig.apiKey && !firebaseConfig.apiKey.startsWith("YOUR_") &&
    firebaseConfig.projectId && !firebaseConfig.projectId.startsWith("YOUR_")
  );
}

export function initFirebase() {
  if (firebaseReady) return true;
  if (!isFirebaseConfigured()) {
    console.info("Firebase not configured; running in local-only mode.");
    return false;
  }
  try {
    app = initializeApp(firebaseConfig);

    // Local development uses an App Check debug token instead of adding
    // localhost to the production Fraud Defense key's allowed domains.
    if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
      self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
    }

    // Initialize App Check before any Firestore requests so attestation tokens
    // are attached. Register the Web app with the reCAPTCHA Enterprise provider
    // (Fraud Defense) in Firebase Console using appCheckSiteKey.
    initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey),
      isTokenAutoRefreshEnabled: true
    });

    db = getFirestore(app);
    auth = getAuth(app);
    firebaseReady = true;
    console.info("Firebase initialized for project:", firebaseConfig.projectId);
    return true;
  } catch (error) {
    console.warn("Firebase init failed; running in local-only mode.", error);
    return false;
  }
}

// Initialize once per page load, shared by site.js and radar.js.
initFirebase();
