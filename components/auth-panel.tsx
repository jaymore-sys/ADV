"use client";

import { useState, type FormEvent } from "react";
import { ArrowRight, KeyRound, Mail, UserRound } from "lucide-react";
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  updateProfile,
} from "firebase/auth";
import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import { auth, db, firebaseReady } from "@/lib/firebase";

type Mode = "signin" | "signup" | "forgot";

export function AuthPanel({ onPreview }: { onPreview: () => void }) {
  const [mode, setMode] = useState<Mode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const title = mode === "signin" ? "Welcome back" : mode === "signup" ? "Create your account" : "Reset password";
  const intro = mode === "signin"
    ? "Sign in to control and monitor your aroma diffusers."
    : mode === "signup"
      ? "Create an account for your devices, schedules and fragrance data."
      : "Enter your registered email and we will send a reset link.";

  async function submit(event: FormEvent) {
    event.preventDefault();
    setMessage("");

    if (!firebaseReady || !auth || !db) {
      setMessage("Firebase details are not connected yet. Use Preview dashboard while setup is completed.");
      return;
    }

    setBusy(true);
    try {
      if (mode === "forgot") {
        await sendPasswordResetEmail(auth, email.trim());
        setMessage("Password reset link sent. Please check your email.");
        return;
      }

      if (mode === "signup") {
        const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(credential.user, { displayName: name.trim() });
        await setDoc(doc(db, "users", credential.user.uid), {
          uid: credential.user.uid,
          displayName: name.trim(),
          email: credential.user.email,
          createdAt: serverTimestamp(),
          lastSeenAt: serverTimestamp(),
        }, { merge: true });
      } else {
        const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
        await setDoc(doc(db, "users", credential.user.uid), {
          lastLoginAt: serverTimestamp(),
          lastSeenAt: serverTimestamp(),
        }, { merge: true });
      }
    } catch (error) {
      const text = error instanceof Error ? error.message.replace("Firebase: ", "") : "Something went wrong.";
      setMessage(text);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-shell app-shell">
      <section className="auth-art safe-top">
        <div className="brand-lockup">
          <span className="brand-mark">AVD</span>
          <div><strong>Valencia</strong><br /><small>Smart Aroma</small></div>
        </div>
        <div className="auth-copy">
          <p className="eyebrow">Intelligent fragrance control</p>
          <h1>Your spaces, perfectly scented.</h1>
          <p>One calm place to control fragrance schedules, monitor oil levels and manage every connected diffuser.</p>
        </div>
      </section>

      <section className="auth-form-side safe-bottom">
        <form className="auth-card" onSubmit={submit}>
          <p className="eyebrow" style={{ color: "#684346" }}>AVD web application</p>
          <h2>{title}</h2>
          <p className="auth-intro">{intro}</p>

          <div className="field-grid">
            {mode === "signup" && (
              <div className="field">
                <label htmlFor="name">Name</label>
                <div className="input-wrap">
                  <UserRound size={18} />
                  <input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your full name" autoComplete="name" required />
                </div>
              </div>
            )}
            <div className="field">
              <label htmlFor="email">Email</label>
              <div className="input-wrap">
                <Mail size={18} />
                <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" autoComplete="email" required />
              </div>
            </div>
            {mode !== "forgot" && (
              <div className="field">
                <label htmlFor="password">Password</label>
                <div className="input-wrap">
                  <KeyRound size={18} />
                  <input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Minimum 6 characters" autoComplete={mode === "signup" ? "new-password" : "current-password"} minLength={6} required />
                </div>
              </div>
            )}
          </div>

          {mode === "signin" && (
            <div className="auth-actions">
              <button type="button" className="text-button" onClick={() => { setMode("forgot"); setMessage(""); }}>Forgot password?</button>
              <button type="button" className="text-button" onClick={() => { setMode("signup"); setMessage(""); }}>Create account</button>
            </div>
          )}

          <button className="primary-button full" type="submit" disabled={busy}>
            {busy ? "Please wait…" : mode === "signin" ? "Sign in" : mode === "signup" ? "Create account" : "Send reset link"}
            {!busy && <ArrowRight size={18} />}
          </button>

          {mode !== "signin" && (
            <button type="button" className="preview-link" onClick={() => { setMode("signin"); setMessage(""); }}>Back to sign in</button>
          )}
          {message && <p className="status-message" role="status">{message}</p>}
          <button type="button" className="preview-link" onClick={onPreview}>Preview dashboard without signing in</button>
        </form>
      </section>
    </main>
  );
}
