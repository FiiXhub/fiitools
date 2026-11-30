import React, { useEffect, useId, useRef, useState } from "react";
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
  const containerRef = useRef<HTMLDivElement | null>(null);

  const selectedOption = options.find((opt) => opt.value === value) || null;

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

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

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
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

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-labelledby={controlId}
          className={`absolute top-full z-50 mt-1.5 max-h-64 min-w-[200px] w-full overflow-auto rounded-2xl border border-[#e2e4ea] bg-white p-1.5 shadow-lg ${
            align === "right" ? "right-0" : "left-0"
          }`}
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
        </div>
      )}
    </div>
  );
}
