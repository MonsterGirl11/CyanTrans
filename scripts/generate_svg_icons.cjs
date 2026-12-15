'use strict';

/**
 * Render the hand-authored app-icon.svg to native PNG/ICO/ICNS assets.
 *
 * No image-generation model is involved. SVG is rasterized with sharp, then
 * packed into Windows ICO entries and an ICNS container with PNG entries.
 */
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');
const pngToIcoModule = require('png-to-ico');
const pngToIco = pngToIcoModule.default || pngToIcoModule;

const ROOT = path.resolve(__dirname, '..');
const ASSETS = path.join(ROOT, 'assets');
const BUILD = path.join(ROOT, 'build');
const SVG = path.join(ASSETS, 'app-icon.svg');
const TRAY_SVG = path.join(ASSETS, 'app-icon-tray.svg');
const ICNS_TYPES = [
  ['ic07', 128],
  ['ic08', 256],
  ['ic09', 512],
  ['ic10', 1024],
];

function writeIcns(entries, output) {
  let body = Buffer.alloc(0);
  for (const [type, data] of entries) {
    const header = Buffer.alloc(8);
    header.write(type, 0, 4, 'ascii');
    header.writeUInt32BE(data.length + 8, 4);
    body = Buffer.concat([body, header, data]);
  }
  const header = Buffer.alloc(8);
  header.write('icns', 0, 4, 'ascii');
  header.writeUInt32BE(body.length + 8, 4);
  fs.writeFileSync(output, Buffer.concat([header, body]));
}

async function main() {
  if (!fs.existsSync(SVG)) throw new Error(`Missing SVG: ${SVG}`);
  fs.mkdirSync(ASSETS, { recursive: true });
  fs.mkdirSync(BUILD, { recursive: true });
  const svg = fs.readFileSync(SVG);
  const master = await sharp(svg, { density: 384 })
    .resize(1024, 1024, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();

  const pngPath = path.join(ASSETS, 'cyantrans.png');
  fs.writeFileSync(pngPath, master);
  fs.writeFileSync(path.join(ROOT, 'app-icon.png'), master);
  fs.writeFileSync(path.join(ASSETS, 'app-icon.png'), master);
  fs.writeFileSync(path.join(BUILD, 'icon.png'), master);

  const tray = await sharp(fs.readFileSync(TRAY_SVG), { density: 256 }).resize(128, 128).png().toBuffer();
  fs.writeFileSync(path.join(ASSETS, 'cyantrans-tray.png'), tray);
  fs.writeFileSync(
    path.join(ASSETS, 'cyantrans-tray-32.png'),
    await sharp(fs.readFileSync(TRAY_SVG), { density: 128 }).resize(32, 32).png().toBuffer(),
  );

  const icoSizes = [16, 24, 32, 48, 64, 128, 256];
  const icoBuffers = [];
  for (const size of icoSizes) {
    icoBuffers.push(await sharp(master).resize(size, size, { fit: 'contain' }).png().toBuffer());
  }
  const ico = await pngToIco(icoBuffers);
  fs.writeFileSync(path.join(ASSETS, 'cyantrans.ico'), ico);
  fs.writeFileSync(path.join(ASSETS, 'cyantrans-app.ico'), ico);
  fs.writeFileSync(path.join(ASSETS, 'app-icon.ico'), ico);
  fs.writeFileSync(path.join(BUILD, 'icon.ico'), ico);

  const icns = [];
  for (const [type, size] of ICNS_TYPES) {
    icns.push([type, await sharp(master).resize(size, size, { fit: 'contain' }).png().toBuffer()]);
  }
  const icnsPath = path.join(ASSETS, 'cyantrans.icns');
  writeIcns(icns, icnsPath);
  fs.copyFileSync(icnsPath, path.join(BUILD, 'icon.icns'));

  console.log(`svg: ${SVG}`);
  console.log(`master: ${pngPath} (${master.length} bytes)`);
  console.log(`ico: ${path.join(BUILD, 'icon.ico')} (${ico.length} bytes)`);
  console.log(`icns: ${icnsPath}`);
  console.log(`tray: ${path.join(ASSETS, 'cyantrans-tray.png')}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
