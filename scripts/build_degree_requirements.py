from __future__ import annotations

import json
from pathlib import Path

DOC_DIR = Path("docs")
OUT_TS = Path("src/lib/degreeRequirements.generated.ts")


def main() -> None:
  if not DOC_DIR.exists():
    raise FileNotFoundError(f"找不到目錄: {DOC_DIR.resolve()}")

  pdf_files = sorted(DOC_DIR.rglob("*.pdf"))
  # 只输出已完成课程录入的真实修读方案；未解析的 PDF 不生成 TODO-* 占位骨架，
  # 避免把死数据打进前端包。
  majors: list[dict] = []
  minors: list[dict] = []

  OUT_TS.parent.mkdir(parents=True, exist_ok=True)
  content = (
      "import type { ProgramPlan } from './degreeRequirements';\n\n"
      f"export const GENERATED_MAJOR_PLANS: ProgramPlan[] = {json.dumps(majors, ensure_ascii=False, indent=2)};\n\n"
      f"export const GENERATED_MINOR_PLANS: ProgramPlan[] = {json.dumps(minors, ensure_ascii=False, indent=2)};\n"
  )
  # newline="\n"：Windows 上 write_text 默认会把 \n 翻成 \r\n，导致生成文件整份 diff。
  OUT_TS.write_text(content, encoding="utf-8", newline="\n")
  print(f"完成：掃描 {len(pdf_files)} 個 PDF -> 輸出主修 {len(majors)} 個，副修 {len(minors)} 個")


if __name__ == "__main__":
  main()