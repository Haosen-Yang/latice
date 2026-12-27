"""WSL side of package-android.ps1. Unpack Ubuntu's open-source tools under .verify only."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import os
from pathlib import Path
import re
import subprocess
import sys
from zipfile import ZipFile, ZIP_STORED, ZIP_DEFLATED

ROOT = Path('.verify/android-tools').resolve()
ROOT.mkdir(parents=True, exist_ok=True)
KIT = ROOT / 'ubuntu'
WORK = Path('.verify/android-build')
DIST = ROOT / 'out'
DIST.mkdir(exist_ok=True)
JARS = KIT / 'usr/share/java'
AAPT2 = ROOT / 'aapt2-latice'


def fetch(url, dest, expected):
    def valid(path):
        return path.is_file() and sha256(path.read_bytes()).hexdigest() == expected

    if valid(dest):
        return
    part = dest.with_suffix('.part')
    subprocess.run(['curl', '-fsSL', '--retry', '2', '--max-time', '160', '-o', part, url], check=True)
    if not valid(part):
        raise RuntimeError('SHA256 mismatch: ' + dest.name)
    part.replace(dest)


def package(name):
    # Local apt metadata is authenticated by the distro. Do not run package maintainer scripts.
    records = subprocess.check_output(['apt-cache', 'show', name], text=True)
    fields = dict(line.split(': ', 1) for line in records.split('\n\n')[0].splitlines() if ': ' in line and not line.startswith(' '))
    dest = ROOT / (name + '.deb')
    fetch('https://archive.ubuntu.com/ubuntu/' + fields['Filename'], dest, fields['SHA256'])
    return dest


def run(tool, *args, capture=False):
    env = dict(os.environ)
    libs = KIT / 'usr/lib/x86_64-linux-gnu'
    env['LD_LIBRARY_PATH'] = ':'.join(map(str, [libs / 'android', libs, libs.parent]))
    return subprocess.run([KIT / 'usr/bin' / tool, *args], check=True, env=env, stdout=subprocess.PIPE if capture else None)


def setup():
    packages = ('android-liblog android-libbase android-libbacktrace android-libcutils android-libutils '
                'android-libziparchive android-libandroidfw libprotobuf32t64 android-libaapt libzopfli1 '
                'aapt zipalign libandroid-23-java apksigner libapksig-java').split()
    with ThreadPoolExecutor(max_workers=6) as pool:
        downloads = list(pool.map(package, packages))
    for archive in downloads:
        subprocess.run(['dpkg-deb', '-x', archive, KIT], check=True)
    fetch('https://dl.google.com/dl/android/maven2/com/android/tools/r8/8.9.35/r8-8.9.35.jar', ROOT / 'r8.jar',
          '204b2fc2b0f4e888dc0ef748b58090def1bf4185068d36abbb94841dbc7107a8')
    run('aapt', 'version')
    (ROOT / 'tools.ready').write_text('android-23,d8-8.9.35\n')


def resources():
    (DIST / 'gen').mkdir(exist_ok=True)
    if not (ROOT / 'tools.ready').is_file():
        setup()
    # Use the target SDK's framework for both bytecode and manifest attributes
    # (mediaPlayback and the predictive back dispatcher).
    sdk = ROOT / 'android-35.jar'
    digest = '4566663c3876e022b4fa4ced8c8697c4ab1688267f090114fd92d027b32e619b'
    if not sdk.exists() or sha256(sdk.read_bytes()).hexdigest() != digest:
        archive = ROOT / 'platform-35_r02.zip'
        fetch('https://dl.google.com/android/repository/' + archive.name, archive,
              '0988cacad01b38a18a47bac14a0695f246bc76c1b06c0eeb8eb0dc825ab0c8e0')
        with ZipFile(archive) as platform:
            jar = platform.read('android-35/android.jar')
        if sha256(jar).hexdigest() != digest:
            raise RuntimeError('Invalid Android 35 platform jar')
        sdk.write_bytes(jar)
    if not (WORK / 'assets/www/index.html').is_file():
        raise FileNotFoundError('Build web assets before packaging the APK.')
    archive = ROOT / 'aapt2-latice.jar'
    fetch('https://dl.google.com/dl/android/maven2/com/android/tools/build/aapt2/8.7.3-12006047/aapt2-8.7.3-12006047-linux.jar', archive,
          '028916a040b58f34c9c89984e1bc48f8da6581662014f2b66391860def8b9c36')
    with ZipFile(archive) as tools:
        AAPT2.write_bytes(tools.read('aapt2'))
    AAPT2.chmod(0o755)
    subprocess.run([AAPT2, 'compile', '--dir', 'android/res', '-o', DIST / 'compiled.zip'], check=True)
    subprocess.run([AAPT2, 'link', '--manifest', 'android/AndroidManifest.xml', '-I', sdk,
                    '--java', DIST / 'gen', '-o', DIST / 'resources.apk', DIST / 'compiled.zip'], check=True)


def assets():
    for path in sorted((WORK / 'assets/www').rglob('*')):
        if path.is_symlink() or path.name.startswith('.') or path.suffix.lower() in (
            '.key', '.jks', '.pfx', '.p12', '.pem', '.dpapi', '.keystore'):
            raise ValueError('Unexpected private file in web assets: ' + path.name)
        if path.is_file():
            yield path, path.relative_to(WORK).as_posix()


def assemble():
    # Store the resource table uncompressed and align it for Android 11+.
    with ZipFile(DIST / 'resources.apk') as res, ZipFile(DIST / 'raw.apk', 'w') as apk:
        for entry in res.namelist():
            apk.writestr(entry, res.read(entry), ZIP_STORED)
        apk.write(DIST / 'classes.dex', 'classes.dex', ZIP_STORED)
        for path, name in assets():
            # Avoid a second decompression step in AssetManager when opening
            # an already-compressed font, cover or offline language engine.
            if path.suffix.lower() in ('.woff2', '.gz', '.epub', '.png', '.webp', '.jpg'):
                apk.write(path, name, ZIP_STORED)
            else:
                apk.write(path, name, ZIP_DEFLATED, compresslevel=6)
    run('zipalign', '-f', '4', DIST / 'raw.apk', DIST / 'aligned.apk')


def verify():
    path = DIST / 'signed.apk'
    run('zipalign', '-c', '4', path)
    data = subprocess.check_output([AAPT2, 'dump', 'badging', path], text=True)
    for wanted in ("package: name='app.latice.reader'", "minSdkVersion:'26'", "targetSdkVersion:'35'",
                   "launchable-activity: name='app.latice.reader.MainActivity'"):
        if wanted not in data:
            raise RuntimeError('APK manifest check failed: ' + wanted)
    if 'application-debuggable' in data:
        raise RuntimeError('The release APK must not be debuggable.')
    with ZipFile(path) as apk:
        if len(set(apk.namelist())) != len(apk.namelist()) or apk.getinfo('resources.arsc').compress_type != ZIP_STORED:
            raise RuntimeError('APK file layout check failed.')
        if not apk.read('classes.dex').startswith(b'dex\n') or not any(name.endswith('.RSA') for name in apk.namelist()):
            raise RuntimeError('Missing DEX or v1 signature.')
        names = set()
        for file, name in assets():
            if apk.read(name) != file.read_bytes():
                raise RuntimeError('Web resource mismatch: ' + name)
            names.add(name)
        if names != {name for name in apk.namelist() if name.startswith('assets/')}:
            raise RuntimeError('Unexpected app assets.')
    print(data.splitlines()[0])
    print('Verified activity, min API 26, target API 35, alignment, DEX and', len(names), 'identical offline resources.')


if __name__ == '__main__':
    if sys.argv[1:] == ['setup']:
        setup()
    elif len(sys.argv) == 3 and re.fullmatch('[a-f0-9]{8}', sys.argv[2]):
        DIST = DIST / sys.argv[2]
        DIST.mkdir(exist_ok=True)
        {'resources': resources, 'assemble': assemble, 'verify': verify}[sys.argv[1]]()
    else:
        raise SystemExit('Use scripts/package-android.ps1')
