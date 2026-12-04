import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'xyz.ynova.bft',
  appName: 'BFT 英语',
  webDir: 'dist-mobile',
  loggingBehavior: 'none',
  server: { appStartPath: '/login' },
}

export default config
