import { allowUserKeys, hasGoogle, hasSiteKey, MODEL, siteProvider } from "@/lib/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({
    siteKey: hasSiteKey(),
    accessCode: !!process.env.ACCESS_CODE,
    userKeys: allowUserKeys(),
    googleServer: hasGoogle(),
    model: MODEL,
    provider: siteProvider(),
  });
}
