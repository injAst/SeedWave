import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcPath = path.join(__dirname, 'setup-gui.ps1');
const outPath = path.join(__dirname, 'SeedWave-Setup.bat');

const ps1 = fs.readFileSync(srcPath, 'utf8').replace(/^\uFEFF/, '').replace(/\r?\n/g, '\r\n');
// Use UTF-16LE with BOM (FF FE) — natively recognized by Windows PowerShell 5.1 on ALL Windows locales (including Russian cp1251)!
const utf16BomBuf = Buffer.concat([
  Buffer.from([0xff, 0xfe]),
  Buffer.from(ps1, 'utf16le'),
]);
const b64 = utf16BomBuf.toString('base64');
const lines = b64.match(/.{1,120}/g) || [];

const bat = [
  '@echo off',
  'setlocal',
  'title SeedWave Installer',
  'echo Opening SeedWave GUI Installer...',
  'set "BAT_FILE=%~f0"',
  'set "TMP_PS=%TEMP%\\SeedWave-Setup-GUI.ps1"',
  'powershell -NoProfile -ExecutionPolicy Bypass -Command "$raw = [IO.File]::ReadAllLines($env:BAT_FILE); $i = [Array]::IndexOf($raw, \'::PAYLOAD_START\'); $b64 = ($raw[($i+1)..($raw.Length-1)] -join \'\').Trim(); [IO.File]::WriteAllBytes($env:TMP_PS, [Convert]::FromBase64String($b64))"',
  'if errorlevel 1 (',
  '  echo [ERROR] Failed to extract installer.',
  '  pause',
  '  exit /b 1',
  ')',
  'powershell -STA -NoProfile -ExecutionPolicy Bypass -File "%TMP_PS%"',
  'if errorlevel 1 (',
  '  echo.',
  '  echo [ERROR] Installer exited with an error.',
  '  pause',
  ')',
  'del /q "%TMP_PS%" 2>nul',
  'exit /b 0',
  '::PAYLOAD_START',
  ...lines,
  '',
].join('\r\n');

fs.writeFileSync(outPath, bat, 'ascii');
console.log(`Generated synchronous GUI SeedWave-Setup.bat (${bat.length} bytes, ${lines.length} payload lines)`);
