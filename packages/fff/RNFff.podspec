require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name = "RNFff"
  s.version = package["version"]
  s.summary = "In-process fff search for React Native macOS"
  s.license = { :type => "MIT" }
  s.author = "Legend"
  s.homepage = "https://legendapp.com"
  s.source = { :path => "." }
  s.platforms = { :osx => "14.0" }
  s.source_files = "cpp/**/*.{h,hpp,cpp,mm}"
  s.pod_target_xcconfig = {
    "CLANG_CXX_LANGUAGE_STANDARD" => "c++20",
  }
  s.vendored_libraries = "lib/libfff_c.a"
  s.libraries = "z", "iconv", "c++"
  s.frameworks = "Foundation", "CoreServices", "Security", "SystemConfiguration"
  s.dependency "React-Core"
  load "nitrogen/generated/ios/RNFff+autolinking.rb"
  add_nitrogen_files(s)
end
