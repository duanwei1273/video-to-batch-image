"""Extract bounded local video evidence for the video-to-batch-image skill."""

import argparse
import hashlib
import json
import math
from pathlib import Path
import re
import shutil
import stat
import subprocess
import time
import uuid


OUTPUT_LIMIT = 500 * 1024 * 1024
SUBTITLE_LIMIT = 1024 * 1024
TIMEOUT = 300
VIDEO_CONTAINERS = "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpegts,mpeg,flv,asf"
TEXT_SUBTITLE_CODECS = {"subrip", "ass", "ssa", "mov_text", "text", "webvtt"}
TIMING_LINE = re.compile(r"^\d{2,}:\d{2}:\d{2}[,.]\d{3}\s+-->\s+\d{2,}:\d{2}:\d{2}[,.]\d{3}", re.M)
DEFAULT_OUTPUT = Path("analyses") / "video-to-batch-image"


def local_file(value):
    raw = Path(value).absolute()
    if raw.drive.startswith("\\\\") or not raw.is_file():
        raise ValueError("请选择普通本地文件。")
    resolved = raw.resolve(strict=True)
    if resolved.drive.startswith("\\\\"):
        raise ValueError("请选择普通本地文件。")
    return resolved


def output_directory(directory):
    root = directory.absolute()
    if root.drive.startswith("\\\\"):
        raise ValueError("请选择本地输出目录。")
    for parent in (root, *root.parents):
        if parent.exists() or parent.is_symlink():
            info = parent.lstat()
            if stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & 0x400:
                raise ValueError("输出目录不能经过链接或重解析点。")
    root.mkdir(parents=True, exist_ok=True)
    if shutil.disk_usage(root).free < OUTPUT_LIMIT:
        raise ValueError("视频分析目录剩余空间不足 500 MiB。")
    task = root / uuid.uuid4().hex[:16]
    task.mkdir()
    return task


def run(args, task, name):
    log = task / f"{name}.log"
    started = time.monotonic()
    with log.open("xb") as stream, subprocess.Popen(
        args, stdin=subprocess.DEVNULL, stdout=stream, stderr=subprocess.STDOUT, shell=False
    ) as process:
        try:
            while True:
                used = sum(p.stat().st_size for p in task.iterdir() if p.is_file())
                if used > OUTPUT_LIMIT or time.monotonic() - started > TIMEOUT:
                    raise RuntimeError("视频处理超过时长或输出限制。")
                code = process.poll()
                if code is not None:
                    break
                time.sleep(0.1)
        finally:
            if process.poll() is None:
                process.kill()
                process.wait()
    if code:
        with log.open("rb") as stream:
            stream.seek(max(0, log.stat().st_size - 1500))
            detail = stream.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"{name} 处理失败：{detail}")
    return log


def valid_srt(file):
    with file.open("rb") as stream:
        data = stream.read(SUBTITLE_LIMIT + 1)
    if len(data) > SUBTITLE_LIMIT:
        raise ValueError("SRT 超过 1 MiB。")
    body = data.decode("utf-8-sig").replace("\r\n", "\n").replace("\r", "\n")
    if not TIMING_LINE.search(body):
        raise ValueError("SRT 缺少可读的时间码。")
    return body


def prepare(video, subtitle, start, end, fps, output_root):
    ffmpeg, ffprobe = (shutil.which(name) for name in ("ffmpeg", "ffprobe"))
    if not ffmpeg or not ffprobe:
        raise ValueError("请先提供可用的本地 FFmpeg 和 ffprobe。")
    subtitle_body = valid_srt(subtitle) if subtitle else None
    task = output_directory(output_root)
    print(f"输出目录：{task}", flush=True)
    probe_log = run([
        ffprobe, "-v", "error", "-protocol_whitelist", "file", "-format_whitelist", VIDEO_CONTAINERS, "-show_entries",
        "format=duration:stream=index,codec_type,codec_name,width,height:stream_tags=language:stream_disposition=default,attached_pic:stream_side_data=rotation",
        "-of", "json", str(video),
    ], task, "probe")
    probe = json.loads(probe_log.read_text(encoding="utf-8"))
    visual = next((s for s in probe["streams"]
                   if s["codec_type"] == "video" and not s.get("disposition", {}).get("attached_pic")), None)
    if not visual:
        raise ValueError("文件中没有视频轨。")
    duration = round(float(probe["format"]["duration"]) * 1000)
    lo = round(start * 1000)
    hi = duration if end is None else min(duration, round(end * 1000))
    if not 0 <= lo < hi:
        raise ValueError("分析时间范围无效。")
    if fps != 1 and hi - lo > 15000:
        raise ValueError("精细取样一次最多 15 秒。")
    width, height = visual["width"], visual["height"]
    if any(round(s.get("rotation", 0)) % 180 for s in visual.get("side_data_list", [])):
        width, height = height, width
    base = [ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-n"]
    local_input = ["-protocol_whitelist", "file", "-format_whitelist", VIDEO_CONTAINERS, "-i", str(video)]
    subtitle_name = None
    dialogue_source = "unavailable"
    subtitle_note = None
    if subtitle_body is not None:
        subtitle_name = "subtitles.srt"
        (task / subtitle_name).write_text(subtitle_body, encoding="utf-8")
        dialogue_source = "external-srt"
    else:
        tracks = [s for s in probe["streams"] if s["codec_type"] == "subtitle" and s["codec_name"] in TEXT_SUBTITLE_CODECS]
        tracks.sort(key=lambda s: not s.get("disposition", {}).get("default"))
        if tracks:
            selected = tracks[0]["index"]
            try:
                run(base + local_input + ["-map", f"0:{selected}",
                            "-fs", str(SUBTITLE_LIMIT), "-c:s", "srt", str(task / "subtitles.srt")], task, "subtitles")
                if (task / "subtitles.srt").stat().st_size >= SUBTITLE_LIMIT:
                    raise ValueError("内嵌字幕超过读取上限。")
                valid_srt(task / "subtitles.srt")
                subtitle_name, dialogue_source = "subtitles.srt", "embedded-subtitles"
            except (RuntimeError, ValueError, OSError) as error:
                subtitle_note = f"内嵌字幕无法完整读取，请核对画面字幕。{type(error).__name__}"
    sheets = []
    span = 90000 if fps == 1 else 15000
    tile, cell_edge = (4, 320) if fps == 1 else (2, 640)
    for index, offset in enumerate(range(lo, hi, span), 1):
        through = min(hi, offset + span)
        frames = math.ceil((through - offset) * fps / 1000)
        sheet_count = math.ceil(frames / (tile * tile))
        pattern = f"segment-{index:03d}-%02d.jpg"
        # start_time and round let even clips shorter than one sample interval
        # produce an opening cell. The final sheet pads unused cells with black.
        filters = (f"fps={fps}:start_time=0:round=up,"
                   f"scale={cell_edge}:{cell_edge}:force_original_aspect_ratio=decrease:force_divisible_by=2,"
                   f"tile={tile}x{tile}")
        run(base + [
            "-ss", f"{offset / 1000:.3f}", "-t", f"{(through - offset) / 1000:.3f}",
        ] + local_input + [
            "-map", f"0:{visual['index']}",
            "-an", "-sn", "-vf", filters, "-frames:v", str(sheet_count), "-q:v", "3", str(task / pattern),
        ], task, f"segment-{index:03d}")
        paths = sorted(task.glob(f"segment-{index:03d}-*.jpg"))
        if not paths or len(paths) < sheet_count:
            raise RuntimeError(f"区间 {offset}–{through}ms 的取样不完整，请缩小范围重试。")
        for j, file in enumerate(paths):
            first = j * tile * tile
            sheets.append({"file": file.name, "startMs": offset + round(first * 1000 / fps),
                           "validCells": min(tile * tile, frames - first), "columns": tile, "sampleFps": fps})
    with video.open("rb") as stream:
        sha = hashlib.file_digest(stream, "sha256").hexdigest()
    metadata = {"durationMs": duration, "startMs": lo, "endMs": hi, "width": width, "height": height,
                "hasAudio": any(s["codec_type"] == "audio" for s in probe["streams"]), "sha256": sha,
                "dialogueSource": dialogue_source, "subtitleFile": subtitle_name, "subtitleNote": subtitle_note, "sheets": sheets}
    (task / "metadata.json").write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(task / "metadata.json")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video", type=local_file)
    parser.add_argument("--srt", type=local_file)
    parser.add_argument("--start", type=float, default=0, help="first source second")
    parser.add_argument("--end", type=float, help="last source second, exclusive")
    parser.add_argument("--sample-fps", type=int, choices=(1, 2, 3, 4), default=1)
    parser.add_argument("--output-root", type=Path, default=DEFAULT_OUTPUT, help="local output root relative to the current working directory")
    args = parser.parse_args()
    try:
        prepare(args.video, args.srt, args.start, args.end, args.sample_fps, args.output_root)
    except (ValueError, RuntimeError, OSError, KeyError) as error:
        parser.exit(1, f"{error}\n")
