import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync,
  rmSync, statSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const assetsDir = join(root, 'assets/exercises');
const revision = 'aac599224bb9780305239607ef98540b7e0ce389';
const github = 'https://github.com/bryllim/workout-guide';
const upstreamPath = 'packages/workout-guide';
const licenseUrl = 'https://creativecommons.org/licenses/by-sa/4.0/';
const customSource = process.argv[2];
const require = createRequire(import.meta.url);
const { Resvg } = require(process.env.FITLOG_MEDIA_RESVG || '@resvg/resvg-js');

const selections = readFileSync(join(assetsDir, 'workout-guide-mapping.txt'), 'utf8')
  .split(/\r?\n/)
  .map((line) => line.split('#')[0].trim())
  .filter(Boolean)
  .map((line) => {
    const [id, slug, ...frames] = line.split(/\s+/);
    return { id, slug, indices: frames.map(Number) };
  })
  .sort((left, right) => left.id.localeCompare(right.id, 'en'));

const exerciseIds = new Set(
  JSON.parse(readFileSync(join(root, 'src/data/exercises.json'), 'utf8')).map(({ id }) => id),
);
const rasterizePalette = String.raw`
import json
import sys
from PIL import Image

canvas = (247, 245, 240)
ink = (37, 51, 68)
levels = 32
palette = [
    round(bg + index * (fg - bg) / (levels - 1))
    for index in range(levels) for bg, fg in zip(canvas, ink)
]
lookup = [round(value * (levels - 1) / 255) for value in range(256)]

with open(sys.argv[1], encoding="utf-8") as work:
    for source, target in json.load(work):
        with Image.open(source) as original:
            alpha = original.convert("RGBA").getchannel("A")
            if alpha.getextrema() != (0, 255):
                raise ValueError(f"Expected transparent line art: {source}")
            indexed = alpha.point(lookup).convert("P")
            indexed.putpalette(palette + [0] * (768 - len(palette)))
            indexed.save(target, "PNG", optimize=True)
`;

function download(file, target) {
  const relative = `${upstreamPath}/${file}`;
  const roots = [
    `https://cdn.jsdelivr.net/gh/bryllim/workout-guide@${revision}`,
    `https://raw.githubusercontent.com/bryllim/workout-guide/${revision}`,
  ];
  for (const base of roots) {
    const result = spawnSync('curl', ['-fSsL', '--compressed', '--max-time', '35', '-o', target, `${base}/${relative}`]);
    if (!result.error && result.status === 0) return;
  }
  throw new Error(`Could not download pinned artwork: ${relative}`);
}

function readSource(file, scratch) {
  if (customSource) return readFileSync(resolve(customSource, file));
  download(file, scratch);
  return readFileSync(scratch);
}

function replaceGenerated(previous, pattern, replacement) {
  if (!pattern.test(previous)) throw new Error(`Missing generated section: ${pattern}`);
  return previous.replace(pattern, (_, prefix) => prefix + replacement);
}

function verifyAttribution(credit) {
  if (credit?.creator !== 'Bryl Lim' || credit.licenseUrl !== licenseUrl) {
    throw new Error('Unexpected workout-guide creator or license');
  }
  if (credit.source && (credit.source.name !== 'Everkinetic' || credit.source.licenseUrl !== licenseUrl)) {
    throw new Error('Unexpected original creator or license');
  }
}

const temporaryRoot = realpathSync(tmpdir());
const work = realpathSync(mkdtempSync(join(temporaryRoot, 'fitlog-exercise-media-')));
try {
  const input = join(work, 'download');
  const manifest = new Map(
    JSON.parse(readSource('manifest.json', input)).map((exercise) => [exercise.slug, exercise]),
  );
  const scratch = join(work, 'transparent');
  const output = join(work, 'bundled');
  mkdirSync(scratch);
  mkdirSync(output);
  const conversions = [];
  const filenames = new Set();
  const rows = [];
  const credits = [];
  const seen = new Set();

  for (const { id, slug, indices } of selections) {
    if (!exerciseIds.has(id) || seen.has(id) || !/^[a-z0-9_]+$/.test(id)) {
      throw new Error(`Unknown or duplicate FitLog exercise: ${id}`);
    }
    seen.add(id);
    const exercise = manifest.get(slug);
    if (!exercise || !/^[a-z0-9-]+$/.test(slug) || !indices.length || new Set(indices).size !== indices.length) {
      throw new Error(`Invalid source or frame indexes for ${id}`);
    }
    verifyAttribution(exercise.attribution);
    const originals = new Set();
    if (exercise.attribution.source) originals.add(exercise.attribution.source.url);

    const refs = indices.map((index, position) => {
      const source = exercise.frames.find((frame) => frame.index === index);
      if (source?.format !== 'svg' || source.path !== `assets/${slug}/frame-${index}.svg`) {
        throw new Error(`Missing or unsupported frame ${index} for ${id}`);
      }
      verifyAttribution(source.attribution);
      if (source.attribution.source) originals.add(source.attribution.source.url);
      const svg = readSource(source.path, input);
      const png = new Resvg(svg, { font: { loadSystemFonts: false }, fitTo: { mode: 'width', value: 512 } }).render();
      if (png.width !== 512 || png.height !== 512) throw new Error(`Expected a square frame for ${id}`);
      const filename = `${id}_${position}.png`;
      const intermediate = join(scratch, filename);
      writeFileSync(intermediate, png.asPng());
      conversions.push([intermediate, join(output, filename)]);
      filenames.add(filename);
      return `require('../../assets/exercises/${filename}')`;
    });

    const sourceLink = `${github}/tree/${revision}/${upstreamPath}/assets/${slug}`;
    const lineage = [...originals].map((url) => `[Everkinetic](${url})`).join(', ') || 'Bryl Lim';
    credits.push(`| \`${id}\` | [${slug}](${sourceLink}) | ${indices.join(', ')} | ${lineage} |`);
    rows.push(`  ${id}: { frames: [${refs.join(', ')}], sourceId: '${slug}' },`);
  }

  const jobs = join(work, 'jobs.json');
  writeFileSync(jobs, JSON.stringify(conversions));
  const python = spawnSync(process.env.FITLOG_MEDIA_PYTHON || 'python', ['-c', rasterizePalette, jobs], { stdio: 'inherit' });
  if (python.error) throw python.error;
  if (python.status !== 0) throw new Error(`PNG conversion exited with status ${python.status}`);
  const size = [...filenames].reduce((bytes, f) => bytes + statSync(join(output, f)).size, 0);
  if (size > 10_000_000) throw new Error(`PNG budget exceeded: ${size} bytes`);

  const mapPath = join(root, 'src/data/exerciseMediaMap.ts');
  const map = readFileSync(mapPath, 'utf8');
  const mapPattern = /(export const EXERCISE_MEDIA_MAP: Record<string, ExerciseMediaEntry> = )[^]*?(?=\r?\n\/\/ End generated media\.)/;
  const mapEol = map.includes('\r\n') ? '\r\n' : '\n';
  const mapped = replaceGenerated(map, mapPattern, ['{', ...rows, '};'].join(mapEol));

  const noticesPath = join(root, 'THIRD_PARTY_NOTICES.md');
  const notices = readFileSync(noticesPath, 'utf8');
  const noticeEol = notices.includes('\r\n') ? '\r\n' : '\n';
  const noticePattern = /(<!-- workout-guide credits -->\r?\n)[^]*?(?=<!-- end workout-guide credits -->)/;
  const credited = replaceGenerated(notices, noticePattern, [
    '', '| FitLog exercise | Workout Guide assets | Upstream frames in display order | Earlier source |',
    '| --- | --- | --- | --- |', ...credits, '', '',
  ].join(noticeEol));

  for (const filename of filenames) copyFileSync(join(output, filename), join(assetsDir, filename));
  for (const filename of readdirSync(assetsDir)) {
    if (/^[a-z0-9_]+_\d+\.png$/.test(filename) && !filenames.has(filename)) unlinkSync(join(assetsDir, filename));
  }
  if (mapped !== map) writeFileSync(mapPath, mapped);
  if (credited !== notices) writeFileSync(noticesPath, credited);
  console.log(`${rows.length}/${exerciseIds.size} exercises, ${filenames.size} PNGs, ${size} bytes.`);
} finally {
  if (dirname(work) !== temporaryRoot || !basename(work).startsWith('fitlog-exercise-media-')) {
    throw new Error(`Unexpected temporary directory: ${work}`);
  }
  rmSync(work, { recursive: true, force: true });
}
