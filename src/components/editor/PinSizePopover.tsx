"use client";

import { Maximize2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export interface PinSizeValues {
  pinSize: number;
  pinMaxSize: number;
}

interface PinSizePopoverProps extends PinSizeValues {
  /** Live updates while dragging */
  onChange: (patch: Partial<PinSizeValues>) => void;
  /** Fired when the user lets go, to persist */
  onCommit: (patch: Partial<PinSizeValues>) => void;
}

const sliders = [
  { key: "pinSize", label: "Size", hint: "On-screen pin size at any zoom", min: 0.5 },
  { key: "pinMaxSize", label: "Max when zoomed out", hint: "Caps pins when the whole map is shown", min: 1 },
] as const;

/** Toolbar popover with the map-wide pin size sliders. */
export function PinSizePopover({ pinSize, pinMaxSize, onChange, onCommit }: PinSizePopoverProps) {
  const values = { pinSize, pinMaxSize };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm">
          <Maximize2Icon /> <span className="hidden lg:inline">Pin size</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <div className="flex flex-col gap-5">
          {sliders.map(({ key, label, hint, min }) => (
            <div key={key} className="flex flex-col gap-2.5">
              <div className="flex items-baseline justify-between">
                <Label htmlFor={`slider-${key}`}>{label}</Label>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">{values[key].toFixed(1)}×</span>
              </div>
              <Slider
                id={`slider-${key}`}
                min={min}
                max={20}
                step={0.1}
                value={[values[key]]}
                onValueChange={([v]) => onChange({ [key]: v })}
                onValueCommit={([v]) => onCommit({ [key]: v })}
              />
              <p className="text-xs text-muted-foreground">{hint}</p>
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
