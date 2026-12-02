// Capacitor 配置（拟用于 M1 原生工程；当前机器无 Android SDK / macOS，暂不生成原生工程）
const config = {
  appId: 'com.bft.learning',
  appName: 'British Flow Through',
  webDir: 'dist',
  bundledWebRuntime: false,
  android: { allowMixedContent: false },
  server: { androidScheme: 'https' },
}
export default config
