"""Render docs/REPORT.md -> docs/HE-Fit_Report.pdf using Markdown + headless Edge/Chrome.

Usage:  python docs/build_pdf.py
"""
from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

import markdown

DOCS = Path(__file__).resolve().parent
SRC, HTML, PDF = DOCS / "REPORT.md", DOCS / "_build" / "report.html", DOCS / "HE-Fit_Report.pdf"

CSS = """
@page { size: A4; margin: 18mm 16mm; }
body { font: 10.5pt/1.5 "Segoe UI", system-ui, sans-serif; color: #15201d; }
h1 { font-size: 20pt; color: #0f766e; margin: 0 0 4pt; }
h2 { font-size: 14pt; color: #0f766e; border-bottom: 1px solid #ccd; padding-bottom: 2pt; margin-top: 18pt; page-break-after: avoid; }
h3 { font-size: 11.5pt; margin-top: 12pt; page-break-after: avoid; }
table { border-collapse: collapse; width: 100%; margin: 6pt 0; font-size: 9pt; page-break-inside: avoid; }
th, td { border: 1px solid #ccd5d2; padding: 3pt 5pt; text-align: left; vertical-align: top; }
th { background: #e8f3f1; }
pre { background: #f3f6f5; border: 1px solid #dde3e1; padding: 6pt; font-size: 7.6pt; line-height: 1.3; white-space: pre; overflow: hidden; page-break-inside: avoid; }
code { font-family: Consolas, monospace; font-size: 9pt; }
hr { border: 0; border-top: 1px solid #ccd; }
"""


def find_browser() -> str:
    candidates = [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    ]
    for c in candidates:
        if Path(c).exists():
            return c
    for name in ("msedge", "google-chrome", "chromium", "chrome"):
        if p := shutil.which(name):
            return p
    sys.exit("No Edge/Chrome found for PDF rendering")


def main() -> None:
    body = markdown.markdown(SRC.read_text(encoding="utf-8"), extensions=["tables", "fenced_code"])
    HTML.parent.mkdir(exist_ok=True)
    HTML.write_text(f"<!doctype html><meta charset='utf-8'><title>HE-Fit Report</title><style>{CSS}</style>{body}",
                    encoding="utf-8")
    subprocess.run([find_browser(), "--headless=new", "--disable-gpu", "--no-pdf-header-footer",
                    f"--print-to-pdf={PDF}", HTML.as_uri()], check=True, timeout=120)
    print(f"wrote {PDF}")


if __name__ == "__main__":
    main()
