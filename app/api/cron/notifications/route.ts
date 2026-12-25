// Retries notification emails and Drive deliveries that didn't complete inline.
// Vercel Cron calls this with "Authorization: Bearer $CRON_SECRET".
import { sql } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db/client";
import { deliverPendingEmails } from "@/lib/notifications/deliver";
import { deliverPendingToDrive, requeueDriveDeliveries } from "@/modules/files/delivery";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return new NextResponse("Unauthorized", { status: 401 });
  }
  const db = getDb();
  // Re-queue rows stuck in 'sending' (crashed run) and recent failures.
  await db.execute(sql`
    update notifications set email_status = 'pending'
    where (email_status = 'sending' and created_at < now() - interval '10 minutes')
       or (email_status = 'failed' and created_at > now() - interval '2 days')`);
  const result = await deliverPendingEmails(db);
  // Same daily run retries approved finals that didn't reach the client's Drive folder.
  await requeueDriveDeliveries(db);
  const drive = await deliverPendingToDrive(db, 50);
  return NextResponse.json({ ...result, drive });
}
