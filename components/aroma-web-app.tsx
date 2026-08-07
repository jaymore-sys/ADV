"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { AuthPanel } from "@/components/auth-panel";
import { AromaDashboard } from "@/components/aroma-dashboard";

export function AromaWebApp() {
  const [user, setUser] = useState<User | null>(null);
  const [preview, setPreview] = useState(false);
  const [checking, setChecking] = useState(Boolean(auth));

  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    if (!auth) return;
    return onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setChecking(false);
    });
  }, []);

  if (checking) return <main className="app-shell" style={{ display: "grid", placeItems: "center", color: "#3f2728" }}>Opening AVD…</main>;
  if (!user && !preview) return <AuthPanel onPreview={() => setPreview(true)} />;
  return <AromaDashboard user={user} onExit={() => setPreview(false)} />;
}
