// Firebase Web SDK configuration for Orbit.
// Safe for client-side use: never place service-account keys or secrets here.
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import {
  getAuth,
  setPersistence,
  browserLocalPersistence,
  GoogleAuthProvider,
  connectAuthEmulator
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
  getFirestore,
  connectFirestoreEmulator
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
const firebaseConfig = {
  apiKey: "AIzaSyAv8z5hP3Wmts-xyx4ZXiY4Ij4TRlwrpvM",
  authDomain: "orbit-messaging-909eb.firebaseapp.com",
  projectId: "orbit-messaging-909eb",
  storageBucket: "orbit-messaging-909eb.firebasestorage.app",
  messagingSenderId: "474633789434",
  appId: "1:474633789434:web:926783c2b6f4dc92cf0e43",
  measurementId: "G-KV2RV5RSC8"
};

export const isFirebaseConfigured = !Object.values(firebaseConfig).some(
    value => !value || String(value).startsWith("YOUR_")
);

export const firebaseApp = initializeApp(firebaseConfig);
export const auth = getAuth(firebaseApp);
export const db = getFirestore(firebaseApp);

// Opt-in local Firebase Emulator Suite support via `?emulator=true` or window flag.
const useEmulators =
    typeof window !== "undefined" &&
    (window.ORBIT_USE_EMULATORS === true ||
        new URLSearchParams(window.location.search).get("emulator") === "true");

if (useEmulators && ["localhost", "127.0.0.1"].includes(window.location.hostname)) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
  console.info("[Orbit] Connected to local Firebase Emulators (Auth :9099, Firestore :8080).");
}

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

export const persistenceReady = setPersistence(auth, browserLocalPersistence).catch(err => {
  console.warn("[Orbit] Could not set local auth persistence:", err);
});
