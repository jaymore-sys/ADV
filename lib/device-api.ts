import type { User } from "firebase/auth";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  serverTimestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { DeviceStatus } from "@/lib/types";

type DeviceRequest = {
  action: "status" | "command";
  deviceId: string;
  payload?: Record<string, unknown>;
};

type DeviceResponse = DeviceStatus & {
  acknowledged?: boolean;
  ok?: boolean;
  response?: Record<string, unknown>;
};

export class DeviceApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "DeviceApiError";
    this.status = status;
  }
}

async function currentDeviceStatus(user: User, deviceId: string): Promise<DeviceStatus> {
  if (!db) return {};
  const [deviceSnapshot, atomizerSnapshot] = await Promise.all([
    getDoc(doc(db, "users", user.uid, "devices", deviceId)),
    getDocs(collection(db, "users", user.uid, "devices", deviceId, "atomizers")),
  ]);
  const device = deviceSnapshot.data() || {};
  const atomizers = atomizerSnapshot.docs
    .map((item): { id: number; oilLevel?: unknown; runtimeSeconds?: unknown } => ({
      id: Number(item.id),
      ...item.data(),
    }))
    .sort((a, b) => a.id - b.id);

  return {
    atomizers: Number(device.atomizers || atomizers.length || 0) || undefined,
    ip: typeof device.ip === "string" ? device.ip : undefined,
    locked: device.locked === true,
    oilLevels: atomizers.map((item) => Number(item.oilLevel || 0)),
    online: device.online === true,
    runtimeSeconds: atomizers.map((item) => Number(item.runtimeSeconds || 0)),
    ssid: typeof device.ssid === "string" ? device.ssid : undefined,
  };
}

export async function requestDevice(user: User, request: DeviceRequest): Promise<DeviceResponse> {
  if (!db) throw new DeviceApiError("Firebase is not connected.", 503);
  const deviceId = normalizeMac(request.deviceId);
  if (!deviceId) throw new DeviceApiError("Invalid Wi-Fi MAC address.", 400);

  const payload = request.action === "status" ? { cmd: "status" } : request.payload;
  if (!payload || typeof payload.cmd !== "string") {
    throw new DeviceApiError("Invalid device command.", 400);
  }

  const commandRef = await addDoc(collection(db, "devices", deviceId, "commands"), {
    cmd: payload.cmd,
    createdAt: serverTimestamp(),
    ownerUid: user.uid,
    payload,
    status: "pending",
  });

  return new Promise<DeviceResponse>((resolve, reject) => {
    let finished = false;
    let timer = 0;
    let unsubscribe: () => void = () => {};
    const finish = (callback: () => void) => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      unsubscribe();
      void deleteDoc(commandRef).catch(() => undefined);
      callback();
    };

    timer = window.setTimeout(() => finish(() => reject(new DeviceApiError(
      "The VPS bridge has not processed the command. Update and restart the existing bridge.",
      504,
    ))), 10_000);

    unsubscribe = onSnapshot(commandRef, async (snapshot) => {
      const data = snapshot.data();
      if (!data || finished) return;
      if (data.status === "failed") {
        finish(() => reject(new DeviceApiError(String(data.error || "The device command failed."), 502)));
        return;
      }
      if (data.status !== "sent") return;

      try {
        const result = data.result && typeof data.result === "object" ? data.result as DeviceResponse : {};
        const status = request.action === "status" ? await currentDeviceStatus(user, deviceId) : {};
        finish(() => resolve({ ok: true, acknowledged: data.acknowledged !== false, ...status, ...result }));
      } catch (error) {
        finish(() => reject(new DeviceApiError(error instanceof Error ? error.message : "Could not read device status.", 500)));
      }
    }, (error) => finish(() => reject(new DeviceApiError(error.message, 403))));
  });
}

export function normalizeMac(value: string) {
  const hex = value.replace(/[^0-9a-f]/gi, "").toUpperCase();
  if (hex.length !== 12) return null;
  return hex.match(/.{2}/g)?.join(":") ?? null;
}

export function formatRuntime(totalSeconds: number) {
  const seconds = Math.max(0, Math.floor(totalSeconds || 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}
