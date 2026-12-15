"use client";

import * as React from "react";
import Link from "next/link";
import { Heart } from "lucide-react";

export function LandingFooter() {
  return (
    <footer className="relative z-10 border-t border-[#EDE5D9] bg-[#FFFEFA]/90 py-10 px-4 sm:px-8 lg:px-10 select-none">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6">
        {/* Logo and Tagline */}
        <div className="flex flex-col sm:flex-row items-center gap-3 text-center sm:text-left">
          <Link href="/" className="flex items-center gap-2 group">
            <div className="relative w-6 h-6 flex items-center justify-center">
              <div className="absolute top-1 left-0 w-4 h-3 rounded bg-[#F58B35] opacity-75 transform -rotate-6" />
              <div className="absolute top-0.5 left-0.5 w-4 h-3 rounded bg-[#EE624E] opacity-90 transform rotate-2" />
              <div className="absolute top-0 left-1 w-4 h-3 rounded bg-gradient-to-r from-[#F99849] to-[#F58B35] border border-white/60 shadow-xs transform -rotate-1" />
            </div>
            <span className="text-lg font-bold tracking-tight text-[#24211F]">
              syncshelf
            </span>
          </Link>
          <span className="hidden sm:inline text-xs text-[#AAA197]">&bull;</span>
          <span className="text-xs text-[#736B63]">
            Open-source collaborative clipboard &amp; calendar.
          </span>
        </div>

        {/* Links */}
        <div className="flex flex-wrap items-center justify-center gap-5 text-xs font-semibold text-[#524B43]">
          <a href="#features" className="hover:text-[#F58B35] transition-colors">
            Features
          </a>
          <a href="#docs" className="hover:text-[#F58B35] transition-colors">
            Documentation
          </a>
          <Link href="/open-source" className="hover:text-[#F58B35] transition-colors">
            Standalone Docs
          </Link>
          <a
            href="https://github.com/GeorgeShaijuu/syncshelf"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-[#F58B35] transition-colors"
          >
            GitHub
          </a>
          <Link href="/login" className="hover:text-[#F58B35] transition-colors">
            Sign In
          </Link>
          <Link href="/register" className="hover:text-[#F58B35] transition-colors">
            Register
          </Link>
        </div>

        {/* MCAB Colophon */}
        <div className="inline-flex items-center gap-1.5 text-[11.5px] text-[#817A72]">
          <Heart className="h-3 w-3 text-[#EE624E] fill-[#EE624E] shrink-0" />
          <span>Made with love by the last two benches of MCA-B</span>
        </div>
      </div>
    </footer>
  );
}
