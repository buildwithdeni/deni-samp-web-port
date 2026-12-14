#!/usr/bin/env python3
"""Upload the two asset directories to Cloudflare; credentials stay in memory."""
import argparse
import getpass
import json
import os
from pathlib import Path
import shutil
import subprocess
from http.server import HTTPServer, BaseHTTPRequestHandler
import secrets
import time
from urllib.parse import parse_qs

def browser_credentials():
    """One-use loopback form transfers credentials without terminal echo or disk storage."""
    nonce = secrets.token_urlsafe(24)
    received = {}
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass
        def do_GET(self):
            if self.path != '/' + nonce:
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Security-Policy', "default-src 'none'; form-action 'self'; frame-ancestors 'none'")
            self.end_headers()
            self.wfile.write(b'<!doctype html><title>DeniSAMP Cloudflare upload</title><h1>Cloudflare asset upload</h1><p>Keys stay in memory on this computer and authenticate only against Cloudflare R2.</p><form method="post"><label>Access Key ID <input name="key" type="password" required autocomplete="off"></label><label>Secret Access Key <input name="secret" type="password" required autocomplete="off"></label><button>Start upload</button></form>')
        def do_POST(self):
            expected = 'http://127.0.0.1:' + str(self.server.server_port)
            if self.path != '/' + nonce or self.headers.get('Origin') != expected:
                self.send_error(403)
                return
            length = int(self.headers.get('Content-Length', '0'))
            if length <= 0 or length > 2048:
                self.send_error(400)
                return
            data = parse_qs(self.rfile.read(length).decode())
            key, secret = data.get('key', [''])[0], data.get('secret', [''])[0]
            if len(key) != 32 or len(secret) != 64:
                self.send_error(400)
                return
            received.update(key=key, secret=secret)
            self.send_response(200)
            self.send_header('Content-Type', 'text/plain')
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(b'Credentials received. Upload progress is in the CLI. You can close this page.')
    with HTTPServer(('127.0.0.1', 0), Handler) as server:
        server.timeout = 1
        print(f'LOCAL_AUTH_URL=http://127.0.0.1:{server.server_port}/{nonce}', flush=True)
        deadline = time.monotonic() + 300
        while not received and time.monotonic() < deadline:
            server.handle_request()
    if not received:
        raise SystemExit('No credentials received; nothing uploaded.')
    return received['key'], received['secret']

ROOT = Path(__file__).resolve().parents[1] / 'public'
BUCKET = 'denisamp-assets'
ENDPOINT = 'https://a13757fb80dd6665987ee4b09dc57c5f.r2.cloudflarestorage.com'

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--pack', help='Upload only this pack ID under public/packs (fonts and other packs are untouched)')
    parser.add_argument('--preview', action='store_true', help='List totals without authentication or upload')
    parser.add_argument('--browser-auth', action='store_true', help='Receive credentials through a one-use loopback form')
    args = parser.parse_args()
    if args.pack and (not args.pack.replace('-', '').replace('_', '').isalnum() or len(args.pack)>80):
        raise SystemExit('Invalid pack ID.')
    folders = ('packs/' + args.pack,) if args.pack else ('packs', 'fonts')
    files = {}
    for folder in folders:
        base = ROOT / folder
        if not base.is_dir():
            raise SystemExit(f'Missing asset folder: {base}')
        for path in base.rglob('*'):
            if path.is_symlink():
                raise SystemExit(f'Symlinks are not allowed: {path}')
            if path.is_file() and path.name != '.DS_Store':
                files[path.relative_to(ROOT).as_posix()] = path.stat().st_size
    print(f'Cloudflare R2: {len(files):,} files, {sum(files.values()) / 1024**3:.2f} GiB to {BUCKET}', flush=True)
    if args.preview:
        return
    executable = shutil.which('aws')
    if not executable:
        raise SystemExit('Install the AWS CLI (used here only for Cloudflare’s S3-compatible API).')
    env = {**os.environ, 'AWS_DEFAULT_REGION': 'auto', 'AWS_EC2_METADATA_DISABLED': 'true',
           'AWS_PAGER': '', 'AWS_REQUEST_CHECKSUM_CALCULATION': 'when_required',
           'AWS_RESPONSE_CHECKSUM_VALIDATION': 'when_required'}
    if args.browser_auth:
        key, secret = browser_credentials()
    else:
        key = getpass.getpass('Cloudflare R2 Access Key ID (hidden): ')
        secret = getpass.getpass('Cloudflare R2 Secret Access Key (hidden): ')
    env['AWS_ACCESS_KEY_ID'] = key
    env['AWS_SECRET_ACCESS_KEY'] = secret
    env.pop('AWS_SESSION_TOKEN', None)
    common = [executable, '--endpoint-url', ENDPOINT]
    for folder in folders:
        print(f'Uploading {folder}/ …', flush=True)
        subprocess.run(common + ['s3', 'sync', str(ROOT / folder), f's3://{BUCKET}/{folder}/',
                       '--no-follow-symlinks', '--exclude', '.DS_Store', '--only-show-errors',
                       '--cache-control', 'public,max-age=31536000,immutable'], env=env, check=True)
    print('Verifying remote file names and sizes …', flush=True)
    result = subprocess.run(common + ['s3api', 'list-objects-v2', '--bucket', BUCKET, '--output', 'json'],
                            env=env, check=True, capture_output=True, text=True)
    remote = {item['Key']: item['Size'] for item in json.loads(result.stdout).get('Contents', [])}
    missing = [key for key, size in files.items() if remote.get(key) != size]
    if missing:
        raise SystemExit(f'Upload verification failed for {len(missing)} files. Run again to resume.')
    print(f'VERIFIED: all {len(files):,} asset files are in Cloudflare R2.', flush=True)

if __name__ == '__main__':
    main()
