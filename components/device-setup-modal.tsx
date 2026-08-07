"use client";

import { useState } from "react";
import { CheckCircle2, X } from "lucide-react";
import { normalizeMac } from "@/lib/device-api";

export type NewDeviceDetails = {
  atomizers: number;
  mac: string;
  name: string;
};

export function DeviceSetupModal({
  busy,
  error,
  onClose,
  onComplete,
}: {
  busy: boolean;
  error: string;
  onClose: () => void;
  onComplete: (device: NewDeviceDetails) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [mac, setMac] = useState("");
  const [atomizers, setAtomizers] = useState("5");
  const normalizedMac = normalizeMac(mac);

  async function register() {
    if (!name.trim() || !normalizedMac) return;
    await onComplete({ name: name.trim(), mac: normalizedMac, atomizers: Number(atomizers) });
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="modal-card setup-modal" role="dialog" aria-modal="true" aria-labelledby="setup-device-title">
        <div className="modal-title">
          <div>
            <span className="step-label">Device registration</span>
            <h2 id="setup-device-title">Add diffuser using MAC ID</h2>
            <p>Enter the MAC ID of a diffuser that is already online and connected to MQTT.</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close setup"><X size={18} /></button>
        </div>

        <div className="modal-form">
          <label>Device name<input value={name} onChange={(event) => setName(event.target.value)} placeholder="Example: Reception Diffuser" autoComplete="off" /></label>
          <label>Device MAC ID<input value={mac} onChange={(event) => setMac(event.target.value)} placeholder="A4:CF:12:8B:31:90" autoCapitalize="characters" autoComplete="off" /></label>
          {mac && !normalizedMac && <span className="field-error">Enter all 12 characters of the MAC ID.</span>}
          <p className="local-page-note">Use the Wi-Fi MAC printed in the ESP32 Serial Monitor or shown in the Android app—not the Bluetooth MAC.</p>
          <label>Number of atomizers<select value={atomizers} onChange={(event) => setAtomizers(event.target.value)}>{Array.from({ length: 10 }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}</select></label>
          {error && <p className="device-message error" role="alert">{error}</p>}
          <button className="primary-button full" onClick={register} disabled={busy || !name.trim() || !normalizedMac}>{busy ? "Adding diffuser…" : <><CheckCircle2 size={17} /> Add diffuser</>}</button>
        </div>
      </section>
    </div>
  );
}
