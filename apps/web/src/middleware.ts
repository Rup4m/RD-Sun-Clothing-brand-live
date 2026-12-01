import { NextResponse, type NextRequest } from 'next/server';

/**
 * Fast-path gate: no refresh cookie ⇒ no session ⇒ redirect to the right login page.
 * Real authorization is always enforced by the API (RBAC on every endpoint).
 */
export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const hasSession = req.cookies.has('rd_rt');
  if (pathname.startsWith('/admin') && !pathname.startsWith('/admin/login') && !hasSession) {
    const url = new URL('/admin/login', req.url);
    url.searchParams.set('next', pathname + search);
    return NextResponse.redirect(url);
  }
  if (pathname.startsWith('/account') && !hasSession) {
    const url = new URL('/login', req.url);
    url.searchParams.set('next', pathname + search);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = { matcher: ['/admin/:path*', '/account/:path*'] };
