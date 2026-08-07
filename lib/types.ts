export type ViewName = "devices" | "atomizers" | "events" | "profile";

export type AromaDevice = {
  id: string;
  name: string;
  model: string;
  atomizers: number;
  checking?: boolean;
  online: boolean;
  locked: boolean;
  ssid?: string;
  ip?: string;
  lastSeenAt?: number;
  bridgeUnavailable?: boolean;
};

export type Atomizer = {
  id: number;
  name: string;
  oil: number;
  active: boolean;
  runtimeSeconds: number;
};

export type ScheduleEvent = {
  id: number;
  name: string;
  atomizerId: number;
  days: boolean[];
  start: string;
  stop: string;
  runSec: number;
  pauseSec: number;
  enabled: boolean;
};

export type DeviceStatus = {
  atomizers?: number;
  error?: string;
  ip?: string;
  locked?: boolean;
  oilLevels?: number[];
  online?: boolean;
  runtimeSeconds?: number[];
  ssid?: string;
};
