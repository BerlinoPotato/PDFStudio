"""Bounded Unicode slices with lexical checkpoints for random-access text previews."""
import re
from pathlib import Path

PAGE = 16384
PAGE_THRESHOLD = 262144
JSON_SPECIAL = re.compile(r'["\\]')
FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})", re.MULTILINE)


def json_step(text, start, end, state):
    inside, escaped, depth, previous = state
    pos = start
    if escaped and pos < end:
        pos += 1
        escaped = False
    while pos < end:
        if inside:
            match = JSON_SPECIAL.search(text, pos, end)
            if not match:
                break
            pos = match.end()
            if match[0] == "\\":
                escaped = pos == end
                pos += 1
            else:
                inside, previous = False, '"'
        else:
            quote = text.find('"', pos, end)
            segment = text[pos:end if quote < 0 else quote]
            depth += segment.count("[") + segment.count("{") - segment.count("]") - segment.count("}")
            trimmed = segment.rstrip()
            if trimmed:
                previous = trimmed[-1]
            if quote < 0:
                break
            inside, pos = True, quote + 1
    return inside, escaped, depth, previous


def markdown_step(text, start, end, state):
    opening, marker, line_start = state
    last = text.rfind("\n", start, end)
    if last < 0:
        return state
    for match in FENCE.finditer(text, line_start, last + 1):
        token = match[1]
        newline = text.find("\n", match.end(), last + 1)
        if marker:
            if token[0] == marker[0] and len(token) >= len(marker) and not text[match.end():newline].strip():
                opening, marker = "", ""
        else:
            info = text[match.end():newline].strip()
            if token[0] == "`" and "`" in info:
                continue
            marker = token
            opening = token[:64] + info[:64]
    return opening, marker, last + 1


def context_at(source, offset, *, markdown):
    if markdown:
        initial, step = ("", "", 0), markdown_step
    else:
        initial, step = (False, False, 0, ""), json_step
    checkpoints = source.checkpoints
    with source.checkpoint_lock:
        if not checkpoints:
            checkpoints.append(initial)
        block = offset // PAGE
        while len(checkpoints) <= block:
            start = (len(checkpoints) - 1) * PAGE
            checkpoints.append(step(source.text, start, start + PAGE, checkpoints[-1]))
    return step(source.text, block * PAGE, offset, checkpoints[block])


def source_page(source, name, args):
    size = len(source.text)
    paged = source.kind != "html" and size > PAGE_THRESHOLD
    try:
        offset = int(args.get("offset", 0))
        limit = int(args.get("limit", 65536 if paged else max(size, 1)))
    except (ValueError, TypeError):
        raise ValueError("Choose a valid source range.") from None
    if offset < 0 or offset > size or limit < 1 or ("limit" in args and limit > PAGE_THRESHOLD):
        raise ValueError("Choose a valid source range.")
    end = size if args.get("full") == "1" else min(size, offset + limit)
    result = dict(text=source.text[offset:end], totalChars=size, paged=paged,
                  offset=offset, nextOffset=end)
    if paged and source.kind == "markdown":
        result["markdownFence"] = context_at(source, offset, markdown=True)[0]
    elif paged and Path(name).suffix.lower() == ".json":
        inside, escaped, depth, previous = context_at(source, offset, markdown=False)
        result["jsonContext"] = dict(inString=inside, escaped=escaped, depth=depth, previous=previous)
    return result

