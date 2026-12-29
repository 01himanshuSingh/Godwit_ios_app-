/**
 * Dynamic Expo config (used instead of a full app.json).
 * Plain JS so EAS CLI can read/write `extra.eas.projectId` without TS parse errors.
 */

/* global __dirname */
const fs = require('fs');
const path = require('path');

function resolveAppEnv() {
  const value = process.env.APP_ENV ?? 'development';
  if (value === 'development' || value === 'staging' || value === 'production') {
    return value;
  }
  throw new Error(`Invalid APP_ENV "${value}". Expected development, staging, or production.`);
}

function iosBundleIdentifier(appEnv) {
  switch (appEnv) {
    case 'production':
      return 'com.godwit.client';
    case 'staging':
      return 'com.godwit.client.staging';
    case 'development':
      return 'com.godwit.client.dev';
    default:
      return 'com.godwit.client.dev';
  }
}

/** Android applicationId — permanent after Play Store publish. */
function androidPackage(appEnv) {
  switch (appEnv) {
    case 'production':
      return 'com.godwit.client';
    case 'staging':
      return 'com.godwit.client.staging';
    case 'development':
      return 'com.godwit.client.dev';
    default:
      return 'com.godwit.client.dev';
  }
}

/** Find a native Firebase config file: an EAS file variable, a per-env folder, or the root. */
function findGoogleServicesFile(envName, appEnv, fileName) {
  const fromEnv = process.env[envName]?.trim();
  if (fromEnv) {
    if (fs.existsSync(path.resolve(__dirname, fromEnv))) return fromEnv;
    // EAS may expose the variable locally before the file is available.
    if (process.env.EAS_BUILD === 'true') {
      throw new Error(`${envName} points to a missing file: ${fromEnv}`);
    }
  }
  return [`./firebase/${appEnv}/${fileName}`, `./${fileName}`].find((file) =>
    fs.existsSync(path.resolve(__dirname, file)),
  );
}

/** A token from the wrong project or app id never receives pushes, so fail the build early. */
function resolveGoogleServices(appEnv, projectId) {
  const read = (file) => fs.readFileSync(path.resolve(__dirname, file), 'utf8');
  const ios = findGoogleServicesFile('GOOGLE_SERVICES_PLIST', appEnv, 'GoogleService-Info.plist');
  const android = findGoogleServicesFile('GOOGLE_SERVICES_JSON', appEnv, 'google-services.json');

  if (ios) {
    const plist = read(ios);
    const value = (key) =>
      new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(plist)?.[1];
    if (value('PROJECT_ID') !== projectId || value('BUNDLE_ID') !== iosBundleIdentifier(appEnv)) {
      throw new Error(
        `${ios} must be for project ${projectId} and bundle id ${iosBundleIdentifier(appEnv)}.`,
      );
    }
  }
  if (android) {
    const json = JSON.parse(read(android));
    const packages = (json.client ?? []).map(
      (client) => client.client_info?.android_client_info?.package_name,
    );
    if (json.project_info?.project_id !== projectId || !packages.includes(androidPackage(appEnv))) {
      throw new Error(
        `${android} must be for project ${projectId} and package ${androidPackage(appEnv)}.`,
      );
    }
  }
  return { ios, android };
}

/**
 * Native Firebase is used only for push. Each platform is configured when its file exists,
 * so builds without these files still work, with push turned off.
 */
function withFirebaseMessaging(config) {
  const { withPlugins } = require('expo/config-plugins');
  const root = path.dirname(require.resolve('@react-native-firebase/app/package.json'));
  const ios = require(path.join(root, 'plugin/build/ios'));
  const android = require(path.join(root, 'plugin/build/android'));

  return withPlugins(config, [
    // The pods are always linked, and static frameworks need CocoaPods instead of SPM.
    [ios.withIosDisableSPM, { ios: { disableSPM: true } }],
    ...(config.ios?.googleServicesFile
      ? [ios.withFirebaseAppDelegate, ios.withIosGoogleServicesFile]
      : []),
    ...(config.android?.googleServicesFile
      ? [
          android.withBuildscriptDependency,
          android.withApplyGoogleServicesPlugin,
          android.withCopyAndroidGoogleServices,
          '@react-native-firebase/messaging',
        ]
      : []),
  ]);
}

module.exports = ({ config }) => {
  const appEnv = resolveAppEnv();
  const apiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL ?? 'https://example.invalid/v1';
  // Linked EAS project: @ascentia-labs/godwit-client-ios
  const easProjectId =
    process.env.EAS_PROJECT_ID ||
    (config && config.extra && config.extra.eas && config.extra.eas.projectId) ||
    'cdbe68dc-e1dc-478b-b230-19171169ede8';

  const firebaseProjectId =
    process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID?.trim() || 'debug-godwit-3bd83';
  const firebaseAuthDomain =
    process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim() || `${firebaseProjectId}.firebaseapp.com`;
  const firebaseLinkHosts = Array.from(
    new Set([
      firebaseAuthDomain,
      `${firebaseProjectId}.firebaseapp.com`,
      `${firebaseProjectId}.web.app`,
    ]),
  );

  // Android App Links so Gmail "tap sign-in" opens this APK (Firebase email-link / Hosting URL).
  const firebaseAuthIntentFilters = firebaseLinkHosts.map((host) => ({
    action: 'VIEW',
    autoVerify: true,
    category: ['BROWSABLE', 'DEFAULT'],
    data: [
      {
        scheme: 'https',
        host,
        pathPrefix: '/__/auth',
      },
      {
        scheme: 'https',
        host,
        pathPrefix: '/finishSignIn',
      },
    ],
  }));

  const googleServices = resolveGoogleServices(appEnv, firebaseProjectId);

  return {
    ...config,
    name: 'Godwit',
    slug: 'godwit-client-ios',
    scheme: 'godwit',
    version: '1.0.0',
    orientation: 'portrait',
    userInterfaceStyle: 'light',
    platforms: ['ios', 'android'],
    /** Home-screen / store icon — Godwit bird + key mark */
    icon: './assets/icon.png',
    ios: {
      supportsTablet: false,
      bundleIdentifier: iosBundleIdentifier(appEnv),
      usesAppleSignIn: true,
      ...(googleServices.ios ? { googleServicesFile: googleServices.ios } : {}),
      associatedDomains: firebaseLinkHosts.map((host) => `applinks:${host}`),
      infoPlist: {
        CFBundleDisplayName: 'Godwit',
        ITSAppUsesNonExemptEncryption: false,
        NSPhotoLibraryUsageDescription:
          'Godwit needs access to your photo library so you can attach images to messages and upload travel documents.',
        NSCameraUsageDescription:
          'Godwit needs camera access so you can capture photos for message attachments and document uploads.',
      },
    },
    android: {
      package: androidPackage(appEnv),
      ...(googleServices.android ? { googleServicesFile: googleServices.android } : {}),
      /** Launcher label under the icon */
      label: 'Godwit',
      adaptiveIcon: {
        foregroundImage: './assets/android-icon-foreground.png',
        backgroundImage: './assets/android-icon-background.png',
        backgroundColor: '#1B2915',
      },
      softwareKeyboardLayoutMode: 'resize',
      intentFilters: [
        ...firebaseAuthIntentFilters,
        {
          action: 'VIEW',
          category: ['BROWSABLE', 'DEFAULT'],
          data: [{ scheme: 'godwit' }],
        },
      ],
    },
    experiments: {
      typedRoutes: true,
    },
    plugins: [
      'expo-router',
      'expo-secure-store',
      'expo-apple-authentication',
      'expo-font',
      'expo-image',
      'expo-sharing',
      [
        'expo-build-properties',
        {
          ios: {
            useFrameworks: 'static',
          },
          android: {
            minSdkVersion: 24,
          },
        },
      ],
      [
        'expo-image-picker',
        {
          photosPermission:
            'Godwit needs access to your photo library so you can attach images to messages and upload travel documents.',
          cameraPermission:
            'Godwit needs camera access so you can capture photos for message attachments and document uploads.',
        },
      ],
      'expo-notifications',
      withFirebaseMessaging,
      [
        'expo-splash-screen',
        {
          image: './assets/splash-icon.png',
          resizeMode: 'contain',
          backgroundColor: '#EDECEA',
        },
      ],
    ],
    extra: {
      ...(config && typeof config.extra === 'object' && config.extra ? config.extra : {}),
      appEnv,
      apiBaseUrl,
      eas: {
        projectId: easProjectId,
      },
      router: {},
    },
  };
};
