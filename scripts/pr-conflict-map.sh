#!/usr/bin/env bash
# Shows which open pull requests touch the same file, so a reviewer can see
# which PRs can merge in any order and which ones will conflict - without
# doing a sequential dry-run merge, which only tells you about conflicts
# between PRs you've already merged in that run, not all of them at once.
#
# Usage: scripts/pr-conflict-map.sh
# Needs: gh (authenticated), git, awk, sort, uniq - no repo checkout changes;
# everything happens in a throwaway temp clone.
set -euo pipefail

if ! command -v gh >/dev/null; then
  echo "error: gh (GitHub CLI) is required" >&2
  exit 1
fi

origin_url=$(git remote get-url origin)
repo_slug=$(gh repo view --json nameWithOwner -q .nameWithOwner)

workdir=$(mktemp -d)
trap 'rm -rf "$workdir"' EXIT

echo "Cloning $repo_slug (shallow, detached) to map conflicts..." >&2
git clone -q "$origin_url" "$workdir/repo"
cd "$workdir/repo"
git remote set-url origin "https://github.com/$repo_slug.git"

gh pr list --repo "$repo_slug" --state open --json number,headRefName \
  -q '.[] | "\(.number) \(.headRefName)"' > "$workdir/prs.txt"

if [ ! -s "$workdir/prs.txt" ]; then
  echo "No open PRs."
  exit 0
fi

: > "$workdir/pairs.txt"
while read -r n branch; do
  if ! git fetch -q origin "$branch" 2>/dev/null; then
    echo "warning: couldn't fetch $branch (PR #$n) - skipping" >&2
    continue
  fi
  git diff --name-only "origin/main...origin/$branch" 2>/dev/null \
    | awk -v n="$n" '{print $0 "|PR#" n}' >> "$workdir/pairs.txt"
done < "$workdir/prs.txt"

echo
echo "Files touched by more than one open PR:"
echo "----------------------------------------"
sort "$workdir/pairs.txt" | awk -F'|' '
  { file[$1] = file[$1] " " $2 }
  END {
    for (f in file) {
      n = split(file[f], parts, " ")
      if (n > 1) print n, f, file[f]
    }
  }' | sort -rn | while read -r count file prlist; do
  echo "  $file:$prlist"
done

echo
echo "Run this again after any PR merges or rebases - the map goes stale as soon as a branch moves."
