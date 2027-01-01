# Glowcut

Glowcut is a video editor by Lewe Tech Oy for phones, computers and web browsers.

Website and browser version: https://lewetech.info/glowcut/ (mirror: https://lewetechcompany-netizen.github.io/glowcut/)

| Folder | What it is |
|---|---|
| `docs/` | The website in 22 languages, the privacy policy and terms, and the editor itself in `docs/app/`. Published with GitHub Pages. Generated from the private `glowcut-app` repository (`site/build.py`); do not edit by hand. |
| `mobile/` | Android and iOS apps (Capacitor). They package the editor from `docs/app/`. |
| `desktop/` | Windows, macOS and Linux app (Electron). It packages the editor from `docs/app/`. |
| `.github/workflows/build.yml` | Builds every package, starts each one to check it, publishes test builds under Releases and writes the results to the `ci-results` branch. |

## Building locally

```sh
cd desktop && npm ci && npm start          # run the desktop app
cd desktop && npm run dist                 # build an installer for this computer
cd mobile && npm ci && npm run sync        # copy the editor into the Android and iOS projects (needs Node 24)
cd mobile/android && ./gradlew bundleRelease   # unsigned bundle for Google Play; sign it with the upload key
```

The Android bundle from the pipeline is unsigned. Sign it with the Lewe Tech upload key before uploading it to Google Play.
