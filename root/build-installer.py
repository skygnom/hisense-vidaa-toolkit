#!/usr/bin/env python3
import argparse
import io
import tarfile
import tempfile
from pathlib import Path

CONTROL = '''Package: re.installer
Version: 1.0.4
Architecture: mtk9618
AppId: re.installer
AppName: re.installer
Section: ns
Priority: optional
Maintainer: community
Description: root dropbear and background-app cleanup for Hisense Q0924
Format: 1
Persistent: false
PackageType: Entry
Userid: 0:0
Installed-Size: 1500
'''


def member(tar, name, data, mode):
    info = tarfile.TarInfo(name)
    info.size = len(data)
    info.mode = mode
    info.mtime = 0
    tar.addfile(info, io.BytesIO(data))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--bin-dir', required=True, type=Path)
    parser.add_argument('--public-key', required=True, type=Path)
    parser.add_argument('--output', required=True, type=Path)
    parser.add_argument('--postinst', type=Path, default=Path(__file__).with_name('postinst'))
    args = parser.parse_args()
    for name in ('dropbear-root', 'dropbearkey'):
        path = args.bin_dir / name
        if not path.is_file():
            raise SystemExit(f'missing binary: {path}')
    postinst = args.postinst.read_bytes()
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        control_io = io.BytesIO()
        with tarfile.open(fileobj=control_io, mode='w:gz') as tar:
            member(tar, './control', CONTROL.encode(), 0o644)
            member(tar, './postinst', postinst, 0o755)
        data_io = io.BytesIO()
        with tarfile.open(fileobj=data_io, mode='w:gz') as tar:
            for name in ('dropbear-root', 'dropbearkey'):
                member(tar, './APPS/.re_sshd/' + name, (args.bin_dir / name).read_bytes(), 0o755)
            member(tar, './APPS/.re_sshd/authorized_keys', args.public_key.read_bytes().strip() + b'\n', 0o600)
        parts = {
            'debian-binary': b'2.0\n',
            'control.tar.gz': control_io.getvalue(),
            'data.tar.gz': data_io.getvalue(),
        }
        for name, data in parts.items():
            (tmp / name).write_bytes(data)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        import subprocess
        subprocess.run(['ar', 'rc', str(args.output.resolve()), 'debian-binary', 'control.tar.gz', 'data.tar.gz'], cwd=tmp, check=True)
    print(args.output, args.output.stat().st_size)


if __name__ == '__main__':
    main()
