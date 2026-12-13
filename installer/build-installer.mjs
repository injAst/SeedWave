import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcPath = path.join(__dirname, 'setup-source.ps1');
const outPath = path.join(__dirname, 'SeedWave-Setup.bat');

const ps1 = fs.readFileSync(srcPath, 'utf8');
// Prepend UTF-8 BOM so Windows PowerShell 5.1 reads Cyrillic cleanly on every Windows locale
const utf8BomBuf = Buffer.concat([
  Buffer.from([0xef, 0xbb, 0xbf]),
  Buffer.from(ps1.replace(/\r?\n/g, '\r\n'), 'utf8'),
]);
const b64 = utf8BomBuf.toString('base64');
const lines = b64.match(/.{1,120}/g) || [];

const bat = [
  '@echo off',
  'setlocal',
  'title SeedWave Installer',
  'echo Starting SeedWave installer...',
  'set "BAT_FILE=%~f0"',
  'set "TMP_PS=%TEMP%\\SeedWave-Setup.ps1"',
  'powershell -NoProfile -ExecutionPolicy Bypass -Command "$raw = [IO.File]::ReadAllLines($env:BAT_FILE); $i = [Array]::IndexOf($raw, \'::PAYLOAD_START\'); $b64 = ($raw[($i+1)..($raw.Length-1)] -join \'\').Trim(); [IO.File]::WriteAllBytes($env:TMP_PS, [Convert]::FromBase64String($b64))"',
  'if not exist "%TMP_PS%" (',
  '  echo Failed to extract installer script.',
  '  pause',
  '  exit /b 1',
  ')',
  'powershell -NoProfile -ExecutionPolicy Bypass -File "%TMP_PS%"',
  'del /q "%TMP_PS%" 2>nul',
  'pause',
  'exit /b 0',
  '::PAYLOAD_START',
  ...lines,
  '',
].join('\r\n');

fs.writeFileSync(outPath, bat, 'ascii');
console.log(`Generated pure-ASCII CRLF SeedWave-Setup.bat (${bat.length} bytes, ${lines.length} payload lines)`);
