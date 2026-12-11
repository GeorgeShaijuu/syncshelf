"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useWorkspace } from "@/features/workspaces/workspace-context";

/**
 * Legacy /shared route cleared in favor of the Canva-style Share modal
 * accessible directly from the top-right Share button.
 */
export default function SharedPage() {
  const router = useRouter();
  const { activeWorkspace, loading } = useWorkspace();

  React.useEffect(() => {
    if (loading) return;
    router.replace(activeWorkspace ? "/board" : "/spaces");
  }, [activeWorkspace, loading, router]);

  return null;
}
