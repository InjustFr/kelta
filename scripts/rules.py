#!/usr/bin/env python3
import fnmatch
import json
import os
import re
import subprocess
import sys
import tomllib

STYLED = (".css", ".scss", ".vue", ".svelte")
MARKUP = (".vue", ".svelte", ".twig", ".html")
SCRIPTS = (".js", ".mjs", ".ts", ".vue", ".svelte")
COMMENT = {
    ".js": r"\s*(//|/\*)",
    ".mjs": r"\s*(//|/\*)",
    ".ts": r"\s*(//|/\*)",
    ".css": r"\s*/\*",
    ".vue": r"\s*(//|/\*|<!--)",
    ".svelte": r"\s*(//|/\*|<!--)",
    ".php": r"\s*//",
    ".rs": r"\s*(//|/\*)",
}
SUITE = re.compile(
    r"\bci-checks\b|\bci-e2e\b|make (qa|test|gate)\b|qa\.sh|nextest run|cargo test(?!.*--no-run)|\bvitest\b"
    r"|playwright test|\bphpunit\b|uses: \./\.github/workflows/"
)
HEX = re.compile(r"(^\s*[\w-]+\(|:\s)[^;{}]*(?<!url\()#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?=[\s;,)]|$)")
TEST_FILE = re.compile(r"\.(test|spec)\.|(^|/)tests?/|/mock")


def matches(path, globs):
    return any(fnmatch.fnmatch(path, glob) for glob in globs)


def is_test(path):
    return bool(TEST_FILE.search(path))


def ext(path):
    return os.path.splitext(path)[1]


def production_lines(path, text):
    for number, line in enumerate(text.split("\n"), 1):
        if ext(path) == ".rs" and line.startswith("#[cfg(test)]"):
            return
        yield number, line


def styles(path, text):
    inside = path.endswith((".css", ".scss"))
    for number, line in enumerate(text.split("\n"), 1):
        if not inside and re.match(r"\s*<style\b", line):
            inside = True
            line = line.split(">", 1)[-1]
        yield number, line if inside else ""
        if inside and "</style>" in line:
            inside = False


def rule_layers(path, text, config):
    if not path.endswith(STYLED):
        return
    for number, line in enumerate(text.split("\n"), 1):
        if re.search(r"(?<![\w-])z-index:\s*\d{2,}", line):
            yield number, "use a named layer, var(--z-...), not a z-index number"


def rule_colours(path, text, config):
    if not path.endswith(STYLED) or is_test(path):
        return
    for number, line in styles(path, text):
        if HEX.search(re.sub(r"--[\w-]+:[^;]*;?|/\*.*?(\*/|$)", "", line)):
            yield number, "take the colour from a token, var(--...), not a hex value"


def rule_icons(path, text, config):
    if not path.endswith(MARKUP) or is_test(path):
        return
    for number, line in enumerate(text.split("\n"), 1):
        if re.search(r"<svg[\s>]", line):
            yield number, "use an icon of the library, not a drawn svg"


def rule_search(path, text, config):
    if not path.endswith(SCRIPTS) or is_test(path):
        return
    for match in re.finditer(r"toLowerCase\(\)\s*\.(includes|indexOf|startsWith)\(", text):
        yield text.count("\n", 0, match.start()) + 1, "this search misses accents: fold both sides first"


def rule_rows(path, text, config):
    if not path.endswith((".vue", ".svelte")) or is_test(path):
        return
    for tag in re.finditer(r"<(?:button|a|h[1-6]|span|strong|p|div)\b(?:[^>\"]|\"[^\"]*\")*>", text):
        name = re.search(r'(?<![:\w-])class="(?:[^"]*[\s_-])?((?:[\w-]+__)?(?:title|name))(?=[\s"])[^"]*"', tag.group(0))
        if not name or not re.search(r"(@click|onclick)\b", tag.group(0)):
            continue
        if re.search(r"(title|name)::after\s*\{[^}]*inset:\s*0", text):
            continue
        yield text.count("\n", 0, tag.start()) + 1, "make the whole row clickable, not only its title"


PER_FILE = {
    "layers": rule_layers,
    "colours": rule_colours,
    "icons": rule_icons,
    "search": rule_search,
    "rows": rule_rows,
}


def rule_banned(files, config):
    for ban in config.get("banned", []):
        for path, text in files:
            if not matches(path, ban["in"]) or matches(path, config.get("allow", {}).get("banned", [])) or is_test(path):
                continue
            for number, line in production_lines(path, text):
                if ext(path) in COMMENT and re.match(COMMENT[ext(path)], line):
                    continue
                if re.search(ban["pattern"], line, re.I):
                    yield path, number, ban["why"]


def rule_comments(files, config):
    allowed = config.get("comments", {})
    counts = {}
    for path, text in files:
        kind = ext(path)
        if kind in allowed:
            counts[kind] = counts.get(kind, 0) + sum(bool(re.match(COMMENT[kind], line)) for line in text.split("\n"))
    for kind, limit in allowed.items():
        if counts.get(kind, 0) > limit:
            yield "rules.json", 1, "%d comment lines in %s files, %d allowed: delete the new ones" % (
                counts[kind], kind, limit
            )


def jobs_of(text):
    body = re.split(r"^jobs:\s*$", text, maxsplit=1, flags=re.M)
    if len(body) < 2:
        return
    start = text.index(body[1])
    heads = list(re.finditer(r"^  ([\w-]+):\s*$", body[1], re.M))
    for head, following in zip(heads, heads[1:] + [None]):
        block = body[1][head.end():following.start() if following else None]
        yield head.group(1), text.count("\n", 0, start + head.start()) + 1, block


def rule_ci(root):
    folder = os.path.join(root, ".github/workflows")
    for name in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
        if not name.endswith((".yml", ".yaml")):
            continue
        path = os.path.join(".github/workflows", name)
        text = open(os.path.join(root, path), encoding="utf-8").read()
        triggers = re.split(r"^jobs:", text, maxsplit=1, flags=re.M)[0]
        pushed = re.search(r"^  push:|^on:\s*(push|\[[^\]]*push)", triggers, re.M)
        for job, number, block in jobs_of(text):
            steps = "\n".join(line for line in block.split("\n") if not line.lstrip().startswith("#"))
            runs_suite = SUITE.search(steps)
            guard = re.search(r"^    if:(.*)$", block, re.M)
            guarded = guard and re.search(r"== 'pull_request'|!= 'push'", guard.group(1))
            if pushed and runs_suite and not guarded:
                yield path, number, "job %s tests again after the merge: guard it with `if: github.event_name != 'push'`" % job
            if runs_suite and not re.search(r"^    timeout-minutes:", block, re.M) and "uses: ./" not in runs_suite.group(0):
                yield path, number, "job %s has no timeout-minutes: give it a time limit" % job


def rule_map(root, files, config):
    if "map" not in config:
        return
    text = open(os.path.join(root, config["map"]["file"]), encoding="utf-8").read()
    for path, _ in files:
        if fnmatch.fnmatch(path, config["map"]["in"]) and ".test." not in path and os.path.basename(path) not in text:
            yield config["map"]["file"], 1, "%s is missing from the map" % path


def rule_crates(root, files):
    manifests = subprocess.run(
        ["git", "ls-files", "-co", "--exclude-standard", "--", "Cargo.toml", "*/Cargo.toml"],
        cwd=root, check=True, capture_output=True, text=True,
    ).stdout.split()
    for manifest in manifests:
        folder = os.path.dirname(manifest)
        with open(os.path.join(root, manifest), encoding="utf-8") as handle:
            crate = tomllib.loads(handle.read())
        tables = [crate] + list(crate.get("target", {}).values())
        source = "\n".join(text for path, text in files if path.startswith(folder + "/") and path.endswith(".rs"))
        if folder.endswith("workspace-hack") or not source:
            continue
        for table in tables:
            for kind in ("dependencies", "dev-dependencies", "build-dependencies"):
                for name, spec in table.get(kind, {}).items():
                    if name.endswith("workspace-hack") or isinstance(spec, dict) and spec.get("optional"):
                        continue
                    if not re.search(r"\b%s\b" % name.replace("-", "_"), source):
                        yield manifest, 1, "%s is never used: delete the dependency" % name


def check(root):
    with open(os.path.join(root, "rules.json"), encoding="utf-8") as handle:
        config = json.load(handle)
    listed = subprocess.run(
        ["git", "ls-files", "-co", "--exclude-standard", "--"] + config["roots"],
        cwd=root, check=True, capture_output=True, text=True,
    ).stdout.split("\n")
    files = []
    for path in listed:
        if ext(path) in set(STYLED + MARKUP + SCRIPTS) | set(COMMENT) and os.path.isfile(os.path.join(root, path)):
            if not matches(path, config.get("ignore", [])):
                files.append((path, open(os.path.join(root, path), encoding="utf-8").read()))
    found = []
    for rule, scan in PER_FILE.items():
        allowed = config.get("allow", {}).get(rule, [])
        for path, text in files:
            if not matches(path, allowed):
                found += [(path, number, rule, why) for number, why in scan(path, text, config)]
    found += [(path, number, "banned", why) for path, number, why in rule_banned(files, config)]
    found += [(path, number, "comments", why) for path, number, why in rule_comments(files, config)]
    found += [(path, number, "ci", why) for path, number, why in rule_ci(root)]
    found += [(path, number, "crates", why) for path, number, why in rule_crates(root, files)]
    found += [(path, number, "map", why) for path, number, why in rule_map(root, files, config)]
    return found


if __name__ == "__main__":
    problems = check(sys.argv[1] if len(sys.argv) > 1 else ".")
    for path, number, rule, why in problems:
        print("%s:%d: [%s] %s" % (path, number, rule, why))
    print("rules: %s" % ("%d problems" % len(problems) if problems else "ok"))
    sys.exit(1 if problems else 0)
