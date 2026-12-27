import { auth, googleProvider, persistenceReady, isFirebaseConfigured } from "./firebase.js";
import { ensureUserProfile } from "./users.js";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile as updateAuthProfile,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { createPageRouteUrl } from "./message-links.mjs";

const $ = id => document.getElementById(id);
let mode = "login";

function showError(message) {
  $("auth-error").textContent = message;
  $("auth-error").classList.remove("hidden");
}

function friendly(error) {
  const messages = {
    "auth/invalid-credential": "Email or password is incorrect.",
    "auth/user-not-found": "No account matches that email address.",
    "auth/wrong-password": "Incorrect password. Please try again.",
    "auth/email-already-in-use": "An account already exists for that email.",
    "auth/weak-password": "Choose a password with at least 6 characters.",
    "auth/popup-closed-by-user": "The Google sign-in window was closed.",
    "auth/unauthorized-domain":
      "This domain is not in Firebase Console → Authentication → Settings → Authorized domains.",
    "auth/operation-not-allowed":
      "This sign-in method isn't enabled yet in Firebase Authentication.",
    "auth/configuration-not-found":
      "Firebase Authentication hasn't been initialized in your Firebase Console yet.",
    "auth/network-request-failed": "Network error — check your connection and try again."
  };
  return messages[error?.code] || error?.message || "Something went wrong. Please try again.";
}

function setMode(next) {
  mode = next;
  $("auth-title").textContent = mode === "login" ? "Welcome back!" : "Create an account";
  $("auth-description").textContent =
    mode === "login"
      ? "We're so excited to see you again!"
      : "Join Orbit servers, channels, and direct messages.";
  $("name-label").classList.toggle("hidden", mode === "login");
  $("display-name").required = mode === "register";
  $("password").autocomplete = mode === "login" ? "current-password" : "new-password";
  $("auth-submit").textContent = mode === "login" ? "Log In" : "Continue";
  $("switch-copy").textContent =
    mode === "login" ? "Need an account?" : "Already have an account?";
  $("switch-mode").textContent = mode === "login" ? "Register" : "Log In";
  $("auth-error").classList.add("hidden");
}

$("switch-mode").addEventListener("click", () => setMode(mode === "login" ? "register" : "login"));

$("auth-form").addEventListener("submit", async event => {
  event.preventDefault();
  $("auth-error").classList.add("hidden");
  $("auth-submit").disabled = true;
  try {
    await persistenceReady;
    if (!isFirebaseConfigured) {
      throw new Error("Add your Firebase web configuration in js/firebase.js before signing in.");
    }
    let credential;
    if (mode === "login") {
      credential = await signInWithEmailAndPassword(
        auth,
        $("email").value.trim(),
        $("password").value
      );
    } else {
      credential = await createUserWithEmailAndPassword(
        auth,
        $("email").value.trim(),
        $("password").value
      );
      const displayName = $("display-name").value.trim();
      if (displayName) await updateAuthProfile(credential.user, { displayName });
    }
    await ensureUserProfile(credential.user);
    location.href = createPageRouteUrl(location.href, "index.html");
  } catch (error) {
    console.error("Authentication failed:", error);
    showError(friendly(error));
  } finally {
    $("auth-submit").disabled = false;
  }
});

$("google-button").addEventListener("click", async () => {
  $("auth-error").classList.add("hidden");
  $("google-button").disabled = true;
  try {
    await persistenceReady;
    if (!isFirebaseConfigured) {
      throw new Error("Add your Firebase web configuration in js/firebase.js before signing in.");
    }
    const credential = await signInWithPopup(auth, googleProvider);
    await ensureUserProfile(credential.user);
    location.href = createPageRouteUrl(location.href, "index.html");
  } catch (error) {
    console.error("Google sign-in failed:", error);
    showError(friendly(error));
  } finally {
    $("google-button").disabled = false;
  }
});

onAuthStateChanged(auth, user => {
  if (user) location.replace(createPageRouteUrl(location.href, "index.html"));
});

if (!isFirebaseConfigured) {
  showError("Setup needed: paste your Firebase web app config into js/firebase.js.");
}
