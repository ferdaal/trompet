"""Zet een nieuwe versie in sw.js en app.js (verplicht bij elke publicatie, anders krijgen telefoons de update niet).
Gebruik: python3 tools/bump_version.py   -> bv. 2026-12-02.1, 2026-12-02.2, ..."""
import re, datetime, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
sw, app = root / 'sw.js', root / 'app.js'
cur = re.search(r"const VERSION = '([^']+)'", sw.read_text()).group(1)
today = datetime.date.today().isoformat()
d, _, n = cur.partition('.')
new = f"{today}.{int(n) + 1 if d == today else 1}"
sw.write_text(re.sub(r"const VERSION = '[^']+'", f"const VERSION = '{new}'", sw.read_text(), count=1))
app.write_text(re.sub(r"const APP_VERSION = '[^']+'", f"const APP_VERSION = '{new}'", app.read_text(), count=1))
print(cur, '->', new)
