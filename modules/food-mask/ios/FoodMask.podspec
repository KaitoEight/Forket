Pod::Spec.new do |s|
  s.name           = 'FoodMask'
  s.version        = '0.1.0'
  s.summary        = 'Tach mon an khoi nen (Vision)'
  s.description    = 'Tach mon an khoi nen bang VNGenerateForegroundInstanceMaskRequest'
  s.license        = 'MIT'
  s.author         = 'KaitoEight'
  s.homepage       = 'https://github.com/KaitoEight/Forket'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/KaitoEight/Forket.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
