"""A few undergraduate academic-regulation pages -> quotable passages.

The advisor shows these passages word for word, so nothing is rewritten: only
whitespace is collapsed, list items get a "- " and table cells a " | ". A
passage is one headed section; a long one is split between blocks, never inside
one, and every part keeps the heading path and says which part it is.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from bs4 import BeautifulSoup, NavigableString, Tag

# About 500 tokens: short enough to read in a chat, long enough to keep a rule
# with its exceptions.
MAX_PASSAGE_CHARS = 1800


@dataclass(frozen=True)
class Passage:
    anchor: str  # the page tab holding it ("" when the page has no tabs)
    heading: str  # "Tab > Section > Subsection"
    part: int
    parts: int
    text: str


class PolicyParseError(ValueError):
    """The page doesn't look the way this parser expects."""


def _clean(text: str) -> str:
    return re.sub(r"\s+", " ", text.replace("​", "")).strip()


def _inline(element: Tag) -> str:
    for br in element.find_all("br"):
        br.replace_with(" ")
    return _clean(element.get_text())


def _list(element: Tag, depth: int = 0) -> list[str]:
    lines = []
    for item in element.find_all("li", recursive=False):
        nested = [child.extract() for child in item.find_all(["ul", "ol"], recursive=False)]
        text = _inline(item)
        if text:
            lines.append(f"{'  ' * depth}- {text}")
        for sub in nested:
            lines.extend(_list(sub, depth + 1))
    return lines


def _table(element: Tag) -> list[str]:
    rows = []
    for tr in element.find_all("tr"):
        cells = [_inline(cell) for cell in tr.find_all(["th", "td"], recursive=False)]
        if any(cells):
            rows.append(" | ".join(cells))
    return rows


def _blocks(element: Tag):
    """("heading", level, text) and ("text", 0, text), in page order."""
    for child in element.children:
        if isinstance(child, NavigableString):
            if type(child) is NavigableString and _clean(child):
                yield "text", 0, _clean(child)
            continue
        classes = child.get("class") or []
        if child.name in ("script", "style", "hr") or "onthispage" in classes:
            continue
        if re.fullmatch(r"h[2-6]", child.name):
            yield "heading", int(child.name[1]), _inline(child)
        elif child.name in ("ul", "ol"):
            yield "text", 0, "\n".join(_list(child))
        elif child.name == "table":
            yield "text", 0, "\n".join(_table(child))
        elif child.name == "div":
            yield from _blocks(child)
        else:
            yield "text", 0, _inline(child)


def _split(blocks: list[str]) -> list[str]:
    parts: list[list[str]] = []
    size = 0
    for block in blocks:
        # A line ending in ":" introduces what follows, so they stay together.
        glued = bool(parts) and parts[-1][-1].endswith(":")
        if parts and (glued or size + len(block) <= MAX_PASSAGE_CHARS):
            parts[-1].append(block)
            size += len(block)
        else:
            parts.append([block])
            size = len(block)
    return ["\n".join(part) for part in parts]


def parse_policy_page(html: str) -> tuple[str, list[Passage]]:
    """(page title, passages) of one academic-regulations page."""
    soup = BeautifulSoup(html, "html.parser")
    title = soup.select_one("h1.page-title")
    containers = soup.select("div.page_content[id$=textcontainer]")
    if title is None or not containers:
        raise PolicyParseError("no page title or text container")

    passages: list[Passage] = []
    for container in containers:
        anchor = container["id"].removesuffix("container")
        anchor = "" if anchor == "text" else anchor
        # The tab's name says what its headings are about: "During Drop/Add"
        # appears under both Dropping Courses and Withdrawals.
        tab = soup.find(id=container.get("aria-labelledby") or "")
        path: dict[int, str] = {1: _clean(tab.get_text())} if tab is not None and anchor else {}
        body: list[str] = []

        def flush() -> None:
            parts = _split(body)
            names = [path[level] for level in sorted(path)]
            # A tab often opens with a heading of its own name.
            heading = " > ".join(n for i, n in enumerate(names) if not i or n.lower() != names[i - 1].lower())
            passages.extend(Passage(anchor, heading, i, len(parts), text) for i, text in enumerate(parts, 1))
            body.clear()

        for kind, level, text in _blocks(container):
            if not text:
                continue
            if kind == "heading":
                flush()
                path = {k: v for k, v in path.items() if k < level}
                path[level] = text
            else:
                body.append(text)
        flush()

    if not passages:
        raise PolicyParseError("no text under any heading")
    return _inline(title), passages
