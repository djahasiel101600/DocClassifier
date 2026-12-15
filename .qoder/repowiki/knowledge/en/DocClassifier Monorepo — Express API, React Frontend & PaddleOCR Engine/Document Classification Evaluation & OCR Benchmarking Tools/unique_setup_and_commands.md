Run from the repository root with the project venv activated:
- `python tools/eval.py` (writes `tools/eval/phase3-1600.json`); `--limit N` to cap covers; `--resume` to pick up after a crash; `--out PATH` to redirect the report.
- `python tools/ocr_bench.py --suite transcribe|extract|pipeline [--models ...] [--images ...] [--base-url URL] [--max-dim N] [--repeat N] [--num-predict N] [--timeout S]`.
- For `ocr_bench.py`, set `OLLAMA_BASE_URL` or pass `--base-url` to point at an Ollama server (default `http://192.168.1.190:11434`).