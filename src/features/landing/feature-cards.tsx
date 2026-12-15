"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Code2, Link2 } from "lucide-react";

export function FeatureCards() {
  return (
    <section
      id="features"
      className="relative z-10 py-14 sm:py-20 max-w-7xl mx-auto px-4 sm:px-8 lg:px-10 select-none"
    >
      {/* Section Header */}
      <div className="text-center max-w-2xl mx-auto space-y-3">
        <div className="inline-flex items-center justify-center gap-3 text-xs font-bold tracking-widest text-[#817A72] uppercase">
          <span className="w-8 h-[1.5px] bg-[#DDD5C7]" />
          <span>WHAT YOU CAN DO</span>
          <span className="w-8 h-[1.5px] bg-[#DDD5C7]" />
        </div>

        <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-[#24211F] leading-tight">
          One tactile space for everything you clip
        </h2>
      </div>

      {/* 3-Column Feature Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8 mt-12">
        {/* CARD 1: Capture & Organise */}
        <div className="clay-card group p-7 sm:p-8 flex flex-col justify-between">
          <div>
            <div className="h-36 w-full rounded-2xl bg-[#FAF7F0] border border-[#EDE5D9]/80 flex items-center justify-center relative overflow-hidden mb-6">
              <div className="relative flex items-center justify-center gap-2.5">
                <div className="w-13 h-13 px-4 py-3 rounded-2xl bg-gradient-to-b from-[#FFE8D6] to-[#FFD5BA] border border-[#F5C6A3] shadow-xs flex items-center justify-center transform -rotate-6 group-hover:-rotate-12 transition-transform">
                  <span className="text-xl font-black text-[#A65E26]">T</span>
                </div>

                <div className="w-14 h-14 rounded-2xl bg-gradient-to-b from-[#FFE2D9] to-[#FFC9BE] border border-[#F9B7AB] shadow-sm flex items-center justify-center transform rotate-2 z-10 group-hover:scale-105 transition-transform p-2.5">
                  <div className="w-full h-full rounded-lg bg-[#FFF4F0] flex flex-col justify-end items-center overflow-hidden relative">
                    <div className="absolute top-1 right-1.5 w-2 h-2 rounded-full bg-[#F58B35]" />
                    <div className="w-6 h-4 rounded-t-full bg-[#EE624E] -mb-1" />
                  </div>
                </div>

                <div className="w-13 h-13 px-3.5 py-3 rounded-2xl bg-gradient-to-b from-[#EEE4F5] to-[#DFCEFF] border border-[#D5C2EC] shadow-xs flex items-center justify-center transform rotate-6 group-hover:rotate-12 transition-transform">
                  <Code2 className="h-5 w-5 text-[#8A56AC] stroke-[2.2]" />
                </div>
              </div>
            </div>

            <h3 className="text-lg sm:text-xl font-bold text-[#24211F] tracking-tight">
              Capture &amp; Organise
            </h3>
            <p className="text-xs sm:text-sm text-[#736B63] leading-relaxed mt-2">
              Paste or upload text, code, links, images, audio, video, and files—automatically sorted into 7 shelves.
            </p>
          </div>

          <div className="flex justify-end pt-5">
            <Link
              href="/register"
              className="h-9 w-9 rounded-full bg-[#FFE4D0] text-[#F58B35] hover:bg-[#F58B35] hover:text-white flex items-center justify-center transition-all duration-200 shadow-2xs"
              aria-label="Get started with Capture & Organise"
            >
              <ArrowRight className="h-4 w-4 stroke-[2.2]" />
            </Link>
          </div>
        </div>

        {/* CARD 2: Share & Collaborate */}
        <div className="clay-card group p-7 sm:p-8 flex flex-col justify-between">
          <div>
            <div className="h-36 w-full rounded-2xl bg-[#FAF7F0] border border-[#EDE5D9]/80 flex items-center justify-center relative overflow-hidden mb-6">
              <div className="relative flex items-center justify-center">
                <div className="w-28 h-16 rounded-3xl bg-gradient-to-b from-[#FFE8D6] to-[#FFD5BA] border border-[#F5C6A3] shadow-xs flex items-center justify-center gap-3 p-3 group-hover:scale-105 transition-transform">
                  <div className="flex flex-col items-center">
                    <div className="w-4 h-4 rounded-full bg-[#F58B35]" />
                    <div className="w-7 h-3.5 rounded-t-full bg-[#F58B35] mt-0.5" />
                  </div>
                  <div className="flex flex-col items-center">
                    <div className="w-4 h-4 rounded-full bg-[#EE624E]" />
                    <div className="w-7 h-3.5 rounded-t-full bg-[#EE624E] mt-0.5" />
                  </div>
                </div>

                <div className="absolute -bottom-1.5 -right-2 w-8 h-8 rounded-full bg-gradient-to-b from-[#F99849] to-[#F58B35] border-2 border-white shadow-sm flex items-center justify-center">
                  <Link2 className="h-3.5 w-3.5 text-white stroke-[2.4]" />
                </div>
              </div>
            </div>

            <h3 className="text-lg sm:text-xl font-bold text-[#24211F] tracking-tight">
              Share &amp; Edit Live
            </h3>
            <p className="text-xs sm:text-sm text-[#736B63] leading-relaxed mt-2">
              Grant view or edit access via one clean share popover, with live updates pushed in real time.
            </p>
          </div>

          <div className="flex justify-end pt-5">
            <Link
              href="/register"
              className="h-9 w-9 rounded-full bg-[#FFE4D0] text-[#F58B35] hover:bg-[#F58B35] hover:text-white flex items-center justify-center transition-all duration-200 shadow-2xs"
              aria-label="Get started with Share & Edit Live"
            >
              <ArrowRight className="h-4 w-4 stroke-[2.2]" />
            </Link>
          </div>
        </div>

        {/* CARD 3: Plan & Stay in Sync */}
        <div className="clay-card group p-7 sm:p-8 flex flex-col justify-between">
          <div>
            <div className="h-36 w-full rounded-2xl bg-[#FAF7F0] border border-[#EDE5D9]/80 flex items-center justify-center relative overflow-hidden mb-6">
              <div className="relative w-24 h-24 rounded-2xl bg-[#FFFEFA] border border-[#EDE5D9] shadow-sm overflow-hidden flex flex-col group-hover:scale-105 transition-transform">
                <div className="h-6 w-full bg-gradient-to-r from-[#F99849] to-[#F58B35] flex items-center justify-around px-3">
                  <div className="w-1.5 h-2.5 -mt-1 rounded-full bg-[#FFF3E6]" />
                  <div className="w-1.5 h-2.5 -mt-1 rounded-full bg-[#FFF3E6]" />
                </div>
                <div className="flex-1 p-2 grid grid-cols-4 gap-1.5 items-center justify-items-center">
                  <div className="w-2.5 h-2.5 rounded-sm bg-[#F5EFE5]" />
                  <div className="w-2.5 h-2.5 rounded-sm bg-[#F5EFE5]" />
                  <div className="w-2.5 h-2.5 rounded-sm bg-[#F5EFE5]" />
                  <div className="w-2.5 h-2.5 rounded-sm bg-[#F5EFE5]" />
                  <div className="w-2.5 h-2.5 rounded-sm bg-[#F5EFE5]" />
                  <div className="w-3 h-3 rounded-md bg-[#F58B35]" />
                  <div className="w-2.5 h-2.5 rounded-sm bg-[#F5EFE5]" />
                  <div className="w-2.5 h-2.5 rounded-sm bg-[#F5EFE5]" />
                </div>
              </div>
            </div>

            <h3 className="text-lg sm:text-xl font-bold text-[#24211F] tracking-tight">
              Calendar &amp; Focus Mode
            </h3>
            <p className="text-xs sm:text-sm text-[#736B63] leading-relaxed mt-2">
              Browse clips by day, week, or month on the calendar, or expand any shelf into full focus mode.
            </p>
          </div>

          <div className="flex justify-end pt-5">
            <Link
              href="/register"
              className="h-9 w-9 rounded-full bg-[#FFE4D0] text-[#F58B35] hover:bg-[#F58B35] hover:text-white flex items-center justify-center transition-all duration-200 shadow-2xs"
              aria-label="Get started with Calendar & Focus Mode"
            >
              <ArrowRight className="h-4 w-4 stroke-[2.2]" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
