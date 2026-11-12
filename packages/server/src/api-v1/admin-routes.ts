import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  CreateLibraryRequestSchema,
  ForbiddenError,
  NotFoundError,
  type Setting,
  ValidationError,
} from '@sonora/core';
import {
  type ScanProgressSnapshot,
  SUPPORTED_AUDIO_EXTENSIONS,
  writeSyntheticAudioFile,
} from '@sonora/scanner';
import type { ApiV1RouteContext } from './shared.js';

const FORBIDDEN_SYSTEM_PREFIXES = [
  '/etc',
  '/proc',
  '/sys',
  '/dev',
  '/root',
  '/bin',
  '/sbin',
  '/usr',
  '/boot',
  '/var/log',
  '/windows',
  '/system32',
];

export function countAudioFilesRecursive(
  dirPath: string,
  maxDepth = 5,
  maxCount = 10000,
): number {
  let count = 0;
  function walk(currentDir: string, depth: number): void {
    if (depth > maxDepth || count >= maxCount) {
      return;
    }
    try {
      const entries = fs.readdirSync(currentDir, { withFileTypes: true });
      for (const entry of entries) {
        if (count >= maxCount) {
          return;
        }
        if (entry.name.startsWith('.')) {
          continue;
        }
        if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          if (SUPPORTED_AUDIO_EXTENSIONS.has(ext)) {
            count += 1;
          }
        } else if (entry.isDirectory() && depth < maxDepth) {
          walk(path.join(currentDir, entry.name), depth + 1);
        }
      }
    } catch {
      // Ignore unreadable directories
    }
  }
  walk(dirPath, 0);
  return count;
}

function resolveInsideMediaRoot(
  mediaRootConfig: string,
  rawSubpath: string,
): {
  realMediaRoot: string;
  realTarget: string;
  relativePath: string;
} {
  if (rawSubpath.includes('\0')) {
    throw new ForbiddenError('Path contains forbidden null byte');
  }

  const absMediaRoot = path.resolve(mediaRootConfig);
  if (!fs.existsSync(absMediaRoot)) {
    try {
      fs.mkdirSync(absMediaRoot, { recursive: true });
    } catch {
      throw new NotFoundError('Configured MEDIA_ROOT does not exist on disk');
    }
  }
  const realMediaRoot = fs.realpathSync(absMediaRoot);

  const trimmed = rawSubpath.trim();
  const rawSegments = trimmed.split(/[\\/]+/);
  if (rawSegments.includes('..')) {
    throw new ForbiddenError('Path traversal outside MEDIA_ROOT is forbidden');
  }

  const candidate =
    trimmed === '' || trimmed === '.' || trimmed === '/'
      ? realMediaRoot
      : path.isAbsolute(trimmed)
        ? path.resolve(trimmed)
        : path.resolve(realMediaRoot, trimmed);

  const relCandidate = path.relative(realMediaRoot, candidate);
  if (
    relCandidate === '..' ||
    relCandidate.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relCandidate)
  ) {
    throw new ForbiddenError(
      'Requested directory escapes configured MEDIA_ROOT',
    );
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(candidate);
  } catch {
    throw new NotFoundError('Requested directory does not exist in MEDIA_ROOT');
  }

  if (!stat.isDirectory()) {
    throw new ValidationError('Requested path is not a directory');
  }

  const realTarget = fs.realpathSync(candidate);
  const relReal = path.relative(realMediaRoot, realTarget);
  if (
    relReal === '..' ||
    relReal.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relReal)
  ) {
    throw new ForbiddenError(
      'Symbolic link target escapes configured MEDIA_ROOT',
    );
  }

  const normalizedRel = relReal === '' ? '' : relReal.split(path.sep).join('/');

  return {
    realMediaRoot,
    realTarget,
    relativePath: normalizedRel,
  };
}

export function registerAdminRoutes(ctx: ApiV1RouteContext): void {
  const {
    app,
    config,
    repos,
    authenticateRequest,
    requireAdmin,
    scanManager,
    analysisManager,
  } = ctx;

  const BrowseFsQuerySchema = z.object({
    path: z.string().optional().default(''),
  });

  app.get(
    '/api/v1/admin/fs/browse',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const parsed = BrowseFsQuerySchema.safeParse(request.query ?? {});
      if (!parsed.success) {
        throw new ValidationError('Invalid browse path query');
      }

      const { realMediaRoot, realTarget, relativePath } =
        resolveInsideMediaRoot(config.MEDIA_ROOT, parsed.data.path);

      const parentRelativePath =
        relativePath === ''
          ? null
          : path.posix.dirname(relativePath) === '.'
            ? ''
            : path.posix.dirname(relativePath);

      const entries = fs.readdirSync(realTarget, { withFileTypes: true });
      const directories: Array<{
        name: string;
        fullPath: string;
        relativePath: string;
        audioFileCount: number;
      }> = [];

      for (const entry of entries) {
        if (entry.name.startsWith('.')) {
          continue;
        }
        if (!entry.isDirectory() && !entry.isSymbolicLink()) {
          continue;
        }
        const childCandidate = path.join(realTarget, entry.name);
        try {
          const childStat = fs.statSync(childCandidate);
          if (!childStat.isDirectory()) {
            continue;
          }
          const childReal = fs.realpathSync(childCandidate);
          const childRel = path.relative(realMediaRoot, childReal);
          if (
            childRel === '..' ||
            childRel.startsWith(`..${path.sep}`) ||
            path.isAbsolute(childRel)
          ) {
            continue;
          }
          const normalizedChildRel = childRel.split(path.sep).join('/');
          directories.push({
            name: entry.name,
            fullPath: childReal,
            relativePath: normalizedChildRel,
            audioFileCount: countAudioFilesRecursive(childReal),
          });
        } catch {
          // Skip unreadable or broken symlink entries
        }
      }

      directories.sort((a, b) => a.name.localeCompare(b.name));

      return reply.status(200).send({
        mediaRoot: realMediaRoot,
        currentPath: realTarget,
        relativePath,
        parentRelativePath,
        audioFileCount: countAudioFilesRecursive(realTarget),
        directories,
      });
    },
  );

  // Admin: Library Management & Scan Control
  app.get(
    '/api/v1/admin/libraries',
    { preHandler: requireAdmin },
    async (_request, reply) => {
      const libraries = repos.libraries.listLibraries();
      return reply.status(200).send({ libraries });
    },
  );

  app.post(
    '/api/v1/admin/libraries',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = CreateLibraryRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const rawRoot = parsed.data.rootPath.trim();
      if (rawRoot.includes('\0') || rawRoot.split(/[\\/]+/).includes('..')) {
        throw new ForbiddenError(
          'Library rootPath contains forbidden traversal segments',
        );
      }

      const candidateRoot = path.isAbsolute(rawRoot)
        ? path.resolve(rawRoot)
        : path.resolve(config.MEDIA_ROOT, rawRoot);

      const canonicalizeTarget = (targetPath: string): string => {
        if (fs.existsSync(targetPath)) {
          return fs.realpathSync(targetPath);
        }
        let cursor = path.dirname(targetPath);
        const remainder: string[] = [path.basename(targetPath)];
        while (!fs.existsSync(cursor)) {
          const parent = path.dirname(cursor);
          if (parent === cursor) {
            return targetPath;
          }
          remainder.unshift(path.basename(cursor));
          cursor = parent;
        }
        return path.join(fs.realpathSync(cursor), ...remainder);
      };

      const absMediaRoot = path.resolve(config.MEDIA_ROOT);
      if (!fs.existsSync(absMediaRoot)) {
        try {
          fs.mkdirSync(absMediaRoot, { recursive: true });
        } catch {
          // Ignore mkdir failure when MEDIA_ROOT parent is read-only
        }
      }

      if (fs.existsSync(candidateRoot)) {
        const stat = fs.statSync(candidateRoot);
        if (!stat.isDirectory()) {
          throw new ValidationError('Library rootPath must be a directory');
        }
      }

      const resolvedRoot = canonicalizeTarget(candidateRoot);
      const assertAllowedPath = (targetPath: string): void => {
        const normalizedPosix = targetPath
          .replace(/\\/g, '/')
          .replace(/^[a-zA-Z]:/, '')
          .replace(/\/+$/, '')
          .toLowerCase();
        for (const prefix of FORBIDDEN_SYSTEM_PREFIXES) {
          const lowerPrefix = prefix.toLowerCase();
          if (
            normalizedPosix === lowerPrefix ||
            normalizedPosix.startsWith(`${lowerPrefix}/`)
          ) {
            throw new ForbiddenError(
              `Library rootPath '${targetPath}' is a restricted system directory`,
            );
          }
        }
      };

      assertAllowedPath(rawRoot.replace(/\/+$/, ''));
      assertAllowedPath(resolvedRoot);

      const existingLibraries = repos.libraries.listLibraries();
      const existingByPath = existingLibraries.find(
        (lib) => lib.rootPath === resolvedRoot,
      );
      if (existingByPath) {
        const library =
          parsed.data.isEnabled !== undefined &&
          existingByPath.isEnabled !== parsed.data.isEnabled
            ? repos.libraries.setEnabled(
                existingByPath.id,
                parsed.data.isEnabled,
              )
            : existingByPath;
        return reply.status(201).send({ library });
      }

      let uniqueName = parsed.data.name.trim();
      if (existingLibraries.some((lib) => lib.name === uniqueName)) {
        uniqueName = `${uniqueName} (${path.basename(resolvedRoot) || 'Root'})`;
      }

      const library = repos.libraries.createLibrary({
        name: uniqueName,
        rootPath: resolvedRoot,
        isEnabled: parsed.data.isEnabled,
      });

      repos.auditLog.append({
        actorUserId: authCtx.user.id,
        action: 'admin.library_created',
        targetType: 'library',
        targetId: library.id,
        ipAddress: request.ip,
        metadata: { name: library.name, rootPath: library.rootPath },
      });

      return reply.status(201).send({ library });
    },
  );

  const UpdateLibraryBodySchema = z.object({
    isEnabled: z.boolean(),
  });

  app.patch<{ Params: { id: string } }>(
    '/api/v1/admin/libraries/:id',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = UpdateLibraryBodySchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError('Boolean isEnabled field is required');
      }

      const updated = repos.libraries.setEnabled(
        request.params.id,
        parsed.data.isEnabled,
      );

      repos.auditLog.append({
        actorUserId: authCtx.user.id,
        action: 'admin.library_updated',
        targetType: 'library',
        targetId: updated.id,
        ipAddress: request.ip,
        metadata: { name: updated.name, isEnabled: updated.isEnabled },
      });

      return reply.status(200).send({ library: updated });
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/v1/admin/libraries/:id',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const removed = repos.libraries.deleteLibrary(request.params.id);

      repos.auditLog.append({
        actorUserId: authCtx.user.id,
        action: 'admin.library_deleted',
        targetType: 'library',
        targetId: removed.id,
        ipAddress: request.ip,
        metadata: { name: removed.name, rootPath: removed.rootPath },
      });

      return reply.status(200).send({ deleted: true, library: removed });
    },
  );

  app.post(
    '/api/v1/admin/libraries/demo',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const demoRoot = path.resolve(config.MEDIA_ROOT, 'demo-studio-library');
      fs.mkdirSync(demoRoot, { recursive: true });

      const demoFixtures = [
        {
          relPath: 'Kiasmos/Blurred Studio Sessions/01 - Looped Horizon.wav',
          title: 'Looped Horizon',
          artists: ['Kiasmos', 'Ólafur Arnalds'],
          albumArtist: 'Kiasmos',
          album: 'Blurred Studio Sessions',
          trackNumber: 1,
          discNumber: 1,
          year: 2024,
          genres: ['Electronic', 'Ambient'],
          durationMs: 4200,
          frequencyHz: 440,
          chordFrequenciesHz: [220, 261.63, 329.63], // A minor
          pulseBpm: 122,
          amplitudeScale: 0.45,
          replaygainTrackGainDb: -4.2,
          replaygainTrackPeak: 0.912,
          lyrics:
            '[ar:Kiasmos]\n[ti:Looped Horizon]\n[00:00.00]Warm analog pulse across the northern bay\n[00:01.40]Drifting sub-bass under glacial skies\n[00:02.80]Echoes folding into midnight tape',
          sidecarLrc: null,
        },
        {
          relPath: 'Kiasmos/Blurred Studio Sessions/02 - Burnt Tape Dub.wav',
          title: 'Burnt Tape Dub',
          artists: ['Kiasmos'],
          albumArtist: 'Kiasmos',
          album: 'Blurred Studio Sessions',
          trackNumber: 2,
          discNumber: 1,
          year: 2024,
          genres: ['Electronic', 'Minimal'],
          durationMs: 3800,
          frequencyHz: 523.25,
          chordFrequenciesHz: [220, 261.63, 329.63, 440], // A minor
          pulseBpm: 124,
          amplitudeScale: 0.5,
          replaygainTrackGainDb: -3.8,
          replaygainTrackPeak: 0.945,
          lyrics: undefined,
          sidecarLrc:
            '[ar:Kiasmos]\n[ti:Burnt Tape Dub]\n[00:00.00]Saturated reel-to-reel dub delay\n[00:01.30]Filtered transients in the control room\n[00:02.50]Fading out into warm hiss',
        },
        {
          relPath: 'Nils Frahm/Tripping With Nils/01 - Enters.wav',
          title: 'Enters',
          artists: ['Nils Frahm'],
          albumArtist: 'Nils Frahm',
          album: 'Tripping With Nils',
          trackNumber: 1,
          discNumber: 1,
          year: 2021,
          genres: ['Modern Classical', 'Ambient'],
          durationMs: 4500,
          frequencyHz: 329.63,
          chordFrequenciesHz: [261.63, 329.63, 392.0], // C major
          pulseBpm: 96,
          amplitudeScale: 0.3,
          replaygainTrackGainDb: -5.1,
          replaygainTrackPeak: 0.884,
          lyrics:
            '[ar:Nils Frahm]\n[ti:Enters]\n[00:00.00]Felt hammers softly strike the upright strings\n[00:01.50]Resonance blooming through the wooden hall\n[00:03.00]Stillness between every arpeggio',
          sidecarLrc: null,
        },
        {
          relPath: 'Nils Frahm/Tripping With Nils/02 - Sunson (Live Cut).wav',
          title: 'Sunson (Live Cut)',
          artists: ['Nils Frahm'],
          albumArtist: 'Nils Frahm',
          album: 'Tripping With Nils',
          trackNumber: 2,
          discNumber: 2,
          year: 2021,
          genres: ['Modern Classical', 'Electronic'],
          durationMs: 4000,
          frequencyHz: 392.0,
          chordFrequenciesHz: [196.0, 246.94, 293.66], // G major
          pulseBpm: 128,
          amplitudeScale: 0.48,
          replaygainTrackGainDb: -4.6,
          replaygainTrackPeak: 0.901,
          lyrics: undefined,
          sidecarLrc: null,
        },
        {
          relPath: 'Hania Rani/On Giacometti/01 - Spring.wav',
          title: 'Spring',
          artists: ['Hania Rani'],
          albumArtist: 'Hania Rani',
          album: 'On Giacometti',
          trackNumber: 1,
          discNumber: 1,
          year: 2023,
          genres: ['Modern Classical', 'Piano'],
          durationMs: 4600,
          frequencyHz: 293.66,
          chordFrequenciesHz: [261.63, 329.63, 392.0], // C major
          pulseBpm: 92,
          amplitudeScale: 0.26,
          replaygainTrackGainDb: -6.0,
          replaygainTrackPeak: 0.85,
          lyrics:
            '[ar:Hania Rani]\n[ti:Spring]\n[00:00.00]Morning light across the alpine studio\n[00:01.60]Delicate piano harmonics in C major\n[00:03.10]Melting snow and quiet breath',
          sidecarLrc: null,
        },
      ];

      for (const item of demoFixtures) {
        const fullAudioPath = path.join(demoRoot, item.relPath);
        writeSyntheticAudioFile(fullAudioPath, {
          title: item.title,
          artists: item.artists,
          albumArtist: item.albumArtist,
          album: item.album,
          trackNumber: item.trackNumber,
          discNumber: item.discNumber,
          year: item.year,
          genres: item.genres,
          durationMs: item.durationMs,
          sampleRateHz: 48000,
          channels: 1,
          frequencyHz: item.frequencyHz,
          chordFrequenciesHz: item.chordFrequenciesHz,
          pulseBpm: item.pulseBpm,
          amplitudeScale: item.amplitudeScale,
          replaygainTrackGainDb: item.replaygainTrackGainDb,
          replaygainTrackPeak: item.replaygainTrackPeak,
          lyrics: item.lyrics,
        });
        if (item.sidecarLrc) {
          const lrcPath = fullAudioPath.replace(/\.wav$/i, '.lrc');
          fs.writeFileSync(lrcPath, item.sidecarLrc, 'utf8');
        }
      }

      const existing = repos.libraries
        .listLibraries()
        .find((lib) => lib.rootPath === demoRoot);
      const library =
        existing ??
        repos.libraries.createLibrary({
          name: 'Studio Reference Library (CC0)',
          rootPath: demoRoot,
          isEnabled: true,
        });

      repos.auditLog.append({
        actorUserId: authCtx.user.id,
        action: 'admin.demo_library_seeded',
        targetType: 'library',
        targetId: library.id,
        ipAddress: request.ip,
        metadata: { rootPath: demoRoot, trackCount: demoFixtures.length },
      });

      const scanRun = await scanManager.triggerScan(
        library.id,
        authCtx.user.id,
      );
      if (analysisManager.isEnabled()) {
        void analysisManager.start();
      }
      return reply.status(201).send({ library, scanRun });
    },
  );

  const TriggerScanBodySchema = z.object({
    waitForCompletion: z.boolean().optional().default(false),
  });

  app.post<{ Params: { id: string } }>(
    '/api/v1/admin/libraries/:id/scan',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const library = repos.libraries.getLibraryById(request.params.id);
      const parsed = TriggerScanBodySchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError('Invalid scan options');
      }

      repos.auditLog.append({
        actorUserId: authCtx.user.id,
        action: 'admin.scan_triggered',
        targetType: 'library',
        targetId: library.id,
        ipAddress: request.ip,
        metadata: { libraryName: library.name },
      });

      const scanPromise = scanManager.triggerScan(library.id, authCtx.user.id);
      if (parsed.data.waitForCompletion) {
        const completedRun = await scanPromise;
        return reply.status(200).send({ scanRun: completedRun });
      }

      return reply.status(202).send({
        status: 'started',
        libraryId: library.id,
        progress: scanManager.getProgress(library.id),
      });
    },
  );

  app.get(
    '/api/v1/admin/scans',
    { preHandler: requireAdmin },
    async (_request, reply) => {
      const scanRuns = repos.scanRuns.listRecent(50);
      const libraries = repos.libraries.listLibraries();
      const activeProgress: Record<string, ScanProgressSnapshot> = {};
      for (const lib of libraries) {
        const snap = scanManager.getProgress(lib.id);
        if (snap) {
          activeProgress[lib.id] = snap;
        }
      }

      return reply.status(200).send({
        scanRuns,
        activeProgress,
      });
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/admin/scans/:id',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const scanRun = repos.scanRuns.getById(request.params.id);
      return reply.status(200).send({ scanRun });
    },
  );

  const isSecretSettingKey = (key: string): boolean =>
    key === 'ai.api_key' ||
    key.endsWith('.api_key') ||
    key.endsWith('.token') ||
    key.endsWith('.secret');

  const redactSetting = (setting: Setting): Setting => {
    if (
      isSecretSettingKey(setting.key) &&
      typeof setting.value === 'string' &&
      setting.value.trim().length > 0
    ) {
      return { ...setting, value: '[REDACTED]' };
    }
    return setting;
  };

  // Admin: Settings
  app.get(
    '/api/v1/admin/settings',
    { preHandler: requireAdmin },
    async (_request, reply) => {
      const settings = repos.settings.listSettings().map(redactSetting);
      return reply.status(200).send({ settings });
    },
  );

  const PutSettingBodySchema = z.object({
    value: z.unknown(),
  });

  app.put<{ Params: { key: string } }>(
    '/api/v1/admin/settings/:key',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const key = request.params.key.trim();
      if (!key || key === 'setup.locked') {
        throw new ValidationError(`Setting '${key}' cannot be modified`);
      }

      const parsed = PutSettingBodySchema.safeParse(request.body ?? {});
      if (!parsed.success || parsed.data.value === undefined) {
        throw new ValidationError('Setting value is required');
      }

      if (isSecretSettingKey(key) && parsed.data.value === '[REDACTED]') {
        try {
          const existingSetting = repos.settings.getSetting(key);
          return reply
            .status(200)
            .send({ setting: redactSetting(existingSetting) });
        } catch {
          // If setting doesn't exist yet, store empty string rather than placeholder
        }
      }

      const nextValue =
        isSecretSettingKey(key) && parsed.data.value === '[REDACTED]'
          ? ''
          : parsed.data.value;

      const setting = repos.settings.setSetting(
        key,
        nextValue,
        authCtx.user.id,
      );

      repos.auditLog.append({
        actorUserId: authCtx.user.id,
        action: 'admin.setting_updated',
        targetType: 'setting',
        targetId: key,
        ipAddress: request.ip,
      });

      return reply.status(200).send({ setting: redactSetting(setting) });
    },
  );

  // Admin: Background Audio Feature Analysis Control
  app.get(
    '/api/v1/admin/analysis/status',
    { preHandler: requireAdmin },
    async (_request, reply) => {
      return reply.status(200).send({ status: analysisManager.getStatus() });
    },
  );

  const StartAnalysisBodySchema = z.object({
    waitForCompletion: z.boolean().optional().default(false),
    throttleMs: z.number().int().min(0).max(60000).optional(),
  });

  app.post(
    '/api/v1/admin/analysis/start',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = StartAnalysisBodySchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError('Invalid analysis start parameters');
      }

      if (parsed.data.throttleMs !== undefined) {
        analysisManager.setThrottleMs(parsed.data.throttleMs);
      }

      repos.auditLog.append({
        actorUserId: authCtx.user.id,
        action: 'admin.analysis_started',
        targetType: 'analysis',
        targetId: 'background_analyzer',
        ipAddress: request.ip,
      });

      const runPromise = analysisManager.start({ forceWhenDisabled: true });
      if (parsed.data.waitForCompletion) {
        const processedCount = await runPromise;
        return reply.status(200).send({
          processedCount,
          status: analysisManager.getStatus(),
        });
      }

      return reply.status(202).send({
        status: analysisManager.getStatus(),
      });
    },
  );

  app.post(
    '/api/v1/admin/analysis/pause',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      analysisManager.pause();

      repos.auditLog.append({
        actorUserId: authCtx.user.id,
        action: 'admin.analysis_paused',
        targetType: 'analysis',
        targetId: 'background_analyzer',
        ipAddress: request.ip,
      });

      return reply.status(200).send({
        status: analysisManager.getStatus(),
      });
    },
  );
}
