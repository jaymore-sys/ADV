const SERVICE_UUID = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
const RX_CHARACTERISTIC_UUID = "6e400002-b5a3-f393-e0a9-e50e24dcca9e";
const TX_CHARACTERISTIC_UUID = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";

type BluetoothCharacteristic = EventTarget & {
  startNotifications(): Promise<BluetoothCharacteristic>;
  writeValue?(value: BufferSource): Promise<void>;
  writeValueWithResponse?(value: BufferSource): Promise<void>;
  writeValueWithoutResponse?(value: BufferSource): Promise<void>;
};

type BluetoothService = {
  getCharacteristic(uuid: string): Promise<BluetoothCharacteristic>;
};

type BluetoothServer = {
  connected: boolean;
  connect(): Promise<BluetoothServer>;
  disconnect(): void;
  getPrimaryService(uuid: string): Promise<BluetoothService>;
};

type BluetoothDevice = {
  name?: string;
  gatt?: BluetoothServer;
};

type BluetoothNavigator = Navigator & {
  bluetooth?: {
    requestDevice(options: {
      filters: Array<{ services: string[] }>;
      optionalServices?: string[];
    }): Promise<BluetoothDevice>;
  };
};

export type BluetoothSupport = {
  available: boolean;
  reason?: string;
};

export function getBluetoothSupport(): BluetoothSupport {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return { available: false, reason: "Bluetooth setup is unavailable here." };
  }
  if (!window.isSecureContext) {
    return { available: false, reason: "Bluetooth setup requires the secure HTTPS web app." };
  }
  if (!(navigator as BluetoothNavigator).bluetooth) {
    return {
      available: false,
      reason: /iPad|iPhone|iPod/i.test(navigator.userAgent)
        ? "iPhone Safari does not support Bluetooth setup. Use ESP Wi-Fi Setup below."
        : "This browser does not support Bluetooth setup. Try Chrome on Android or a computer.",
    };
  }
  return { available: true };
}

function friendlyBluetoothError(error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === "NotFoundError") return "No diffuser was selected. Please try again.";
    if (error.name === "SecurityError") return "Bluetooth access was blocked. Open the secure HTTPS web app and try again.";
    if (error.name === "NetworkError") return "The diffuser disconnected before setup finished. Keep it nearby and try again.";
  }
  return error instanceof Error ? error.message : "Bluetooth setup could not be completed.";
}

async function writeJson(characteristic: BluetoothCharacteristic, value: string) {
  const bytes = new TextEncoder().encode(value);
  const write = characteristic.writeValueWithoutResponse
    ?? characteristic.writeValueWithResponse
    ?? characteristic.writeValue;

  if (!write) throw new Error("This browser cannot write to the diffuser.");

  // The ESP32 firmware combines BLE chunks until a complete JSON object is
  // received. Small chunks work with the default BLE MTU on older boards.
  for (let offset = 0; offset < bytes.length; offset += 18) {
    await write.call(characteristic, bytes.slice(offset, offset + 18));
    await new Promise((resolve) => window.setTimeout(resolve, 35));
  }
}

export async function provisionWifiOverBluetooth(ssid: string, password: string) {
  const support = getBluetoothSupport();
  if (!support.available) throw new Error(support.reason);

  const bluetooth = (navigator as BluetoothNavigator).bluetooth!;
  let device: BluetoothDevice | undefined;

  try {
    device = await bluetooth.requestDevice({
      filters: [{ services: [SERVICE_UUID] }],
      optionalServices: [SERVICE_UUID],
    });

    if (!device.gatt) throw new Error("The selected diffuser does not provide Bluetooth setup.");
    const server = device.gatt.connected ? device.gatt : await device.gatt.connect();
    const service = await server.getPrimaryService(SERVICE_UUID);
    const rx = await service.getCharacteristic(RX_CHARACTERISTIC_UUID);
    const tx = await service.getCharacteristic(TX_CHARACTERISTIC_UUID);

    let responseBuffer = "";
    let resolveAcknowledgement: ((value: string) => void) | undefined;
    const acknowledgement = new Promise<string>((resolve) => { resolveAcknowledgement = resolve; });
    const onNotification = (event: Event) => {
      const target = event.target as EventTarget & { value?: DataView };
      if (!target.value) return;
      responseBuffer += new TextDecoder().decode(target.value.buffer.slice(
        target.value.byteOffset,
        target.value.byteOffset + target.value.byteLength,
      ));
      if (responseBuffer.includes("saved_restarting") || responseBuffer.includes('"result":"ok"')) {
        resolveAcknowledgement?.(responseBuffer);
      }
    };

    tx.addEventListener("characteristicvaluechanged", onNotification);
    await tx.startNotifications();
    await writeJson(rx, JSON.stringify({ cmd: "wifi_set", ssid, pass: password }));

    await Promise.race([
      acknowledgement,
      new Promise<string>((resolve) => window.setTimeout(() => resolve("credentials_sent"), 2500)),
    ]);

    tx.removeEventListener("characteristicvaluechanged", onNotification);
    if (server.connected) server.disconnect();
    return { deviceName: device.name || "Valencia diffuser" };
  } catch (error) {
    if (device?.gatt?.connected) device.gatt.disconnect();
    throw new Error(friendlyBluetoothError(error));
  }
}
