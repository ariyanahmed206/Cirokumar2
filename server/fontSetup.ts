import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function resolveBundledFontsDir(): string | null {
  const candidates: string[] = [
    path.resolve(process.cwd(), 'server', 'fonts'),
  ];

  try {
    const thisDir = path.dirname(fileURLToPath(import.meta.url));
    candidates.push(path.resolve(thisDir, 'fonts'));
  } catch {
    // ignore if import.meta.url is unavailable in bundled CJS
  }

  // Standard Vercel / AWS Lambda task root
  candidates.push('/var/task/server/fonts');

  for (const dir of candidates) {
    try {
      if (fs.existsSync(dir) && fs.existsSync(path.join(dir, 'NotoSansBengali-Regular.ttf'))) {
        return dir;
      }
    } catch {
      // ignore inaccessible candidate path
    }
  }
  return null;
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function ensureBundledFontconfig(): string | null {
  try {
    const fontsDir = resolveBundledFontsDir();
    if (!fontsDir) return null;

    const fcDir = '/tmp/cksb-fontconfig';
    const cacheDir = path.join(fcDir, 'cache');
    const confPath = path.join(fcDir, 'fonts.conf');

    fs.mkdirSync(cacheDir, { recursive: true });

    const confXml = `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig>
  <dir>${escapeXmlAttr(fontsDir)}</dir>
  <cachedir>${escapeXmlAttr(cacheDir)}</cachedir>
  <alias>
    <family>serif</family>
    <prefer>
      <family>Noto Serif Bengali</family>
      <family>Noto Serif</family>
    </prefer>
  </alias>
  <alias>
    <family>sans-serif</family>
    <prefer>
      <family>Noto Sans Bengali</family>
      <family>Noto Sans</family>
    </prefer>
  </alias>
  <alias>
    <family>Noto Serif Bengali</family>
    <default><family>Noto Serif</family></default>
  </alias>
  <alias>
    <family>Noto Sans Bengali</family>
    <default><family>Noto Sans</family></default>
  </alias>
</fontconfig>
`;

    if (!fs.existsSync(confPath) || fs.readFileSync(confPath, 'utf8') !== confXml) {
      fs.writeFileSync(confPath, confXml, 'utf8');
    }

    process.env.FONTCONFIG_FILE = confPath;
    process.env.FONTCONFIG_PATH = fcDir;
    return confPath;
  } catch (err) {
    console.error('Bundled fontconfig setup failed:', err);
    return null;
  }
}

// Configure fontconfig immediately on module load (must run before `sharp` renders SVG text)
ensureBundledFontconfig();
