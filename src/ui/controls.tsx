import type { ReactNode } from 'react'
import { FieldLabel, FieldRoot } from 'skytrack-ui/field'
import {
  NumberField,
  NumberFieldDecrement,
  NumberFieldGroup,
  NumberFieldIncrement,
  NumberFieldInput
} from 'skytrack-ui/number-field'
import {
  Select,
  SelectIcon,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectList,
  SelectPopup,
  SelectPortal,
  SelectPositioner,
  SelectTrigger,
  SelectValue
} from 'skytrack-ui/select'
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack
} from 'skytrack-ui/slider'

export function cx (...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ')
}

export interface SelectOption<T extends string> {
  value: T
  label: string
}

interface SimpleSelectProps<T extends string> {
  value: T
  options: Array<SelectOption<T>>
  renderPreview?: (value: T) => ReactNode
  onChange: (value: T) => void
  ariaLabel: string
  className?: string
  size?: 'xs' | 'sm' | 'default' | 'lg'
}

/** A controlled Select with the trigger and popup wired for a flat option list. */
export function SimpleSelect<T extends string> ({
  value,
  options,
  renderPreview,
  onChange,
  ariaLabel,
  className,
  size = 'sm'
}: SimpleSelectProps<T>) {
  return (
    <Select<string>
      items={options}
      value={value}
      onValueChange={next => {
        if (typeof next === 'string') onChange(next as T)
      }}
    >
      <SelectTrigger
        aria-label={ariaLabel}
        size={size}
        className={cx('w-full', className)}
      >
        {renderPreview?.(value)}
        <SelectValue className={renderPreview && 'min-w-0 flex-1'} />
        <SelectIcon />
      </SelectTrigger>
      <SelectPortal>
        <SelectPositioner
          side='bottom'
          align='start'
          sideOffset={4}
          alignItemWithTrigger={false}
        >
          <SelectPopup>
            <SelectList>
              {options.map(option => (
                <SelectItem key={option.value} value={option.value}>
                  <SelectItemIndicator />
                  <SelectItemText className={renderPreview && 'flex min-w-0 items-center gap-2'}>
                    {renderPreview?.(option.value)}
                    {renderPreview ? <span className='truncate'>{option.label}</span> : option.label}
                  </SelectItemText>
                </SelectItem>
              ))}
            </SelectList>
          </SelectPopup>
        </SelectPositioner>
      </SelectPortal>
    </Select>
  )
}

interface LabeledSliderProps {
  label: string
  value: number
  min: number
  max: number
  step: number
  onChange: (value: number) => void
  formatValue?: (value: number) => ReactNode
  ariaLabel?: string
  className?: string
  labelClassName?: string
}

/** Slider with a visible label and a mono readout. */
export function LabeledSlider ({
  label,
  value,
  min,
  max,
  step,
  onChange,
  formatValue,
  ariaLabel,
  className,
  labelClassName
}: LabeledSliderProps) {
  return (
    <FieldRoot orientation='horizontal' className={className ?? 'gap-6'}>
      <span className={cx('text-sm font-medium text-foreground', labelClassName ?? 'w-40')}>{label}</span>
      <div className='min-w-0 w-full data-disabled:opacity-50 flex flex-row items-center gap-3'>
        <Slider
          value={value}
          min={min}
          max={max}
          step={step}
          onValueChange={next => onChange(Array.isArray(next) ? next[0] : next)}
        >
          <SliderControl>
            <SliderTrack>
              <SliderIndicator />
              <SliderThumb aria-label={ariaLabel ?? label} />
            </SliderTrack>
          </SliderControl>
        </Slider>
        <span className='text-xs font-semibold tabular-nums min-w-16 shrink-0 whitespace-nowrap text-left'>
          {formatValue ? formatValue(value) : value}
        </span>
      </div>
    </FieldRoot>
  )
}

interface AngleSliderProps {
  label: string
  value: number
  min: number
  max: number
  step: number
  onChange: (value: number) => void
  ariaLabel: string
}

/** Camera angle: compact number field plus slider, both driving the same value. */
export function AngleSlider ({
  label,
  value,
  min,
  max,
  step,
  onChange,
  ariaLabel
}: AngleSliderProps) {
  return (
    <FieldRoot orientation='horizontal' className='gap-6'>
      <div className='text-sm font-medium text-foreground w-40'>{label}</div>
      <div className='min-w-0 w-full data-disabled:opacity-50 flex flex-row items-center gap-3'>
        <Slider
          value={value}
          min={min}
          max={max}
          step={step}
          onValueChange={next => onChange(Array.isArray(next) ? next[0] : next)}
        >
          <SliderControl>
            <SliderTrack>
              <SliderIndicator />
              <SliderThumb aria-label={`${ariaLabel} slider`} />
            </SliderTrack>
          </SliderControl>
        </Slider>
        <NumberField
          size='sm'
          value={value}
          min={min}
          max={max}
          step={step}
          onValueChange={next => {
            if (next !== null) onChange(next)
          }}
        >
          <NumberFieldGroup className='w-12'>
            {/* <NumberFieldDecrement aria-label={`Decrease ${label}`} /> */}
            <NumberFieldInput
              aria-label={ariaLabel}
              className='w-12 text-right font-mono text-xs'
            />
            {/* <NumberFieldIncrement aria-label={`Increase ${label}`} /> */}
          </NumberFieldGroup>
        </NumberField>
      </div>
    </FieldRoot>
  )
}
