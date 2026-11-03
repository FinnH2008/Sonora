import { decodeAndExtractAudioFeatures } from './analyzer.js';

interface WorkerInputPayload {
  filePath: string;
  essentiaBinaryPath?: string;
}

async function main(): Promise<void> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }

  const rawInput = Buffer.concat(chunks).toString('utf8').trim();
  if (!rawInput) {
    process.stdout.write(
      JSON.stringify({ ok: false, error: 'Empty worker input payload' }),
    );
    return;
  }

  try {
    const payload = JSON.parse(rawInput) as WorkerInputPayload;
    const features = await decodeAndExtractAudioFeatures(
      payload.filePath,
      payload.essentiaBinaryPath
        ? { essentiaBinaryPath: payload.essentiaBinaryPath }
        : {},
    );
    process.stdout.write(JSON.stringify({ ok: true, features }));
  } catch (err) {
    process.stdout.write(
      JSON.stringify({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }
}

void main();
