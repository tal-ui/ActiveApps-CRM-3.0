#!/bin/sh
# Xcode Cloud runs this just before xcodebuild. It stamps the project file:
# the marketing version from package.json (the one place a release is
# bumped), the build number from CI_BUILD_NUMBER (monotonic per product,
# which is what App Store Connect requires of CFBundleVersion), and the
# team when the project file does not carry one. perl rather than sed or
# agvtool: it behaves the same on macOS and Linux, so the script can be
# dry-run outside Xcode Cloud, and agvtool needs a versioning system the
# project does not declare.
set -eu

cd "${CI_PRIMARY_REPOSITORY_PATH:?}"
PBX="ios/App/App.xcodeproj/project.pbxproj"
VERSION="$(perl -ne 'if (/"version":\s*"([0-9][0-9.]*)"/) { print $1; exit }' package.json)"
BUILD="${CI_BUILD_NUMBER:?CI_BUILD_NUMBER is set by Xcode Cloud}"
if [ -z "$VERSION" ]; then
  echo "could not read the version from package.json" >&2
  exit 1
fi

perl -pi -e "s/MARKETING_VERSION = [0-9.]+;/MARKETING_VERSION = $VERSION;/g; s/CURRENT_PROJECT_VERSION = [0-9]+;/CURRENT_PROJECT_VERSION = $BUILD;/g" "$PBX"

if [ -n "${CI_TEAM_ID:-}" ] && ! grep -q "DEVELOPMENT_TEAM" "$PBX"; then
  perl -pi -e 's/^(\s*)(CODE_SIGN_STYLE = Automatic;)$/$1$2\n$1DEVELOPMENT_TEAM = '"$CI_TEAM_ID"';/' "$PBX"
fi

if [ "$(grep -c "MARKETING_VERSION = $VERSION;" "$PBX")" -ne 2 ]; then
  echo "version stamp failed" >&2
  exit 1
fi
if [ "$(grep -c "CURRENT_PROJECT_VERSION = $BUILD;" "$PBX")" -ne 2 ]; then
  echo "build stamp failed" >&2
  exit 1
fi
echo "Stamped version $VERSION build $BUILD"
