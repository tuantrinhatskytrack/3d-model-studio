import { CaretDownIcon } from '@phosphor-icons/react'
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuPortal,
  MenuPositioner,
  MenuSeparator,
  MenuShortcut,
  MenuTrigger
} from 'skytrack-ui/menu'
import {
  SplitButton,
  SplitButtonAction,
  SplitButtonTrigger
} from 'skytrack-ui/split-button'
import { Button } from 'skytrack-ui/button'
import type { CameraPreset } from '../core/types.ts'

export interface CameraAnglePreset {
  id: string
  label: string
  horizontalDeg: number
  verticalDeg: number
  isDefault?: boolean
  section: 'isometric' | 'other'
}

const ORTHO_PRESETS: Array<{
  value: Extract<CameraPreset, 'front' | 'side' | 'top'>
  label: string
}> = [
  { value: 'front', label: 'Front' },
  { value: 'side', label: 'Side' },
  { value: 'top', label: 'Top' }
]

interface CameraPresetControlProps {
  isoPresets: CameraAnglePreset[]
  onPreset: (preset: CameraPreset) => void
  onIsoAngle: (preset: CameraAnglePreset) => void
}

/** Camera view button group; Iso keeps its split menu of camera presets. */
export function CameraPresetControl ({
  isoPresets,
  onPreset,
  onIsoAngle
}: CameraPresetControlProps) {
  const isometric = isoPresets.filter(item => item.section === 'isometric')
  const other = isoPresets.filter(item => item.section === 'other')
  return (
    <div role='group' aria-label='Camera view actions' className='flex shrink-0 flex-nowrap items-center'>
      <SplitButton variant='outline' size='sm' className='shrink-0' aria-label='Isometric camera view'>
        <SplitButtonAction
          className='border-r-0 rounded-r-none'
          onClick={() => onPreset('iso')}
        >Iso</SplitButtonAction>
        <Menu>
          <MenuTrigger
            render={
              <SplitButtonTrigger
                aria-label='Camera angle presets'
                className='border-l-0'
              >
                <span
                  aria-hidden='true'
                  className='pointer-events-none absolute inset-0 flex items-center justify-center'
                >
                  <span
                    className='absolute left-0 w-px bg-border'
                    style={{ height: 16 }}
                  />
                  <CaretDownIcon />
                </span>
              </SplitButtonTrigger>
            }
          />
          <MenuPortal>
            <MenuPositioner side='bottom' align='start' sideOffset={4}>
              <MenuPopup className='min-w-64'>
                <MenuGroup>
                  <MenuGroupLabel>Isometric presets</MenuGroupLabel>
                  {isometric.map(item => (
                    <MenuItem key={item.id} onClick={() => onIsoAngle(item)}>
                      {item.label}
                      <MenuShortcut className='font-mono text-[11px]'>
                        H:{item.horizontalDeg}° V:{item.verticalDeg}°
                      </MenuShortcut>
                    </MenuItem>
                  ))}
                </MenuGroup>
                <MenuSeparator />
                <MenuGroup>
                  <MenuGroupLabel>More camera angles</MenuGroupLabel>
                  {other.map(item => (
                    <MenuItem key={item.id} onClick={() => onIsoAngle(item)}>
                      {item.label}
                      <MenuShortcut className='font-mono text-[11px]'>
                        H:{item.horizontalDeg}° V:{item.verticalDeg}°
                      </MenuShortcut>
                    </MenuItem>
                  ))}
                </MenuGroup>
              </MenuPopup>
            </MenuPositioner>
          </MenuPortal>
        </Menu>
      </SplitButton>
      {ORTHO_PRESETS.map(item => (
        <Button
          key={item.value}
          aria-label={`${item.label} view`}
          variant='outline'
          size='sm'
          className={`-ml-px ${item.value === 'front' || item.value === 'side' ? 'rounded-none' : 'rounded-l-none'}`}
          onClick={() => onPreset(item.value)}
        >
          {item.label}
        </Button>
      ))}
    </div>
  )
}
