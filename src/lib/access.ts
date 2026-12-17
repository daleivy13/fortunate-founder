// Company-scoped access checks for API routes.
// A signed-in user may touch a company's data if they own the company
// or their users row belongs to it.

import { db } from "@/backend/db";
import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";

export async function canAccessCompany(uid: string, companyId: number): Promise<boolean> {
  if (!Number.isInteger(companyId) || companyId <= 0) return false;
  const res = await db.execute(sql`
    SELECT 1
    FROM companies c
    WHERE c.id = ${companyId}
      AND (
        c.owner_id = ${uid}
        OR EXISTS (
          SELECT 1 FROM users u
          WHERE u.company_id = c.id AND (u.id = ${uid} OR u.firebase_uid = ${uid})
        )
      )
    LIMIT 1
  `);
  return res.rows.length > 0;
}

/** Returns the employee's company id if the user may access that employee, otherwise null. */
export async function employeeCompanyIfAllowed(uid: string, employeeId: number): Promise<number | null> {
  if (!Number.isInteger(employeeId) || employeeId <= 0) return null;
  const res = await db.execute(sql`SELECT company_id FROM employees WHERE id = ${employeeId} LIMIT 1`);
  const companyId = (res.rows[0] as { company_id?: number } | undefined)?.company_id;
  if (companyId == null) return null;
  return (await canAccessCompany(uid, Number(companyId))) ? Number(companyId) : null;
}

/** Use "Not found" so callers can't probe which ids exist in other companies. */
export const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 });
