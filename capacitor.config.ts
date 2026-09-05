import type { CapacitorConfig } from "@capacitor/cli";

// Native iOS wrapper for the ActiveApps CRM web app.
// Bundles the built dist/ assets — what App Review expects. Alternative:
// point at production for always-fresh content by adding
//   server: { url: "https://crm.activeapps.io" }
const config: CapacitorConfig = {
  appId: "com.activeapps.crm",
  appName: "ActiveApps CRM",
  webDir: "dist",
  ios: {
    contentInset: "always",
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      launchAutoHide: true,
      backgroundColor: "#0C121A",
    },
  },
};

export default config;
