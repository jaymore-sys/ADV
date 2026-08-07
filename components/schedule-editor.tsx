"use client";

import { useMemo, useState } from "react";
import { Save, X } from "lucide-react";
import type { ScheduleEvent } from "@/lib/types";

const dayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export type ScheduleDraft = Omit<ScheduleEvent, "id" | "atomizerId">;

export function ScheduleEditor({
  atomizerId,
  busy,
  event,
  onClose,
  onSave,
}: {
  atomizerId: number;
  busy: boolean;
  event?: ScheduleEvent;
  onClose: () => void;
  onSave: (draft: ScheduleDraft) => Promise<void>;
}) {
  const [name, setName] = useState(event?.name || "New fragrance event");
  const [days, setDays] = useState(event?.days || [false, true, true, true, true, true, false]);
  const [start, setStart] = useState(event?.start || "09:00");
  const [stop, setStop] = useState(event?.stop || "18:00");
  const [runSec, setRunSec] = useState(String(event?.runSec ?? 30));
  const [pauseSec, setPauseSec] = useState(String(event?.pauseSec ?? 120));
  const [enabled, setEnabled] = useState(event?.enabled ?? true);
  const [error, setError] = useState("");

  const canSave = useMemo(() => name.trim() && days.some(Boolean) && start && stop, [days, name, start, stop]);

  async function save() {
    setError("");
    if (!canSave) return;
    if (stop <= start) {
      setError("Stop time must be later than start time. Overnight events should be split into two events.");
      return;
    }

    const run = Number(runSec);
    const pause = Number(pauseSec);
    if (!Number.isInteger(run) || !Number.isInteger(pause) || run < 0 || pause < 0 || run > 3600 || pause > 3600) {
      setError("Run and pause values must be whole seconds between 0 and 3600.");
      return;
    }

    await onSave({ name: name.trim(), days, start, stop, runSec: run, pauseSec: pause, enabled });
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(click) => { if (click.target === click.currentTarget) onClose(); }}>
      <section className="modal-card schedule-modal" role="dialog" aria-modal="true" aria-labelledby="schedule-title">
        <div className="modal-title">
          <div><span className="step-label">Fragrance {atomizerId}</span><h2 id="schedule-title">{event ? "Edit schedule" : "Create schedule"}</h2><p>The ESP32 stores and runs this schedule even if the internet disconnects.</p></div>
          <button className="icon-button" onClick={onClose} aria-label="Close schedule editor"><X size={18} /></button>
        </div>

        <div className="modal-form">
          <label>Event name<input value={name} onChange={(change) => setName(change.target.value)} maxLength={40} /></label>
          <fieldset className="day-fieldset"><legend>Active days</legend><div className="day-grid">{dayLabels.map((label, index) => <button type="button" key={label} className={days[index] ? "selected" : ""} onClick={() => setDays((current) => current.map((value, item) => item === index ? !value : value))}>{label}</button>)}</div></fieldset>
          <div className="two-field-grid"><label>Start time<input type="time" value={start} onChange={(change) => setStart(change.target.value)} /></label><label>Stop time<input type="time" value={stop} onChange={(change) => setStop(change.target.value)} /></label></div>
          <div className="two-field-grid"><label>Run seconds<input type="number" min="0" max="3600" inputMode="numeric" value={runSec} onChange={(change) => setRunSec(change.target.value)} /></label><label>Pause seconds<input type="number" min="0" max="3600" inputMode="numeric" value={pauseSec} onChange={(change) => setPauseSec(change.target.value)} /></label></div>
          <label className="switch-row"><span><strong>Event enabled</strong><small>It will be sent to the diffuser immediately.</small></span><input type="checkbox" checked={enabled} onChange={(change) => setEnabled(change.target.checked)} /></label>
          {error && <p className="device-message error" role="alert">{error}</p>}
          <div className="modal-actions"><button className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" onClick={save} disabled={busy || !canSave}>{busy ? "Saving…" : <><Save size={17} /> Save schedule</>}</button></div>
        </div>
      </section>
    </div>
  );
}
