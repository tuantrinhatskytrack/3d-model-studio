import { CopyIcon } from '@phosphor-icons/react'
import { Button } from 'skytrack-ui/button'
import {
  Card,
  CardContent,
  CardHeader,
  CardHeading,
  CardTitle
} from 'skytrack-ui/card'
import {
  ColorPicker,
  ColorPickerPopup,
  ColorPickerTrigger
} from 'skytrack-ui/color-picker'
import { FieldLabel, FieldRoot } from 'skytrack-ui/field'
import { resolveEffectiveSlot } from '../core/materials.ts'
import type {
  MaterialPresetId,
  MaterialSlotOverride,
  ObjectDefinition
} from '../core/types.ts'
import { LabeledSlider, SimpleSelect, type SelectOption } from './controls.tsx'

const PRESET_OPTIONS: Array<SelectOption<MaterialPresetId>> = [
  { value: 'brushed-silver', label: 'Brushed Silver (Anisotropic)' },
  { value: 'anodized-aluminum', label: 'Anodized Aluminum' },
  { value: 'chrome', label: 'Polished Chrome' },
  { value: 'brass', label: 'Machined Brass' },
  { value: 'cast-iron', label: 'Cast / Forged Iron' },
  { value: 'raw-steel', label: 'Raw Mill Steel' },
  { value: 'carbon-fiber', label: '2x2 Twill Carbon Fiber' },
  { value: 'matte-polymer', label: 'Matte Polymer (ABS)' },
  { value: 'gloss-polymer', label: 'Gloss Polymer' },
  { value: 'tpu-rubber', label: 'Vulcanized TPU / Rubber' },
  { value: 'coated-glass', label: 'Coated Optical Glass' },
  { value: 'clear-glass', label: 'Clear Transmissive Glass' },
  { value: 'ceramic', label: 'Glazed Ceramic' },
  { value: 'natural-wood', label: 'Natural Timber Grain' },
  { value: 'woven-fabric', label: 'Woven Upholstery Fabric' },
  { value: 'leather', label: 'Pebbled Leather' },
  { value: 'emissive-display', label: 'Backlit Display Surface' },
  { value: 'emissive-led', label: 'Emissive Status LED' }
]

function renderPresetPreview (preset: MaterialPresetId) {
  return (
    <img
      src={`./material-previews/${preset}.png`}
      alt=''
      width={24}
      height={24}
      className='size-6 shrink-0'
      draggable={false}
    />
  )
}

interface FinishesTabProps {
  definition: ObjectDefinition
  slotOverrides: Record<string, MaterialSlotOverride>
  onSlotOverride: (slotId: string, patch: MaterialSlotOverride) => void
  onCopyOverridesJson: () => void
}

/** PBR material slots: color, preset, and the main PBR channels. */
export function FinishesTab ({
  definition,
  slotOverrides,
  onSlotOverride,
  onCopyOverridesJson
}: FinishesTabProps) {
  return (
    <div className='flex flex-col gap-2 p-3'>
      <Button
        variant='outline'
        size='sm'
        className='w-full'
        onClick={onCopyOverridesJson}
      >
        <CopyIcon aria-hidden='true' />
        Copy Overrides JSON
      </Button>

      {definition.materialSlots.length === 0 ? (
        <Card size='sm'>
          <CardContent className='text-xs text-muted-foreground'>
            Materials are preserved directly from the imported GLB asset.
          </CardContent>
        </Card>
      ) : null}

      {definition.materialSlots.map(slot => {
        const effective = resolveEffectiveSlot(slot, slotOverrides[slot.id])
        return (
          <Card key={slot.id} size='sm' className='gap-3'>
            <CardHeader>
              <div className='text-sm font-semibold text-foreground'>
                {slot.label}
              </div>
            </CardHeader>

            <CardContent className='flex flex-col gap-2'>
              <div className='grid min-w-0 grid-cols-[minmax(0,0.70fr)_minmax(0,1fr)] gap-3'>
                <FieldRoot className='min-w-0'>
                  <div className='text-xs font-medium text-foreground'>
                    Color
                  </div>
                  <ColorPicker
                    value={effective.color}
                    onValueChange={color => onSlotOverride(slot.id, { color })}
                    size='sm'
                    className='w-full'
                  >
                    <ColorPickerTrigger
                      aria-label={`${slot.label} color`}
                      className='w-full'
                    />
                    <ColorPickerPopup />
                  </ColorPicker>
                </FieldRoot>

                <FieldRoot className='min-w-0'>
                  <div className='text-xs font-medium text-foreground'>
                    Preset
                  </div>
                  <SimpleSelect
                    ariaLabel={`${slot.label} material preset`}
                    value={effective.preset}
                    options={PRESET_OPTIONS}
                    renderPreview={renderPresetPreview}
                    onChange={preset => onSlotOverride(slot.id, { preset })}
                  />
                </FieldRoot>
              </div>

              <LabeledSlider
                label='Metalness'
                className='gap-3'
                labelClassName='w-34'
                value={effective.metalness}
                min={0}
                max={1}
                step={0.02}
                onChange={metalness => onSlotOverride(slot.id, { metalness })}
                formatValue={next => next.toFixed(2)}
                ariaLabel={`${slot.label} metalness`}
              />
              <LabeledSlider
                label='Roughness'
                className='gap-3'
                labelClassName='w-34'
                value={effective.roughness}
                min={0.02}
                max={1}
                step={0.02}
                onChange={roughness => onSlotOverride(slot.id, { roughness })}
                formatValue={next => next.toFixed(2)}
                ariaLabel={`${slot.label} roughness`}
              />

              <LabeledSlider
                label='Texture Grain Repeat'
                className='gap-3'
                labelClassName='w-34'
                value={effective.grainScale}
                min={1}
                max={16}
                step={1}
                onChange={grainScale => onSlotOverride(slot.id, { grainScale })}
                formatValue={next => `${next}x`}
                ariaLabel={`${slot.label} texture grain repeat`}
              />
            </CardContent>
          </Card>
        )
      })}
    </div>
  )
}
