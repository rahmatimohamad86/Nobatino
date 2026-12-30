const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const projectRoot = path.resolve(__dirname, '../../..');
const backupDir = path.resolve(projectRoot, process.env.BACKUP_DIR || 'storage/backups');
const retention = Math.max(1, Math.min(100, Number.parseInt(process.env.BACKUP_RETENTION || '14', 10) || 14));

function databaseConfig() {
  const url = new URL(process.env.DATABASE_URL || '');
  return {
    host: url.hostname,
    port: url.port || '5432',
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.replace(/^\//, ''))
  };
}

function safeBackupPath(filename) {
  if (typeof filename !== 'string' || !/^nobatino-\d{8}T\d{6}Z-[a-f0-9-]{36}\.dump$/.test(filename)) {
    throw new Error('نام فایل پشتیبان معتبر نیست.');
  }
  const resolved = path.resolve(backupDir, filename);
  if (path.dirname(resolved) !== backupDir) throw new Error('مسیر فایل نامعتبر است.');
  return resolved;
}

function run(command, args, env = process.env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let stderr = '';
    child.stderr.on('data', chunk => { stderr = (stderr + chunk.toString()).slice(-4000); });
    child.on('error', error => reject(new Error(error.code === 'ENOENT' ? `${command} نصب نیست یا در PATH قرار ندارد.` : error.message)));
    child.on('close', code => code === 0 ? resolve() : reject(new Error(`${command} با کد ${code} متوقف شد: ${stderr.trim()}`)));
  });
}

async function createBackup() {
  await fs.promises.mkdir(backupDir, { recursive: true, mode: 0o700 });
  await fs.promises.chmod(backupDir, 0o700);
  const db = databaseConfig();
  const now = new Date();
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const filename = `nobatino-${stamp}-${require('node:crypto').randomUUID()}.dump`;
  const target = safeBackupPath(filename);
  const temp = `${target}.partial`;
  const env = { ...process.env, PGPASSWORD: db.password };
  const args = ['--format=custom', '--no-owner', '--no-acl', '--host', db.host, '--port', String(db.port), '--username', db.user, '--dbname', db.database, '--file', temp];
  try {
    await run(process.env.PG_DUMP_PATH || 'pg_dump', args, env);
    await fs.promises.chmod(temp, 0o600);
    const stat = await fs.promises.stat(temp);
    if (!stat.size) throw new Error('فایل پشتیبان خالی است.');
    await fs.promises.rename(temp, target);
    return { filename, sizeBytes: stat.size, createdAt: now.toISOString(), databaseName: db.database };
  } catch (error) {
    await fs.promises.rm(temp, { force: true }).catch(() => {});
    throw error;
  }
}

async function listBackups() {
  await fs.promises.mkdir(backupDir, { recursive: true, mode: 0o700 });
  const entries = await fs.promises.readdir(backupDir, { withFileTypes: true });
  const rows = [];
  for (const entry of entries) {
    if (!entry.isFile() || !/^nobatino-\d{8}T\d{6}Z-[a-f0-9-]{36}\.dump$/.test(entry.name)) continue;
    const stat = await fs.promises.stat(path.join(backupDir, entry.name));
    rows.push({ filename: entry.name, sizeBytes: stat.size, createdAt: stat.mtime.toISOString() });
  }
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function applyRetention() {
  const rows = await listBackups();
  const removed = [];
  for (const item of rows.slice(retention)) {
    await fs.promises.rm(safeBackupPath(item.filename), { force: true });
    removed.push(item.filename);
  }
  return removed;
}

async function inspectBackup(filename) {
  const target = safeBackupPath(filename);
  const stat = await fs.promises.stat(target);
  if (!stat.isFile() || stat.size < 100) throw new Error('فایل پشتیبان معتبر یا کامل به نظر نمی‌رسد.');
  await run(process.env.PG_RESTORE_PATH || 'pg_restore', ['--list', target], process.env);
  return { filename, sizeBytes: stat.size, valid: true };
}

module.exports = { backupDir, retention, createBackup, listBackups, applyRetention, inspectBackup, safeBackupPath, databaseConfig, run };
