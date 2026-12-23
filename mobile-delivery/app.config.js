const fs = require("fs");
const path = require("path");

// Push needs Firebase's google-services.json for com.eatiefy.delivery. Until it is
// added (see CONVERSION_CHECKLIST.md), the app builds without FCM.
const googleServicesFile = fs.existsSync(path.join(__dirname, "google-services.json"))
  ? "./google-services.json"
  : undefined;

module.exports = {
  expo: {
    name: "Eatiefy Delivery",
    slug: "eatiefy-delivery",
    scheme: "eatiefy-delivery",
    version: "1.0.3",
    orientation: "portrait",
    icon: "./assets/icon.png",
    userInterfaceStyle: "automatic",
    android: {
      package: "com.eatiefy.delivery",
      versionCode: 6,
      adaptiveIcon: {
        foregroundImage: "./assets/android-icon-foreground.png",
        backgroundImage: "./assets/android-icon-background.png",
        backgroundColor: "#ffffff",
      },
      googleServicesFile,
      permissions: [
        "android.permission.ACCESS_COARSE_LOCATION",
        "android.permission.ACCESS_FINE_LOCATION",
        "android.permission.ACCESS_BACKGROUND_LOCATION",
        "android.permission.FOREGROUND_SERVICE",
        "android.permission.FOREGROUND_SERVICE_LOCATION",
        "android.permission.CAMERA",
        "android.permission.POST_NOTIFICATIONS",
        "android.permission.VIBRATE",
        // New-order card (modules/offer-alert): drawn over other apps, over the lock screen, and kept
        // alive by a short foreground service while it rings.
        "android.permission.SYSTEM_ALERT_WINDOW",
        "android.permission.USE_FULL_SCREEN_INTENT",
        "android.permission.WAKE_LOCK",
      ],
      blockedPermissions: ["android.permission.RECORD_AUDIO", "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK"],
    },
    plugins: [
      "../signing-plugin.js",
      [
        "expo-build-properties",
        {
          android: {
            // The SDK 58 template turns R8 on for release builds. R8 strips Room's generated
            // WorkDatabase_Impl (WorkManager, used by Firebase/expo-notifications) and the app
            // crashes at launch; Razorpay and other reflection-based SDKs need keep rules too.
            enableMinifyInReleaseBuilds: false,
            enableShrinkResourcesInReleaseBuilds: false,
          },
        },
      ],
      "expo-router",
      "expo-status-bar",
      "expo-secure-store",
      "expo-font",
      "expo-image",
      "expo-sharing",
      [
        "expo-splash-screen",
        {
          image: "./assets/splash-emblem.png",
          imageWidth: 288,
          resizeMode: "contain",
          backgroundColor: "#FFF4D6",
        },
      ],
      [
        "react-native-maps",
        { androidGoogleMapsApiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY },
      ],
      [
        "expo-location",
        {
          isAndroidBackgroundLocationEnabled: true,
          isAndroidForegroundServiceEnabled: true,
          androidForegroundServiceIcon: "./assets/notification-icon.png",
          locationWhenInUsePermission:
            "Eatiefy Delivery uses your location to receive nearby orders and share live tracking while you are online.",
        },
      ],
      [
        "expo-image-picker",
        { photosPermission: "Allow Eatiefy Delivery to choose photos for your documents.", cameraPermission: "Allow Eatiefy Delivery to take your selfie and document photos." },
      ],
      [
        "expo-notifications",
        {
          icon: "./assets/notification-icon.png",
          color: "#F2540B",
          defaultChannel: "default",
          sounds: ["./assets/sounds/delivery_alert.mp3"],
        },
      ],
      "@react-native-community/datetimepicker",
      // Background playback off: the ring only plays in the foreground (src/lib/ring.js), and the default
      // adds FOREGROUND_SERVICE_MEDIA_PLAYBACK + a mediaPlayback service that Play asks you to justify.
      ["expo-audio", { microphonePermission: false, recordAudioAndroid: false, enableBackgroundPlayback: false, enableBackgroundRecording: false }],
    ],
    experiments: {
      typedRoutes: false,
    },
  },
};
