import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AuthUser, CurrentUser, Public } from '../../common/decorators';
import { zod } from '../../common/pipes/zod.pipe';
import { BdPhone } from '../../common/utils/misc';
import { AuthService } from './auth.service';
import { CartService } from '../storefront/cart.service';

const Password = z.string().min(8, 'Password must be at least 8 characters').max(128);
const LoginSchema = z.object({ identifier: z.string().trim().min(3).max(120), password: z.string().min(1).max(128), scope: z.enum(['staff', 'customer', 'any']).default('customer') });
const RegisterSchema = z.object({ name: z.string().trim().min(2).max(80), phone: BdPhone, email: z.string().trim().email().max(120).optional().or(z.literal('').transform(() => undefined)), password: Password });
const VerifySchema = z.object({ channel: z.enum(['EMAIL', 'PHONE']), code: z.string().regex(/^\d{6}$/) });
const ResendSchema = z.object({ channel: z.enum(['EMAIL', 'PHONE']) });
const ForgotSchema = z.object({ identifier: z.string().trim().min(3).max(120) });
const ResetSchema = z.object({ identifier: z.string().trim().min(3).max(120), code: z.string().regex(/^\d{6}$/), password: Password });
const ChangeSchema = z.object({ currentPassword: z.string().min(1), newPassword: Password });

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly cart: CartService,
  ) {}

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  async login(@Body(zod(LoginSchema)) body: z.infer<typeof LoginSchema>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const user = await this.auth.login(body.identifier, body.password, req, res, body.scope);
    // UI routing hint only (e.g. QR labels open the staff scanner). Authorization never relies on it.
    if (user?.type === 'STAFF') res.cookie('rd_staff', '1', { sameSite: 'lax', path: '/', maxAge: 30 * 86400_000 });
    if (user?.customerId) await this.cart.mergeGuestCart(req, res, user.customerId);
    return { user };
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('register')
  async register(@Body(zod(RegisterSchema)) body: z.infer<typeof RegisterSchema>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const user = await this.auth.registerCustomer(body, req, res);
    if (user?.customerId) await this.cart.mergeGuestCart(req, res, user.customerId);
    return { user };
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return { user: await this.auth.refresh(req, res) };
  }

  @Public()
  @Post('logout')
  @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(req, res);
    return { ok: true };
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('verify')
  @HttpCode(200)
  verify(@CurrentUser() user: AuthUser, @Body(zod(VerifySchema)) body: z.infer<typeof VerifySchema>) {
    return this.auth.verify(user.id, body.channel, body.code);
  }

  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @Post('verify/resend')
  @HttpCode(200)
  async resend(@CurrentUser() user: AuthUser, @Body(zod(ResendSchema)) body: z.infer<typeof ResendSchema>) {
    const target = body.channel === 'EMAIL' ? user.email : user.phone;
    if (!target) return { sent: false };
    await this.auth.sendVerification(user.id, body.channel, target);
    return { sent: true };
  }

  @Public()
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @Post('password/forgot')
  @HttpCode(200)
  forgot(@Body(zod(ForgotSchema)) body: z.infer<typeof ForgotSchema>) {
    return this.auth.forgotPassword(body.identifier);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('password/reset')
  @HttpCode(200)
  reset(@Body(zod(ResetSchema)) body: z.infer<typeof ResetSchema>) {
    return this.auth.resetPassword(body.identifier, body.code, body.password);
  }

  @Post('password/change')
  @HttpCode(200)
  change(@CurrentUser() user: AuthUser, @Body(zod(ChangeSchema)) body: z.infer<typeof ChangeSchema>) {
    return this.auth.changePassword(user.id, body.currentPassword, body.newPassword);
  }

  @Get('sessions')
  sessions(@CurrentUser() user: AuthUser) {
    return this.auth.sessions(user.id);
  }

  @Delete('sessions/:id')
  async revoke(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.auth.revokeSession(user.id, id);
    return { ok: true };
  }
}
