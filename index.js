#!/usr/bin/env node

const sharp = require("sharp");
const fs = require("fs");
const path = require("path");

const ICONS = [
  { name: "icon.png", size: 1024, fit: "cover", background: { r: 0, g: 0, b: 0, alpha: 0 }, desc: "iOS & general app icon" },
  { name: "adaptive-icon.png", size: 1024, fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 }, padding: true, desc: "Android adaptive icon foreground" },
  { name: "favicon.png", size: 48, fit: "cover", background: { r: 0, g: 0, b: 0, alpha: 0 }, desc: "Web favicon" },
  { name: "splash-icon.png", size: 200, fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 }, desc: "Splash screen icon" },
];

async function main() {
  const inputPath = process.argv[2];

  if (!inputPath) {
    console.log("Usage: npx add-expo-icon <path-to-image>");
    console.log("  Image must be at least 500x500 pixels (PNG or JPEG)");
    process.exit(1);
  }

  const resolvedInput = path.resolve(inputPath);

  if (!fs.existsSync(resolvedInput)) {
    console.error(`Error: File not found: ${resolvedInput}`);
    process.exit(1);
  }

  // Validate image
  let metadata;
  try {
    metadata = await sharp(resolvedInput).metadata();
  } catch {
    console.error("Error: Could not read image. Ensure it is a valid PNG or JPEG.");
    process.exit(1);
  }

  if (!["png", "jpeg", "jpg"].includes(metadata.format)) {
    console.error(`Error: Unsupported format "${metadata.format}". Use PNG or JPEG.`);
    process.exit(1);
  }

  if (metadata.width < 500 || metadata.height < 500) {
    console.error(`Error: Image is ${metadata.width}x${metadata.height}. Minimum is 500x500.`);
    process.exit(1);
  }

  // Detect Expo project
  const cwd = process.cwd();
  const hasAppJson = fs.existsSync(path.join(cwd, "app.json"));
  const hasAppConfig = fs.existsSync(path.join(cwd, "app.config.ts")) || fs.existsSync(path.join(cwd, "app.config.js"));

  if (hasAppJson) {
    try {
      const appJson = JSON.parse(fs.readFileSync(path.join(cwd, "app.json"), "utf-8"));
      if (!appJson.expo) {
        console.warn("Warning: app.json found but missing \"expo\" key. Proceeding anyway.");
      }
    } catch {
      console.warn("Warning: Could not parse app.json. Proceeding anyway.");
    }
  } else if (!hasAppConfig) {
    console.warn("Warning: No app.json or app.config.ts/js found. Are you in an Expo project?");
  }

  // Extract color from pixel at position (10,10)
  const { data: pixel } = await sharp(resolvedInput)
    .extract({ left: 9, top: 9, width: 1, height: 1 })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const dominantColor = `#${pixel[0].toString(16).padStart(2, "0")}${pixel[1].toString(16).padStart(2, "0")}${pixel[2].toString(16).padStart(2, "0")}`;
  console.log(`Dominant color: ${dominantColor}\n`);

  // Create output directory
  const outDir = path.join(cwd, "assets", "images");
  fs.mkdirSync(outDir, { recursive: true });

  // Generate icons
  console.log(`\nSource: ${resolvedInput} (${metadata.width}x${metadata.height} ${metadata.format})\n`);

  await Promise.all(
    ICONS.map(async (icon) => {
      const outPath = path.join(outDir, icon.name);
      if (icon.padding) {
        // Android adaptive icons: place icon within safe zone (~72% of canvas)
        const innerSize = Math.round(icon.size * 0.72);
        const foreground = await sharp(resolvedInput)
          .resize(innerSize, innerSize, { fit: "contain", background: icon.background })
          .png()
          .toBuffer();
        await sharp({
          create: { width: icon.size, height: icon.size, channels: 4, background: icon.background },
        })
          .composite([{ input: foreground, gravity: "centre" }])
          .png()
          .toFile(outPath);
      } else {
        await sharp(resolvedInput)
          .resize(icon.size, icon.size, {
            fit: icon.fit,
            background: icon.background,
          })
          .png()
          .toFile(outPath);
      }
      console.log(`  ✓ ${icon.name} (${icon.size}x${icon.size}) — ${icon.desc}`);
    })
  );

  // Remove old android-icon-* files
  const oldFiles = fs.readdirSync(outDir).filter((f) => f.startsWith("android-icon-"));
  for (const f of oldFiles) {
    fs.unlinkSync(path.join(outDir, f));
    console.log(`  ✗ ${f} (removed — replaced by adaptive-icon.png)`);
  }

  console.log(`\nAll icons saved to assets/images/\n`);

  // Update app.json if it exists and has expo key
  const appJsonPath = path.join(cwd, "app.json");
  if (hasAppJson) {
    try {
      const raw = fs.readFileSync(appJsonPath, "utf-8");
      const appJson = JSON.parse(raw);

      if (appJson.expo) {
        const expo = appJson.expo;
        let changed = false;

        // expo.icon
        expo.icon = "./assets/images/icon.png";
        changed = true;

        // expo.android.adaptiveIcon — clean slate (remove backgroundImage, monochromeImage)
        if (!expo.android) expo.android = {};
        expo.android.adaptiveIcon = {
          foregroundImage: "./assets/images/adaptive-icon.png",
          backgroundColor: dominantColor,
        };

        // expo.web.favicon
        if (!expo.web) expo.web = {};
        expo.web.favicon = "./assets/images/favicon.png";

        // expo-splash-screen plugin
        if (Array.isArray(expo.plugins)) {
          const splashIdx = expo.plugins.findIndex(
            (p) => Array.isArray(p) && p[0] === "expo-splash-screen"
          );
          if (splashIdx !== -1) {
            expo.plugins[splashIdx][1] = {
              image: "./assets/images/splash-icon.png",
              imageWidth: 200,
              resizeMode: "contain",
              backgroundColor: dominantColor,
            };
          }
        }

        // Legacy expo.splash (if present)
        if (expo.splash) {
          expo.splash.image = "./assets/images/splash-icon.png";
          expo.splash.backgroundColor = dominantColor;
        }

        fs.writeFileSync(appJsonPath, JSON.stringify(appJson, null, 2) + "\n");
        console.log("  ✓ app.json updated with icon paths\n");
      }
    } catch (err) {
      console.warn(`Warning: Could not update app.json: ${err.message}`);
    }
  } else {
    console.log("Tip: No app.json found. Add these paths to your Expo config:\n");
    console.log(`  "icon": "./assets/images/icon.png"`);
    console.log(`  "android.adaptiveIcon.foregroundImage": "./assets/images/adaptive-icon.png"`);
    console.log(`  "web.favicon": "./assets/images/favicon.png"`);
    console.log(`  "splash.image": "./assets/images/splash-icon.png"\n`);
  }
}

main().catch((err) => {
  console.error("Unexpected error:", err.message);
  process.exit(1);
});
