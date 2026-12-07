import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './db.js';
import { createApp } from './app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const dataDir = process.env.DATA_DIR || path.join(rootDir, 'data');
const dbPath = process.env.DB_PATH || path.join(dataDir, 'trading.db');
const port = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

let password = process.env.APP_PASSWORD?.trim();

if (!password) {
  if (isProduction) {
    password = crypto.randomBytes(9).toString('base64url');
    const notePath = path.join(dataDir, 'ACCESO.txt');
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(
        notePath,
        `Contraseña inicial generada automáticamente:\n\n${password}\n\n` +
          'Cámbiala definiendo APP_PASSWORD en Dokploy → Environment.\n',
        { mode: 0o600 },
      );
    } catch {
      /* si no se puede escribir, igual queda en el log */
    }
    process.stdout.write(
      `\n[aviso] APP_PASSWORD no está definida. Contraseña temporal: ${password}\n` +
        `        (guardada en ${notePath})\n\n`,
    );
  } else {
    password = 'demo1234';
    process.stdout.write('[aviso] APP_PASSWORD no definida: usando "demo1234" en desarrollo.\n');
  }
}

const db = openDatabase(dbPath);
const app = createApp({
  db,
  password,
  secret: process.env.SESSION_SECRET,
  distDir: path.join(rootDir, 'dist'),
  version: '1.0.0',
});

const server = app.listen(port, '0.0.0.0', () => {
  process.stdout.write(`Martingala escuchando en http://0.0.0.0:${port} (db ${dbPath})\n`);
});

function shutdown(signal) {
  process.stdout.write(`\n${signal} recibido, cerrando...\n`);
  server.close(() => {
    try {
      db.close();
    } catch {
      /* nada */
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 8000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
