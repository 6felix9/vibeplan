import { cookies, headers } from "next/headers"
import { userAgent } from "next/server"
import { HomeDiscover } from "@/components/HomeDiscover"
import { CATEGORY_COOKIE } from "@/lib/categoryCookie"
import { getDeals } from "@/lib/deals"
import { createShuffleSeed } from "@/lib/shuffle"

export default async function Home() {
  // Reading the request also makes this render per request: builds have no database.
  const [cookieStore, requestHeaders] = await Promise.all([cookies(), headers()]);
  const isPhone = userAgent({ headers: requestHeaders }).device.type === "mobile";

  return (
    <HomeDiscover
      activities={await getDeals()}
      shuffleSeed={createShuffleSeed()}
      initialCategory={cookieStore.get(CATEGORY_COOKIE)?.value ?? null}
      // Phones always fit two columns, so their cards can show before JavaScript loads.
      initialColumnCount={isPhone ? 2 : 0}
    />
  )
}
