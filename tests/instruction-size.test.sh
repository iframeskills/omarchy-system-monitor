#!/usr/bin/env bash
set -uo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# Every byte of these files can enter an agent's context: AGENTS.md and CLAUDE.md on every session,
# a skill when its description matches. Raising the limit needs the project owner's approval.
limit_bytes=8300
bytes_per_token=4

total=0
for file in "$root"/AGENTS.md "$root"/CLAUDE.md "$root"/.claude/skills/*/SKILL.md; do
  [[ -f "$file" ]] || continue
  total=$(( total + $(wc -c <"$file") ))
done
tokens=$(( total / bytes_per_token ))

if (( total > limit_bytes )); then
  printf 'FAIL: instruction files and skills hold %s bytes (about %s tokens), the limit is %s bytes\n' "$total" "$tokens" "$limit_bytes"
  exit 1
fi
printf 'ok: instruction files and skills hold %s bytes (about %s tokens), the limit is %s bytes\n' "$total" "$tokens" "$limit_bytes"
