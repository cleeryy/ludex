import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import {
  SEARCH_KEY_ROWS,
  moveSearchTarget,
  searchKeyLabel,
  type SearchCell,
} from "@/components/big-picture/search";

/**
 * The gate's on-screen keyboard (M6-A.1). It reuses the search overlay's key
 * rows and pad geometry — there is one OSK in the console — but renders only
 * the grid: the gate's fields are the output, not a result list.
 */

export type GateKeyCell = Extract<SearchCell, { kind: "key" }>;

export const GATE_KEY_ROWS: readonly (readonly GateKeyCell[])[] = SEARCH_KEY_ROWS.map((row) =>
  row.map((key) => ({ kind: "key" as const, key, label: key })),
);

export const GATE_KEYS_FLAT: readonly string[] = GATE_KEY_ROWS.flat().map((cell) => cell.key);

export function moveGateKey(index: number, direction: "left" | "right" | "up" | "down"): number {
  return moveSearchTarget(
    GATE_KEY_ROWS.map((row) => [...row]),
    index,
    direction,
  );
}

export function gateKeyRowOf(index: number): number {
  let remaining = index;
  for (let row = 0; row < GATE_KEY_ROWS.length; row += 1) {
    const length = GATE_KEY_ROWS[row]?.length ?? 0;
    if (remaining < length) return row;
    remaining -= length;
  }
  return GATE_KEY_ROWS.length - 1;
}

export function GateKeyGrid({
  active,
  visible,
  onHighlight,
  onPress,
}: {
  active: number;
  /** The grid's ring is only drawn while the keyboard zone owns the pad. */
  visible: boolean;
  onHighlight: (index: number) => void;
  onPress: (key: string) => void;
}) {
  let flat = -1;
  return (
    <div role="group" aria-label={t("On-screen keyboard")} data-bp-gate-keys="true">
      {GATE_KEY_ROWS.map((row, rowIndex) => (
        <div key={rowIndex} className="mt-1.5 flex justify-center gap-1.5 first:mt-0">
          {row.map((cell) => {
            flat += 1;
            const index = flat;
            const selected = visible && index === active;
            const wide = cell.key.length > 1;
            return (
              <button
                key={cell.key}
                type="button"
                tabIndex={-1}
                data-focused={selected ? "true" : undefined}
                data-overlay-active={selected ? "true" : undefined}
                aria-label={searchKeyLabel(cell.key, (what) => t(what))}
                onPointerEnter={() => onHighlight(index)}
                onClick={() => onPress(cell.key)}
                className={cn(
                  "bp-gate-key grid h-[calc(var(--bp-u)*44)] min-w-[calc(var(--bp-u)*44)] place-items-center rounded-[var(--bp-radius-cover)] border font-mono text-bp-body transition-colors",
                  wide && "flex-1",
                  selected
                    ? "border-signal bg-signal/20 text-ink"
                    : "border-line bg-surface-2/60 text-ink-2",
                )}
              >
                {searchKeyLabel(cell.key, (what) => t(what))}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
