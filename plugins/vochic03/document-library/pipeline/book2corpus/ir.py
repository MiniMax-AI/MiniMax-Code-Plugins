"""Intermediate representation.

Every adapter produces pages of lines; every later stage reads only these
objects.  Nothing downstream touches the source file, which is what makes the
conservation gate possible: each line must end up in exactly one bucket.
"""
from dataclasses import dataclass, field
from typing import Optional


@dataclass
class Line:
    text: str
    x0: float
    x1: float
    y0: float
    y1: float
    size: float
    font: str = ""
    lead: str = ""                               # the face of the line's first span
    sources: int = 1                             # how many source lines this one stands for
    marks: list = field(default_factory=list)   # reference numbers carried by the line

    @property
    def chars(self) -> int:
        return max(1, len(self.text))

    @property
    def char_width(self) -> float:
        """Rendered width per character: a measured proxy for the font size."""
        return (self.x1 - self.x0) / self.chars

    @property
    def height(self) -> float:
        return self.y1 - self.y0


@dataclass
class Page:
    pdf_page: int
    leaf: int
    printed_page: Optional[str]
    height: float
    width: float
    lines: list = field(default_factory=list)
    header: str = ""
    header_marker: Optional[str] = None
    header_lines: list = field(default_factory=list)
    furniture: list = field(default_factory=list)
    body: list = field(default_factory=list)
    footnotes: list = field(default_factory=list)


@dataclass
class Paragraph:
    kind: str = "body"          # body | heading | footnote | table
    text: str = ""
    native_marker: Optional[str] = None
    section_path: list = field(default_factory=list)
    path: list = field(default_factory=list)
    level: str = ""
    leaf_start: int = 0
    leaf_end: int = 0
    page_start: Optional[str] = None
    page_end: Optional[str] = None
    quality: dict = field(default_factory=dict)
    footnote_ids: list = field(default_factory=list)
    anchor_id: Optional[str] = None
    bboxes: list = field(default_factory=list)
    id: str = ""
    seq: int = 0
    chapter: int = 0
    flags: list = field(default_factory=list)


@dataclass
class Chapter:
    number: int
    title: str
    start_leaf: int
    label: str = ""          # the book's own name for the unit: "Chapter 1"
    end_leaf: int = 0
    paragraphs: list = field(default_factory=list)
    expected_headings: list = field(default_factory=list)
    minitoc_dropped: int = 0
    pages: list = field(default_factory=list)
    divisions: list = field(default_factory=list)
