import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";

export interface ModernSelectOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  hint?: string;
}

interface ModernSelectProps<T extends string = string> {
  id?: string;
  ariaLabel?: string;
  value: T;
  options: Array<ModernSelectOption<T>>;
  onChange: (value: T) => void;
  placeholder?: string;
  disabled?: boolean;
  mono?: boolean;
  size?: "sm" | "md";
  align?: "left" | "right";
  icon?: React.ReactNode;
  className?: string;
  triggerClassName?: string;
}

interface FloatingPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

export function ModernSelect<T extends string = string>({
  id,
  ariaLabel,
  value,
  options,
  onChange,
  placeholder = "Pilih opsi...",
  disabled = false,
  mono = false,
  size = "md",
  align = "left",
  icon,
  className = "",
  triggerClassName = "",
}: ModernSelectProps<T>) {
  const generatedId = useId();
  const controlId = id || generatedId;
  const listboxId = `${controlId}-listbox`;

  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [floatingPos, setFloatingPos] = useState<FloatingPosition | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listboxRef = useRef<HTMLDivElement | null>(null);

  const selectedOption = options.find((opt) => opt.value === value) || null;

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const margin = 12;
    const maxViewportW = Math.max(200, window.innerWidth - margin * 2);
    const desiredWidth = Math.min(Math.max(rect.width, 220), maxViewportW);

    let left = align === "right" ? rect.right - desiredWidth : rect.left;
    if (left + desiredWidth > window.innerWidth - margin) {
      left = window.innerWidth - margin - desiredWidth;
    }
    if (left < margin) {
      left = margin;
    }

    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const preferredMenuMax = 264;
    const openUpward = spaceBelow < 180 && spaceAbove > spaceBelow;
    const availableHeight = Math.max(
      140,
      Math.min(preferredMenuMax, openUpward ? spaceAbove - 6 : spaceBelow - 6)
    );

    const actualMenuHeight = listboxRef.current
      ? Math.min(listboxRef.current.scrollHeight, availableHeight)
      : Math.min(options.length * 52 + 16, availableHeight);

    const top = openUpward
      ? Math.max(12, rect.top - actualMenuHeight - 6)
      : Math.min(window.innerHeight - 12 - Math.min(actualMenuHeight, availableHeight), rect.bottom + 6);

    setFloatingPos({
      top,
      left,
      width: desiredWidth,
      maxHeight: availableHeight,
    });
  }, [align, options.length]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition, options.length]);

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!listboxRef.current || !listboxRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    const handleReposition = () => {
      updatePosition();
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    window.addEventListener("scroll", handleReposition, true);
    window.addEventListener("resize", handleReposition);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
      window.removeEventListener("scroll", handleReposition, true);
      window.removeEventListener("resize", handleReposition);
    };
  }, [open, updatePosition]);

  const handleToggle = () => {
    if (disabled) return;
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        const idx = options.findIndex((o) => o.value === value);
        setHighlightedIndex(idx >= 0 ? idx : 0);
      }
      return next;
    });
  };

  const handleSelect = (nextValue: T) => {
    onChange(nextValue);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        const idx = options.findIndex((o) => o.value === value);
        setHighlightedIndex(idx >= 0 ? idx : 0);
      } else {
        setHighlightedIndex((prev) => (prev + 1) % Math.max(options.length, 1));
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        const idx = options.findIndex((o) => o.value === value);
        setHighlightedIndex(idx >= 0 ? idx : Math.max(options.length - 1, 0));
      } else {
        setHighlightedIndex((prev) =>
          prev <= 0 ? Math.max(options.length - 1, 0) : prev - 1
        );
      }
    } else if (e.key === "Enter" || e.key === " ") {
      if (open && highlightedIndex >= 0 && options[highlightedIndex]) {
        e.preventDefault();
        handleSelect(options[highlightedIndex].value);
      }
    }
  };

  const padClass = size === "sm" ? "px-2.5 py-1.5 text-xs" : "px-3 py-2 text-xs";

  const dropdownMenu =
    open && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={listboxRef}
            id={listboxId}
            role="listbox"
            aria-labelledby={controlId}
            style={{
              position: "fixed",
              top: floatingPos ? `${floatingPos.top}px` : "-9999px",
              left: floatingPos ? `${floatingPos.left}px` : "-9999px",
              width: floatingPos ? `${floatingPos.width}px` : undefined,
              maxHeight: floatingPos ? `${floatingPos.maxHeight}px` : "260px",
              zIndex: 9999,
            }}
            className="overflow-y-auto rounded-2xl border border-[#e2e4ea] bg-white p-1.5 shadow-[0_16px_40px_rgba(17,18,22,0.14)]"
          >
            {options.length === 0 ? (
              <div className="px-3 py-2.5 text-xs text-[#5a606e]">Tidak ada pilihan</div>
            ) : (
              options.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isHighlighted = idx === highlightedIndex;
                return (
                  <button
                    key={opt.value || `__empty_${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => handleSelect(opt.value)}
                    className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-left text-xs transition-colors ${
                      isSelected
                        ? "bg-red-50/80 font-semibold text-[#b91c1c]"
                        : isHighlighted
                        ? "bg-[#f4f5f7] text-[#111216]"
                        : "text-[#111216] hover:bg-[#f4f5f7]"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className={`truncate ${mono ? "font-mono-tabular" : ""}`}>
                        {opt.label}
                      </div>
                      {opt.description && (
                        <div className="mt-0.5 truncate text-[11px] font-normal text-[#5a606e]">
                          {opt.description}
                        </div>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {opt.hint && (
                        <span className="font-mono-tabular text-[10px] font-medium text-[#5a606e]">
                          {opt.hint}
                        </span>
                      )}
                      {isSelected && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-[#b91c1c]" aria-hidden="true" />
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>,
          document.body
        )
      : null;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        ref={triggerRef}
        id={controlId}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        onClick={handleToggle}
        onKeyDown={handleKeyDown}
        className={`group flex w-full items-center justify-between gap-2 rounded-xl border bg-[#f8f9fb] text-left font-medium text-[#111216] transition-all focus-visible:outline-2 focus-visible:outline-[#b91c1c] disabled:cursor-not-allowed disabled:opacity-60 ${padClass} ${
          open
            ? "border-[#b91c1c] bg-white shadow-xs"
            : "border-[#e2e4ea] hover:border-[#cfd4de] hover:bg-white"
        } ${mono ? "font-mono-tabular" : ""} ${triggerClassName}`}
      >
        <span className="flex min-w-0 items-center gap-2">
          {icon && <span className="shrink-0 text-[#5a606e]">{icon}</span>}
          <span className="truncate">
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#5a606e] transition-transform duration-150 ${
            open ? "rotate-180 text-[#b91c1c]" : "group-hover:text-[#111216]"
          }`}
          aria-hidden="true"
        />
      </button>

      {dropdownMenu}
    </div>
  );
}
