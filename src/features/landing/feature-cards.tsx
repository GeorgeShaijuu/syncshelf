import Link from "next/link";
import { ArrowUpRight, ClipboardList, Code2, FileText, Link2, Maximize2, Plus, Users } from "lucide-react";

const previewPanel =
  "w-full max-w-[16.5rem] rounded-xl border border-black/[0.07] bg-[#FFFEFA] p-3 text-[11px] text-foreground shadow-[0_8px_24px_-12px_#45352838]";

const clipExamples = [
  { name: "Meeting notes", type: "Text", Icon: FileText, color: "bg-[#F9EBDC] text-[#8E4C24]" },
  { name: "setup.ts", type: "Code", Icon: Code2, color: "bg-[#EEE8FA] text-[#655092]" },
  { name: "Design reference", type: "Link", Icon: Link2, color: "bg-[#E7EFE5] text-[#45684A]" },
];

function ClipboardPreview() {
  return (
    <div className={previewPanel}>
      <div className="mb-2 flex items-center justify-between gap-2 font-bold">
        <span className="flex items-center gap-1.5">
          <ClipboardList className="h-3.5 w-3.5 text-[#985222]" />
          Recent clips
        </span>
        <Plus className="h-3.5 w-3.5 text-[#985222]" />
      </div>
      <ul className="divide-y divide-[#F0EBE2] rounded-lg border border-[#F0EBE2] px-2">
        {clipExamples.map(({ name, type, Icon, color }) => (
          <li key={name} className="flex items-center gap-2 py-1.5">
            <Icon className={`h-5 w-5 shrink-0 rounded p-1 ${color}`} />
            <span className="min-w-0 flex-1 truncate font-semibold">{name}</span>
            <span className="text-[10px] text-[#6A6057]">{type}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const collaborators = [
  { name: "Alex Morgan", initials: "AM", role: "Can edit", color: "bg-[#EEE8FA] text-[#604B87]" },
  { name: "Jamie Lee", initials: "JL", role: "Can view", color: "bg-[#F9EBDC] text-[#8E4C24]" },
];

function SharingPreview() {
  return (
    <div className={previewPanel}>
      <div className="mb-2 flex items-center gap-1.5 font-bold">
        <Users className="h-3.5 w-3.5 text-[#655092]" />
        Workspace access
      </div>
      <ul className="divide-y divide-[#F0EBE2] rounded-lg border border-[#F0EBE2] px-2">
        {collaborators.map(({ name, initials, role, color }) => (
          <li key={name} className="flex items-center gap-2 py-2">
            <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[9px] font-bold ${color}`}>
              {initials}
            </span>
            <span className="min-w-0 flex-1 truncate font-semibold">{name}</span>
            <span className="shrink-0 rounded border border-[#ECE6DC] px-1.5 py-0.5 text-[9px] font-semibold text-[#60564F]">
              {role}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const week = [
  { day: "M", date: 15 },
  { day: "T", date: 16 },
  { day: "W", date: 17 },
  { day: "T", date: 18 },
  { day: "F", date: 19 },
  { day: "S", date: 20 },
  { day: "S", date: 21 },
];

function CalendarPreview() {
  return (
    <div className={previewPanel}>
      <div className="flex items-center justify-between gap-2 font-bold">
        <span>June 2026</span>
        <Maximize2 className="h-3 w-3 text-[#46654B]" />
      </div>
      <div className="my-2.5 grid grid-cols-7 gap-0.5 text-center">
        {week.map(({ day, date }) => (
          <div key={date} className="grid justify-items-center gap-0.5">
            <span className="text-[9px] font-semibold text-[#6A6057]">{day}</span>
            <span className={`grid h-6 w-6 place-items-center rounded-md font-semibold ${date === 18 ? "bg-[#3E6248] text-white" : ""}`}>
              {date}
            </span>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-1.5 rounded-md bg-[#EAF1E8] px-2 py-1.5 text-[10px] font-semibold text-[#36553E]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#60886A]" />
        Project notes
      </div>
    </div>
  );
}

const features = [
  {
    title: "Capture & Organise",
    description: "Paste or upload notes, code, links, media, and files. SyncShelf sorts them into seven shelves.",
    tone: "bg-[#F6EBDF]",
    Preview: ClipboardPreview,
  },
  {
    title: "Share & Edit Live",
    description: "Invite people to view or edit your workspace. Everyone sees updates as they happen.",
    tone: "bg-[#EFEAF5]",
    Preview: SharingPreview,
  },
  {
    title: "Calendar & Focus Mode",
    description: "Find clips by day, week, or month, or expand a shelf into a dedicated workspace.",
    tone: "bg-[#E9EFE7]",
    Preview: CalendarPreview,
  },
];

export function FeatureCards() {
  return (
    <section
      id="features"
      aria-labelledby="features-heading"
      className="relative z-10 mx-auto max-w-7xl scroll-mt-16 px-4 pb-5 pt-6 sm:px-8 sm:pb-8 sm:pt-8 lg:px-10"
    >
      <div className="mb-6 border-t border-[#E5DBCE] pt-7 sm:mb-8 sm:pt-9">
        <h2
          id="features-heading"
          className="max-w-3xl text-pretty text-[clamp(1.75rem,3.65vw,2.75rem)] font-extrabold leading-[1.13] tracking-[-0.045em] text-foreground"
        >
          One workspace for everything you clip
        </h2>
      </div>

      <ul className="grid gap-4 lg:grid-cols-3 lg:gap-5">
        {features.map(({ title, description, tone, Preview }) => (
          <li key={title} className="min-w-0">
            <article
              className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-[#E8DFD3] bg-[#FFFEFA] shadow-sm transition-[border-color,box-shadow] hover:border-[#CDA786] hover:shadow-md focus-within:outline focus-within:outline-2 focus-within:outline-offset-4 focus-within:outline-[#9B4D1C] motion-reduce:transition-none sm:grid sm:grid-cols-[44%_minmax(0,1fr)] lg:flex"
            >
              <div
                aria-hidden="true"
                className={`flex min-h-[10.75rem] items-center justify-center p-4 lg:min-h-[12rem] ${tone}`}
              >
                <Preview />
              </div>
              <div className="flex-1 p-5 sm:p-6">
                <h3 className="text-lg font-bold leading-tight tracking-[-0.025em] text-foreground xl:text-xl">
                  <Link
                    href="/register"
                    aria-label={`Get started with ${title}`}
                    className="flex items-start justify-between gap-2.5 after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
                  >
                    {title}
                    <ArrowUpRight
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#8E4C24] transition-transform motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:translate-x-0.5 motion-reduce:transition-none"
                    />
                  </Link>
                </h3>
                <p className="mt-2 max-w-lg text-sm leading-relaxed text-[#635A51]">
                  {description}
                </p>
              </div>
            </article>
          </li>
        ))}
      </ul>
    </section>
  );
}
