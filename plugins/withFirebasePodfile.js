const { withDangerousMod } = require('@expo/config-plugins')
const fs = require('fs')
const path = require('path')

module.exports = function withFirebasePodfile(config) {
  return withDangerousMod(config, [
    'ios',
    (config) => {
      const podfilePath = path.join(config.modRequest.platformProjectRoot, 'Podfile')
      let contents = fs.readFileSync(podfilePath, 'utf8')

      if (!contents.includes('$RNFirebaseAsStaticFramework')) {
        contents = '$RNFirebaseAsStaticFramework = true\n' + contents
      }

      if (!contents.includes('CLANG_ENABLE_EXPLICIT_MODULES')) {
        const clangFix = `
  installer.pods_project.targets.each do |target|
    target.build_configurations.each do |config|
      config.build_settings["CLANG_ENABLE_EXPLICIT_MODULES"] = "NO"
      config.build_settings["CLANG_ALLOW_NON_MODULAR_INCLUDES_IN_FRAMEWORK_MODULES"] = "YES"
      if target.name.start_with?("RNFB")
        config.build_settings["CLANG_ENABLE_MODULES"] = "NO"
      end
    end
  end`
        contents = contents.replace(
          'post_install do |installer|',
          'post_install do |installer|' + clangFix
        )
      }

      fs.writeFileSync(podfilePath, contents)
      return config
    },
  ])
}
