"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { categoryOf } from "@/lib/graph/categories";
import type { Selection } from "@/lib/graph/highlight";
import { CategorySwatch } from "./map/swatch";

const MAX_RESULTS = 8;

// Finds a file by any part of its path. Picking one does what clicking a path
// in the pane does: its folder opens on the map and the file is selected.
// A file name match ranks above a match only in its folders.
export function FileFinder({
  paths,
  onReveal,
  onHover,
  onShow,
}: {
  paths: readonly string[];
  onReveal: (path: string) => void;
  onHover: (hover: Selection) => void;
  /** Brings the column this sits in back if it's hidden, so "/" always lands somewhere. */
  onShow: () => void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  // "/" jumps here from anywhere on the page, unless something else is being typed in.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      e.preventDefault();
      onShow();
      // A hidden column can't take focus until it has rendered visible.
      requestAnimationFrame(() => input.current?.focus());
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onShow]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const inName: string[] = [];
    const inPath: string[] = [];
    for (const p of paths) {
      const lower = p.toLowerCase();
      if (!lower.includes(q)) continue;
      (lower.slice(lower.lastIndexOf("/") + 1).includes(q) ? inName : inPath).push(p);
    }
    const byLength = (a: string, b: string) => a.length - b.length || a.localeCompare(b);
    return [...inName.sort(byLength), ...inPath.sort(byLength)];
  }, [paths, query]);
  const shown = results.slice(0, MAX_RESULTS);

  function pick(path: string) {
    onReveal(path);
    onHover(null);
    setQuery("");
    input.current?.blur();
  }

  return (
    <div className="px-2 pt-2 pb-1">
      <div className="flex h-6 items-center gap-1.5 rounded border border-line bg-canvas px-2 focus-within:border-accent">
        <svg viewBox="0 0 12 12" className="size-3 shrink-0 text-fg-muted" aria-hidden="true">
          <circle cx="5" cy="5" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
          <path d="M7.6 7.6 L10.5 10.5" stroke="currentColor" strokeWidth="1.2" />
        </svg>
        <input
          ref={input}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((i) => Math.min(i + 1, shown.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter" && shown[active]) {
              e.preventDefault();
              pick(shown[active]);
            } else if (e.key === "Escape") {
              setQuery("");
              e.currentTarget.blur();
            }
          }}
          spellCheck={false}
          autoComplete="off"
          placeholder="Find a file"
          aria-label="Find a file"
          className="min-w-0 flex-1 bg-transparent font-mono text-[11px] outline-none placeholder:font-sans placeholder:text-fg-muted"
        />
        {!query && (
          <kbd className="rounded-[2px] border border-line px-1 font-mono text-[10px] leading-3 text-fg-muted" title="Press / to search">
            /
          </kbd>
        )}
      </div>
      {query.trim() && (
        <div className="mt-1 overflow-hidden rounded border border-line bg-raised">
          {shown.length === 0 ? (
            <p className="px-2 py-1 text-[11px] text-fg-muted">No file matches.</p>
          ) : (
            <ul role="listbox" aria-label="Matching files">
              {shown.map((p, i) => {
                const slash = p.lastIndexOf("/");
                return (
                  <li key={p} role="option" aria-selected={i === active}>
                    <button
                      type="button"
                      title={p}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => pick(p)}
                      onMouseEnter={() => {
                        setActive(i);
                        onHover({ kind: "file", path: p });
                      }}
                      onMouseLeave={() => onHover(null)}
                      className={`flex h-[22px] w-full min-w-0 items-center gap-1.5 px-2 text-left font-mono text-[11px] ${
                        i === active ? "bg-accent/15" : ""
                      }`}
                    >
                      <CategorySwatch category={categoryOf(p)} />
                      <span className="flex min-w-0 flex-1">
                        {slash >= 0 && <span className="truncate text-fg-muted">{p.slice(0, slash + 1)}</span>}
                        <span className="shrink-0">{p.slice(slash + 1)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {results.length > MAX_RESULTS && (
            <p className="border-t border-line px-2 py-0.5 text-[10px] text-fg-muted tabular-nums">
              {results.length - MAX_RESULTS} more, keep typing to narrow
            </p>
          )}
        </div>
      )}
    </div>
  );
}
