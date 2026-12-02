// Runs before protected pages render. A fast first gate: no access cookie → go to /login.
// This is only a UX shortcut — real checks happen in the layouts (via /auth/me) and in the API.
import { type NextRequest, NextResponse } from "next/server";

export function proxy(request: NextRequest) {
  if (request.cookies.has("access_token")) return NextResponse.next();

  const loginUrl = new URL("/login", request.url);
  loginUrl.searchParams.set("next", request.nextUrl.pathname);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/", "/admin/:path*", "/orgs/:path*"],
};
