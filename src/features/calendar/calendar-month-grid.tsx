"use client";

import * as React from "react";
import { CalendarDayInfo } from "./calendar-types";
import { CalendarDateCell } from "./calendar-date-cell";
import { CalendarCellSkeleton } from "@/components/ui/lottie-skeleton";

interface CalendarMonthGridProps {
  days: CalendarDayInfo[];
  loading?: boolean;
  onSelectDate: (dateString: string) => void;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function CalendarMonthGrid({ days, loading, onSelectDate }: CalendarMonthGridProps) {
  return (
    <div className="lg:flex-1 flex flex-col min-h-0">
      {/* 7 Column Day Name Headers */}
      <div className="grid grid-cols-7 gap-1 sm:gap-2 pb-2 text-center select-none shrink-0 border-b border-[#EDE5D9]/60">
        {WEEKDAYS.map((day) => (
          <div
            key={day}
            className="text-[11px] sm:text-xs font-semibold text-[#817A72] tracking-wide"
          >
            <span className="sm:hidden">{day.charAt(0)}</span>
            <span className="hidden sm:inline">{day}</span>
          </div>
        ))}
      </div>

      {/* Grid of Date Cells */}
      <div className="grid grid-cols-7 gap-1 sm:gap-2 pt-2 lg:flex-1 lg:auto-rows-fr lg:overflow-y-auto pr-0.5 scrollbar-thin">
        {loading
          ? Array.from({ length: 35 }).map((_, idx) => (
              <CalendarCellSkeleton key={idx} />
            ))
          : days.map((day) => (
              <CalendarDateCell
                key={day.dateString}
                day={day}
                onSelectDate={onSelectDate}
              />
            ))}
      </div>
    </div>
  );
}
