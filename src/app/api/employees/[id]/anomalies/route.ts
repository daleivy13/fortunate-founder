import { NextRequest, NextResponse } from "next/server";
import { db } from "@/backend/db";
import { sql } from "drizzle-orm";
import { requireAuth } from "@/lib/auth";
import { runAllAnomalyChecks } from "@/lib/tech-anomalies";

// GET /api/employees/:id/anomalies
// Runs the tech anomaly checks (chemistry readings vs pool baselines, stop durations)
// for one employee. Only someone from the employee's own company may see the result.
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const { auth, error } = await requireAuth(req);
  if (error) return error;

  const id = parseInt(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const access = await db.execute(sql`
    SELECT e.id
    FROM employees e
    JOIN companies c ON c.id = e.company_id
    WHERE e.id = ${id}
      AND (
        c.owner_id = ${auth.uid}
        OR EXISTS (
          SELECT 1 FROM users u
          WHERE u.company_id = e.company_id
            AND (u.id = ${auth.uid} OR u.firebase_uid = ${auth.uid})
        )
      )
    LIMIT 1
  `);
  if (access.rows.length === 0) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  try {
    const result = await runAllAnomalyChecks(id);
    return NextResponse.json(result);
  } catch (err) {
    console.error("[anomalies] check failed:", err);
    return NextResponse.json({ error: "Anomaly check failed" }, { status: 500 });
  }
}
