import { NextRequest } from "next/server";
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

// Initialize Firebase Admin SDK (server-side only)
function getFirebaseAdmin() {
  if (getApps().length > 0) return getApps()[0];

  const projectId    = process.env.FIREBASE_PROJECT_ID;
  const clientEmail  = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey   = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (!projectId || !clientEmail || !privateKey) {
    // In development without admin credentials, skip verification
    console.warn("[auth] Firebase Admin not configured — API routes are unprotected. Add FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY to .env.local");
    return null;
  }

  return initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
}

export interface AuthResult {
  uid:       string;
  email:     string | undefined;
  verified:  boolean;
}

export async function verifyFirebaseToken(req: NextRequest): Promise<AuthResult | null> {
  const app = getFirebaseAdmin();

  // Dev mode without admin credentials — accept x-user-uid header unverified
  if (!app) {
    const uid = req.headers.get("x-user-uid");
    if (!uid) return null;
    return { uid, email: undefined, verified: false };
  }

  // Extract token from Authorization header (mobile) or __session cookie (web)
  let token: string | null = null;
  const authHeader = req.headers.get("Authorization");
  if (authHeader?.startsWith("Bearer ")) {
    token = authHeader.slice(7);
  } else {
    const cookie = req.cookies.get("__session");
    if (cookie?.value) token = cookie.value;
  }

  if (!token) return null;

  try {
    const decoded = await getAuth(app).verifyIdToken(token);
    return { uid: decoded.uid, email: decoded.email, verified: true };
  } catch (err) {
    console.error("[auth] Token verification failed:", err);
    return null;
  }
}

// Helper — use in API routes that require auth
export async function requireAuth(req: NextRequest) {
  const auth = await verifyFirebaseToken(req);
  if (!auth) {
    return { auth: null, error: Response.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  return { auth, error: null };
}

// Admins are listed by email in ADMIN_EMAILS (comma-separated). There is no
// admin role in the database: every company owner has role "owner".
function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

// Helper — use in API routes that only app admins may call.
// Requires a verified Firebase token whose email is in ADMIN_EMAILS.
// The unverified dev fallback (x-user-uid) is accepted only outside production.
export async function requireAdmin(req: NextRequest) {
  const auth = await verifyFirebaseToken(req);
  if (!auth) {
    return { auth: null, error: Response.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  if (!auth.verified) {
    if (process.env.NODE_ENV !== "production") return { auth, error: null };
    return { auth: null, error: Response.json({ error: "Forbidden" }, { status: 403 }) };
  }

  const email = auth.email?.toLowerCase();
  if (!email || !adminEmails().includes(email)) {
    return { auth: null, error: Response.json({ error: "Forbidden" }, { status: 403 }) };
  }

  return { auth, error: null };
}
