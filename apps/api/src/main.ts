import './config/load-env';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { AppModule } from './app.module';
import { env } from './config/env';
import type { RequestWithUser } from './common/decorators';

export async function createApp() {
  const e = env();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: false, bodyParser: false });
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(compression());
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '256kb' })); // SSLCommerz posts form data
  app.use((req: RequestWithUser, res: express.Response, next: express.NextFunction) => {
    req.requestId = (req.headers['x-request-id'] as string)?.slice(0, 64) || randomUUID();
    res.setHeader('X-Request-Id', req.requestId);
    next();
  });
  app.enableCors({ origin: e.CORS_ORIGINS.split(',').map((s) => s.trim()), credentials: true });
  app.setGlobalPrefix('v1', { exclude: ['health'] });
  if (e.STORAGE_DRIVER === 'local') {
    app.use('/uploads', express.static(path.resolve(e.UPLOAD_DIR), { maxAge: '30d', immutable: true, index: false, dotfiles: 'deny' }));
  }
  app.enableShutdownHooks();
  return app;
}

async function bootstrap() {
  const app = await createApp();
  const port = env().PORT;
  await app.listen(port, '0.0.0.0');
  Logger.log(`RD-Sun API listening on :${port} (${env().NODE_ENV})`, 'Bootstrap');
}

if (require.main === module) void bootstrap();
