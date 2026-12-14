import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const JYX3_ROOT = process.cwd();
const JYX2_ROOT = path.resolve(JYX3_ROOT, '..', 'jyx2');
const UNITY_EXE = 'C:\\Program Files\\Unity\\Hub\\Editor\\2022.3.62f3c1\\Editor\\Unity.exe';
const EXPORTER_SRC = path.join(JYX3_ROOT, 'tools', 'unity-exporter', 'Jyx3GltfSceneExporter.cs');
const UNITY_TEMP_DIR = path.join(JYX2_ROOT, 'Assets', 'Editor', '_Jyx3TempExport');
const UNITY_TEMP_META = `${UNITY_TEMP_DIR}.meta`;
const OUT_DIR = path.join(JYX3_ROOT, 'public', 'assets', 'jyx2-3d');
const LOG_FILE = path.join(JYX3_ROOT, '.unity-export.log');

function rmRf(p: string): void {
  if (fs.existsSync(p)) {
    fs.rmSync(p, { recursive: true, force: true });
  }
}

function main(): void {
  if (!fs.existsSync(UNITY_EXE)) {
    throw new Error(`Unity Editor not found at ${UNITY_EXE}`);
  }
  if (!fs.existsSync(EXPORTER_SRC)) {
    throw new Error(`Exporter C# source missing: ${EXPORTER_SRC}`);
  }

  fs.mkdirSync(UNITY_TEMP_DIR, { recursive: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const dstCs = path.join(UNITY_TEMP_DIR, 'Jyx3GltfSceneExporter.cs');
  fs.copyFileSync(EXPORTER_SRC, dstCs);

  const extraArgs = process.argv.slice(2);
  // Note: Do NOT pass -nographics so RenderTexture + Graphics.Blit works on GPU!
  const unityArgs = [
    '-batchmode',
    '-quit',
    '-projectPath',
    JYX2_ROOT,
    '-executeMethod',
    'Jyx3GltfSceneExporter.RunFromArgs',
    '-logFile',
    LOG_FILE,
    '--outDir',
    OUT_DIR,
    ...extraArgs,
  ];

  console.log('[JYX3 3D Exporter] Launching Unity batchmode...');
  console.log(`[JYX3 3D Exporter] OutDir: ${OUT_DIR}`);
  console.log(`[JYX3 3D Exporter] Args: ${extraArgs.join(' ') || '(full export)'}`);

  try {
    const res = spawnSync(UNITY_EXE, unityArgs, {
      stdio: 'inherit',
      cwd: JYX3_ROOT,
    });

    if (fs.existsSync(LOG_FILE)) {
      const logLines = fs
        .readFileSync(LOG_FILE, 'utf-8')
        .split(/\r?\n/)
        .filter((l) => l.includes('[Jyx3Exporter]') || l.includes('error CS') || l.includes('FATAL'));
      for (const l of logLines) {
        console.log(l);
      }
    }

    if (res.status !== 0) {
      throw new Error(`Unity batchmode exited with code ${res.status}. Check ${LOG_FILE}`);
    }
    console.log('[JYX3 3D Exporter] Done.');
  } finally {
    // Always keep d:\jynew\jyx2 cleanly untouched in git
    rmRf(UNITY_TEMP_DIR);
    rmRf(UNITY_TEMP_META);
  }
}

main();
