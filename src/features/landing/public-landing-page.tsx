"use client";

import * as React from "react";
import Link from "next/link";
import {
  Zap,
  Share2,
  Calendar,
  ArrowRight,
  BookOpen,
  GitBranch,
  Layers,
} from "lucide-react";
import { LandingHeader } from "./landing-header";
import { HeroIllustration } from "./hero-illustration";
import { FeatureCards } from "./feature-cards";
import { PricingAndAbout } from "./pricing-and-about";
import { LandingFooter } from "./landing-footer";
import { OpenSourceDocView } from "@/features/open-source/open-source-doc-view";
import { OrganicBackgroundArtwork } from "@/components/ui/organic-background-artwork";

export function PublicLandingPage() {
  return (
    <div className="min-h-screen w-full bg-[#FAF7F0] text-[#24211F] relative overflow-x-hidden selection:bg-[#FFE0CC] selection:text-[#F58B35]">
      {/* Corner Abstract Artwork */}
      <OrganicBackgroundArtwork />

      {/* Top Navigation Bar */}
      <LandingHeader />

      {/* Hero Section */}
      <main className="relative z-10 max-w-7xl mx-auto px-4 sm:px-8 lg:px-10 pt-8 sm:pt-14 pb-12 sm:pb-18 select-none">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-center">
          {/* Left Column: Value Proposition & CTAs */}
          <div className="lg:col-span-6 space-y-5 sm:space-y-6">
            {/* Pill Badge */}
            <div>
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#FFE4D0]/70 border border-[#F5C6A3] shadow-2xs">
                <Layers className="h-3.5 w-3.5 text-[#F58B35]" />
                <span className="text-xs font-bold text-[#A65E26] tracking-wide">
                  Open Source &bull; Real-Time Collaborative Clipboard
                </span>
              </div>
            </div>

            {/* Headline */}
            <h1 className="text-3xl sm:text-5xl lg:text-[54px] font-extrabold tracking-tight text-[#24211F] leading-[1.12]">
              Capture, organise,
              <br />
              and share your
              <br />
              ideas <span className="text-[#F58B35]">in sync.</span>
            </h1>

            {/* Subtitle Description */}
            <p className="text-sm sm:text-base lg:text-lg text-[#736B63] leading-relaxed max-w-lg">
              Keep your text, code, links, images, audio, video, and files on one tactile whiteboard — with instant real-time sync, live collaborator editing, and a built-in calendar.
            </p>

            {/* 3 Feature Indicators Row */}
            <div className="flex flex-wrap items-center gap-4 sm:gap-6 pt-1 text-xs sm:text-sm font-bold text-[#35302C]">
              <div className="flex items-center gap-2">
                <Zap className="h-4 w-4 text-[#F58B35] fill-[#F58B35]" />
                <span>Real-time sync</span>
              </div>
              <div className="flex items-center gap-2">
                <Share2 className="h-4 w-4 text-[#EE624E]" />
                <span>Canva-style sharing</span>
              </div>
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-[#F58B35]" />
                <span>Board &amp; Calendar</span>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link href="/register">
                <button
                  type="button"
                  className="clay-btn-primary h-11 px-6 sm:px-7 text-sm font-bold flex items-center gap-2 cursor-pointer"
                >
                  <span>Open Your Shelf</span>
                  <ArrowRight className="h-4 w-4 stroke-[2.5]" />
                </button>
              </Link>

              <a href="#docs">
                <button
                  type="button"
                  className="clay-btn-secondary h-11 px-5 sm:px-6 text-sm font-bold text-[#24211F] flex items-center gap-2 cursor-pointer"
                >
                  <BookOpen className="h-4 w-4 text-[#F58B35]" />
                  <span>Read Documentation</span>
                </button>
              </a>

              <a
                href="https://github.com/GeorgeShaijuu/syncshelf"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 h-11 px-4 rounded-full text-xs sm:text-sm font-semibold text-[#736B63] hover:text-[#24211F] hover:bg-[#F5EFE5] transition-colors"
              >
                <GitBranch className="h-4 w-4 text-[#F58B35]" />
                <span>GitHub</span>
              </a>
            </div>
          </div>

          {/* Right Column: Interactive Workspace Preview Scene */}
          <div className="lg:col-span-6">
            <HeroIllustration />
          </div>
        </div>
      </main>

      {/* Feature Cards Section ("WHAT YOU CAN DO") */}
      <FeatureCards />

      {/* Open Source & Highlights Section */}
      <PricingAndAbout />

      {/* Embedded Documentation Page Below */}
      <section
        id="docs"
        className="relative z-10 py-14 sm:py-20 max-w-7xl mx-auto px-4 sm:px-8 lg:px-10 border-t border-[#EDE5D9]"
      >
        <div className="mb-8 sm:mb-10 flex flex-col sm:flex-row sm:items-end justify-between gap-3 max-w-6xl mx-auto">
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold tracking-widest text-[#817A72] uppercase">
              DOCUMENTATION
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#24211F]">
              Everything about SyncShelf
            </h2>
          </div>
          <Link
            href="/open-source"
            className="text-xs font-semibold text-[#F58B35] hover:underline inline-flex items-center gap-1"
          >
            <span>Open full-page docs</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <OpenSourceDocView maxWidthClass="max-w-6xl" />
      </section>

      {/* Footer */}
      <LandingFooter />
    </div>
  );
}
