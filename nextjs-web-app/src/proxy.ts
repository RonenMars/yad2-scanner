import type { NextRequest } from "next/server";

/**
 * Simple site-wide password gate (HTTP Basic Auth).
 *
 * The listings expose phone numbers and addresses, so the whole app — pages
 * AND the /api data routes — sits behind one shared password. Any username is
 * accepted; only the password is checked. Hobby plan has no native Vercel
 * password protection, hence this app-level gate.
 */
const PASSWORD = "12345";
const REALM = "Yad2 Listings";

export function proxy(request: NextRequest) {
  const auth = request.headers.get("authorization");
  if (auth?.startsWith("Basic ")) {
    const decoded = atob(auth.slice(6));
    const password = decoded.slice(decoded.indexOf(":") + 1);
    if (password === PASSWORD) return; // authenticated -> continue
  }

  return new Response("Authentication required", {
    status: 401,
    headers: { "WWW-Authenticate": `Basic realm="${REALM}", charset="UTF-8"` },
  });
}

export const config = {
  // Run on everything except static assets (so CSS/JS still load on the 401).
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
