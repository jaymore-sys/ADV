"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Bluetooth, CalendarClock, ChevronRight, CircleUserRound, Clock3, Droplets, ExternalLink, Gauge, LayoutGrid,
  LockKeyhole, LockKeyholeOpen, LogOut, Mail, Pencil, Plus, Power, RefreshCw,
  ScanLine, Settings2, Sparkles, Trash2, UserRound, Wifi, WifiOff,
} from "lucide-react";
import {
  collection, deleteDoc, doc, getDoc, onSnapshot, serverTimestamp, setDoc,
  writeBatch,
} from "firebase/firestore";
import { signOut, updateProfile, type User } from "firebase/auth";
import { auth, db } from "@/lib/firebase";
import { formatRuntime, requestDevice } from "@/lib/device-api";
import type { AromaDevice, Atomizer, ScheduleEvent, ViewName } from "@/lib/types";
import { DeviceSetupModal, type NewDeviceDetails } from "@/components/device-setup-modal";
import { BluetoothWifiModal } from "@/components/bluetooth-wifi-modal";
import { ScheduleEditor, type ScheduleDraft } from "@/components/schedule-editor";

const previewDevices: AromaDevice[] = [
  { id: "A4:CF:12:8B:31:90", name: "Reception Diffuser", model: "INHOUSE_5CH", atomizers: 5, online: true, locked: false, ssid: "Valencia Office" },
  { id: "A4:CF:12:8B:44:72", name: "Conference Room", model: "INHOUSE_5CH", atomizers: 5, online: false, locked: false },
];

const previewAtomizers: Atomizer[] = [
  { id: 1, name: "Ocean Breeze", oil: 88, active: false, runtimeSeconds: 12600 },
  { id: 2, name: "Frangipani", oil: 72, active: true, runtimeSeconds: 9800 },
  { id: 3, name: "Evoke", oil: 46, active: false, runtimeSeconds: 7200 },
  { id: 4, name: "Oudh Shukran", oil: 24, active: false, runtimeSeconds: 4300 },
  { id: 5, name: "Lavender", oil: 62, active: false, runtimeSeconds: 8100 },
];

const previewEvents: ScheduleEvent[] = [
  { id: 1, name: "Morning Welcome", atomizerId: 1, days: [false, true, true, true, true, true, true], start: "09:00", stop: "13:00", runSec: 30, pauseSec: 120, enabled: true },
  { id: 2, name: "Evening Ambience", atomizerId: 1, days: [false, true, true, true, true, true, false], start: "17:30", stop: "20:30", runSec: 20, pauseSec: 180, enabled: true },
  { id: 3, name: "Weekend Light", atomizerId: 1, days: [true, false, false, false, false, false, false], start: "11:00", stop: "15:00", runSec: 15, pauseSec: 240, enabled: false },
];

const navigation: { view: ViewName; label: string; icon: typeof LayoutGrid }[] = [
  { view: "devices", label: "My Devices", icon: LayoutGrid },
  { view: "atomizers", label: "Fragrances", icon: Sparkles },
  { view: "events", label: "Schedules", icon: CalendarClock },
  { view: "profile", label: "Profile", icon: UserRound },
];

const dayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function createAtomizers(count: number): Atomizer[] {
  return Array.from({ length: Math.max(1, count) }, (_, index) => ({
    id: index + 1,
    name: `Fragrance ${index + 1}`,
    oil: 0,
    active: false,
    runtimeSeconds: 0,
  }));
}

function timeParts(value: string) {
  const [hour, minute] = value.split(":").map(Number);
  return { hour: hour || 0, minute: minute || 0 };
}

function eventDays(days: boolean[]) {
  const selected = dayLabels.filter((_, index) => days[index]);
  if (selected.length === 7) return "Every day";
  if (selected.join("|") === "Mon|Tue|Wed|Thu|Fri") return "Weekdays";
  return selected.join(", ") || "No days";
}

export function AromaDashboard({ user, onExit }: { user: User | null; onExit: () => void }) {
  const [view, setView] = useState<ViewName>("devices");
  const [devices, setDevices] = useState<AromaDevice[]>(user ? [] : previewDevices);
  const [activeDeviceId, setActiveDeviceId] = useState(user ? "" : previewDevices[0].id);
  const [atomizers, setAtomizers] = useState<Atomizer[]>(user ? [] : previewAtomizers);
  const [events, setEvents] = useState<ScheduleEvent[]>(user ? [] : previewEvents);
  const [selectedAtomizerId, setSelectedAtomizerId] = useState(1);
  const [showDeviceSetup, setShowDeviceSetup] = useState(false);
  const [showBluetoothSetup, setShowBluetoothSetup] = useState(false);
  const [editingEvent, setEditingEvent] = useState<ScheduleEvent | null | undefined>(undefined);
  const [deviceBusy, setDeviceBusy] = useState(false);
  const [manualBusy, setManualBusy] = useState<number | null>(null);
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [lockBusy, setLockBusy] = useState(false);
  const [setupError, setSetupError] = useState("");
  const [message, setMessage] = useState("");
  const [profileName, setProfileName] = useState(user?.displayName || "");
  const [profilePhone, setProfilePhone] = useState("");
  const [profileBusy, setProfileBusy] = useState(false);
  const [clock, setClock] = useState(() => Date.now());

  const liveDevices = useMemo(() => devices.map((device) => ({
    ...device,
    online: device.lastSeenAt ? clock - device.lastSeenAt < 25_000 : false,
  })), [clock, devices]);
  const activeDevice = useMemo(() => liveDevices.find((device) => device.id === activeDeviceId) || liveDevices[0], [activeDeviceId, liveDevices]);
  const displayName = user?.displayName?.trim() || profileName.trim() || "Valencia User";
  const initials = displayName.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "VU";
  const onlineCount = liveDevices.filter((device) => device.online).length;
  const lowOilCount = atomizers.filter((atomizer) => atomizer.oil < 30).length;
  const activeDeviceDocumentId = activeDevice?.id || "";
  const activeDeviceAtomizers = activeDevice?.atomizers || 0;

  const pageTitle = view === "devices" ? "My Devices" : view === "atomizers" ? activeDevice?.name || "Fragrances" : view === "events" ? "Fragrance Schedules" : "My Profile";
  const pageIntro = view === "devices" ? "Connect, monitor and manage your aroma diffusers." : view === "atomizers" ? "Manual controls, oil levels and runtime." : view === "events" ? "Schedules are stored on the ESP32 and continue offline." : "Your Valencia Aroma account information.";

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 5_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!user || !db) return;
    return onSnapshot(collection(db, "users", user.uid, "devices"), (snapshot) => {
      const fromCloud = snapshot.docs.map((item) => {
        const data = item.data();
        const lastSeenAt = typeof data.lastSeenAt?.toMillis === "function"
          ? data.lastSeenAt.toMillis()
          : Number(data.lastSeenAt || 0) || undefined;
        return {
          id: item.id,
          name: String(data.displayName || item.id),
          model: String(data.model || "INHOUSE_5CH"),
          atomizers: Math.max(1, Number(data.atomizers || 5)),
          checking: false,
          online: data.online === true,
          locked: data.locked === true,
          ip: typeof data.ip === "string" ? data.ip : undefined,
          lastSeenAt,
          ssid: typeof data.ssid === "string" ? data.ssid : undefined,
        } satisfies AromaDevice;
      });

      setDevices(fromCloud);
      setActiveDeviceId((current) => current && fromCloud.some((device) => device.id === current) ? current : fromCloud[0]?.id || "");
    }, () => setMessage("Could not load your devices. Check the Firestore rules."));
  }, [user]);

  useEffect(() => {
    if (!user || !db) return;
    return onSnapshot(doc(db, "users", user.uid), (snapshot) => {
      const data = snapshot.data();
      setProfileName(String(data?.displayName || user.displayName || ""));
      setProfilePhone(String(data?.phoneNumber || ""));
    });
  }, [user]);

  useEffect(() => {
    if (!activeDeviceDocumentId) return;
    if (!user || !db) {
      const timer = window.setTimeout(() => {
        setSelectedAtomizerId((current) => current <= activeDeviceAtomizers ? current : 1);
        setAtomizers(previewAtomizers.slice(0, activeDeviceAtomizers));
      }, 0);
      return () => window.clearTimeout(timer);
    }

    return onSnapshot(collection(db, "users", user.uid, "devices", activeDeviceDocumentId, "atomizers"), (snapshot) => {
      setSelectedAtomizerId((current) => current <= activeDeviceAtomizers ? current : 1);
      const defaults = createAtomizers(activeDeviceAtomizers);
      const cloud = new Map(snapshot.docs.map((item) => [Number(item.id), item.data()]));
      setAtomizers(defaults.map((item) => {
        const data = cloud.get(item.id);
        return data ? {
          ...item,
          name: String(data.name || item.name),
          oil: Math.max(0, Math.min(100, Number(data.oilLevel ?? item.oil))),
          active: data.active === true,
          runtimeSeconds: Number(data.runtimeSeconds || 0),
        } : item;
      }));
    });
  }, [activeDeviceAtomizers, activeDeviceDocumentId, user]);

  useEffect(() => {
    if (!activeDeviceDocumentId) return;
    if (!user || !db) {
      const timer = window.setTimeout(() => setEvents(previewEvents.filter((event) => event.atomizerId === selectedAtomizerId)), 0);
      return () => window.clearTimeout(timer);
    }

    return onSnapshot(collection(db, "users", user.uid, "devices", activeDeviceDocumentId, "atomizers", String(selectedAtomizerId), "events"), (snapshot) => {
      setEvents(snapshot.docs.map((item) => {
        const data = item.data();
        const start = data.start || `${String(Number(data.startHour || 0)).padStart(2, "0")}:${String(Number(data.startMin || 0)).padStart(2, "0")}`;
        const stop = data.stop || `${String(Number(data.stopHour || 0)).padStart(2, "0")}:${String(Number(data.stopMin || 0)).padStart(2, "0")}`;
        return {
          id: Number(item.id),
          name: String(data.name || `Event ${item.id}`),
          atomizerId: selectedAtomizerId,
          days: Array.isArray(data.days) && data.days.length === 7 ? data.days.map(Boolean) : [false, true, true, true, true, true, false],
          start,
          stop,
          runSec: Number(data.onSec ?? data.runSec ?? 0),
          pauseSec: Number(data.offSec ?? data.pauseSec ?? 0),
          enabled: data.enabled !== false,
        } satisfies ScheduleEvent;
      }).sort((a, b) => a.id - b.id));
    });
  }, [activeDeviceDocumentId, selectedAtomizerId, user]);

  async function addDevice(details: NewDeviceDetails) {
    setDeviceBusy(true);
    setSetupError("");
    try {
      const device: AromaDevice = { id: details.mac, name: details.name, model: "INHOUSE_5CH", atomizers: details.atomizers, checking: false, online: false, locked: false };
      if (user && db) {
        const firestore = db;
        const registryRef = doc(firestore, "devices", details.mac);
        const userDeviceRef = doc(firestore, "users", user.uid, "devices", details.mac);
        const registry = await getDoc(registryRef);
        const ownerUid = registry.data()?.ownerUid;
        if (ownerUid && ownerUid !== user.uid) {
          throw new Error("This diffuser is already registered to another account.");
        }

        // Do not use a Firestore transaction here. The VPS bridge updates the
        // registry document on every MQTT heartbeat, which can continuously
        // retry a transaction and leave the registration button spinning.
        const batch = writeBatch(firestore);
        batch.set(registryRef, {
          ownerUid: user.uid,
          updatedAt: serverTimestamp(),
        }, { merge: true });
        batch.set(userDeviceRef, {
          atomizers: details.atomizers,
          createdAt: serverTimestamp(),
          displayName: details.name,
          model: "INHOUSE_5CH",
          updatedAt: serverTimestamp(),
          wifiMac: details.mac,
        }, { merge: true });
        Array.from({ length: details.atomizers }, (_, index) => {
          batch.set(doc(firestore, "users", user.uid, "devices", details.mac, "atomizers", String(index + 1)), {
            index,
            label: `Atomizer ${index + 1}`,
            name: `Fragrance ${index + 1}`,
            oilLevel: 0,
            runtimeSeconds: 0,
            updatedAt: serverTimestamp(),
          }, { merge: true });
        });
        await batch.commit();
      } else {
        setDevices((current) => [...current, device]);
      }
      setActiveDeviceId(details.mac);
      setShowDeviceSetup(false);
      setMessage("Diffuser added. Its status will appear after the next MQTT heartbeat.");
    } catch (error) {
      setSetupError(error instanceof Error ? error.message : "The diffuser could not be added.");
    } finally {
      setDeviceBusy(false);
    }
  }

  async function sendManualCommand(atomizerId: number, state: boolean) {
    if (!activeDevice) return;
    const previous = atomizers;
    setAtomizers((current) => current.map((item) => ({ ...item, active: item.id === atomizerId ? state : false })));
    if (!user) return;

    setManualBusy(atomizerId);
    setMessage("");
    try {
      const result = await requestDevice(user, { action: "command", deviceId: activeDevice.id, payload: { cmd: "manual_atomizer", relay: atomizerId, state } });
      if (result.acknowledged !== true) throw new Error("The diffuser did not acknowledge the command.");
      if (db) {
        const firestore = db;
        const batch = writeBatch(firestore);
        atomizers.forEach((atomizer) => batch.set(doc(firestore, "users", user.uid, "devices", activeDevice.id, "atomizers", String(atomizer.id)), { active: atomizer.id === atomizerId ? state : false, updatedAt: serverTimestamp() }, { merge: true }));
        await batch.commit();
      }
      setMessage(`${atomizers.find((item) => item.id === atomizerId)?.name || `Fragrance ${atomizerId}`} turned ${state ? "on" : "off"}.`);
    } catch (error) {
      setAtomizers(previous);
      setMessage(error instanceof Error ? error.message : "The diffuser did not receive the command.");
    } finally {
      setManualBusy(null);
    }
  }

  async function renameAtomizer(atomizer: Atomizer) {
    const nextName = window.prompt("Fragrance name", atomizer.name)?.trim();
    if (!nextName || !activeDevice) return;
    setAtomizers((current) => current.map((item) => item.id === atomizer.id ? { ...item, name: nextName } : item));
    if (user && db) await setDoc(doc(db, "users", user.uid, "devices", activeDevice.id, "atomizers", String(atomizer.id)), { index: atomizer.id - 1, label: `Atomizer ${atomizer.id}`, name: nextName, updatedAt: serverTimestamp() }, { merge: true });
  }

  async function toggleDeviceLock() {
    if (!activeDevice || !user) return;
    const nextLocked = !activeDevice.locked;
    if (nextLocked && !window.confirm("Locking stops manual controls and clears schedules currently stored on the diffuser. The Firebase schedule copies will remain available for resyncing after unlock.")) return;
    setLockBusy(true);
    setMessage("");
    try {
      const result = await requestDevice(user, { action: "command", deviceId: activeDevice.id, payload: { cmd: nextLocked ? "lock" : "unlock" } });
      if (result.acknowledged !== true) throw new Error("The diffuser did not confirm the lock change.");
      setDevices((current) => current.map((device) => device.id === activeDevice.id ? { ...device, locked: nextLocked } : device));
      setAtomizers((current) => current.map((atomizer) => ({ ...atomizer, active: false })));
      if (db) await setDoc(doc(db, "users", user.uid, "devices", activeDevice.id), { locked: nextLocked, updatedAt: serverTimestamp() }, { merge: true });
      setMessage(nextLocked ? "Diffuser locked." : "Diffuser unlocked. Resync schedules before automatic operation resumes.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The lock command failed.");
    } finally {
      setLockBusy(false);
    }
  }

  async function sendEventToDevice(event: ScheduleEvent) {
    if (!user || !activeDevice) return;
    for (let day = 0; day < 7; day += 1) {
      await requestDevice(user, {
        action: "command",
        deviceId: activeDevice.id,
        payload: {
          cmd: "set_slot",
          day: day + 1,
          enable: event.enabled && event.days[day],
          pause: event.pauseSec,
          relay: event.atomizerId,
          run: event.runSec,
          slot: event.id,
          start: event.start,
          stop: event.stop,
        },
      });
    }
  }

  async function saveEvent(draft: ScheduleDraft) {
    if (!activeDevice) return;
    const used = new Set(events.map((event) => event.id));
    const nextId = editingEvent?.id || Array.from({ length: 10 }, (_, index) => index + 1).find((id) => !used.has(id));
    if (!nextId) { setMessage("This fragrance already has the maximum 10 events."); return; }
    const event: ScheduleEvent = { ...draft, id: nextId, atomizerId: selectedAtomizerId };
    setScheduleBusy(true);
    setMessage("");
    try {
      if (user) await sendEventToDevice(event);
      if (user && db) {
        const start = timeParts(event.start);
        const stop = timeParts(event.stop);
        await setDoc(doc(db, "users", user.uid, "devices", activeDevice.id, "atomizers", String(selectedAtomizerId), "events", String(event.id)), {
          atomizerIndex: selectedAtomizerId,
          days: event.days,
          enabled: event.enabled,
          name: event.name,
          offSec: event.pauseSec,
          onSec: event.runSec,
          start: event.start,
          startHour: start.hour,
          startMin: start.minute,
          stop: event.stop,
          stopHour: stop.hour,
          stopMin: stop.minute,
          updatedAt: serverTimestamp(),
        }, { merge: true });
      } else {
        setEvents((current) => [...current.filter((item) => item.id !== event.id), event].sort((a, b) => a.id - b.id));
      }
      setEditingEvent(undefined);
      setMessage("Schedule saved to Firebase and sent to the diffuser.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The schedule could not be saved.");
    } finally {
      setScheduleBusy(false);
    }
  }

  async function toggleEvent(event: ScheduleEvent) {
    const changed = { ...event, enabled: !event.enabled };
    setScheduleBusy(true);
    try {
      if (user) await sendEventToDevice(changed);
      if (user && db && activeDevice) await setDoc(doc(db, "users", user.uid, "devices", activeDevice.id, "atomizers", String(selectedAtomizerId), "events", String(event.id)), { enabled: changed.enabled, updatedAt: serverTimestamp() }, { merge: true });
      else setEvents((current) => current.map((item) => item.id === event.id ? changed : item));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The event could not be updated.");
    } finally {
      setScheduleBusy(false);
    }
  }

  async function removeEvent(event: ScheduleEvent) {
    if (!activeDevice || !window.confirm(`Delete “${event.name}”?`)) return;
    setScheduleBusy(true);
    try {
      if (user) await sendEventToDevice({ ...event, enabled: false, days: Array(7).fill(false) });
      if (user && db) await deleteDoc(doc(db, "users", user.uid, "devices", activeDevice.id, "atomizers", String(selectedAtomizerId), "events", String(event.id)));
      else setEvents((current) => current.filter((item) => item.id !== event.id));
      setMessage("Schedule deleted from the diffuser and Firebase.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The schedule could not be deleted.");
    } finally {
      setScheduleBusy(false);
    }
  }

  async function resyncEvents() {
    if (!user || !activeDevice) return;
    setScheduleBusy(true);
    setMessage("");
    try {
      for (const event of events) await sendEventToDevice(event);
      setMessage(`${events.length} schedule${events.length === 1 ? "" : "s"} sent to the diffuser.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Schedules could not be synced.");
    } finally {
      setScheduleBusy(false);
    }
  }

  async function saveProfile() {
    if (!user || !db || !profileName.trim()) return;
    setProfileBusy(true);
    try {
      await updateProfile(user, { displayName: profileName.trim() });
      await setDoc(doc(db, "users", user.uid), { displayName: profileName.trim(), email: user.email, phoneNumber: profilePhone.trim(), lastSeenAt: serverTimestamp() }, { merge: true });
      setMessage("Profile updated.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Profile could not be updated.");
    } finally {
      setProfileBusy(false);
    }
  }

  async function leave() {
    if (auth?.currentUser) await signOut(auth);
    onExit();
  }

  return (
    <main className="dashboard-shell app-shell">
      <aside className="sidebar safe-top safe-bottom">
        <div className="brand-lockup"><span className="brand-mark">AVD</span><div><strong>Valencia</strong><br /><small>Smart Aroma</small></div></div>
        <nav className="sidebar-nav" aria-label="Main navigation">{navigation.map(({ view: itemView, label, icon: Icon }) => <button key={itemView} className={`nav-button ${view === itemView ? "active" : ""}`} onClick={() => setView(itemView)}><Icon size={19} /> {label}</button>)}</nav>
        <button className="nav-button" onClick={leave}><LogOut size={19} /> Sign out</button>
        <div className="sidebar-footer"><strong>{displayName}</strong><span>{user?.email || "Preview mode"}</span></div>
      </aside>

      <section className="main-content">
        <header className="topbar">
          <div><h1>{pageTitle}</h1><p>{pageIntro}</p></div>
          <div className="profile-chip"><span className="avatar">{initials}</span><span>{displayName}</span></div>
        </header>

        {message && <p className="device-message" role="status">{message}</p>}

        {view === "devices" && <>
          <section className="stats-grid" aria-label="Device summary"><StatCard icon={Gauge} value={String(liveDevices.length)} label="Total devices" /><StatCard icon={Wifi} value={String(onlineCount)} label="Online now" /><StatCard icon={Droplets} value={String(lowOilCount)} label="Low oil" /></section>
          <section className="wifi-onboarding-card"><div className="wifi-onboarding-icon"><ScanLine size={23} /></div><div><span className="step-label">New device setup</span><h2>Connect the diffuser, then add its MAC ID</h2><p>On Android Chrome, send the 2.4 GHz Wi-Fi details through Bluetooth while your phone stays online. On iPhone, use the ESP Wi-Fi setup page.</p></div><div className="wifi-onboarding-actions"><button className="secondary-button" onClick={() => setShowBluetoothSetup(true)}><Bluetooth size={16} /> Set up with Bluetooth</button><a className="secondary-button" href="http://192.168.4.1" target="_blank" rel="noreferrer">iPhone: ESP Wi-Fi Setup <ExternalLink size={16} /></a><button className="primary-button" onClick={() => { setSetupError(""); setShowDeviceSetup(true); }}>Add by MAC ID <ChevronRight size={17} /></button></div></section>
          <div className="section-heading"><h2>Your diffusers</h2><button className="secondary-button" onClick={() => setShowDeviceSetup(true)}><Plus size={17} /> Add device</button></div>
          <section className="devices-grid">
            {liveDevices.length === 0 && <article className="empty-state"><Wifi size={32} /><h3>No diffusers added yet</h3><p>Enter the Wi-Fi MAC ID of a diffuser that is already online.</p><button className="primary-button" onClick={() => setShowDeviceSetup(true)}><Plus size={17} /> Add your first diffuser</button></article>}
            {liveDevices.map((device) => <article className="device-card" key={device.id}>
              <div className="device-card-top"><span className="connection-pill"><span className={`status-dot ${device.checking ? "checking" : device.online ? "" : "offline"}`} />{device.checking ? "Checking…" : device.online ? "Online" : "Offline"}</span>{device.locked ? <LockKeyhole size={18} /> : device.online ? <Wifi size={18} /> : <WifiOff size={18} />}</div>
              <h3>{device.name}</h3><div className="device-id">{device.id}</div>
              <div className="device-network"><span>{device.ssid || (device.online ? "Connected Wi-Fi" : "No live connection")}</span>{device.ip && <small>{device.ip}</small>}</div>
              <div className="device-card-footer"><span>{device.atomizers} fragrances</span><button className="open-device" onClick={() => { setActiveDeviceId(device.id); setView("atomizers"); }}>Open <ChevronRight size={15} /></button></div>
            </article>)}
          </section>
        </>}

        {view === "atomizers" && activeDevice && <>
          <div className="device-toolbar"><select value={activeDevice.id} onChange={(change) => setActiveDeviceId(change.target.value)}>{liveDevices.map((device) => <option key={device.id} value={device.id}>{device.name}</option>)}</select><button className={`secondary-button ${activeDevice.locked ? "danger" : ""}`} onClick={toggleDeviceLock} disabled={lockBusy || !user}>{activeDevice.locked ? <LockKeyholeOpen size={17} /> : <LockKeyhole size={17} />}{lockBusy ? "Please wait…" : activeDevice.locked ? "Unlock device" : "Lock device"}</button></div>
          <section className="stats-grid"><StatCard icon={Sparkles} value={String(atomizers.length)} label="Fragrances" /><StatCard icon={Power} value={String(atomizers.filter((item) => item.active).length)} label="Running" /><StatCard icon={Clock3} value={formatRuntime(atomizers.reduce((total, item) => total + item.runtimeSeconds, 0))} label="Total runtime" /></section>
          <div className="section-heading"><h2>Fragrances</h2><button className="secondary-button" onClick={() => setView("events")}>View schedules</button></div>
          {activeDevice.locked && <p className="lock-notice"><LockKeyhole size={17} /> This diffuser is locked. Manual controls and schedule changes are disabled.</p>}
          <section className="atomizer-grid">{atomizers.map((atomizer) => {
            const oilClass = atomizer.oil < 30 ? "low" : atomizer.oil < 60 ? "medium" : "";
            return <article className="atomizer-card" key={atomizer.id}>
              <div className="atomizer-head"><div><small>Fragrance {atomizer.id}</small><h3>{atomizer.name} <button className="rename-button" onClick={() => renameAtomizer(atomizer)} aria-label={`Rename ${atomizer.name}`}><Pencil size={13} /></button></h3></div><button className={`power-button ${atomizer.active ? "on" : ""}`} aria-label={`${atomizer.active ? "Turn off" : "Turn on"} ${atomizer.name}`} disabled={manualBusy !== null || activeDevice.locked || !activeDevice.online || !user} onClick={() => sendManualCommand(atomizer.id, !atomizer.active)}><Power size={21} /></button></div>
              <div className="oil-label"><span>Oil level</span><strong>{atomizer.oil}%</strong></div><div className="oil-track"><div className={`oil-fill ${oilClass}`} style={{ width: `${atomizer.oil}%` }} /></div>
              <div className="runtime-row"><Clock3 size={14} /><span>Runtime</span><strong>{formatRuntime(atomizer.runtimeSeconds)}</strong></div>
            </article>;
          })}</section>
        </>}

        {view === "events" && activeDevice && <section className="surface-card">
          <div className="schedule-toolbar"><div><span className="step-label">{activeDevice.name}</span><h2>Scheduled events</h2></div><div className="schedule-actions"><select aria-label="Fragrance" value={selectedAtomizerId} onChange={(change) => setSelectedAtomizerId(Number(change.target.value))}>{atomizers.map((atomizer) => <option key={atomizer.id} value={atomizer.id}>{atomizer.name}</option>)}</select><button className="secondary-button" onClick={resyncEvents} disabled={scheduleBusy || !user || activeDevice.locked}><RefreshCw size={16} /> Resync</button><button className="primary-button" onClick={() => setEditingEvent(null)} disabled={events.length >= 10 || activeDevice.locked}><Plus size={17} /> New event</button></div></div>
          {events.length === 0 && <div className="empty-schedules"><CalendarClock size={30} /><h3>No schedules for this fragrance</h3><p>Add the first event. Up to 10 events can be stored for each fragrance.</p></div>}
          <div className="event-list">{events.map((event) => <article className="event-card" key={event.id}>
            <div className="event-time"><strong>{event.start}</strong><span>to {event.stop}</span></div>
            <div><h3>{event.name}</h3><p>{eventDays(event.days)} · {event.runSec}s on · {event.pauseSec}s off</p></div>
            <div className="event-actions"><button className="icon-button" onClick={() => setEditingEvent(event)} aria-label={`Edit ${event.name}`}><Pencil size={16} /></button><button className="icon-button danger" onClick={() => removeEvent(event)} aria-label={`Delete ${event.name}`} disabled={scheduleBusy}><Trash2 size={16} /></button><button className={`toggle ${event.enabled ? "on" : ""}`} aria-label={`${event.enabled ? "Disable" : "Enable"} ${event.name}`} onClick={() => toggleEvent(event)} disabled={scheduleBusy || activeDevice.locked} /></div>
          </article>)}</div>
        </section>}

        {view === "profile" && <section className="surface-card profile-card">
          <div className="section-heading" style={{ marginTop: 0 }}><div><span className="step-label">Firebase account</span><h2>Account information</h2></div><Settings2 size={20} /></div>
          <form className="profile-form" onSubmit={(event) => { event.preventDefault(); void saveProfile(); }}><div className="field"><label htmlFor="profile-name">Name</label><div className="input-wrap"><CircleUserRound size={18} /><input id="profile-name" value={profileName} onChange={(change) => setProfileName(change.target.value)} /></div></div><div className="field"><label htmlFor="profile-email">Email</label><div className="input-wrap"><Mail size={18} /><input id="profile-email" value={user?.email || "preview@valencia.com"} type="email" disabled /></div></div><div className="field full-row"><label htmlFor="profile-phone">Phone</label><div className="input-wrap"><UserRound size={18} /><input id="profile-phone" value={profilePhone} onChange={(change) => setProfilePhone(change.target.value)} placeholder="Add phone number" type="tel" /></div></div><div className="full-row"><button className="primary-button" type="submit" disabled={profileBusy || !user}>{profileBusy ? "Saving…" : "Save profile"}</button></div></form>
        </section>}
      </section>

      <nav className="mobile-nav safe-bottom" aria-label="Mobile navigation">{navigation.map(({ view: itemView, label, icon: Icon }) => <button key={itemView} className={view === itemView ? "active" : ""} onClick={() => setView(itemView)}><Icon size={19} /><span>{label}</span></button>)}</nav>

      {showDeviceSetup && <DeviceSetupModal busy={deviceBusy} error={setupError} onClose={() => setShowDeviceSetup(false)} onOpenBluetooth={() => { setShowDeviceSetup(false); setShowBluetoothSetup(true); }} onComplete={addDevice} />}
      {showBluetoothSetup && <BluetoothWifiModal onClose={() => setShowBluetoothSetup(false)} />}
      {editingEvent !== undefined && <ScheduleEditor atomizerId={selectedAtomizerId} busy={scheduleBusy} event={editingEvent || undefined} onClose={() => setEditingEvent(undefined)} onSave={saveEvent} />}
    </main>
  );
}

function StatCard({ icon: Icon, value, label }: { icon: typeof Gauge; value: string; label: string }) {
  return <article className="stat-card"><span className="stat-icon"><Icon size={19} /></span><strong>{value}</strong><span>{label}</span></article>;
}
