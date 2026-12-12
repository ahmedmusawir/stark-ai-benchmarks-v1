import { NextResponse, type NextRequest } from "next/server";
import { workbenchAccess } from "@/config/workbenchAccess";

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (path === "/demo/workbench" || path.startsWith("/demo/workbench/")) {
    return NextResponse.next();
  }
  const access = workbenchAccess(path, request.headers);
  if (access.mode === 'denied') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  if (access.mode === 'lab') {
    if (path === '/' || path === '/auth') {
      return NextResponse.redirect(new URL('/chat', 'http://' + request.headers.get('host')));
    }
    return NextResponse.next();
  }
  const { updateSession } = await import('@/utils/supabase/middleware');
  return updateSession(request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
