#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""我的空间 - 前端增强代理（监听 8081）
  * /app.js、/style.css 由本代理提供（支持笔记粘贴图片、文件夹整理）
  * /api/note-media、/note-media/* 提供笔记图片上传与读取
  * /api/note-folders* 提供笔记文件夹存储
  * /items 及物品接口转发给「我的物品」应用（127.0.0.1:8080），替换原简单物品模块
  * 其余请求原样转发给后端 mylife（127.0.0.1:18082）
"""
import binascii
import http.client
import http.server
import json
import mimetypes
import os
import re
import socket
import socketserver
import sys
import threading
import time
import urllib.parse

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(os.path.dirname(BASE_DIR), 'data')
MEDIA_DIR = os.path.join(DATA_DIR, 'note-media')
FOLDERS_FILE = os.path.join(DATA_DIR, 'note-folders.json')
BALANCE_FILE = os.path.join(DATA_DIR, 'balance.json')

LISTEN_HOST = '0.0.0.0'
LISTEN_PORT = 8081
UPSTREAM_HOST = '127.0.0.1'
UPSTREAM_PORT = 18082

# 「我的物品」独立应用（原 8080）
WUPIN_HOST = '127.0.0.1'
WUPIN_PORT = 8080

# 返回「我的空间」的链接及样式，注入到 8081 下展示的我的物品页面
WUPIN_BACK_LINK = ('<div class="top-actions"><a class="btn btn-quiet mylife-back" href="/" '
                   'title="返回我的空间" style="text-decoration:none">← <span class="mb-long">我的空间</span></a>')
WUPIN_BACK_STYLE = ('<style>.mylife-back{text-decoration:none}'
                    '@media (max-width:560px){.mylife-back{padding:0 9px}.mylife-back .mb-long{display:none}}'
                    '</style></head>')

MAX_MEDIA_SIZE = 20 * 1024 * 1024
IMAGE_TYPES = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/gif': '.gif',
    'image/webp': '.webp',
    'image/bmp': '.bmp',
    'image/avif': '.avif',
}
EXT_MIME = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.bmp': 'image/bmp',
    '.avif': 'image/avif',
}
MEDIA_NAME_RE = re.compile(r'^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$')
NOTE_ID_RE = re.compile(r'^[A-Za-z0-9_-]{1,64}$')

_folders_lock = threading.Lock()
_balance_lock = threading.Lock()


class DirectHTTPConnection(http.client.HTTPConnection):
    """直连上游 IP。OpenWrt 精简版 Python 缺少 idna 编解码器，
    socket.getaddrinfo / create_connection 会抛 LookupError，这里直接 connect。"""

    def connect(self):
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect((self.host, self.port))


def ensure_dir(path):
    try:
        os.makedirs(path, exist_ok=True)
    except OSError:
        pass


def sniff_image_type(head):
    if head[:8] == b'\x89PNG\r\n\x1a\n':
        return 'image/png'
    if head[:3] == b'\xff\xd8\xff':
        return 'image/jpeg'
    if head[:6] in (b'GIF87a', b'GIF89a'):
        return 'image/gif'
    if head[:4] == b'RIFF' and head[8:12] == b'WEBP':
        return 'image/webp'
    if head[:2] == b'BM':
        return 'image/bmp'
    return ''


def is_wupin_api(path):
    """「我的物品」应用的接口路径（转发到 8080）"""
    if path in ('/api/tree', '/api/stats', '/api/export.csv'):
        return True
    if path == '/api/items' or path.startswith('/api/items/'):
        return True
    if path == '/api/nodes' or path.startswith('/api/nodes/'):
        return True
    if path.startswith('/api/photo/'):
        return True
    return False


def inject_wupin_back_link(html_bytes):
    """在我的物品页面顶部操作区加一个「← 我的空间」返回链接"""
    try:
        text = html_bytes.decode('utf-8')
    except UnicodeDecodeError:
        return html_bytes
    if 'mylife-back' in text:
        return html_bytes
    if '<div class="top-actions">' in text:
        text = text.replace('<div class="top-actions">', WUPIN_BACK_LINK, 1)
    if '</head>' in text:
        text = text.replace('</head>', WUPIN_BACK_STYLE, 1)
    return text.encode('utf-8')


def load_folders():
    try:
        with open(FOLDERS_FILE, 'r', encoding='utf-8') as f:
            data = json.load(f)
        folders = data.get('folders')
        note_folders = data.get('noteFolders')
        return {
            'folders': folders if isinstance(folders, list) else [],
            'noteFolders': note_folders if isinstance(note_folders, dict) else {},
        }
    except Exception:
        return {'folders': [], 'noteFolders': {}}


def save_folders(data):
    tmp = FOLDERS_FILE + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False)
    os.replace(tmp, FOLDERS_FILE)


def load_balance():
    try:
        with open(BALANCE_FILE, 'r', encoding='utf-8') as f:
            data = json.load(f)
        assets = data.get('assets')
        liabilities = data.get('liabilities')
        return {
            'assets': assets if isinstance(assets, list) else [],
            'liabilities': liabilities if isinstance(liabilities, list) else [],
        }
    except Exception:
        return {'assets': [], 'liabilities': []}


def save_balance(data):
    tmp = BALANCE_FILE + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False)
    os.replace(tmp, BALANCE_FILE)


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    server_version = 'mylife-web/1.0'

    def log_message(self, fmt, *args):
        # 保持安静，避免刷日志
        pass

    # ---------- helpers ----------
    def _path(self):
        return urllib.parse.urlsplit(self.path).path

    def _read_body(self):
        try:
            length = int(self.headers.get('Content-Length') or 0)
        except ValueError:
            length = 0
        if length <= 0:
            return b''
        if length > MAX_MEDIA_SIZE + 1024 * 1024:
            return None
        return self.rfile.read(length)

    def _write(self, data):
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _send_json(self, code, obj):
        data = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        if self.command != 'HEAD':
            self._write(data)

    def _send_bytes(self, code, data, ctype, cache='no-cache'):
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', cache)
        self.end_headers()
        if self.command != 'HEAD':
            self._write(data)

    def _send_static(self, path, ctype):
        try:
            with open(path, 'rb') as f:
                data = f.read()
        except OSError:
            self._send_json(404, {'error': '文件不存在'})
            return
        self._send_bytes(200, data, ctype, 'no-cache')

    # ---------- folders ----------
    def _handle_folders(self, method, path, body):
        if method == 'GET' and path == '/api/note-folders':
            with _folders_lock:
                data = load_folders()
            self._send_json(200, data)
            return

        if method == 'POST' and path == '/api/note-folders':
            try:
                payload = json.loads(body.decode('utf-8') or '{}')
            except Exception:
                self._send_json(400, {'error': '请求格式错误'})
                return
            name = str(payload.get('name') or '').strip()
            if not name:
                self._send_json(400, {'error': '请填写文件夹名称'})
                return
            if len(name) > 30:
                self._send_json(400, {'error': '文件夹名称最多 30 个字'})
                return
            with _folders_lock:
                data = load_folders()
                if any(f.get('name') == name for f in data['folders']):
                    self._send_json(409, {'error': '已存在同名文件夹'})
                    return
                fid = 'f' + binascii.hexlify(os.urandom(4)).decode('ascii')
                folder = {'id': fid, 'name': name}
                data['folders'].append(folder)
                save_folders(data)
            self._send_json(201, folder)
            return

        m = re.match(r'^/api/note-folders/note/([^/]+)$', path)
        if m and method == 'PUT':
            note_id = urllib.parse.unquote(m.group(1))
            if not NOTE_ID_RE.match(note_id):
                self._send_json(400, {'error': '笔记 ID 无效'})
                return
            try:
                payload = json.loads(body.decode('utf-8') or '{}')
            except Exception:
                self._send_json(400, {'error': '请求格式错误'})
                return
            folder_id = str(payload.get('folderId') or '')
            with _folders_lock:
                data = load_folders()
                if folder_id:
                    if not any(f.get('id') == folder_id for f in data['folders']):
                        self._send_json(404, {'error': '文件夹不存在'})
                        return
                    data['noteFolders'][note_id] = folder_id
                else:
                    data['noteFolders'].pop(note_id, None)
                save_folders(data)
            self._send_json(200, {'ok': True, 'noteId': note_id, 'folderId': folder_id})
            return

        m = re.match(r'^/api/note-folders/([^/]+)$', path)
        if m and method == 'PUT':
            fid = urllib.parse.unquote(m.group(1))
            try:
                payload = json.loads(body.decode('utf-8') or '{}')
            except Exception:
                self._send_json(400, {'error': '请求格式错误'})
                return
            name = str(payload.get('name') or '').strip()
            if not name:
                self._send_json(400, {'error': '请填写文件夹名称'})
                return
            if len(name) > 30:
                self._send_json(400, {'error': '文件夹名称最多 30 个字'})
                return
            with _folders_lock:
                data = load_folders()
                target = None
                for f in data['folders']:
                    if f.get('id') == fid:
                        target = f
                        break
                if not target:
                    self._send_json(404, {'error': '文件夹不存在'})
                    return
                if any(f.get('name') == name and f.get('id') != fid for f in data['folders']):
                    self._send_json(409, {'error': '已存在同名文件夹'})
                    return
                target['name'] = name
                save_folders(data)
            self._send_json(200, target)
            return

        if m and method == 'DELETE':
            fid = urllib.parse.unquote(m.group(1))
            with _folders_lock:
                data = load_folders()
                if not any(f.get('id') == fid for f in data['folders']):
                    self._send_json(404, {'error': '文件夹不存在'})
                    return
                data['folders'] = [f for f in data['folders'] if f.get('id') != fid]
                data['noteFolders'] = {k: v for k, v in data['noteFolders'].items() if v != fid}
                save_folders(data)
            self._send_json(200, {'ok': True})
            return

        self._send_json(405, {'error': '不支持的请求'})

    # ---------- balance (资产 / 负债) ----------
    def _handle_balance(self, method, path, body):
        if method == 'GET' and path == '/api/balance':
            with _balance_lock:
                data = load_balance()
            self._send_json(200, data)
            return

        m = re.match(r'^/api/balance/(assets|liabilities)(?:/([^/]+))?$', path)
        if not m:
            self._send_json(404, {'error': '接口不存在'})
            return
        kind = m.group(1)
        item_id = urllib.parse.unquote(m.group(2)) if m.group(2) else None

        if method == 'POST' and item_id is None:
            try:
                payload = json.loads(body.decode('utf-8') or '{}')
            except Exception:
                self._send_json(400, {'error': '请求格式错误'})
                return
            fields, err = self._balance_fields(payload)
            if err:
                self._send_json(400, {'error': err})
                return
            now = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
            item = dict(fields)
            item['id'] = binascii.hexlify(os.urandom(6)).decode('ascii')
            item['createdAt'] = now
            item['updatedAt'] = now
            with _balance_lock:
                data = load_balance()
                data[kind].append(item)
                save_balance(data)
            self._send_json(201, item)
            return

        if method == 'PUT' and item_id:
            try:
                payload = json.loads(body.decode('utf-8') or '{}')
            except Exception:
                self._send_json(400, {'error': '请求格式错误'})
                return
            fields, err = self._balance_fields(payload)
            if err:
                self._send_json(400, {'error': err})
                return
            with _balance_lock:
                data = load_balance()
                target = None
                for it in data[kind]:
                    if it.get('id') == item_id:
                        target = it
                        break
                if not target:
                    self._send_json(404, {'error': '记录不存在'})
                    return
                target.update(fields)
                target['updatedAt'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
                save_balance(data)
            self._send_json(200, target)
            return

        if method == 'DELETE' and item_id:
            with _balance_lock:
                data = load_balance()
                before = len(data[kind])
                data[kind] = [it for it in data[kind] if it.get('id') != item_id]
                if len(data[kind]) == before:
                    self._send_json(404, {'error': '记录不存在'})
                    return
                save_balance(data)
            self._send_json(200, {'ok': True})
            return

        self._send_json(405, {'error': '不支持的请求'})

    @staticmethod
    def _balance_fields(payload):
        if not isinstance(payload, dict):
            return None, '请求格式错误'
        name = str(payload.get('name') or '').strip()
        if not name:
            return None, '请填写名称'
        if len(name) > 60:
            return None, '名称最多 60 个字'
        try:
            amount = float(payload.get('amount'))
        except (TypeError, ValueError):
            return None, '请填写正确的金额'
        if amount != amount or amount < 0 or amount == float('inf'):
            return None, '请填写正确的金额'
        source = str(payload.get('source') or '').strip()
        if len(source) > 40:
            return None, '来源最多 40 个字'
        note = str(payload.get('note') or '').strip()
        if len(note) > 120:
            return None, '备注最多 120 个字'
        excluded = bool(payload.get('excluded'))
        return {'name': name, 'amount': round(amount, 2), 'source': source, 'note': note, 'excluded': excluded}, None

    # ---------- note media ----------
    def _handle_media_upload(self, body):
        if body is None or len(body) > MAX_MEDIA_SIZE:
            self._send_json(413, {'error': '图片太大了（最大 20MB）'})
            return
        if not body:
            self._send_json(400, {'error': '没有收到图片内容'})
            return
        ctype = (self.headers.get('Content-Type') or '').split(';')[0].strip().lower()
        if ctype not in IMAGE_TYPES:
            sniffed = sniff_image_type(body[:16])
            if sniffed:
                ctype = sniffed
            else:
                self._send_json(400, {'error': '仅支持常见的图片格式（PNG/JPG/GIF/WebP 等）'})
                return
        ext = IMAGE_TYPES[ctype]
        name = time.strftime('%Y%m%d-%H%M%S') + '-' + binascii.hexlify(os.urandom(4)).decode('ascii') + ext
        try:
            ensure_dir(MEDIA_DIR)
            with open(os.path.join(MEDIA_DIR, name), 'wb') as f:
                f.write(body)
        except OSError:
            self._send_json(500, {'error': '保存图片失败'})
            return
        self._send_json(201, {'url': '/note-media/' + name, 'type': ctype, 'size': len(body)})

    def _handle_media_get(self, path):
        name = urllib.parse.unquote(path[len('/note-media/'):])
        if not MEDIA_NAME_RE.match(name):
            self._send_json(404, {'error': '文件不存在'})
            return
        full = os.path.join(MEDIA_DIR, name)
        if not os.path.isfile(full):
            self._send_json(404, {'error': '文件不存在'})
            return
        ext = os.path.splitext(name)[1].lower()
        ctype = EXT_MIME.get(ext) or mimetypes.guess_type(name)[0] or 'application/octet-stream'
        try:
            with open(full, 'rb') as f:
                data = f.read()
        except OSError:
            self._send_json(404, {'error': '文件不存在'})
            return
        self._send_bytes(200, data, ctype, 'public, max-age=31536000, immutable')

    # ---------- reverse proxy ----------
    def _serve_wupin_page(self):
        """GET /items：返回「我的物品」应用首页（注入返回我的空间的链接）"""
        try:
            conn = DirectHTTPConnection(WUPIN_HOST, WUPIN_PORT, timeout=15)
            conn.request('GET', '/', headers={'Connection': 'close'})
            resp = conn.getresponse()
            data = resp.read()
            status = resp.status
            conn.close()
        except Exception:
            self._send_json(502, {'error': '我的物品服务暂不可用，请稍后重试'})
            return
        if status == 200:
            data = inject_wupin_back_link(data)
        self._send_bytes(status, data, 'text/html; charset=utf-8', 'no-store')

    def _forward(self, method, path, body, host=UPSTREAM_HOST, port=UPSTREAM_PORT):
        headers = {}
        for k, v in self.headers.items():
            lk = k.lower()
            if lk in ('host', 'connection', 'keep-alive', 'proxy-connection', 'transfer-encoding',
                      'content-length', 'upgrade', 'te', 'trailer'):
                continue
            headers[k] = v
        headers['Connection'] = 'close'
        try:
            conn = DirectHTTPConnection(host, port, timeout=60)
            conn.request(method, self.path, body=(body if body else None), headers=headers)
            resp = conn.getresponse()
            status = resp.status
            rheaders = resp.getheaders()
            data = resp.read()
            conn.close()
        except Exception:
            import traceback
            sys.stderr.write('forward error: %s %s\n%s\n' % (method, self.path, traceback.format_exc()))
            sys.stderr.flush()
            self._send_json(502, {'error': '后端服务暂不可用，请稍后重试'})
            return

        self.send_response(status)
        for k, v in rheaders:
            lk = k.lower()
            if lk in ('connection', 'keep-alive', 'transfer-encoding', 'content-length', 'date', 'server'):
                continue
            self.send_header(k, v)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        if method != 'HEAD':
            self._write(data)

        # 删除笔记成功后，同步清理它的文件夹归属
        m = re.match(r'^/api/notes/([^/]+)$', path)
        if method == 'DELETE' and m and 200 <= status < 300:
            note_id = urllib.parse.unquote(m.group(1))
            with _folders_lock:
                d = load_folders()
                if note_id in d['noteFolders']:
                    d['noteFolders'].pop(note_id, None)
                    save_folders(d)

    # ---------- dispatch ----------
    def _dispatch(self):
        method = self.command
        path = self._path()
        body = None
        if method in ('POST', 'PUT', 'PATCH', 'DELETE'):
            body = self._read_body()
            if body is None:
                self.close_connection = True
                self._send_json(413, {'error': '请求内容过大'})
                return

        if method in ('GET', 'HEAD') and path == '/app.js':
            self._send_static(os.path.join(BASE_DIR, 'app.js'), 'application/javascript; charset=utf-8')
            return
        if method in ('GET', 'HEAD') and path == '/style.css':
            self._send_static(os.path.join(BASE_DIR, 'style.css'), 'text/css; charset=utf-8')
            return
        if path.startswith('/api/note-folders'):
            self._handle_folders(method, path, body or b'')
            return
        if path.startswith('/api/balance'):
            self._handle_balance(method, path, body or b'')
            return
        if path == '/api/note-media' and method == 'POST':
            self._handle_media_upload(body)
            return
        if path.startswith('/note-media/') and method in ('GET', 'HEAD'):
            self._handle_media_get(path)
            return
        # 我的物品：整页由 8080 的「我的物品」应用提供
        if path in ('/items', '/items/') and method in ('GET', 'HEAD'):
            self._serve_wupin_page()
            return
        # 我的物品相关接口也转发给 8080 应用
        if is_wupin_api(path):
            self._forward(method, path, body or b'', host=WUPIN_HOST, port=WUPIN_PORT)
            return

        self._forward(method, path, body or b'')

    def do_GET(self):
        self._dispatch()

    def do_HEAD(self):
        self._dispatch()

    def do_POST(self):
        self._dispatch()

    def do_PUT(self):
        self._dispatch()

    def do_PATCH(self):
        self._dispatch()

    def do_DELETE(self):
        self._dispatch()


class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def server_bind(self):
        # OpenWrt 精简版 Python 缺少 encodings.idna，socket.getfqdn 会报 LookupError
        socketserver.TCPServer.server_bind(self)
        self.server_name = 'mylife'
        self.server_port = self.server_address[1]


def main():
    ensure_dir(MEDIA_DIR)
    ensure_dir(DATA_DIR)
    srv = Server((LISTEN_HOST, LISTEN_PORT), Handler)
    sys.stderr.write('mylife-web proxy listening on %s:%d -> %s:%d\n' % (LISTEN_HOST, LISTEN_PORT, UPSTREAM_HOST, UPSTREAM_PORT))
    sys.stderr.flush()
    srv.serve_forever()


if __name__ == '__main__':
    main()
