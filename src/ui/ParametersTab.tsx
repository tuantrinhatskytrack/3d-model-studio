import { Card, CardContent, CardHeader, CardHeading, CardTitle } from 'skytrack-ui/card'
import { FieldLabel, FieldRoot } from 'skytrack-ui/field'
import { Switch, SwitchThumb } from 'skytrack-ui/switch'
import type { ObjectDefinition, ObjectParamSpec } from '../core/types.ts'
import { LabeledSlider, SimpleSelect } from './controls.tsx'

interface ParametersTabProps {
  definition: ObjectDefinition
  paramValues: Record<string, number | boolean | string>
  onParamChange: (paramId: string, value: number | boolean | string) => void
}

function ParamControl({
  param,
  value,
  onChange,
}: {
  param: ObjectParamSpec
  value: number | boolean | string
  onChange: (value: number | boolean | string) => void
}) {
  if (param.type === 'slider') {
    return (
      <LabeledSlider
        label={param.label}
        value={Number(value)}
        min={param.min}
        max={param.max}
        step={param.step}
        onChange={(next) => onChange(next)}
        formatValue={(next) => `${next}${param.unit ? ` ${param.unit}` : ''}`}
        ariaLabel={param.label}
      />
    )
  }

  if (param.type === 'toggle') {
    return (
      <FieldRoot orientation="horizontal" className="flex-row items-center justify-between gap-3 flex flex-row">
        <FieldLabel className="text-xs font-medium text-foreground min-w-0 w-full">{param.label}</FieldLabel>
        <Switch checked={Boolean(value)} onCheckedChange={(checked) => onChange(checked)}>
          <SwitchThumb />
        </Switch>
      </FieldRoot>
    )
  }

  return (
    <FieldRoot className="gap-1.5">
      <FieldLabel className="text-sm font-medium text-foreground">{param.label}</FieldLabel>
      <SimpleSelect
        ariaLabel={param.label}
        value={String(value)}
        options={param.options}
        onChange={(next) => onChange(next)}
      />
    </FieldRoot>
  )
}

/** Object geometry parameters and the nominal envelope. */
export function ParametersTab({ definition, paramValues, onParamChange }: ParametersTabProps) {
  const [width, height, depth] = definition.defaultDimensionsMm
  const params = definition.params ?? []

  return (
    <div className="flex flex-col gap-2 p-3">
      <Card size="sm">
        <CardHeader>
            <div className="text-sm font-semibold text-foreground">
              Nominal Envelope
            </div>
        </CardHeader>
        <CardContent>
          <dl className="m-0 grid grid-cols-3 gap-3">
            {[
              ['Width', width],
              ['Height', height],
              ['Depth', depth],
            ].map(([label, value]) => (
              <div key={label} className="flex flex-col gap-0.5">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="m-0 h6 tabular-nums text-foreground">{value} mm</dd>
              </div>
            ))}
          </dl>
          <p className="m-0 mt-2 text-xs text-muted-foreground">Exported at 1.0 = 1 m glTF scale.</p>
        </CardContent>
      </Card>

      {params.map((param) => (
        <Card key={param.id} size="sm">
          <CardContent>
            <ParamControl
              param={param}
              value={paramValues[param.id] ?? param.defaultValue}
              onChange={(value) => onParamChange(param.id, value)}
            />
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
