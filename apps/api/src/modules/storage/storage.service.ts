import { Injectable } from '@nestjs/common';
import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomToken } from '../../common/utils/misc';
import { BadRequest } from '../../common/utils/errors';
import { env } from '../../config/env';

const SIGNATURES: Array<{ mime: string; ext: string; test: (b: Buffer) => boolean }> = [
  { mime: 'image/jpeg', ext: 'jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/png', ext: 'png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'image/webp', ext: 'webp', test: (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' },
  { mime: 'image/avif', ext: 'avif', test: (b) => b.subarray(4, 12).toString() === 'ftypavif' },
];

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Product image storage: S3-compatible (AWS S3, Cloudflare R2, MinIO, …) in production, local disk in development. */
@Injectable()
export class StorageService {
  private s3?: S3Client;

  private client() {
    const e = env();
    if (!this.s3) {
      this.s3 = new S3Client({
        region: e.S3_REGION,
        endpoint: e.S3_ENDPOINT,
        forcePathStyle: !!e.S3_ENDPOINT,
        credentials: { accessKeyId: e.S3_ACCESS_KEY_ID!, secretAccessKey: e.S3_SECRET_ACCESS_KEY! },
      });
    }
    return this.s3;
  }

  /** Validates by magic bytes (never trusts the client-supplied mime type). */
  sniff(buf: Buffer) {
    if (buf.length > MAX_IMAGE_BYTES) throw BadRequest('Image exceeds 5 MB', 'FILE_TOO_LARGE');
    const sig = SIGNATURES.find((s) => s.test(buf));
    if (!sig) throw BadRequest('Only JPEG, PNG, WEBP or AVIF images are allowed', 'INVALID_FILE');
    return sig;
  }

  async putImage(buf: Buffer, folder = 'products') {
    const sig = this.sniff(buf);
    const key = `${folder}/${new Date().toISOString().slice(0, 7)}/${randomToken(12)}.${sig.ext}`;
    const e = env();
    if (e.STORAGE_DRIVER === 's3') {
      await this.client().send(new PutObjectCommand({ Bucket: e.S3_BUCKET!, Key: key, Body: buf, ContentType: sig.mime, CacheControl: 'public, max-age=31536000, immutable' }));
      return { key, url: `${e.S3_PUBLIC_URL!.replace(/\/$/, '')}/${key}` };
    }
    const full = path.resolve(e.UPLOAD_DIR, key);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, buf);
    return { key, url: `/uploads/${key}` };
  }

  async remove(key?: string | null) {
    if (!key) return;
    const e = env();
    if (e.STORAGE_DRIVER === 's3') await this.client().send(new DeleteObjectCommand({ Bucket: e.S3_BUCKET!, Key: key })).catch(() => undefined);
    else await unlink(path.resolve(e.UPLOAD_DIR, key)).catch(() => undefined);
  }
}
