import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { PrismaService } from '../../prisma/prisma.service';

export const SettingSchemas = {
  brand: z.object({
    name: z.string().min(1).max(60).default('RD-Sun'),
    tagline: z.string().max(140).default('Wear the light.'),
    supportPhone: z.string().max(30).default(''),
    supportEmail: z.string().max(120).default(''),
    address: z.string().max(300).default(''),
    facebook: z.string().max(200).default(''),
    instagram: z.string().max(200).default(''),
    announcement: z.string().max(160).default(''),
  }),
  store: z.object({
    currency: z.literal('BDT').default('BDT'),
    guestCheckout: z.boolean().default(true),
    minOrderAmount: z.number().min(0).default(0),
    reservationTtlMinutes: z.number().int().min(5).max(1440).default(30),
    returnWindowDays: z.number().int().min(0).max(60).default(7),
    loyaltyPointsPer100: z.number().int().min(0).max(100).default(1),
    lowStockDefault: z.number().int().min(0).default(5),
    autoConfirmPrepaid: z.boolean().default(true),
    maxQtyPerItem: z.number().int().min(1).max(50).default(10),
  }),
  payments: z.object({
    cod: z.boolean().default(true),
    bkash: z.boolean().default(true),
    nagad: z.boolean().default(true),
    card: z.boolean().default(true),
    codMaxAmount: z.number().min(0).default(50000),
  }),
  notifications: z.object({
    smsOnOrderPlaced: z.boolean().default(true),
    smsOnShipped: z.boolean().default(true),
    smsOnDelivered: z.boolean().default(false),
    emailOnOrderPlaced: z.boolean().default(true),
  }),
  labels: z.object({
    template: z.enum(['thermal-50x30', 'thermal-38x25', 'a4-3x8']).default('thermal-50x30'),
    showPrice: z.boolean().default(true),
  }),
} as const;

export type SettingKey = keyof typeof SettingSchemas;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SettingSchemas)[K]>;

@Injectable()
export class SettingsService {
  private cache = new Map<string, { at: number; value: unknown }>();
  constructor(private readonly prisma: PrismaService) {}

  async get<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < 15_000) return hit.value as SettingValue<K>;
    const row = await this.prisma.setting.findUnique({ where: { key } });
    const value = SettingSchemas[key].parse(row?.value ?? {}) as SettingValue<K>;
    this.cache.set(key, { at: Date.now(), value });
    return value;
  }

  async all() {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(SettingSchemas) as SettingKey[]) out[k] = await this.get(k);
    return out;
  }

  async set<K extends SettingKey>(key: K, patch: Partial<SettingValue<K>>, userId?: string) {
    const current = await this.get(key);
    const value = SettingSchemas[key].parse({ ...current, ...patch });
    await this.prisma.setting.upsert({
      where: { key },
      create: { key, value: value as Prisma.InputJsonValue, updatedById: userId },
      update: { value: value as Prisma.InputJsonValue, updatedById: userId },
    });
    this.cache.delete(key);
    return value;
  }
}
