import type { ObjectDefinition } from '../core/types.ts'
import { holographicEarthGlobeDefinition } from './holographic-earth-globe.ts'
import { isobarContourSphereDefinition } from './isobar-contour-sphere.ts'
import { holographicEarthGlobeFrostedDefinition } from './holographic-earth-globe-frosted.ts'
import { aiComputeCubeDefinition } from './ai-compute-cube.ts'
import { companionBotDefinition } from './companion-bot.ts'
import { droneFlightPathDefinition } from './drone-flight-path.ts'
import { droneOrbitRthDefinition } from './drone-orbit-rth.ts'
import { droneGcsDefinition } from './drone-gcs.ts'
import { fpvDroneCustomDefinition } from './fpv-drone-custom.ts'
import { platformMissionDeckDefinition } from './platform-mission-deck.ts'
import { platformMissionDeckClassicDefinition } from './platform-mission-deck-classic.ts'
import { gimbalCameraCompactDefinition } from './gimbal-camera-compact.ts'
import { gimbalCameraDefinition } from './gimbal-camera.ts'
import { inspectionClipboardDefinition } from './inspection-clipboard.ts'
import { ironChairDefinition } from './iron-chair.ts'
import { mod01InterfaceChassisDefinition } from './mod-01-interface-chassis.ts'
import { quadrupedMechV2Definition } from './quadruped-mech-v2.ts'
import { quadrupedWalkerDefinition } from './quadruped-walker.ts'
import { sharpFolderDefinition } from './sharp-folder.ts'
import { silverLaptopDefinition } from './silver-laptop.ts'
import { retroCrtComputerDefinition } from './retro-crt-computer.ts'
import { skytrackRetroLogoDefinition } from './skytrack-retro-logo.ts'
import { skytrackPipelineDioramaDefinition } from './skytrack-pipeline-diorama.ts'
import { skytrackPipelineFrostedRefDefinition } from './skytrack-pipeline-frosted-ref.ts'
import { skytrackPipelineMatteVioletDefinition } from './skytrack-pipeline-matte-violet.ts'
import { skytrackPipelineProDefinition } from './skytrack-pipeline-pro.ts'
import {
  skytrackPipelineCeramicDefinition,
  skytrackPipelineGunmetalDefinition,
  skytrackPipelineObsidianDefinition,
} from './skytrack-pipeline-themes.ts'
import { skytrackPipelineZigzagDefinition } from './skytrack-pipeline-zigzag.ts'
import { topoDioramaDefinition } from './topo-diorama.ts'

export const OBJECT_REGISTRY: ObjectDefinition[] = [
  holographicEarthGlobeFrostedDefinition,
  holographicEarthGlobeDefinition,
  isobarContourSphereDefinition,
  platformMissionDeckDefinition,
  platformMissionDeckClassicDefinition,
  skytrackPipelineFrostedRefDefinition,
  skytrackPipelineObsidianDefinition,
  skytrackPipelineCeramicDefinition,
  skytrackPipelineGunmetalDefinition,
  skytrackPipelineProDefinition,
  skytrackPipelineMatteVioletDefinition,
  skytrackPipelineZigzagDefinition,
  skytrackPipelineDioramaDefinition,
  gimbalCameraCompactDefinition,
  gimbalCameraDefinition,
  quadrupedMechV2Definition,
  quadrupedWalkerDefinition,
  droneFlightPathDefinition,
  droneOrbitRthDefinition,
  topoDioramaDefinition,
  aiComputeCubeDefinition,
  companionBotDefinition,
  droneGcsDefinition,
  silverLaptopDefinition,
  retroCrtComputerDefinition,
  skytrackRetroLogoDefinition,
  ironChairDefinition,
  inspectionClipboardDefinition,
  mod01InterfaceChassisDefinition,
  sharpFolderDefinition,
  fpvDroneCustomDefinition,
]

export function getObjectDefinition(id: string): ObjectDefinition | undefined {
  return OBJECT_REGISTRY.find(def => def.id === id)
}
