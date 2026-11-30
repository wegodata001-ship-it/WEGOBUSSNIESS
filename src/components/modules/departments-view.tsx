"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Departments UI removed — route kept for bookmarks; sends users to settings (categories). */
export function DepartmentsView() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/settings?tab=categories");
  }, [router]);
  return null;
}