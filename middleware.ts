import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function middleware(request: NextRequest) {
  // ไคลเอนต์ MCP (Cursor / Grok ฯลฯ) มาถามหาหน้าตั้งค่า OAuth → ตอบ 404 แบบ JSON (ระบบนี้ใช้ token ใน header ไม่มี OAuth)
  // ไม่งั้นจะโดนพาไปหน้า /login (HTML) แล้วไคลเอนต์ขึ้น error ว่าได้หน้าเว็บแทนค่าตั้งค่า
  if (request.nextUrl.pathname.startsWith("/.well-known/")) {
    return NextResponse.json({ error: "not_found", message: "This MCP server uses a static bearer token (Authorization header), not OAuth." }, { status: 404 });
  }
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  if (!user && !path.startsWith("/login") && !path.startsWith("/api")) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|ico)$).*)"],
};
