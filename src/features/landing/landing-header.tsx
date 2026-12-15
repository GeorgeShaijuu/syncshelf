"use client";

import * as React from "react";
import Link from "next/link";
import { Menu, X, GitBranch, ExternalLink } from "lucide-react";

export function LandingHeader() {
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);

  return (
    <header className="sticky top-0 z-50 w-full backdrop-blur-md bg-[#FAF7F0]/90 border-b border-[#EDE5D9] transition-all select-none">
      <div className="max-w-7xl mx-auto px-4 sm:px-8 lg:px-10 h-16 sm:h-18 flex items-center justify-between gap-4">
        {/* Brand Logo matching BoardTopNav */}
        <Link href="/" className="group flex items-center gap-2.5 shrink-0">
          <div className="relative w-7 h-7 flex items-center justify-center">
            <div className="absolute top-1.5 left-0 w-5 h-3.5 rounded-md bg-[#F58B35] opacity-75 transform -rotate-6 shadow-xs" />
            <div className="absolute top-0.5 left-1 w-5 h-3.5 rounded-md bg-[#EE624E] opacity-90 transform rotate-2 shadow-xs" />
            <div className="absolute top-0 left-1.5 w-5 h-3.5 rounded-md bg-gradient-to-r from-[#F99849] to-[#F58B35] border border-white/60 shadow-[0_2px_6px_rgba(245,139,53,0.3)] transform -rotate-1 group-hover:scale-105 transition-transform" />
          </div>
          <span className="text-xl font-bold tracking-tight text-[#24211F] font-sans">
            syncshelf
          </span>
        </Link>

        {/* Center Navigation Links (Desktop) */}
        <nav className="hidden md:flex items-center gap-7 text-xs sm:text-sm font-semibold text-[#736B63]">
          <a
            href="#features"
            className="hover:text-[#24211F] transition-colors cursor-pointer"
          >
            Features
          </a>
          <a
            href="#open-source"
            className="hover:text-[#24211F] transition-colors cursor-pointer"
          >
            Open Source
          </a>
          <a
            href="#docs"
            className="hover:text-[#24211F] transition-colors cursor-pointer"
          >
            Documentation
          </a>
          <a
            href="https://github.com/GeorgeShaijuu/syncshelf"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 hover:text-[#F58B35] transition-colors cursor-pointer"
          >
            <GitBranch className="h-3.5 w-3.5" />
            <span>GitHub</span>
            <ExternalLink className="h-3 w-3 opacity-60" />
          </a>
        </nav>

        {/* Right CTA Actions (Desktop) */}
        <div className="hidden sm:flex items-center gap-2.5 shrink-0">
          <Link href="/login">
            <button
              type="button"
              className="clay-btn-secondary h-9 px-4 text-xs font-bold text-[#24211F] cursor-pointer"
            >
              Sign In
            </button>
          </Link>

          <Link href="/register">
            <button
              type="button"
              className="clay-btn-primary h-9 px-5 text-xs font-bold cursor-pointer"
            >
              Get Started
            </button>
          </Link>
        </div>

        {/* Mobile Hamburger Button */}
        <div className="flex sm:hidden items-center">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label="Toggle navigation menu"
            className="p-2 rounded-xl text-[#24211F] hover:bg-[#F5EFE5] transition-colors"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Dropdown Panel */}
      {mobileMenuOpen && (
        <div className="sm:hidden px-4 pb-5 pt-2 bg-[#FAF7F0] border-b border-[#EDE5D9] space-y-4 animate-in fade-in slide-in-from-top-2">
          <nav className="flex flex-col gap-2 font-semibold text-sm text-[#524B43]">
            <a
              href="#features"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1.5 hover:text-[#24211F] transition-colors"
            >
              Features
            </a>
            <a
              href="#open-source"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1.5 hover:text-[#24211F] transition-colors"
            >
              Open Source
            </a>
            <a
              href="#docs"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1.5 hover:text-[#24211F] transition-colors"
            >
              Documentation
            </a>
            <a
              href="https://github.com/GeorgeShaijuu/syncshelf"
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1.5 inline-flex items-center gap-1.5 text-[#F58B35]"
            >
              <GitBranch className="h-3.5 w-3.5" />
              <span>GitHub Repository</span>
            </a>
          </nav>
          <div className="pt-1 flex flex-col gap-2">
            <Link href="/login" className="w-full">
              <button
                type="button"
                className="clay-btn-secondary w-full h-10 text-xs font-bold text-[#24211F]"
              >
                Sign In
              </button>
            </Link>
            <Link href="/register" className="w-full">
              <button
                type="button"
                className="clay-btn-primary w-full h-10 text-xs font-bold"
              >
                Get Started
              </button>
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
