import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

const checks = [
  { key: "DATABASE_URL",                      label: "Neon Database",                required: true  },
  { key: "NEXT_PUBLIC_FIREBASE_API_KEY",       label: "Firebase Client",              required: true  },
  { key: "FIREBASE_PROJECT_ID",               label: "Firebase Admin",               required: true  },
  { key: "ANTHROPIC_API_KEY",                 label: "Claude AI (chemistry)",        required: true  },
  { key: "STRIPE_SECRET_KEY",                 label: "Stripe Payments",              required: true  },
  { key: "STRIPE_WEBHOOK_SECRET",             label: "Stripe Webhook",               required: true  },
  { key: "STRIPE_PRICE_SOLO_USD",             label: "Stripe Price: Solo",           required: true  },
  { key: "STRIPE_PRICE_GROWTH_USD",           label: "Stripe Price: Growth",         required: true  },
  { key: "STRIPE_PRICE_ENT_USD",              label: "Stripe Price: Enterprise",     required: true  },
  { key: "STRIPE_PRICE_HOMEOWNER",            label: "Stripe Price: Homeowner $9",   required: false },
  { key: "RESEND_API_KEY",                    label: "Resend Email",                 required: true  },
  { key: "CF_ACCOUNT_ID",                     label: "Cloudflare R2 (photo storage)",required: false },
  { key: "OPENWEATHER_API_KEY",               label: "OpenWeatherMap (routes)",      required: false },
  { key: "NEXT_PUBLIC_GOOGLE_MAPS_API_KEY",   label: "Google Maps (GPS)",            required: false },
  { key: "NEXT_PUBLIC_APP_URL",               label: "App URL (production domain)",  required: false },
];

export async function GET(req: NextRequest) {
  const { error } = await requireAdmin(req);
  if (error) return error;

  const results = checks.map(({ key, label, required }) => {
    const val = process.env[key];
    const configured = Boolean(val && val.trim() && !val.startsWith("price_x") && val !== "sk_test_" && val !== "pk_test_" && val !== "re_" && val !== "whsec_" && val !== "ba_");
    // Never return any part of a secret value, even to admins.
    return { key, label, required, configured };
  });

  const allRequired = results.filter(r => r.required).every(r => r.configured);

  return NextResponse.json({
    ready: allRequired,
    checks: results,
    summary: {
      total: results.length,
      configured: results.filter(r => r.configured).length,
      missing_required: results.filter(r => r.required && !r.configured).map(r => r.label),
    },
  });
}
