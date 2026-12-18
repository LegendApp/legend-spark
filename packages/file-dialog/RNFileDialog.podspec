require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name = "RNFileDialog"
  s.version = package["version"]
  s.summary = "Spark Desktop file dialog bindings"
  s.license = { :type => "MIT" }
  s.author = "Legend"
  s.homepage = "https://legendapp.com"
  s.source = { :path => "." }
  s.platforms = { :ios => "15.0", :osx => "14.0" }
  s.osx.frameworks = "UniformTypeIdentifiers"
  s.source_files = "ios/**/*.{h,m,mm}"
  if ENV["SPARK_TEST_DRIVER_RELEASE"] == "1"
    s.osx.pod_target_xcconfig = { "GCC_PREPROCESSOR_DEFINITIONS" => "$(inherited) SPARK_TEST_DRIVER=1" }
  end
  s.dependency "React-Core"
  s.dependency "ReactCodegen"
end
