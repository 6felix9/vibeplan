import { NextResponse } from "next/server";
import { getDealCategories } from "@/lib/dealsSnapshot";

export async function GET() {
  return NextResponse.json({ categories: ["All", ...getDealCategories()] });
}
