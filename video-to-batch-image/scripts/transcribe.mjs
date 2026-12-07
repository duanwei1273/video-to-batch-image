import { execFile } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const processOptions = { windowsHide: true, timeout: 300_000, maxBuffer: 4 * 1024 * 1024 };
const containers = 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpegts,mpeg,flv,asf,wav,mp3,flac,ogg,aac';
const inputOptions = ['-protocol_whitelist', 'file', '-format_whitelist', containers];

function localPath(value) {
  if (!value || /^(?:\\\\|\/\/|[a-z][a-z\d+.-]*:\/\/)/i.test(value)) throw new Error('请选择普通本地路径。');
  const path = resolve(value);
  if (/^(?:\\\\|\/\/)/.test(path)) throw new Error('请选择普通本地路径。');
  return path;
}

async function localFile(value) {
  const file = localPath(await realpath(localPath(value)));
  if (!(await stat(file)).isFile()) throw new Error('需要可读的本地文件。');
  return file;
}

async function transcribeRange({ input, model, cli, startMs, endMs }) {
  const scratch = await mkdtemp(join(tmpdir(), 'replica-transcribe-'));
  const wav = join(scratch, 'audio.wav');
  const transcript = join(scratch, 'transcript');
  try {
    await execute('ffmpeg', ['-v', 'error', '-nostdin', '-n', ...inputOptions, '-ss', (startMs / 1000).toFixed(3), '-i', input,
      '-t', ((endMs - startMs) / 1000).toFixed(3), '-map', '0:a:0', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav], processOptions);
    await execute(cli, ['-m', model, '-l', 'auto', '-ojf', '-of', transcript, '--no-gpu', '-sow', '-ml', '1', '-f', wav], processOptions);
    const transcriptFile = `${transcript}.json`;
    if ((await stat(transcriptFile)).size > 8 * 1024 * 1024) throw new Error('片段转录超出 8 MiB，请缩小分析范围。');
    const result = JSON.parse(await readFile(transcriptFile, 'utf8'));
    if (!Array.isArray(result.transcription)) throw new Error('Whisper 转录缺少时间线。');
    const timestamp = time => Math.min(endMs, Math.max(startMs, startMs + time));
    const timedText = item => ({ startMs: timestamp(item.offsets.from), endMs: timestamp(item.offsets.to), text: String(item.text || '').trim() });
    return result.transcription.map(segment => ({ ...timedText(segment), tokens: (segment.tokens || [])
      .filter(token => typeof token.text === 'string' && !token.text.startsWith('[_'))
      .map(token => ({ ...timedText(token), probability: token.p })) }));
  } finally {
    await Promise.all([wav, `${transcript}.json`].map(file => rm(file, { force: true })));
    await rmdir(scratch).catch(() => {});
  }
}

try {
  const [video, output, offset = '0', length] = process.argv.slice(2);
  const start = Number(offset);
  const duration = length === undefined ? undefined : Number(length);
  if (!video || !output || !Number.isFinite(start) || start < 0 || (duration !== undefined && (!Number.isFinite(duration) || duration <= 0))) {
    throw new Error('用法：node scripts/transcribe.mjs <本地视频> <全新 JSON 路径> [起点秒] [长度秒]');
  }
  const input = await localFile(video);
  const destination = localPath(output);
  const parent = dirname(destination);
  const parentResolved = localPath(await realpath(parent));
  if (process.platform === 'win32' ? parentResolved.toLowerCase() !== parent.toLowerCase() : parentResolved !== parent) {
    throw new Error('输出目录不能经过链接。');
  }
  if (await stat(destination).then(() => true, error => { if (error.code === 'ENOENT') return false; throw error; })) {
    throw new Error('输出文件已存在，请选择新文件名。');
  }
  const { stdout } = await execute('ffprobe', ['-v', 'error', ...inputOptions, '-show_entries',
    'format=duration:stream=codec_type', '-of', 'json', input], processOptions);
  const metadata = JSON.parse(stdout);
  if (!metadata.streams?.some(stream => stream.codec_type === 'audio')) throw new Error('原片没有可转录的音轨。');
  const startMs = Math.round(start * 1000);
  const endMs = Math.min(Math.round(Number(metadata.format?.duration) * 1000), duration === undefined ? Infinity : Math.round((start + duration) * 1000));
  if (!Number.isSafeInteger(endMs) || endMs <= startMs) throw new Error('音频分析时间范围无效。');
  if (!process.env.AI_PERFECT_WHISPER_MODEL) throw new Error('请设置 AI_PERFECT_WHISPER_MODEL，指向本机已安装的 Whisper 模型文件。');
  const model = await localFile(process.env.AI_PERFECT_WHISPER_MODEL);
  const configuredCli = process.env.AI_PERFECT_WHISPER_CLI;
  const cli = configuredCli && /[/\\]/.test(configuredCli) ? await localFile(configuredCli) : configuredCli || 'whisper-cli';
  const segments = [];
  for (let from = startMs; from < endMs; from += 90_000) {
    const batch = await transcribeRange({ input, model, cli, startMs: from, endMs: Math.min(endMs, from + 90_000) });
    segments.push(...batch);
  }
  await writeFile(join(parentResolved, basename(destination)), JSON.stringify(segments, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  console.log(`已生成 ${segments.length} 条待审核的转录时间记录。`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
