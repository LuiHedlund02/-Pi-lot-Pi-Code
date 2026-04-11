const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");

const config = getDefaultConfig(projectRoot);

// Watch the entire workspace so changes to @picode/protocol hot-reload.
config.watchFolders = [workspaceRoot];

// Resolve modules from both the mobile-local node_modules and the workspace root.
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(workspaceRoot, "node_modules"),
];

// Needed when node_modules contains symlinks (it does, due to pnpm).
config.resolver.unstable_enableSymlinks = true;

// Map @picode/protocol to its source directory so Metro doesn't try to read
// the (nonexistent) dist/ declarations.
config.resolver.extraNodeModules = {
  "@picode/protocol": path.resolve(workspaceRoot, "packages/protocol/src"),
  "@picode/shared": path.resolve(workspaceRoot, "packages/shared/src"),
};

module.exports = config;
