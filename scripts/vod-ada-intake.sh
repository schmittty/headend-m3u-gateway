#!/usr/bin/env bash
# ==============================================================================
# Headend M3U Gateway — VOD ADA Compliance Intake & Normalization Pipeline
# ==============================================================================
# Processes recorded meetings, trainings, and media-group videos for stock
# Jellyfin and the WCAG 2.1 AA /watch portal:
#   1. Normalizes video/audio to Direct-Play H.264 + AAC MP4 (+faststart)
#      while preserving ATSC A/53 CEA-608/708 captions (-a53cc 1) and ALL
#      audio tracks (including Audio Description / visual_impaired).
#   2. Extracts embedded subtitles or broadcast CEA-608/708 closed captions
#      into Jellyfin-standard `<name>.en.sdh.vtt` sidecar files (using
#      ccextractor if installed, or FFmpeg subcc/webvtt fallback).
#   3. Converts any accompanying .srt file into `<name>.en.sdh.vtt`.
#   4. Emits an ADA compliance report and exits non-zero if --strict is passed
#      and any asset is missing captions.
#
# Usage:
#   ./scripts/vod-ada-intake.sh <input_dir> <output_vod_dir> [--strict] [--copy-only]
#
# Example (cron or manual intake):
#   ./scripts/vod-ada-intake.sh /mnt/incoming/Meetings ./vod-media/Meetings
# ==============================================================================

set -euo pipefail

if [[ $# -lt 2 ]]; then
  echo "Usage: $0 <input_dir> <output_vod_dir> [--strict] [--copy-only]" >&2
  exit 1
fi

INPUT_DIR="$1"
OUTPUT_DIR="$2"
shift 2

STRICT=0
COPY_ONLY=0
for arg in "$@"; do
  case "$arg" in
    --strict) STRICT=1 ;;
    --copy-only) COPY_ONLY=1 ;;
    *) echo "Unknown flag: $arg" >&2; exit 1 ;;
  esac
done

command -v ffmpeg >/dev/null 2>&1 || { echo "ERROR: ffmpeg is required." >&2; exit 1; }
command -v ffprobe >/dev/null 2>&1 || { echo "ERROR: ffprobe is required." >&2; exit 1; }

mkdir -p "$OUTPUT_DIR"

TOTAL=0
COMPLIANT=0
MISSING=0
MISSING_LIST=()

convert_srt_to_vtt() {
  local src_srt="$1"
  local dst_vtt="$2"
  ffmpeg -y -hide_banner -loglevel error -i "$src_srt" -c:s webvtt -f webvtt "$dst_vtt"
}

extract_captions() {
  local src_video="$1"
  local dst_vtt="$2"

  # 1) Check if an accompanying .vtt or .srt already exists next to source
  local src_stem="${src_video%.*}"
  for candidate in "${src_stem}.en.sdh.vtt" "${src_stem}.en.vtt" "${src_stem}.vtt"; do
    if [[ -f "$candidate" ]]; then
      cp -f "$candidate" "$dst_vtt"
      echo "  [CC] Copied existing WebVTT sidecar: $(basename "$candidate")"
      return 0
    fi
  done
  for candidate in "${src_stem}.en.sdh.srt" "${src_stem}.en.srt" "${src_stem}.srt"; do
    if [[ -f "$candidate" ]]; then
      if convert_srt_to_vtt "$candidate" "$dst_vtt"; then
        echo "  [CC] Converted SRT sidecar -> $(basename "$dst_vtt")"
        return 0
      fi
    fi
  done

  # 2) Extract embedded subtitle stream via FFmpeg
  local has_sub
  has_sub=$(ffprobe -v quiet -select_streams s -show_entries stream=index -of csv=p=0 "$src_video" | head -n 1 || true)
  if [[ -n "$has_sub" ]]; then
    if ffmpeg -y -hide_banner -loglevel error -i "$src_video" -map 0:s:0 -c:s webvtt -f webvtt "$dst_vtt" && [[ -s "$dst_vtt" ]]; then
      echo "  [CC] Extracted embedded subtitle stream -> $(basename "$dst_vtt")"
      return 0
    fi
    rm -f "$dst_vtt"
  fi

  # 3) Extract broadcast CEA-608/708 via ccextractor (if installed) or FFmpeg subcc
  if command -v ccextractor >/dev/null 2>&1; then
    if ccextractor -out=webvtt "$src_video" -o "$dst_vtt" >/dev/null 2>&1 && grep -q -- "-->" "$dst_vtt" 2>/dev/null; then
      echo "  [CC] Extracted CEA-608/708 via ccextractor -> $(basename "$dst_vtt")"
      return 0
    fi
    rm -f "$dst_vtt"
  fi

  local escaped="${src_video//\\/\\\\}"
  escaped="${escaped//\'/\\\'}"
  escaped="${escaped//:/\\:}"
  if ffmpeg -y -hide_banner -loglevel error -f lavfi -i "movie='${escaped}'[out0+subcc]" -map 0:s:0 -c:s webvtt -f webvtt "$dst_vtt" 2>/dev/null && grep -q -- "-->" "$dst_vtt" 2>/dev/null; then
    echo "  [CC] Extracted CEA-608/708 via FFmpeg subcc -> $(basename "$dst_vtt")"
    return 0
  fi
  rm -f "$dst_vtt"

  return 1
}

while IFS= read -r -d '' src_file; do
  TOTAL=$((TOTAL + 1))
  base_name="$(basename "$src_file")"
  stem="${base_name%.*}"
  out_mp4="${OUTPUT_DIR}/${stem}.mp4"
  out_vtt="${OUTPUT_DIR}/${stem}.en.sdh.vtt"

  echo "Processing: $base_name"

  # Transcode or remux to Direct-Play H.264/AAC MP4 preserving A/53 CC and all audio/AD tracks
  if [[ ! -f "$out_mp4" ]]; then
    vcodec=$(ffprobe -v quiet -select_streams v:0 -show_entries stream=codec_name -of csv=p=0 "$src_file" | head -n 1 || true)
    acodec=$(ffprobe -v quiet -select_streams a:0 -show_entries stream=codec_name -of csv=p=0 "$src_file" | head -n 1 || true)

    if [[ "$COPY_ONLY" -eq 1 || ( "$vcodec" == "h264" && "$acodec" == "aac" ) ]]; then
      echo "  [VIDEO] Direct-Play compatible ($vcodec/$acodec) — remuxing with +faststart & all audio tracks"
      ffmpeg -y -hide_banner -loglevel warning -i "$src_file" \
        -map 0:v:0 -map 0:a? -map_metadata 0 \
        -c:v copy -c:a copy -movflags +faststart \
        "$out_mp4"
    else
      echo "  [VIDEO] Normalizing ($vcodec/$acodec) -> H.264/AAC MP4 with -a53cc 1 & all audio/AD tracks"
      ffmpeg -y -hide_banner -loglevel warning -i "$src_file" \
        -map 0:v:0 -map 0:a? -map_metadata 0 \
        -c:v libx264 -preset veryfast -crf 20 -pix_fmt yuv420p -a53cc 1 \
        -c:a aac -b:a 160k -ac 2 -ar 48000 \
        -movflags +faststart \
        "$out_mp4"
    fi
  else
    echo "  [VIDEO] Already present: $(basename "$out_mp4")"
  fi

  # Ensure ADA WebVTT captions sidecar exists
  if [[ -f "$out_vtt" ]] && grep -q -- "-->" "$out_vtt" 2>/dev/null; then
    echo "  [CC] Compliant WebVTT already present: $(basename "$out_vtt")"
    COMPLIANT=$((COMPLIANT + 1))
  elif extract_captions "$src_file" "$out_vtt"; then
    COMPLIANT=$((COMPLIANT + 1))
  else
    echo "  [ADA WARNING] Missing closed captions for: $base_name" >&2
    MISSING=$((MISSING + 1))
    MISSING_LIST+=("$base_name")
  fi
done < <(find "$INPUT_DIR" -maxdepth 2 -type f \( -iname '*.mp4' -o -iname '*.mkv' -o -iname '*.mov' -o -iname '*.ts' -o -iname '*.m4v' \) -print0)

echo ""
echo "=================================================================="
echo "VOD ADA Compliance Summary"
echo "  Input dir:   $INPUT_DIR"
echo "  Output dir:  $OUTPUT_DIR"
echo "  Total files: $TOTAL"
echo "  ADA Ready:   $COMPLIANT"
echo "  Missing CC:  $MISSING"
echo "=================================================================="

if [[ "$MISSING" -gt 0 ]]; then
  echo "Assets requiring captions (.vtt/.srt upload in Gateway Admin -> VOD ADA):" >&2
  for item in "${MISSING_LIST[@]}"; do
    echo "  - $item" >&2
  done
  if [[ "$STRICT" -eq 1 ]]; then
    exit 2
  fi
fi
