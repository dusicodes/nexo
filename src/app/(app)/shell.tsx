"use client";

import { useState } from "react";
import { cn } from "cn";
import { Calendar, CalendarSummary } from "./calendar";
import { Notes } from "./notes";
import { NotesSummary } from "./notes-summary";
import { Today } from "./today";
import { TodaySummary } from "./today-summary";
import { useConnectOutcome } from "./use-connect-outcome";

/**
 * The Focus/Panel shell (ADR-0001, GLOSSARY.md): one feature fills the middle
 * as the Focus, every other one floats as a Panel with a glanceable summary,
 * and clicking a Panel makes it the Focus. While the Calendar is the Focus the
 * Panels float from the bottom corner, below its controls, so Today's Tasks
 * stay in reach while planning. A Panel can open one thing in its feature, such
 * as a Note, which the Focus gets as `item`. Below xl there is no room beside the Focus
 * column, so a plain nav bar takes the Panels' place.
 *
 * Not yet: dragging, colouring or tucking Panels (with more features, the
 * others tuck away while the Calendar is the Focus; ADR-0001), and the
 * Assistant, which becomes the starting Focus once it has a Focus view.
 */

type FeatureViews = {
  label: string;
  focus: React.ComponentType<{ item: string | null }>;
  summary: React.ComponentType<{ onOpen: (item?: string) => void }>;
};

const FEATURES = {
  today: { label: "Today", focus: Today, summary: TodaySummary },
  calendar: { label: "Calendar", focus: Calendar, summary: CalendarSummary },
  notes: { label: "Notes", focus: Notes, summary: NotesSummary },
} as const satisfies Record<string, FeatureViews>;

type Feature = keyof typeof FEATURES;

const ALL = Object.keys(FEATURES) as Feature[];

export function Shell() {
  const [chosen, setChosen] = useState<{ feature: Feature; item: string | null } | null>(null);
  const setFocus = (feature: Feature, item: string | null = null) => setChosen({ feature, item });
  // Coming back from connecting a Google account lands on the Calendar.
  const outcome = useConnectOutcome();
  const focus: Feature = chosen?.feature ?? (outcome === null ? "today" : "calendar");
  const { focus: Focus }: FeatureViews = FEATURES[focus];
  const panels = ALL.filter((feature) => feature !== focus);

  return (
    <>
      <nav
        aria-label="Features"
        className="flex gap-5 overflow-x-auto px-6 pt-1 sm:px-10 xl:hidden"
      >
        {ALL.map((feature) => (
          <button
            key={feature}
            type="button"
            aria-current={feature === focus ? "page" : undefined}
            className={cn(
              "text-[15px] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              feature === focus
                ? "text-foreground"
                : "font-serif text-muted-foreground italic hover:text-foreground",
            )}
            onClick={() => setFocus(feature)}
          >
            {FEATURES[feature].label}
          </button>
        ))}
      </nav>

      {/* Keyed by the Focus, so a feature opens fresh and eases in when focused. */}
      <div
        key={focus}
        className="flex flex-1 flex-col animate-in duration-300 fade-in slide-in-from-bottom-1 motion-reduce:animate-none"
      >
        <Focus item={chosen?.item ?? null} />
      </div>

      <div className="hidden xl:block">
        {panels.map((feature, index) => {
          const { label, summary: Summary }: FeatureViews = FEATURES[feature];
          const offset = index * 280;
          const place =
            focus === "calendar"
              ? { bottom: 32 + offset }
              : { top: 96 + offset };
          return (
            <Panel
              key={feature}
              label={label}
              place={place}
              onOpen={() => setFocus(feature)}
            >
              <Summary onOpen={(item) => setFocus(feature, item)} />
            </Panel>
          );
        })}
      </div>
    </>
  );
}

/** A borderless glass sheet, slightly tilted, that straightens on hover. */
function Panel({
  label,
  place,
  onOpen,
  children,
}: {
  label: string;
  /** Distance from the top or bottom of the window. */
  place: { top: number } | { bottom: number };
  onOpen: () => void;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-label={`${label} Panel`}
      style={place}
      className="fixed right-8 z-20 w-[280px] rotate-[0.7deg] cursor-pointer rounded-[18px] bg-sheet px-5 py-[18px] shadow-[0_14px_44px_var(--panel-shadow)] backdrop-blur-[14px] transition-transform duration-200 hover:rotate-0"
      onClick={(event) => {
        // Anywhere but a control focuses the feature; the controls act in place.
        if (!(event.target as HTMLElement).closest("input, textarea, a, button")) {
          onOpen();
        }
      }}
    >
      <h2 className="mb-2.5">
        <button
          type="button"
          className="font-serif text-[15px] text-muted-foreground italic transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={onOpen}
        >
          {label}
        </button>
      </h2>
      {children}
    </section>
  );
}
