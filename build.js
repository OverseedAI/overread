import { mkdir, copyFile } from "node:fs/promises";
import sharp from "sharp";
await mkdir("dist/vendor", { recursive: true });
for (const name of "manifest.json popup.html popup.js voice-picker.js popup.css background.js content.js audio.js offscreen.html options.html options.js player.js ui.css reader.js reader.html reader.css realtime.js pricing.js timing.js icon.svg".split(
  " ",
))
  await copyFile(name, "dist/" + name);
for (const name of ["pdf", "pdf.worker"])
  await copyFile(
    "node_modules/pdfjs-dist/build/" + name + ".min.mjs",
    "dist/vendor/" + name + ".mjs",
  );
await copyFile(
  "node_modules/pdf-lib/dist/pdf-lib.min.js",
  "dist/vendor/pdf-lib.min.js",
);
for (const name of ["pdf-lib", "pdfjs-dist"])
  await copyFile(
    "node_modules/" + name + (name === "pdf-lib" ? "/LICENSE.md" : "/LICENSE"),
    "dist/vendor/" + name + ".LICENSE",
  );
for (const n of [16, 48, 128])
  await sharp("icon.svg", { density: 384 })
    .resize(n, n)
    .png()
    .toFile("dist/" + n + ".png");
