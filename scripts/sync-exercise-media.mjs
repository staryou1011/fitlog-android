import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const upstreamUrl = 'https://github.com/yuhonas/free-exercise-db.git';
const upstreamRevision = 'a304abf2afcf2d2e89db658431f2a1ae52b5ebf1';

// Key each entry by the FitLog exercise ID. After reviewing the movement and
// each photo's redistribution rights, record { sourceId, frameOrder, rightsUrl }.
// frameOrder lists the upstream frame indexes in start-to-effort order.
const approvedMedia = {};

const resizePhotos = String.raw`
import sys
from PIL import Image, ImageOps

for source, target in zip(sys.argv[1::2], sys.argv[2::2]):
    with Image.open(source) as original:
        image = ImageOps.exif_transpose(original).convert("RGB")
        image.thumbnail((540, 540), Image.Resampling.LANCZOS)
        image.save(target, "JPEG", quality=78, optimize=True)
`;

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with status ${result.status}`);
}

const exerciseIds = new Set(
  JSON.parse(readFileSync(join(root, 'src/data/exercises.json'), 'utf8')).map((exercise) => exercise.id),
);
const notices = readFileSync(join(root, 'THIRD_PARTY_NOTICES.md'), 'utf8');
const entries = Object.entries(approvedMedia).sort(([left], [right]) => left.localeCompare(right, 'en'));
const rows = [];
let imageCount = 0;

if (entries.length) {
  const temporaryRoot = realpathSync(tmpdir());
  const work = realpathSync(mkdtempSync(join(temporaryRoot, 'fitlog-exercise-media-')));
  try {
    const source = join(work, 'source');
    mkdirSync(source);
    run('git', ['-C', source, 'init', '--quiet']);
    run('git', ['-C', source, 'fetch', '--depth', '1', upstreamUrl, upstreamRevision]);
    run('git', ['-C', source, 'checkout', '--quiet', '--detach', 'FETCH_HEAD']);

    const upstreamExercises = new Map(
      JSON.parse(readFileSync(join(source, 'dist/exercises.json'), 'utf8')).map((exercise) => [exercise.id, exercise]),
    );
    const stagedFiles = [];
    const resizeArguments = [];

    for (const [exerciseId, { sourceId, frameOrder, rightsUrl }] of entries) {
      if (!exerciseIds.has(exerciseId) || !/^[a-z0-9_]+$/.test(exerciseId)) {
        throw new Error(`Unknown FitLog exercise: ${exerciseId}`);
      }
      if (!rightsUrl?.startsWith('https://') || !notices.includes(rightsUrl)) {
        throw new Error(`Document photo redistribution rights for ${exerciseId} in THIRD_PARTY_NOTICES.md`);
      }
      if (!Array.isArray(frameOrder) || ![1, 2].includes(frameOrder.length) || new Set(frameOrder).size !== frameOrder.length) {
        throw new Error(`Invalid frame order for ${exerciseId}`);
      }
      const sourceImages = upstreamExercises.get(sourceId)?.images ?? [];
      const requires = frameOrder.map((position, index) => {
        const image = sourceImages[position];
        if (!image || image !== `${sourceId}/${position}.jpg`) {
          throw new Error(`Missing upstream frame ${position} for ${exerciseId}`);
        }
        const filename = `${exerciseId}_${index}.jpg`;
        const staged = join(work, filename);
        stagedFiles.push(staged);
        resizeArguments.push(join(source, 'exercises', image), staged);
        return `require('../../assets/exercises/${filename}')`;
      });
      rows.push(`  ${exerciseId}: { frames: [${requires.join(', ')}], sourceId: ${JSON.stringify(sourceId)} },`);
    }

    const python = process.env.FITLOG_MEDIA_PYTHON ?? 'python';
    for (let offset = 0; offset < resizeArguments.length; offset += 40) {
      run(python, ['-c', resizePhotos, ...resizeArguments.slice(offset, offset + 40)]);
    }
    const destination = join(root, 'assets/exercises');
    mkdirSync(destination, { recursive: true });
    for (const staged of stagedFiles) copyFileSync(staged, join(destination, basename(staged)));
    imageCount = stagedFiles.length;
  } finally {
    if (dirname(work) !== temporaryRoot || !basename(work).startsWith('fitlog-exercise-media-')) {
      throw new Error(`Unexpected temporary directory: ${work}`);
    }
    rmSync(work, { recursive: true, force: true });
  }
}

const mapPath = join(root, 'src/data/exerciseMediaMap.ts');
const previous = readFileSync(mapPath, 'utf8');
const pattern = /(export const EXERCISE_MEDIA_MAP: Record<string, ExerciseMediaEntry> = )[^]*?(?=\r?\n\/\/ End generated media\.)/;
if (!pattern.test(previous)) throw new Error('Could not find the generated map section');
const newline = previous.includes('\r\n') ? '\r\n' : '\n';
const generated = rows.length ? ['{', ...rows, '};'].join(newline) : '{};';
const output = previous.replace(pattern, (_, declaration) => declaration + generated);
if (output !== previous) writeFileSync(mapPath, output);

console.log(`${entries.length}/${exerciseIds.size} exercises with approved media, ${imageCount} JPEGs.`);
