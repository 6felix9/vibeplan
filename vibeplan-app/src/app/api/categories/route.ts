import { NextResponse } from "next/server";
import { getDealCategories } from "@/lib/deals";

export async function GET() {
  return NextResponse.json({ categories: ["All", ...(await getDealCategories())] });
}
