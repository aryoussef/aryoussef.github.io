// Firebase Configuration - Replace with your own Firebase project config
// Create a Firebase project at https://console.firebase.google.com/
// Go to Project Settings > General > Firebase SDK configuration

// Firebase v9 modular SDK
const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.firebasestorage.app",
  messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
  appId: "YOUR_APP_ID"
};

// Initialize Firebase
import { initializeApp } from 'https://www.gstatic.com/firebasejs/9.6.0/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/9.6.0/firebase-auth.js';
import { getFirestore, collection, addDoc, onSnapshot } from 'https://www.gstatic.com/firebasejs/9.6.0/firebase-firestore.js';

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);

// Common initialization code
document.addEventListener('DOMContentLoaded', () => {
  // Initialize visitor counter on page load
  initVisitorCounter();
});

// Track page visit
function trackVisit() {
  addDoc(collection(db, "siteVisitors"), {
    page: window.location.pathname,
    timestamp: new Date().toISOString(),
    visitorCounter: 1
  }).then(() => {
    console.log("Visit tracked");
  });
}

// Initialize visitor counter
function initVisitorCounter() {
  const visitorsRef = collection(db, "siteVisitors");
  onSnapshot(visitorsRef, (snapshot) => {
    let total = 0;
    snapshot.forEach((doc) => {
      const data = doc.data();
      if (data && data.visitorCounter) {
        total += data.visitorCounter;
      }
    });
    // This will be overridden by page-specific code
    console.log("Total visitors:", total);
  });
}

// QR Code initialization (will be called by page-specific code)
function initQRCode() {
  // QRCode library is loaded via import map or script tag
  console.log("QRCode initialization placeholder");
}

// Save visitor info to Firebase
function saveVisitorInfo(url) {
  const visitorCounter = localStorage.getItem('visitorCounter') || 0;
  addDoc(collection(db, "websiteVisitors"), {
    url: url,
    timestamp: new Date().toISOString(),
    visitorCounter: parseInt(visitorCounter)
  }).then(() => {
    console.log("Visitor data saved to Firebase");
    localStorage.setItem('visitorCounter', parseInt(visitorCounter) + 1);
  }).catch((error) => {
    console.error("Error saving visitor data: ", error);
  });
}

// Generate QR code (calls QRCode library)
function generateQRCode(url) {
  if (typeof QRCode !== 'undefined') {
    const qrContainer = document.getElementById("qrcode");
    if (!window.qrcode) {
      window.qrcode = new QRCode(qrContainer, {
        text: "https://aryoussef.github.io/",
        width: 256,
        height: 256,
        colorDark: "#000000",
        colorLight: "#ffffff",
        correctLevel: QRCode.CorrectLevel.H
      });
    }
    window.qrcode.makeCode(url);
  }
  saveVisitorInfo(url);
  return true;
}
