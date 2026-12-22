import { connection } from "next/server"
import { Sidebar } from "@/components/Sidebar"
import { MobileNav } from "@/components/MobileNav"
import { HomeDiscover } from "@/components/HomeDiscover"
import { getDeals } from "@/lib/deals"

export default async function Home() {
  // Render per request: builds have no database.
  await connection();
  const initialActivities = await getDeals();
  return (
    <div className="flex min-h-screen">
      <Sidebar />

      <div className="flex-1 flex flex-col min-w-0">
        <MobileNav />
        <HomeDiscover initialActivities={initialActivities} />
      </div>
    </div>
  )
}
