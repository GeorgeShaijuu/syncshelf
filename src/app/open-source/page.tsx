"use client";

import * as React from "react";
import { useAuth } from "@/features/auth/auth-context";
import { WorkspaceItemsProvider } from "@/features/clipboard/workspace-items-context";
import { AppShell } from "@/components/layout/app-shell";
import { LandingHeader } from "@/features/landing/landing-header";
import { LandingFooter } from "@/features/landing/landing-footer";
import { OrganicBackgroundArtwork } from "@/components/ui/organic-background-artwork";
import { OpenSourceDocView } from "@/features/open-source/open-source-doc-view";

export default function OpenSourcePage() {
  const { user, loading } = useAuth();

  // Signed-in users view the document seamlessly inside AppShell (right after Calendar)
  if (!loading && user) {
    return (
      <WorkspaceItemsProvider>
        <AppShell>
          <OpenSourceDocView />
        </AppShell>
      </WorkspaceItemsProvider>
    );
  }

  // Visitors arriving from the landing page can also read the open-source doc directly
  return (
    <div className="relative min-h-[100dvh] flex flex-col bg-[#FAF7F0] text-[#24211F] overflow-x-hidden">
      <OrganicBackgroundArtwork />
      <LandingHeader />
      <main className="relative z-10 flex-1 w-full px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
        <OpenSourceDocView />
      </main>
      <LandingFooter />
    </div>
  );
}
