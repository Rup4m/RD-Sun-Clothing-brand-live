/** Loads .env in development (Node >= 20.12). In production, env vars come from the orchestrator. */
import fs from 'node:fs';
import path from 'node:path';

for (const file of process.env.NODE_ENV === 'test' ? [] : ['.env', '../../.env']) {
  const p = path.resolve(process.cwd(), file);
  if (fs.existsSync(p)) {
    try {
      process.loadEnvFile(p);
    } catch {
      /* ignore malformed file */
    }
  }
}
