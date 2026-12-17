import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { runAllAnomalyChecks } from "@/lib/tech-anomalies";
import { employeeCompanyIfAllowed, notFound } from "@/lib/access";

// GET /api/employees/:id/anomalies
// Runs the tech anomaly checks (chemistry readings vs pool baselines, stop durations)
// for one employee. Only someone from the employee's own company may see the result.
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const { auth, error } = await requireAuth(req);
  if (error) return error;

  const id = parseInt(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  if (!(await employeeCompanyIfAllowed(auth.uid, id))) return notFound();

  try {
    const result = await runAllAnomalyChecks(id);
    return NextResponse.json(result);
  } catch (err) {
    console.error("[anomalies] check failed:", err);
    return NextResponse.json({ error: "Anomaly check failed" }, { status: 500 });
  }
}
