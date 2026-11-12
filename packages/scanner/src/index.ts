export {
  analyzeAudioFileInWorkerProcess,
  BackgroundAnalysisManager,
  type BackgroundAnalysisManagerOptions,
  decodeAndExtractAudioFeatures,
  extractAudioFeaturesFromPcm,
  type ExtractedAudioFeatures,
} from './analyzer.js';
export { extractAndCacheCoverArt } from './cover.js';
export {
  createSyntheticPngBuffer,
  createSyntheticWavBuffer,
  type SyntheticAudioFixtureOptions,
  writeSyntheticAudioFile,
} from './fixtures.js';
export {
  BackgroundScanManager,
  type DiscoveredAudioFile,
  resolveRealMediaPath,
  resolveSafeMediaPath,
  scanLibrary,
  type ScanLibraryOptions,
  type ScanProgressSnapshot,
  SUPPORTED_AUDIO_EXTENSIONS,
  walkLibraryAudioFiles,
} from './scanner.js';
