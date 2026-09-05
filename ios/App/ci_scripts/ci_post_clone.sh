#!/bin/sh
# Xcode Cloud runs this after cloning the repository and before it resolves
# Swift packages. Everything the Xcode project needs that git does not carry
# is produced here: node_modules (Package.swift points into it), the web
# build, and the files `cap sync` generates into ios/App/App — public/,
# capacitor.config.json and config.xml, all Resources inputs of the App
# target. The Xcode Cloud image has no Node and no sudo, so Node is
# installed into $HOME from the official tarball, pinned for reproducible
# builds.
set -eu

NODE_VERSION="22.23.2"
case "$(uname -m)" in
  arm64|aarch64) NODE_ARCH="arm64" ;;
  *) NODE_ARCH="x64" ;;
esac
NODE_DIST="node-v${NODE_VERSION}-darwin-${NODE_ARCH}"
if [ ! -x "$HOME/.node/${NODE_DIST}/bin/node" ]; then
  echo "Installing Node ${NODE_VERSION} (${NODE_ARCH})"
  mkdir -p "$HOME/.node"
  curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/${NODE_DIST}.tar.gz" | tar -xz -C "$HOME/.node"
fi
export PATH="$HOME/.node/${NODE_DIST}/bin:$PATH"
node -v
npm -v

cd "${CI_PRIMARY_REPOSITORY_PATH:?}"
# Xcode Cloud's network is happier with fewer parallel npm connections.
npm config set maxsockets 3
npm ci --no-audit --no-fund
npm run build
npx cap sync ios

for f in ios/App/App/public/index.html ios/App/App/capacitor.config.json ios/App/App/config.xml; do
  if [ ! -e "$f" ]; then
    echo "missing after cap sync: $f" >&2
    exit 1
  fi
done

# Xcode Cloud builds with "only use versions from the resolved file". Until a
# Package.resolved is committed (the one-time Mac session produces it), let
# Xcode resolve here and print the result so it can be committed.
RESOLVED="ios/App/App.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved"
if [ ! -f "$RESOLVED" ]; then
  echo "No Package.resolved committed — resolving packages now."
  defaults delete com.apple.dt.Xcode IDEPackageOnlyUseVersionsFromResolvedFile 2>/dev/null || true
  defaults delete com.apple.dt.Xcode IDEDisableAutomaticPackageResolution 2>/dev/null || true
  xcodebuild -resolvePackageDependencies -project ios/App/App.xcodeproj -scheme App
  echo "=== Package.resolved (commit this file to skip the step next time) ==="
  cat "$RESOLVED" || true
fi
