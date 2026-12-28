export interface SamplePoint {
  ts: number;
  cpu: number | null;
  mem: number | null;
  io: number | null;
  ok: boolean;
  disks?: Record<string, number> | null;
}

export interface LatestSample {
  ts: number;
  ok: boolean;
  cpu: number | null;
  mem: number | null;
  swap: number | null;
  io: number | null;
  readKbps: number | null;
  writeKbps: number | null;
  disks: Record<string, number> | null;
  error: string | null;
}

export type ServerStatus = 'ok' | 'alert' | 'error' | 'stale' | 'pending' | 'disabled';

export interface ServerCard {
  id: number;
  alias: string;
  enabled: boolean;
  thresholds: { cpu: number; mem: number; io: number };
  mask: { host: string; port: string; username: string; password: string };
  hasPassword: boolean;
  status: ServerStatus;
  stale: boolean;
  alert: { cpu: boolean; mem: boolean; io: boolean };
  latest: LatestSample | null;
  points: SamplePoint[];
}

export interface Settings {
  theme: string;
  retentionDays: number;
  intervalSec: number;
  revealTimeoutSec: number;
}

export interface Snap {
  now: number;
  settings: Settings;
  collector: { online: boolean; lastHeartbeat: number | null; lastTick: number | null; intervalSec: number };
  servers: ServerCard[];
}

export interface ServerForm {
  id: number | null;
  alias: string;
  host: string;
  port: string;
  username: string;
  password: string;
  enabled: boolean;
  cpuThreshold: string;
  memThreshold: string;
  ioThreshold: string;
}

export interface TestResult {
  id: string;
  ok: boolean;
  message: string;
  detail?: string;
  latencyMs?: number;
}
