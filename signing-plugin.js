// Expo config plugin: signs release builds with the upload key described in <repo root>/keystore/key.properties.
// Used for local builds (expo prebuild + gradlew bundleRelease). Does nothing if key.properties is missing.
const { withAppBuildGradle } = require(require.resolve("expo/config-plugins", { paths: [process.cwd()] }));
const fs = require("fs");
const path = require("path");

module.exports = function withReleaseSigning(config) {
  const props = path.resolve(__dirname, "keystore", "key.properties");
  if (!fs.existsSync(props)) return config;
  const root = __dirname.replace(/\\/g, "/");
  return withAppBuildGradle(config, (cfg) => {
    let g = cfg.modResults.contents;
    if (g.includes("eatiefyRelease")) return cfg;
    const loader = `
def eatiefyProps = new Properties()
eatiefyProps.load(new FileInputStream(file("${root}/keystore/key.properties")))
`;
    g = g.replace(/^android\s*\{/m, `${loader}\nandroid {`);
    g = g.replace(
      /signingConfigs\s*\{/,
      `signingConfigs {
        eatiefyRelease {
            storeFile file("${root}/keystore/" + eatiefyProps['storeFile'])
            storePassword eatiefyProps['storePassword']
            keyAlias eatiefyProps['keyAlias']
            keyPassword eatiefyProps['keyPassword']
        }`
    );
    // point the release build type at the new config
    g = g.replace(/(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.\w+/, "$1signingConfig signingConfigs.eatiefyRelease");
    cfg.modResults.contents = g;
    return cfg;
  });
};
