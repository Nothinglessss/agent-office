"""Keyboard viewer for Codex threads on an authorized SSH terminal."""
import curses
import sys
import unicodedata

from codex_threads import list_threads, thread_text


def put(screen, row, text, attrs=0):
    height, width = screen.getmaxyx()
    if 0 <= row < height and width > 1:
        try:
            screen.addnstr(row, 0, text, width - 1, attrs)
        except curses.error:
            # A resize can make the previous dimensions stale during drawing.
            pass


def wrap_lines(lines, width):
    for line in lines:
        start = 0
        columns = 0
        for index, char in enumerate(line):
            size = 0 if unicodedata.combining(char) else 2 if unicodedata.east_asian_width(char) in {"F", "W"} else 1
            if index > start and columns + size > width:
                yield line[start:index]
                start = index
                columns = 0
            columns += size
        yield line[start:]


def display(screen, codex_home, workspace, current, handle):
    try:
        curses.curs_set(0)
    except curses.error:
        pass
    screen.keypad(True)
    screen.timeout(1200)
    threads = list_threads(codex_home, workspace, current)
    selected = first = top = 0
    following = True
    thread = None
    lines = []
    version = None
    while True:
        height, width = screen.getmaxyx()
        rows = max(1, height - 4)
        screen.erase()
        if thread is None:
            put(screen, 0, f"Codex threads · {handle}", curses.A_BOLD)
            put(screen, 1, "Read-only")
            first = max(0, min(first, selected), selected - rows + 1)
            for index in range(first, min(first + rows, len(threads))):
                row = threads[index]
                tag = "Live" if row.id == current else "Archived" if row.archived else "Saved"
                label = f" {tag:8} {row.timestamp}  {row.id}"
                put(screen, 2 + index - first, label, curses.A_REVERSE if index == selected else 0)
            if not threads:
                put(screen, 2, "No verified Codex threads in this workspace.")
            put(screen, height - 1, "↑/↓ Select   Enter Open   r Refresh   q Quit")
        else:
            put(screen, 0, f"Codex thread · {handle}", curses.A_BOLD)
            put(screen, 1, thread.id + (" · Live" if thread.id == current else ""))
            try:
                stat = thread.path.stat()
                observed = stat.st_ino, stat.st_size, stat.st_mtime_ns
                if version != observed:
                    lines = thread_text(thread, workspace)
                    version = observed
            except (OSError, ValueError):
                lines = ["This thread is currently unavailable."]
                version = None
            display_lines = list(wrap_lines(lines, max(1, width - 1)))
            bottom = max(0, len(display_lines) - rows)
            top = bottom if following else max(0, min(top, bottom))
            for row, line in enumerate(display_lines[top:top + rows], 2):
                put(screen, row, line)
            put(screen, height - 1, "↑/↓ Scroll   PgUp/PgDn   End Follow   Esc Threads   q Quit")
        screen.refresh()
        key = screen.getch()
        if key in (ord("q"), ord("Q")):
            return
        if thread is None:
            if key in (ord("r"), ord("R")):
                threads = list_threads(codex_home, workspace, current)
                selected = min(selected, max(0, len(threads) - 1))
            if key in (curses.KEY_UP, curses.KEY_DOWN):
                selected = max(0, min(len(threads) - 1, selected + (1 if key == curses.KEY_DOWN else -1)))
            if key in (curses.KEY_ENTER, 10, 13) and threads:
                thread = threads[selected]
                version = None
                following = True
        else:
            if key in (27, ord("b"), ord("B")):
                thread = None
                threads = list_threads(codex_home, workspace, current)
                selected = min(selected, max(0, len(threads) - 1))
            if key in (curses.KEY_UP, curses.KEY_DOWN, curses.KEY_PPAGE, curses.KEY_NPAGE, curses.KEY_HOME):
                step = {
                    curses.KEY_UP: -1, curses.KEY_DOWN: 1,
                    curses.KEY_PPAGE: -rows, curses.KEY_NPAGE: rows, curses.KEY_HOME: -top,
                }[key]
                top = max(0, min(bottom, top + step))
                following = top == bottom and step > 0
            if key == curses.KEY_END:
                following = True


def view_threads(codex_home, workspace, current, handle, plain):
    if plain:
        threads = list_threads(codex_home, workspace, current)
        thread = next((row for row in threads if row.id == current), None)
        if thread is None:
            raise ValueError("Current Codex thread is unavailable")
        print(f"Codex thread · {handle}\n{thread.id}")
        print("\n".join(thread_text(thread, workspace)))
        return
    if not sys.stdin.isatty() or not sys.stdout.isatty():
        raise ValueError("Open an interactive SSH terminal or add --plain")
    curses.wrapper(display, codex_home, workspace, current, handle)
