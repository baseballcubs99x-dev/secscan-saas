"use client";

import { useId, useState } from "react";
import { color } from "../lib/theme";

/**
 * A plain, dependency-free accordion for the FAQ — one panel open at a
 * time. Built on <button aria-expanded> rather than <details>, so the
 * chevron can animate without fighting the browser's own marker.
 */
export function Accordion({ items }: { items: { q: string; a: string }[] }) {
  const [open, setOpen] = useState<number | null>(0);
  const baseId = useId();

  return (
    <div style={{ borderTop: `1px solid ${color.line}` }}>
      {items.map((item, i) => {
        const isOpen = open === i;
        const panelId = `${baseId}-panel-${i}`;
        const buttonId = `${baseId}-button-${i}`;
        return (
          <div key={item.q} style={{ borderBottom: `1px solid ${color.line}` }}>
            <h3 style={{ margin: 0 }}>
              <button
                id={buttonId}
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => setOpen(isOpen ? null : i)}
                style={{
                  width: "100%",
                  textAlign: "left",
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  padding: "22px 0",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 16,
                  fontSize: 19,
                  fontWeight: 600,
                  color: color.ink,
                  fontFamily: "inherit",
                }}
              >
                {item.q}
                <span
                  aria-hidden
                  style={{
                    flex: "none",
                    width: 20,
                    height: 20,
                    position: "relative",
                    transition: "transform 0.2s ease",
                    transform: isOpen ? "rotate(45deg)" : "rotate(0deg)",
                  }}
                >
                  <span
                    style={{
                      position: "absolute",
                      top: "50%",
                      left: 0,
                      width: "100%",
                      height: 2,
                      background: color.ink,
                      transform: "translateY(-1px)",
                    }}
                  />
                  <span
                    style={{
                      position: "absolute",
                      left: "50%",
                      top: 0,
                      height: "100%",
                      width: 2,
                      background: color.ink,
                      transform: "translateX(-1px)",
                    }}
                  />
                </span>
              </button>
            </h3>
            <div
              id={panelId}
              role="region"
              aria-labelledby={buttonId}
              style={{
                display: "grid",
                gridTemplateRows: isOpen ? "1fr" : "0fr",
                transition: "grid-template-rows 0.2s ease",
              }}
            >
              <div style={{ overflow: "hidden" }}>
                <p
                  style={{
                    color: color.soft,
                    fontSize: 17,
                    lineHeight: 1.6,
                    maxWidth: "62ch",
                    margin: "0 0 22px",
                  }}
                >
                  {item.a}
                </p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
