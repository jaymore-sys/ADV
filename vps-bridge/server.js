/* eslint-disable @typescript-eslint/no-require-imports */
require("dotenv").config();

const path = require("path");
const mqtt = require("mqtt");
const admin = require("firebase-admin");

const serviceAccountPath = path.resolve(
  process.env.FIREBASE_SERVICE_ACCOUNT || "./serviceAccountKey.json",
);
// Keep this key only on the VPS. Never upload it to the website or Git.
const serviceAccount = require(serviceAccountPath);

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});

const db = admin.firestore();
const serverTimestamp = admin.firestore.FieldValue.serverTimestamp;
const mqttUrl = process.env.MQTT_URL || "mqtt://127.0.0.1:1883";

if (!process.env.MQTT_USERNAME || !process.env.MQTT_PASSWORD) {
  throw new Error("MQTT_USERNAME and MQTT_PASSWORD must be set in .env");
}

const mqttClient = mqtt.connect(mqttUrl, {
  clean: true,
  clientId: `valencia_firebase_bridge_${Date.now().toString(36)}`,
  connectTimeout: 10_000,
  keepalive: 30,
  password: process.env.MQTT_PASSWORD,
  reconnectPeriod: 1_500,
  username: process.env.MQTT_USERNAME,
});

const allowedCommands = new Set([
  "status",
  "manual_atomizer",
  "set_slot",
  "set_rtc",
  "lock",
  "unlock",
]);
const ownerCache = new Map();
const deviceState = new Map();
const deviceQueues = new Map();
const messageWaiters = new Map();
const lastPresenceWrite = new Map();
const lastStatusRequest = new Map();

function normalizeMac(value) {
  const hex = String(value || "").replace(/[^0-9a-f]/gi, "").toUpperCase();
  if (hex.length !== 12) return null;
  return hex.match(/.{2}/g).join(":");
}

function compact(value) {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined));
}

function topics(deviceId) {
  return {
    control: `valencia/${deviceId}/control`,
    status: `valencia/${deviceId}/status`,
  };
}

function publish(topic, payload) {
  if (!mqttClient.connected) return Promise.reject(new Error("Mosquitto is reconnecting"));
  return new Promise((resolve, reject) => {
    mqttClient.publish(topic, JSON.stringify(payload), { qos: 1, retain: false }, (error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

function waitForMessage(deviceId, predicate, timeoutMs) {
  return new Promise((resolve, reject) => {
    const waiter = { predicate, resolve, reject, timer: null };
    waiter.timer = setTimeout(() => {
      const current = messageWaiters.get(deviceId) || [];
      messageWaiters.set(deviceId, current.filter((item) => item !== waiter));
      reject(new Error("ESP32 response timed out"));
    }, timeoutMs);
    messageWaiters.set(deviceId, [...(messageWaiters.get(deviceId) || []), waiter]);
  });
}

function notifyWaiters(deviceId, payload) {
  const current = messageWaiters.get(deviceId) || [];
  const remaining = [];
  for (const waiter of current) {
    if (waiter.predicate(payload)) {
      clearTimeout(waiter.timer);
      waiter.resolve(payload);
    } else {
      remaining.push(waiter);
    }
  }
  messageWaiters.set(deviceId, remaining);
}

async function findOwner(deviceId) {
  if (ownerCache.has(deviceId)) return ownerCache.get(deviceId);

  const registryRef = db.collection("devices").doc(deviceId);
  const registrySnapshot = await registryRef.get();
  const registeredOwner = registrySnapshot.data()?.ownerUid;
  if (registeredOwner) {
    ownerCache.set(deviceId, registeredOwner);
    return registeredOwner;
  }

  // One-time legacy fallback for devices registered before the global registry existed.
  const usersSnapshot = await db.collection("users").get();
  for (const userDocument of usersSnapshot.docs) {
    const deviceSnapshot = await db
      .collection("users")
      .doc(userDocument.id)
      .collection("devices")
      .doc(deviceId)
      .get();
    if (deviceSnapshot.exists) {
      ownerCache.set(deviceId, userDocument.id);
      await registryRef.set({ ownerUid: userDocument.id, updatedAt: serverTimestamp() }, { merge: true });
      return userDocument.id;
    }
  }
  return null;
}

async function writeDeviceTelemetry(deviceId, payload, isLiveMessage) {
  const ownerUid = await findOwner(deviceId);
  if (!ownerUid) {
    console.log("Device is not registered:", deviceId);
    return;
  }

  const deviceRef = db.collection("users").doc(ownerUid).collection("devices").doc(deviceId);
  const registryRef = db.collection("devices").doc(deviceId);
  const now = Date.now();
  const common = compact({
    ip: typeof payload.ip === "string" ? payload.ip : undefined,
    ssid: typeof payload.ssid === "string" ? payload.ssid : undefined,
    wifiMac: deviceId,
  });

  if (isLiveMessage && now - (lastPresenceWrite.get(deviceId) || 0) >= 8_000) {
    lastPresenceWrite.set(deviceId, now);
    Object.assign(common, { lastSeenAt: serverTimestamp(), online: true });
  }

  if (payload.cmd === "status") {
    Object.assign(common, compact({
      atomizers: Number(payload.atomizers || 0) || undefined,
      bleMac: typeof payload.bleMac === "string" ? payload.bleMac : undefined,
      ip: typeof payload.ip === "string" ? payload.ip : undefined,
      locked: payload.locked === true,
      model: typeof payload.model === "string" ? payload.model : undefined,
      online: isLiveMessage ? payload.wifi !== false : undefined,
      ssid: typeof payload.ssid === "string" ? payload.ssid : undefined,
    }));
  }

  if (Object.keys(common).length > 1) {
    await Promise.all([
      deviceRef.set(common, { merge: true }),
      registryRef.set({ ...common, ownerUid }, { merge: true }),
    ]);
  }

  if (payload.type === "oil" && Array.isArray(payload.levels)) {
    const batch = db.batch();
    payload.levels.forEach((level, index) => {
      batch.set(deviceRef.collection("atomizers").doc(String(index + 1)), {
        index,
        label: `Atomizer ${index + 1}`,
        oilLevel: Number(level),
        updatedAt: serverTimestamp(),
      }, { merge: true });
    });
    await batch.commit();
    console.log("Oil updated:", deviceId, payload.levels);
  }

  if (payload.cmd === "manual_atomizer" && payload.result === "ok") {
    const relay = Number(payload.relay);
    const state = payload.state === true;
    const atomizerCount = Number(deviceState.get(deviceId)?.status?.atomizers || 5);
    const batch = db.batch();
    for (let index = 1; index <= atomizerCount; index += 1) {
      batch.set(deviceRef.collection("atomizers").doc(String(index)), {
        active: index === relay ? state : false,
        updatedAt: serverTimestamp(),
      }, { merge: true });
    }
    await batch.commit();
  }

  if (payload.cmd === "status" && Array.isArray(payload.runtimeSeconds)) {
    const batch = db.batch();
    payload.runtimeSeconds.forEach((runtime, index) => {
      batch.set(deviceRef.collection("atomizers").doc(String(index + 1)), {
        runtimeSeconds: Number(runtime),
        updatedAt: serverTimestamp(),
      }, { merge: true });
    });
    await batch.commit();
  }
}

function rememberMessage(deviceId, payload) {
  const current = deviceState.get(deviceId) || {};
  const next = { ...current };
  if (payload.type === "oil" && Array.isArray(payload.levels)) next.oilLevels = payload.levels.map(Number);
  if (payload.cmd === "status") next.status = payload;
  if (payload.online === true || payload.mac) next.heartbeat = payload;
  deviceState.set(deviceId, next);
}

function publicStatus(deviceId, statusPayload) {
  const cached = deviceState.get(deviceId) || {};
  const heartbeat = cached.heartbeat || {};
  const status = statusPayload || cached.status || {};
  return compact({
    atomizers: Number(status.atomizers || 0) || undefined,
    ip: typeof status.ip === "string" ? status.ip : heartbeat.ip,
    locked: status.locked === true,
    oilLevels: cached.oilLevels,
    online: status.wifi === true || heartbeat.online === true,
    runtimeSeconds: Array.isArray(status.runtimeSeconds) ? status.runtimeSeconds.map(Number) : undefined,
    ssid: typeof status.ssid === "string" ? status.ssid : heartbeat.ssid,
  });
}

function normalizeCommand(payload) {
  const command = String(payload?.cmd || "");
  if (!allowedCommands.has(command)) throw new Error("Unsupported device command");
  if (["status", "lock", "unlock"].includes(command)) return { cmd: command };
  if (command === "manual_atomizer") {
    const relay = Number(payload.relay);
    if (!Number.isInteger(relay) || relay < 1 || relay > 10 || typeof payload.state !== "boolean") {
      throw new Error("Invalid manual atomizer command");
    }
    return { cmd: command, relay, state: payload.state };
  }
  if (command === "set_rtc") {
    if (typeof payload.time !== "string" || payload.time.length > 40) throw new Error("Invalid RTC value");
    return { cmd: command, time: payload.time };
  }

  const day = Number(payload.day);
  const slot = Number(payload.slot);
  const relay = Number(payload.relay);
  const run = Number(payload.run);
  const pause = Number(payload.pause);
  if (
    !Number.isInteger(day) || day < 1 || day > 7
    || !Number.isInteger(slot) || slot < 1 || slot > 10
    || !Number.isInteger(relay) || relay < 1 || relay > 10
    || !Number.isInteger(run) || run < 0 || run > 3600
    || !Number.isInteger(pause) || pause < 0 || pause > 3600
    || !/^\d{2}:\d{2}$/.test(String(payload.start || ""))
    || !/^\d{2}:\d{2}$/.test(String(payload.stop || ""))
  ) throw new Error("Invalid schedule command");
  return {
    cmd: command,
    day,
    enable: payload.enable === true,
    pause,
    relay,
    run,
    slot,
    start: payload.start,
    stop: payload.stop,
  };
}

async function runCommand(deviceId, rawPayload) {
  const payload = normalizeCommand(rawPayload);
  const controlTopic = topics(deviceId).control;

  if (payload.cmd === "status") {
    const response = waitForMessage(deviceId, (message) => message.cmd === "status", 7_000);
    await publish(controlTopic, payload);
    return { acknowledged: true, ...publicStatus(deviceId, await response) };
  }

  if (payload.cmd === "manual_atomizer") {
    const response = waitForMessage(
      deviceId,
      (message) => message.cmd === "manual_atomizer"
        && Number(message.relay) === payload.relay
        && Boolean(message.state) === payload.state,
      4_500,
    );
    await publish(controlTopic, payload);
    const acknowledgement = await response;
    return { acknowledged: acknowledgement.result === "ok", response: acknowledgement };
  }

  if (payload.cmd === "lock" || payload.cmd === "unlock") {
    await publish(controlTopic, payload);
    const response = waitForMessage(deviceId, (message) => message.cmd === "status", 7_000);
    await publish(controlTopic, { cmd: "status" });
    const status = publicStatus(deviceId, await response);
    return { acknowledged: status.locked === (payload.cmd === "lock"), ...status };
  }

  await publish(controlTopic, payload);
  return { acknowledged: true };
}

async function processCommand(commandRef, pathDeviceId) {
  const deviceId = normalizeMac(pathDeviceId);
  if (!deviceId) return;

  const claimed = await db.runTransaction(async (transaction) => {
    const [commandSnapshot, registrySnapshot] = await Promise.all([
      transaction.get(commandRef),
      transaction.get(db.collection("devices").doc(pathDeviceId)),
    ]);
    const command = commandSnapshot.data();
    if (!command || command.status !== "pending") return null;
    if (!registrySnapshot.exists || registrySnapshot.data()?.ownerUid !== command.ownerUid) {
      transaction.update(commandRef, {
        completedAt: serverTimestamp(),
        error: "Device ownership check failed",
        status: "failed",
      });
      return null;
    }
    transaction.update(commandRef, { processingAt: serverTimestamp(), status: "processing" });
    return command;
  });
  if (!claimed) return;

  try {
    const result = await runCommand(deviceId, claimed.payload);
    await commandRef.update({
      acknowledged: result.acknowledged !== false,
      completedAt: serverTimestamp(),
      result,
      status: "sent",
    });
    console.log("Command sent:", deviceId, claimed.payload.cmd);
  } catch (error) {
    await commandRef.update({
      completedAt: serverTimestamp(),
      error: error instanceof Error ? error.message : "Command failed",
      status: "failed",
    });
    console.error("Command failed:", deviceId, error.message || error);
  }
}

function queueCommand(commandRef, deviceId) {
  const previous = deviceQueues.get(deviceId) || Promise.resolve();
  const next = previous.catch(() => undefined).then(() => processCommand(commandRef, deviceId));
  deviceQueues.set(deviceId, next);
  next.finally(() => {
    if (deviceQueues.get(deviceId) === next) deviceQueues.delete(deviceId);
  });
}

mqttClient.on("connect", () => {
  console.log("MQTT connected");
  mqttClient.subscribe("valencia/+/status", { qos: 1 }, (error) => {
    if (error) console.error("MQTT subscription failed:", error.message);
    else console.log("Subscribed to valencia/+/status");
  });
});

mqttClient.on("reconnect", () => console.log("Reconnecting to Mosquitto"));
mqttClient.on("error", (error) => console.error("MQTT error:", error.message));

mqttClient.on("message", (topic, message, packet) => {
  const match = /^valencia\/([^/]+)\/status$/.exec(topic);
  const topicDeviceId = normalizeMac(match?.[1]);
  if (!topicDeviceId || message.length > 16_384) return;

  try {
    const payload = JSON.parse(message.toString("utf8"));
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return;
    const advertisedDeviceId = normalizeMac(payload.wifiMac || payload.mac);
    // The current firmware publishes heartbeat/status on both Wi-Fi and BLE MAC
    // topics. Process only the canonical Wi-Fi topic to avoid duplicate writes.
    if (advertisedDeviceId && advertisedDeviceId !== topicDeviceId) return;
    const deviceId = advertisedDeviceId || topicDeviceId;
    rememberMessage(deviceId, payload);
    notifyWaiters(deviceId, payload);
    void writeDeviceTelemetry(deviceId, payload, packet.retain !== true).catch((error) => {
      console.error("Firestore telemetry error:", deviceId, error.message);
    });

    const isHeartbeat = payload.online === true || payload.mac;
    if (isHeartbeat && Date.now() - (lastStatusRequest.get(deviceId) || 0) > 30_000) {
      lastStatusRequest.set(deviceId, Date.now());
      void publish(topics(deviceId).control, { cmd: "status" }).catch(() => undefined);
    }
  } catch (error) {
    console.error("Invalid MQTT JSON:", topic, error.message);
  }
});

db.collectionGroup("commands")
  .where("status", "==", "pending")
  .onSnapshot((snapshot) => {
    snapshot.docChanges().forEach((change) => {
      if (!["added", "modified"].includes(change.type)) return;
      const parts = change.doc.ref.path.split("/");
      if (parts.length !== 4 || parts[0] !== "devices" || parts[2] !== "commands") return;
      queueCommand(change.doc.ref, parts[1]);
    });
  }, (error) => console.error("Firestore command listener failed:", error.message));

console.log("Firebase command listener started");
