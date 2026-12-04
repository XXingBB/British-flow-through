import { Capacitor } from '@capacitor/core'

export const isNativeApp = Capacitor.isNativePlatform()
export const isMobileApp = import.meta.env.MODE === 'mobile' || isNativeApp
export const mobileApiOrigin = import.meta.env.MODE === 'mobile' && import.meta.env.VITE_MOBILE_API_URL
  ? new URL(import.meta.env.VITE_MOBILE_API_URL).origin
  : 'https://eng.ynova.xyz'
