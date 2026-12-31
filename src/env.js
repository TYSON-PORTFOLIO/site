const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const ENV_PATH = path.join(ROOT_DIR, '.env');

function loadEnv(envFilePath = ENV_PATH) {
  if (!fs.existsSync(envFilePath)) return;
  const raw = fs.readFileSync(envFilePath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

function upsertEnvVar(key, value, envFilePath = ENV_PATH) {
  try {
    const lines = fs.existsSync(envFilePath)
      ? fs.readFileSync(envFilePath, 'utf8').split(/\r?\n/)
      : [];
    let updated = false;
    const nextLines = lines.map((line) => {
      const trimmed = line.trim();
      if (trimmed.startsWith(`${key}=`)) {
        updated = true;
        return `${key}=${value}`;
      }
      return line;
    });
    if (!updated) {
      if (nextLines.length && nextLines[nextLines.length - 1] !== '') {
        nextLines.push('');
      }
      nextLines.push(`${key}=${value}`);
    }
    fs.writeFileSync(envFilePath, `${nextLines.join('\n').replace(/\n+$/, '')}\n`, 'utf8');
    return true;
  } catch {
    return false;
  }
}

module.exports = { ENV_PATH, loadEnv, upsertEnvVar };
