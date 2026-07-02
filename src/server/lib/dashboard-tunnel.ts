import { execFile, spawn } from 'node:child_process';
import { existsSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const DEFAULT_TUNNEL_NAME = 'aha-dashboard';
const DEFAULT_LOG_PATH = '/tmp/cloudflared-aha-dashboard.log';
const DEFAULT_PID_PATH = '/tmp/cloudflared-aha-dashboard.pid';

function getTunnelName(): string {
  return process.env.CLOUDFLARED_TUNNEL_NAME || DEFAULT_TUNNEL_NAME;
}

function getAutostartEnabled(): boolean {
  if (process.env.CLOUDFLARED_TUNNEL_AUTOSTART === '1') return true;
  if (process.env.NODE_ENV === 'production') return false;
  return process.env.CLOUDFLARED_TUNNEL_AUTOSTART !== '0';
}

function getTunnelConfigPath(): string {
  return path.join(homedir(), '.cloudflared', 'config.yml');
}

function readManagedPid(pidPath: string): number | null {
  try {
    const value = readFileSync(pidPath, 'utf8').trim();
    const pid = Number.parseInt(value, 10);
    return Number.isFinite(pid) ? pid : null;
  } catch {
    return null;
  }
}

function pidIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function runCommand(command: string, args: string[], timeoutMs: number): Promise<{ ok: boolean; output: string }> {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: timeoutMs }, (error, stdout, stderr) => {
      const output = `${stdout}${stderr}`.trim();
      resolve({ ok: !error, output });
    });
  });
}

async function hasCloudflaredBinary(): Promise<boolean> {
  const result = await runCommand('cloudflared', ['--version'], 3000);
  return result.ok;
}

async function hasActiveTunnelConnection(tunnelName: string): Promise<boolean> {
  const result = await runCommand('cloudflared', ['tunnel', 'info', tunnelName], 8000);
  if (!result.ok) {
    return false;
  }

  return result.output.includes('CONNECTOR ID');
}

export async function ensureDashboardTunnel(): Promise<void> {
  if (!getAutostartEnabled()) {
    return;
  }

  if (!existsSync(getTunnelConfigPath())) {
    return;
  }

  const pidPath = process.env.CLOUDFLARED_TUNNEL_PID_PATH || DEFAULT_PID_PATH;
  const logPath = process.env.CLOUDFLARED_TUNNEL_LOG_PATH || DEFAULT_LOG_PATH;
  const managedPid = readManagedPid(pidPath);

  if (managedPid && pidIsAlive(managedPid)) {
    return;
  }

  if (!(await hasCloudflaredBinary())) {
    console.warn('cloudflared is not available; skipping local tunnel autostart');
    return;
  }

  const tunnelName = getTunnelName();
  if (await hasActiveTunnelConnection(tunnelName)) {
    return;
  }

  const logFd = openSync(logPath, 'a');
  const child = spawn('cloudflared', ['tunnel', 'run', tunnelName], {
    detached: true,
    stdio: ['ignore', logFd, logFd],
  });

  child.unref();

  if (child.pid) {
    writeFileSync(pidPath, `${child.pid}\n`, 'utf8');
    console.log(`Started cloudflared tunnel '${tunnelName}' in the background`);
  }
}
