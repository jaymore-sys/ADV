"use client";

import { useMemo, useState } from "react";
import { Bluetooth, CheckCircle2, Eye, EyeOff, LoaderCircle, X } from "lucide-react";
import { getBluetoothSupport, provisionWifiOverBluetooth } from "@/lib/ble-provisioning";

export function BluetoothWifiModal({ onClose }: { onClose: () => void }) {
  const support = useMemo(() => getBluetoothSupport(), []);
  const [ssid, setSsid] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const passwordValid = password.length === 0 || (password.length >= 8 && password.length <= 63);
  const canConnect = support.available && ssid.trim().length > 0 && ssid.trim().length <= 32 && passwordValid && !busy;

  async function connect() {
    if (!canConnect) return;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const result = await provisionWifiOverBluetooth(ssid.trim(), password);
      setSuccess(`${result.deviceName} received the Wi-Fi details. Wait about 20 seconds, then add its Wi-Fi MAC ID.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Bluetooth setup failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <section className="modal-card bluetooth-setup-modal" role="dialog" aria-modal="true" aria-labelledby="bluetooth-setup-title">
        <div className="modal-title">
          <div>
            <span className="step-label">Android Chrome & supported computers</span>
            <h2 id="bluetooth-setup-title">Connect diffuser using Bluetooth</h2>
            <p>Keep your phone on normal Wi-Fi or mobile data. The router password is sent directly to the nearby diffuser.</p>
          </div>
          <button className="icon-button" onClick={onClose} disabled={busy} aria-label="Close Bluetooth setup"><X size={18} /></button>
        </div>

        {!support.available ? (
          <div className="bluetooth-unsupported" role="status"><Bluetooth size={22} /><div><strong>Bluetooth setup is not available</strong><p>{support.reason}</p></div></div>
        ) : success ? (
          <div className="bluetooth-success" role="status"><CheckCircle2 size={24} /><div><strong>Wi-Fi details sent</strong><p>{success}</p></div></div>
        ) : (
          <div className="modal-form">
            <label>Home or office Wi-Fi name<input value={ssid} maxLength={32} onChange={(event) => setSsid(event.target.value)} placeholder="Enter the exact 2.4 GHz Wi-Fi name" autoComplete="off" /></label>
            <label>Wi-Fi password<div className="password-field"><input value={password} maxLength={63} type={showPassword ? "text" : "password"} onChange={(event) => setPassword(event.target.value)} placeholder="Enter Wi-Fi password" autoComplete="new-password" /><button type="button" onClick={() => setShowPassword((current) => !current)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div></label>
            {password && !passwordValid && <span className="field-error">A secured Wi-Fi password must contain 8–63 characters.</span>}
            <p className="local-page-note">Turn on Bluetooth and keep the diffuser powered nearby. When the device list opens, select your Valencia diffuser.</p>
            {error && <p className="device-message error" role="alert">{error}</p>}
            <button className="primary-button full" onClick={connect} disabled={!canConnect}>{busy ? <><LoaderCircle className="spin" size={17} /> Connecting…</> : <><Bluetooth size={17} /> Find diffuser & send Wi-Fi</>}</button>
          </div>
        )}

        {(success || !support.available) && <button className="secondary-button full-width" onClick={onClose}>Close</button>}
      </section>
    </div>
  );
}
