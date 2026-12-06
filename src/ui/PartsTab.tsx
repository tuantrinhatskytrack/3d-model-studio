import { EyeIcon, EyeSlashIcon } from '@phosphor-icons/react'
import { Button } from 'skytrack-ui/button'
import { CheckboxRoot } from 'skytrack-ui/checkbox'
import { CheckboxGroup } from 'skytrack-ui/checkbox-group'
import { FieldItem, FieldLabel, FieldRoot } from 'skytrack-ui/field'

interface PartsTabProps {
  parts: Array<{ id: string; label: string }>
  visibleParts: Record<string, boolean>
  onVisiblePartsChange: (next: Record<string, boolean>) => void
}

/** Per-part visibility with select-all and clear-all shortcuts. */
export function PartsTab({ parts, visibleParts, onVisiblePartsChange }: PartsTabProps) {
  const visibleIds = parts.filter((part) => visibleParts[part.id] !== false).map((part) => part.id)

  const setAll = (visible: boolean) => {
    const next: Record<string, boolean> = {}
    for (const part of parts) next[part.id] = visible
    onVisiblePartsChange(next)
  }

  return (
    <FieldRoot className="flex flex-col gap-2 p-3">
      <div className="flex gap-2">
        <Button variant="outline" size="sm" className="flex-1" onClick={() => setAll(true)}>
          <EyeIcon aria-hidden="true" />
          Show All
        </Button>
        <Button variant="outline" size="sm" className="flex-1" onClick={() => setAll(false)}>
          <EyeSlashIcon aria-hidden="true" />
          Hide All
        </Button>
      </div>

      <CheckboxGroup
        aria-label="Part visibility"
        value={visibleIds}
        onValueChange={(next) => {
          const visible = new Set(next)
          const result: Record<string, boolean> = {}
          for (const part of parts) result[part.id] = visible.has(part.id)
          onVisiblePartsChange(result)
        }}
        className="flex flex-col gap-0 w-full"
      >
        {parts.map((part) => (
          <FieldItem key={part.id} className="group min-w-0 w-full not-first:border-t border-border/60">
            <FieldLabel className="w-full flex cursor-pointer group-hover:bg-accent items-center gap-2 px-2.5 py-1.5 text-sm font-normal text-foreground">
              <CheckboxRoot value={part.id} aria-label={part.label} />
              <span className="min-w-0 truncate">{part.label}</span>
            </FieldLabel>
          </FieldItem>
        ))}
      </CheckboxGroup>
    </FieldRoot>
  )
}
