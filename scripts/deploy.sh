#!/bin/sh
# Publish the built app to the gh-pages branch. Runs only when asked, never from CI,
# so the version on stage changes only on purpose.
set -eu
cd "$(dirname "$0")/.."
if [ -n "$(git status --porcelain)" ]; then
  echo "Commit your changes first." >&2
  exit 1
fi
npm run check
version=$(git describe --always)
touch dist/.nojekyll
index=$(mktemp -u)
trap 'rm -f "$index"' EXIT
GIT_INDEX_FILE=$index git --work-tree=dist add --all --force .
tree=$(GIT_INDEX_FILE=$index git write-tree)
git fetch -q origin gh-pages 2>/dev/null && parent="-p FETCH_HEAD" || parent=""
# shellcheck disable=SC2086
commit=$(git commit-tree "$tree" $parent -m "Publish $version")
git push origin "$commit:refs/heads/gh-pages"
