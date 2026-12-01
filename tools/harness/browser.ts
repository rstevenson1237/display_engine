// How every browser check and the session tool start Chromium: headless, with WebGL 2 drawn in software (SwiftShader).
// The build machines have no graphics card. Players' browsers use theirs (docs/PLAN.md section 8.1).

export const CHROMIUM_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
