import { connection } from "next/server";
import { SavedDeals } from "@/components/SavedDeals";
import { getSavedDeals } from "@/lib/savedDeals";

export default async function SavedPage() {
  // Render per request: builds have no database.
  await connection();
  const deals = await getSavedDeals().catch((error) => {
    console.error("Failed to load saved deals:", error);
    return null;
  });
  return <SavedDeals deals={deals} />;
}
