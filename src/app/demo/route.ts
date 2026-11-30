import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/server/db";
import { LOCATION_COOKIE } from "@/server/location";

/**
 * Enter (or leave, with ?exit=1) the made-up demo town. Not linked anywhere public: it's for showing
 * Frugal Center end to end. Everything in the demo town is labeled "Demo".
 */
export async function GET(req: NextRequest) {
  const res = NextResponse.redirect(new URL("/", req.url));
  if (req.nextUrl.searchParams.get("exit") === "1") {
    res.cookies.delete(LOCATION_COOKIE);
    return res;
  }
  const [town] = await (await getDb()).query<{ zip: string; city: string; lat: number; lng: number }>(
    `select zip, city, lat, lng from public.launch_areas where is_demo order by zip limit 1`,
  );
  if (!town) return res;
  res.cookies.set(
    LOCATION_COOKIE,
    JSON.stringify({ lat: town.lat, lng: town.lng, label: town.city, zip: town.zip, radius: 10, source: "zip" }),
    { sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365, httpOnly: true },
  );
  return res;
}
