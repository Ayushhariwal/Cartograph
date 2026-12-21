import type { ReactNode } from "react";

// The one layout every analysis renders into. Column positions and widths are
// fixed here and nowhere else: later phases fill the columns, they don't move
// them. The detail pane is a real column, not an overlay, so opening it never
// covers the map. Either side column can be hidden to give the map the room,
// and both are narrower below laptop width so the map keeps a usable share.
// Literal class strings, one per combination, so Tailwind sees every one.
const COLUMNS = {
  both: "grid-cols-[11rem_minmax(0,1fr)_16rem] lg:grid-cols-[13rem_minmax(0,1fr)_20rem]",
  rail: "grid-cols-[11rem_minmax(0,1fr)] lg:grid-cols-[13rem_minmax(0,1fr)]",
  detail: "grid-cols-[minmax(0,1fr)_16rem] lg:grid-cols-[minmax(0,1fr)_20rem]",
  none: "grid-cols-1",
} as const;

export function Shell({
  rail,
  map,
  detail,
  railOpen = true,
  detailOpen = true,
}: {
  rail?: ReactNode;
  map?: ReactNode;
  detail?: ReactNode;
  railOpen?: boolean;
  detailOpen?: boolean;
}) {
  const columns = COLUMNS[railOpen ? (detailOpen ? "both" : "rail") : detailOpen ? "detail" : "none"];
  // Hidden columns stay mounted, so their scroll position and the search box
  // survive being hidden and shown again.
  return (
    <div className={`grid min-h-0 flex-1 ${columns}`}>
      <nav aria-label="Categories" className={`min-h-0 overflow-y-auto border-r border-line bg-surface ${railOpen ? "" : "hidden"}`}>
        {rail}
      </nav>
      <section aria-label="Map" className="relative min-h-0 min-w-0 overflow-hidden bg-canvas">
        {map}
      </section>
      <aside aria-label="Details" className={`min-h-0 overflow-y-auto border-l border-line bg-surface ${detailOpen ? "" : "hidden"}`}>
        {detail}
      </aside>
    </div>
  );
}
