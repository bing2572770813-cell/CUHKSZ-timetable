from __future__ import annotations

import json
import re
from pathlib import Path

DOC_DIR = Path("docs")
OUT_TS = Path("src/lib/degreeRequirements.generated.ts")
OUT_PENDING_JSON = Path("scripts/degree_requirements_pending.json")


def is_complete_plan(plan: dict) -> bool:
  if plan.get("placeholder") is True:
    return False
  courses = plan.get("courses", [])
  return not any(str(course.get("code", "")).startswith("TODO-") for course in courses)


def classify_plan_type(filename: str) -> str:
  return "minor" if "minor" in filename.lower() else "major"


def make_id(filename: str, index: int) -> str:
  stem = str(Path(filename).stem).lower()
  slug = re.sub(r"[^a-z0-9]+", "-", stem).strip("-")
  return f"{slug[:48] or 'plan'}-{index}"


def build_skeleton(pdf_path: Path, index: int) -> dict:
  plan_type = classify_plan_type(pdf_path.name)
  default_credits = 18 if plan_type == "minor" else 70
  default_category = "minor-elective" if plan_type == "minor" else "major-elective"
  default_module_id = "minor-elective" if plan_type == "minor" else "major-elective"

  return {
      "id": make_id(pdf_path.name, index),
      "name": str(pdf_path.stem).replace("_", " ").strip(),
      "type": plan_type,
      # 骨架方案只有占位课程：显式标记，界面据此把它们挡在选择器之外，
      # 而不是靠课程代码前缀做字符串匹配（改文案时会失手）。
      "placeholder": True,
      "schemeCreditsRequired": default_credits,
      "modules": [
          {
              "id": default_module_id,
              "label": "待補充課程模組",
              "requiredCredits": default_credits,
              "estimatedCourseCredits": 3,
              "ruleHint": f"來源檔案：{pdf_path.name}",
          }
      ],
      "courses": [
          {
              "code": f"TODO-{index}",
              "nameEn": str(pdf_path.stem),
              "nameZh": str(pdf_path.stem),
              "credits": 3,
              "category": default_category,
              "note": f"來源檔案：{pdf_path.name}",
          }
      ],
  }


def main() -> None:
  if not DOC_DIR.exists():
    raise FileNotFoundError(f"找不到目錄: {DOC_DIR.resolve()}")

  pdf_files = sorted(DOC_DIR.rglob("*.pdf"))
  # 只输出已完成课程录入的真实修读方案；未解析的 PDF 不生成 TODO-* 占位骨架，
  # 避免把死数据打进前端包，同时将待解析清单写入非运行时文件。
  majors: list[dict] = []
  minors: list[dict] = []
  pending: list[dict] = []

  for idx, pdf_path in enumerate(pdf_files, start=1):
    item = build_skeleton(pdf_path, idx)
    if not is_complete_plan(item):
      pending.append(
          {
              "id": item["id"],
              "name": item["name"],
              "type": item["type"],
              "source": pdf_path.as_posix(),
          }
      )
      continue
    if item["type"] == "minor":
      minors.append(item)
    else:
      majors.append(item)

  OUT_TS.parent.mkdir(parents=True, exist_ok=True)
  content = (
      "import type { ProgramPlan } from './degreeRequirements';\n\n"
      f"export const GENERATED_MAJOR_PLANS: ProgramPlan[] = {json.dumps(majors, ensure_ascii=False, indent=2)};\n\n"
      f"export const GENERATED_MINOR_PLANS: ProgramPlan[] = {json.dumps(minors, ensure_ascii=False, indent=2)};\n"
  )
  # newline="\n"：Windows 上 write_text 默认会把 \n 翻成 \r\n，导致生成文件整份 diff。
  OUT_TS.write_text(content, encoding="utf-8", newline="\n")

  OUT_PENDING_JSON.parent.mkdir(parents=True, exist_ok=True)
  pending_content = json.dumps(pending, ensure_ascii=False, indent=2) + "\n"
  OUT_PENDING_JSON.write_text(pending_content, encoding="utf-8", newline="\n")

  print(
      f"完成：共 {len(pdf_files)} 個 PDF -> "
      f"運行時主修 {len(majors)} 個，副修 {len(minors)} 個；"
      f"待解析清單 {len(pending)} 個（已寫入 {OUT_PENDING_JSON.as_posix()}）"
  )


if __name__ == "__main__":
  main()
