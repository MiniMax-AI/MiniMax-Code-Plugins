#!/usr/bin/env python3
# transcribe.py — bili-scroll 自带：用本地 faster-whisper 把本地音频文件转成文字
import argparse
import os
import sys


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    ap = argparse.ArgumentParser(description="用 faster-whisper 把本地音频转成文字")
    ap.add_argument("audio", help="本地音频文件路径")
    ap.add_argument("-o", "--out", help="输出文件（UTF-8）；不给就打到 stdout")
    ap.add_argument("--model", default="", help="本地模型目录或模型名")
    ap.add_argument("--lang", default="zh", help="语言代码；auto 为自动判断")
    ap.add_argument("--device", default="cpu")
    ap.add_argument("--compute", default="int8")
    args = ap.parse_args()

    from faster_whisper import WhisperModel

    model_path = args.model or os.environ.get("BILI_WHISPER_MODEL", "") or "small"
    print("[transcribe] 加载模型: " + model_path, file=sys.stderr)
    model = WhisperModel(model_path, device=args.device, compute_type=args.compute)
    print("[transcribe] 开始转写…", file=sys.stderr)
    segments, _info = model.transcribe(
        args.audio,
        language=None if args.lang == "auto" else args.lang,
        vad_filter=True,
    )
    text = "".join(seg.text for seg in segments).strip()
    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(text)
        print("[transcribe] 已写入: " + args.out, file=sys.stderr)
    else:
        print(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
